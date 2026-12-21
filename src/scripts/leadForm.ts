/**
 * Invio dei moduli di richiesta (`form[data-lead-form]`) a /api/contact/.
 * Con `data-inline` la conferma resta nella pagina (evento `bitora:sent`),
 * altrimenti si va su /contattaci/?inviato=1.
 */
import { isEmail, isPlausiblePhone } from '../lib/recapito';
import { getProject } from './project';

type Tracker = Window & {
  bitoraTrack?: (n: string, p?: Record<string, string>) => Promise<void> | void;
};

type Field = HTMLInputElement | HTMLTextAreaElement;
const RULES: Record<string, (f: Field) => boolean> = {
  nome: f => f.value.trim().length >= 2,
  recapito: f => isEmail(f.value.trim()) || isPlausiblePhone(f.value.trim()),
  privacy: f => (f as HTMLInputElement).checked,
};

function check(form: HTMLFormElement, name: string): boolean {
  const field = form.elements.namedItem(name) as Field;
  const valid = RULES[name](field);
  const err = form.querySelector<HTMLElement>(`[data-err="${name}"]`);
  if (err) err.hidden = valid;
  field.setAttribute('aria-invalid', String(!valid));
  return valid;
}

function addAttribution(data: FormData) {
  const params = new URLSearchParams(window.location.search);
  const attr = window.bitoraAttribution?.() ?? null;
  const known: Record<string, string> = attr
    ? {
        utm_source: attr.source || (attr.channel !== 'direct' ? attr.referrer_host : ''),
        utm_medium: attr.medium || (attr.channel !== 'direct' ? attr.channel : ''),
        utm_campaign: attr.campaign,
        utm_content: attr.content,
        utm_term: attr.term,
        gclid: attr.gclid,
        fbclid: attr.fbclid,
      }
    : {};
  for (const k of [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'utm_term',
    'gclid',
    'fbclid',
  ]) {
    const v = known[k] || params.get(k);
    if (v) data.set(k, v);
  }
  data.set('landing_page', attr?.landing || window.location.pathname);
  const ref = attr?.referrer || document.referrer;
  if (ref) data.set('referrer', ref);
}

/** Nome dell'attività e progetto già raccontati altrove nel sito. */
function addProject(data: FormData) {
  const { business, city, summary } = getProject();
  if (!data.get('azienda') && business) data.set('azienda', business);
  const parts = [
    String(data.get('messaggio') || '').trim(),
    summary ?? [business, city].filter(Boolean).join(', '),
  ].filter(Boolean);
  data.set('messaggio', parts.join('\n\n') || 'Chiede di essere ricontattato per un preventivo.');
}

function bind(form: HTMLFormElement) {
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const errorEl = form.querySelector<HTMLElement>('[data-form-error]')!;
  const label = button.textContent;
  const names = Object.keys(RULES);

  const ts = form.elements.namedItem('_ts') as HTMLInputElement | null;
  if (ts) ts.value = String(Date.now());

  const azienda = form.elements.namedItem('azienda') as HTMLInputElement | null;
  const prefill = () => {
    const { business } = getProject();
    if (azienda && business && azienda.dataset.typed !== '1') azienda.value = business;
  };
  azienda?.addEventListener('input', () => (azienda.dataset.typed = '1'));
  document.addEventListener('bitora:project', prefill);
  prefill();

  for (const name of names) {
    const field = form.elements.namedItem(name) as Field;
    // Un errore compare quando si lascia un campo compilato male, non prima.
    field.addEventListener('change', () => check(form, name));
    field.addEventListener('input', () => {
      if (field.getAttribute('aria-invalid') === 'true') check(form, name);
    });
  }

  function fail(message: string) {
    errorEl.textContent = message;
    errorEl.hidden = false;
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const invalid = names.filter(n => !check(form, n));
    if (invalid.length) {
      (form.elements.namedItem(invalid[0]) as Field).focus();
      return;
    }
    button.disabled = true;
    button.textContent = 'Invio in corso…';
    errorEl.hidden = true;

    const data = new FormData(form);
    addProject(data);
    addAttribution(data);
    try {
      const res = await fetch('/api/contact/', {
        method: 'POST',
        body: data,
        headers: { Accept: 'application/json' },
      });
      const isJson = (res.headers.get('content-type') || '').includes('application/json');
      const payload = isJson ? await res.json().catch(() => null) : null;
      if (res.ok && payload?.ok) {
        await (window as Tracker).bitoraTrack?.('lead_form_submit', {
          location: form.dataset.location || 'page',
          argomento: String(data.get('argomento') || ''),
        });
        if (form.hasAttribute('data-inline')) {
          form.dispatchEvent(new CustomEvent('bitora:sent', { bubbles: true }));
        } else {
          window.location.href = '/contattaci/?inviato=1';
        }
        return;
      }
      fail(
        `${payload?.error || 'La richiesta non è partita'}. Riprova tra poco, oppure scrivici su WhatsApp o chiama il +39 351 497 9670.`
      );
    } catch {
      fail(
        'Sembra che manchi la connessione. Controllala e invia di nuovo: quello che hai scritto è ancora qui.'
      );
    }
    button.disabled = false;
    button.textContent = label;
  });
}

document.querySelectorAll<HTMLFormElement>('form[data-lead-form]').forEach(bind);
