/**
 * Pipeline unica per i lead del sito: salvataggio a DB, avviso Telegram e
 * inoltro all'AI Caller. Ogni passo è opzionale (si attiva solo se configurato)
 * e un errore non blocca mai la richiesta del cliente.
 */
import { getPrisma, isDatabaseConfigured } from './db';

export type SiteLead = {
  name: string;
  /** Vuota quando la persona ha lasciato solo il telefono. */
  email: string;
  phone?: string;
  company?: string;
  message?: string;
  /** es. contact_form, demo_form */
  cta: string;
  topic?: string;
  answers?: Record<string, string>;
  landingPage?: string;
  referrer?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  gclid?: string;
  fbclid?: string;
};

/** Legge da import.meta.env (Astro) o process.env (runtime/test) senza mai lanciare. */
function env(name: string): string {
  const meta = (import.meta as { env?: Record<string, unknown> }).env;
  const value = meta?.[name] ?? process.env[name];
  return typeof value === 'string' ? value.trim() : '';
}

const orNull = (v?: string) => (v && v.trim() ? v.trim() : null);

function compactAnswers(answers?: Record<string, string>): Record<string, string> | undefined {
  if (!answers) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(answers)) if (v && v.trim()) out[k] = v.trim();
  return Object.keys(out).length ? out : undefined;
}

export async function saveLead(lead: SiteLead): Promise<string | null> {
  if (!isDatabaseConfigured()) return null;
  try {
    const answers = compactAnswers(lead.answers);
    const row = await getPrisma().lead.create({
      data: {
        name: lead.name.trim(),
        email: lead.email.trim(),
        phone: orNull(lead.phone),
        company: orNull(lead.company),
        message: orNull(lead.message),
        consent: true,
        cta: lead.cta,
        topic: orNull(lead.topic),
        ...(answers ? { answers } : {}),
        landingPage: orNull(lead.landingPage),
        referrer: orNull(lead.referrer),
        utmSource: orNull(lead.utmSource),
        utmMedium: orNull(lead.utmMedium),
        utmCampaign: orNull(lead.utmCampaign),
        utmContent: orNull(lead.utmContent),
        utmTerm: orNull(lead.utmTerm),
        gclid: orNull(lead.gclid),
        fbclid: orNull(lead.fbclid),
      },
      select: { id: true },
    });
    return row.id;
  } catch (error) {
    console.error('[lead] salvataggio DB fallito:', error);
    return null;
  }
}

function escapeTelegramHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Testo dell'avviso Telegram (esportato per i test). */
export function formatLeadAlert(lead: SiteLead): string {
  const e = escapeTelegramHtml;
  const answers = compactAnswers(lead.answers) ?? {};
  const source =
    [lead.utmSource, lead.utmMedium, lead.utmCampaign].filter(Boolean).join(' / ') ||
    (lead.gclid ? 'Google Ads' : lead.fbclid ? 'Meta Ads' : '');
  const lines = [
    `🟢 <b>Nuovo lead Bitora</b>${lead.topic ? ` · ${e(lead.topic)}` : ''}`,
    '',
    `👤 <b>${e(lead.name)}</b>${lead.company ? ` — ${e(lead.company)}` : ''}`,
    lead.email ? `📧 ${e(lead.email)}` : '',
    lead.phone ? `📱 ${e(lead.phone)}` : '',
    ...Object.entries(answers).map(([k, v]) => `• ${e(k)}: ${e(v)}`),
    lead.message ? `\n💬 ${e(lead.message.slice(0, 1200))}` : '',
    source ? `\n📈 ${e(source)}` : '',
    lead.landingPage ? `🔗 ${e(lead.landingPage.slice(0, 300))}` : '',
  ];
  return lines
    .filter((l, i, arr) => l !== '' || arr[i - 1] !== '')
    .join('\n')
    .trim();
}

export async function notifyLeadTelegram(lead: SiteLead): Promise<void> {
  const token = env('LEADS_TELEGRAM_BOT_TOKEN') || env('OPS_TELEGRAM_BOT_TOKEN');
  const chatId = env('LEADS_TELEGRAM_CHAT_ID') || env('OPS_TELEGRAM_CHAT_ID');
  if (!token || !chatId) return;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: formatLeadAlert(lead),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) console.error('[lead] Telegram non accettato:', res.status);
  } catch (error) {
    console.error('[lead] Telegram non raggiungibile:', error);
  }
}

/** Stesso contratto usato dallo Shop NFC verso caller.bitora.it. */
export async function sendLeadToCaller(lead: SiteLead): Promise<void> {
  const url = env('CALLER_INBOUND_URL');
  const token = env('CALLER_INBOUND_TOKEN');
  if (!url || !token) return;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        source: 'bitora',
        name: lead.name,
        email: lead.email,
        phone: lead.phone || '',
        company: lead.company || '',
        topic: lead.topic || lead.cta,
        message: lead.message || '',
        details: compactAnswers(lead.answers) ?? {},
        locale: 'it',
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) console.error('[lead] AI Caller non accettato:', res.status);
  } catch (error) {
    console.error('[lead] AI Caller non raggiungibile:', error);
  }
}

/** Esegue tutti i passi in parallelo; non lancia mai. */
export async function runLeadPipeline(lead: SiteLead): Promise<void> {
  await Promise.allSettled([saveLead(lead), notifyLeadTelegram(lead), sendLeadToCaller(lead)]);
}
