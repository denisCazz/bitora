import type { APIRoute } from 'astro';
import { env } from '../../lib/ops/env';
import { getClientIp, isAllowedOrigin } from '../../lib/spamGuard';
import {
  MODULES,
  SECTOR_IDS,
  rulePlan,
  sanitizePlan,
  type SectorId,
  type StudioPlan,
} from '../../lib/studio/catalog';

export const prerender = false;

/**
 * Bitora Studio: trasforma una frase sull'attività del visitatore in un piano
 * di moduli Bitora. Usa OpenAI (stessa chiave del blog editoriale) e, se non
 * disponibile o in errore, il pianificatore a regole: risponde sempre.
 */

const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 8;
const hits = new Map<string, number[]>();

function limited(ip: string): boolean {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter(t => now - t < WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > MAX_PER_WINDOW;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

const SYSTEM = `Sei il consulente digitale di Bitora, studio a Carmagnola (Piemonte) che realizza
siti web, e-commerce B2C e B2B, gestionali su misura (CRM, magazzino, interventi, rapportini,
ticketing), app iOS/Android, AI e automazioni, tessere e tag NFC.
Il visitatore descrive la sua attività in una frase. Proponi il percorso digitale più utile.
Regole:
- Italiano, tono concreto e caldo, frasi brevi, niente hype né inglesismi inutili.
- Usa SOLO questi id modulo: ${MODULES.map(m => m.id).join(', ')}. Da 2 a 4 moduli, in ordine di priorità.
- "why" spiega in una frase il beneficio per QUESTA attività (max 160 caratteri).
- Vietato indicare prezzi, costi, percentuali, tempi di consegna o risultati numerici.
- Non inventare clienti, recensioni o casi.
- Le fasi (1-3) raggruppano i moduli scelti: prima ciò che porta clienti, poi ciò che fa risparmiare tempo.
- "question" è una sola domanda utile per la call conoscitiva.
- Se il testo non descrive un'attività o chiede altro, usa sector "altro" e proponi sito, gestionale, ai.
Rispondi solo con JSON valido:
{"sector": one of ${SECTOR_IDS.join('|')}, "business": "max 6 parole", "headline": "max 80 caratteri",
"summary": "2-3 frasi", "modules": [{"id": "...", "why": "..."}],
"phases": [{"title": "Fase 1 · ...", "modules": ["..."]}], "question": "..."}`;

// Perché l'AI non ha risposto (mai la chiave): visibile nei log del server.
function fallback(reason: string): null {
  console.warn(`[studio] piano a regole: ${reason}`);
  return null;
}

async function aiPlan(text: string, sector?: SectorId): Promise<StudioPlan | null> {
  const key = env('OPENAI_API_KEY');
  if (!key) return fallback('OPENAI_API_KEY non configurata');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: env('STUDIO_MODEL') || env('OPENAI_MODEL') || 'gpt-4.1-mini',
        temperature: 0.5,
        max_tokens: 700,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM },
          {
            role: 'user',
            content: JSON.stringify({ attivita: text, settore_scelto: sector ?? null }),
          },
        ],
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      const code = /"code":\s*"([^"]+)"/.exec(body)?.[1] ?? '';
      return fallback(`OpenAI HTTP ${res.status}${code ? ` (${code})` : ''}`);
    }
    const payload = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) return fallback('risposta OpenAI vuota');
    return (
      sanitizePlan(JSON.parse(content), text) ?? fallback('nessun modulo valido nella risposta')
    );
  } catch (e) {
    return fallback(
      e instanceof Error && e.name === 'AbortError'
        ? 'timeout OpenAI'
        : 'errore di rete o JSON non valido'
    );
  } finally {
    clearTimeout(timer);
  }
}

export const POST: APIRoute = async ({ request, clientAddress }) => {
  if (!isAllowedOrigin(request)) return json({ ok: false, error: 'Origine non valida' }, 403);
  let body: { text?: unknown; sector?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'Richiesta non valida' }, 400);
  }
  const text = typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim() : '';
  if (text.length < 3) return json({ ok: false, error: 'Descrivi la tua attività' }, 400);
  const clipped = text.slice(0, 400);
  const sector = SECTOR_IDS.includes(body.sector as SectorId)
    ? (body.sector as SectorId)
    : undefined;

  const ip = getClientIp(request, clientAddress);
  // Oltre il limite niente AI: il piano a regole costa zero e non blocca l'utente.
  const plan =
    (limited(ip) ? fallback(`limite richieste per ${ip}`) : await aiPlan(clipped, sector)) ||
    rulePlan(clipped, sector);
  return json({ ok: true, plan });
};
