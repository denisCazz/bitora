import { providers, type Platform } from './providers/index.ts';

export interface GenerateInput {
  brief: string;
  platforms: Platform[];
  /** Nome dell'attività, settore, tono: contesto per l'AI. */
  business?: string;
  tone?: string;
}

export interface GenerateOutput {
  posts: Partial<Record<Platform, string>>;
  /** Descrizione in inglese per generare un'immagine coerente col post. */
  imagePrompt: string;
  usedAi: boolean;
}

const STYLE: Record<Platform, string> = {
  bluesky: 'breve e diretto, massimo 280 caratteri inclusi hashtag, 0-2 hashtag',
  facebook: "colloquiale, 2-4 frasi, invito all'azione finale, 0-3 hashtag",
  instagram: 'coinvolgente, emoji con moderazione, a capo tra i paragrafi, 5-10 hashtag in fondo',
  linkedin: 'professionale, primo rigo che aggancia, paragrafi brevi, 3-5 hashtag',
  tiktok: 'didascalia breve e vivace per un video o carosello, 3-6 hashtag di tendenza',
  x: 'secco e incisivo, massimo 270 caratteri inclusi hashtag, 0-2 hashtag',
  threads: 'conversazionale, massimo 480 caratteri, 0-2 hashtag',
  youtube:
    'prima riga = titolo accattivante (max 90 caratteri), poi descrizione del video con 3-5 hashtag',
  pinterest: 'prima riga = titolo descrittivo (max 90 caratteri), poi 1-2 frasi con parole chiave',
  google_business: 'informativo e locale, 2-4 frasi, niente hashtag, invito a passare o chiamare',
};

export function buildPrompt(input: GenerateInput): { system: string; user: string } {
  const unique = [...new Set(input.platforms)];
  const rules = unique
    .map(p => `- ${p}: ${STYLE[p]} (limite assoluto ${providers[p].maxChars} caratteri)`)
    .join('\n');
  const system = [
    'Sei il social media manager di piccole attività italiane.',
    'Scrivi in italiano naturale, senza inventare prezzi, date, promozioni o dati non presenti nel brief.',
    'Rispondi solo con JSON: {"posts": {"<piattaforma>": "<testo>"}, "imagePrompt": "<descrizione in inglese di una foto realistica per il post, senza testo scritto nell\'immagine>"}.',
  ].join(' ');
  const user = [
    input.business ? `Attività: ${input.business}` : '',
    input.tone ? `Tono: ${input.tone}` : '',
    `Brief: ${input.brief}`,
    'Scrivi un post per ciascuna piattaforma:',
    rules,
  ]
    .filter(Boolean)
    .join('\n');
  return { system, user };
}

/** Taglia al limite senza spezzare parole: rete di sicurezza se l'AI sfora. */
export function clamp(text: string, max: number): string {
  const chars = [...text.trim()];
  if (chars.length <= max) return text.trim();
  const cut = chars.slice(0, max - 1).join('');
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max / 2)).trimEnd()}…`;
}

export async function generatePosts(input: GenerateInput): Promise<GenerateOutput> {
  const platforms = [...new Set(input.platforms)];
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    // Senza chiave si può comunque provare la pubblicazione: il brief diventa il testo.
    const posts = Object.fromEntries(
      platforms.map(p => [p, clamp(input.brief, providers[p].maxChars)])
    );
    return { posts, imagePrompt: input.brief, usedAi: false };
  }

  const { system, user } = buildPrompt(input);
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
      temperature: 0.7,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const payload = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  let parsed: { posts?: Record<string, unknown>; imagePrompt?: unknown };
  try {
    parsed = JSON.parse(payload.choices?.[0]?.message?.content ?? '{}');
  } catch {
    throw new Error('OpenAI ha restituito JSON non valido');
  }
  const posts: Partial<Record<Platform, string>> = {};
  for (const p of platforms) {
    const text = parsed.posts?.[p];
    posts[p] = clamp(
      typeof text === 'string' && text.trim() ? text : input.brief,
      providers[p].maxChars
    );
  }
  const imagePrompt =
    typeof parsed.imagePrompt === 'string' && parsed.imagePrompt.trim()
      ? parsed.imagePrompt.trim()
      : input.brief;
  return { posts, imagePrompt, usedAi: true };
}
