import { config } from './config.ts';
import { netFetch, ProviderError } from './providers/types.ts';

// Email transazionali con Resend (lo stesso servizio del sito bitora.it), via REST: nessuna dipendenza.

export const mailEnabled = () => !!config.mail.resendKey;

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  );

/** Layout semplice e leggibile ovunque: un titolo, qualche riga, un pulsante, il piè di pagina. */
export function layout(opts: {
  title: string;
  lines: string[];
  button?: { label: string; url: string };
  footer?: { text: string; link?: { label: string; url: string } };
}): { html: string; text: string } {
  const p = opts.lines
    .map(l => `<p style="margin:0 0 14px;line-height:1.55">${esc(l)}</p>`)
    .join('');
  const btn = opts.button
    ? `<p style="margin:22px 0"><a href="${esc(opts.button.url)}" style="background:#0369a1;color:#fff;text-decoration:none;padding:13px 22px;border-radius:999px;font-weight:600;display:inline-block">${esc(opts.button.label)}</a></p>`
    : '';
  const f = opts.footer;
  const foot = f
    ? `<p style="margin:28px 0 0;font-size:12px;color:#64748b;line-height:1.5">${esc(f.text)}${f.link ? ` <a href="${esc(f.link.url)}" style="color:#64748b">${esc(f.link.label)}</a>.` : ''}</p>`
    : '';
  const html = `<!doctype html><html lang="it"><body style="margin:0;background:#eef2f6;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:560px;margin:0 auto;padding:28px 18px"><div style="background:#fff;border-radius:18px;padding:28px">
<p style="margin:0 0 18px;font-weight:700;color:#0369a1">Bitora Social</p>
<h1 style="font-size:22px;margin:0 0 16px">${esc(opts.title)}</h1>${p}${btn}${foot}</div></div></body></html>`;
  const text = [
    opts.title,
    '',
    ...opts.lines,
    ...(opts.button ? ['', `${opts.button.label}: ${opts.button.url}`] : []),
    ...(f ? ['', '--', f.text, ...(f.link ? [`${f.link.label}: ${f.link.url}`] : [])] : []),
  ].join('\n');
  return { html, text };
}

export async function sendMail(to: string, subject: string, body: { html: string; text: string }) {
  if (!mailEnabled()) throw new ProviderError('Email non configurata', 503);
  const res = await netFetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.mail.resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: config.mail.from,
      to: [to],
      subject,
      html: body.html,
      text: body.text,
      ...(config.mail.replyTo ? { reply_to: config.mail.replyTo } : {}),
    }),
  });
  if (!res.ok) {
    const d = (await res.json().catch(() => ({}))) as { message?: string };
    throw new ProviderError(d.message || `Invio email non riuscito (${res.status})`, res.status);
  }
}
