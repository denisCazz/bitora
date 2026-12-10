import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { config } from './config.ts';
import { now, type Db } from './db.ts';
import { HttpError } from './http.ts';
import { layout, mailEnabled, sendMail } from './mail.ts';

// Lista d'attesa del pre-lancio.
// - Doppio opt-in: si entra in classifica solo dopo aver confermato l'email (se l'email è attiva).
// - Ogni iscritto ha un codice da condividere: ogni amico confermato lo fa salire.
// - Al lancio l'admin invita i primi N: ricevono un link per creare l'account (con regalo opzionale).

export interface WaitRow {
  id: string;
  email: string;
  name: string;
  business: string;
  city: string;
  ref_code: string;
  referred_by: string | null;
  token_hash: string;
  source: string;
  consent_at: string;
  confirmed_at: string | null;
  invite_token_hash: string | null;
  invited_at: string | null;
  gift_plan: string | null;
  gift_months: number | null;
  joined_user_id: string | null;
  created_at: string;
}

export const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const token = () => randomBytes(24).toString('base64url');
/** Codice corto e leggibile, senza caratteri ambigui (0/O, 1/l). */
function refCode(): string {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const b = randomBytes(7);
  return [...b].map(x => abc[x % abc.length]).join('');
}

const REFS = `(SELECT COUNT(*) FROM waitlist r WHERE r.referred_by = w.ref_code AND r.confirmed_at IS NOT NULL)`;

export function referrals(db: Db, code: string): number {
  return db.get<{ n: number }>(
    'SELECT COUNT(*) AS n FROM waitlist WHERE referred_by = ? AND confirmed_at IS NOT NULL',
    code
  )!.n;
}

/** Posizione in classifica: più amici confermati prima, a parità vince chi è arrivato prima. */
export function position(db: Db, row: WaitRow): number | null {
  if (!row.confirmed_at) return null;
  const refs = referrals(db, row.ref_code);
  return (
    db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM waitlist w WHERE w.confirmed_at IS NOT NULL AND w.id <> ?
         AND (${REFS} > ? OR (${REFS} = ? AND w.created_at < ?))`,
      row.id,
      refs,
      refs,
      row.created_at
    )!.n + 1
  );
}

export function confirmedCount(db: Db): number {
  return db.get<{ n: number }>('SELECT COUNT(*) AS n FROM waitlist WHERE confirmed_at IS NOT NULL')!
    .n;
}

export function status(db: Db, row: WaitRow) {
  return {
    confirmed: !!row.confirmed_at,
    position: position(db, row),
    total: confirmedCount(db),
    referrals: referrals(db, row.ref_code),
    refCode: row.ref_code,
    shareUrl: `${config.appUrl}/?ref=${row.ref_code}`,
    invited: !!row.invited_at,
  };
}

export const byToken = (db: Db, t: string) =>
  t ? db.get<WaitRow>('SELECT * FROM waitlist WHERE token_hash = ?', hash(t)) : undefined;

const footer = (t: string) => ({
  text: 'Ricevi questa email perché ti sei iscritto alla lista d’attesa di Bitora Social.',
  link: { label: 'Cancellami dalla lista', url: `${config.appUrl}/?esci=${t}` },
});

async function sendConfirm(row: WaitRow, t: string) {
  await sendMail(
    row.email,
    'Conferma la tua iscrizione a Bitora Social',
    layout({
      title: row.name ? `Ciao ${row.name}, manca un clic` : 'Manca un clic',
      lines: [
        'Conferma la tua email per entrare nella lista d’attesa di Bitora Social.',
        'Dopo la conferma ricevi il tuo link personale: ogni amico che si iscrive con quel link ti fa salire in classifica, e chi è più in alto entra per primo.',
      ],
      button: {
        label: 'Confermo la mia iscrizione',
        url: `${config.appUrl}/lista/conferma?t=${t}`,
      },
      footer: footer(t),
    })
  );
}

export interface JoinInput {
  email: string;
  name: string;
  business: string;
  city: string;
  ref: string;
  source: string;
}

/**
 * Iscrizione. Chi è già in lista riceve di nuovo la conferma (se non ha confermato) ma la
 * risposta è identica: dall'esterno non si scopre chi è iscritto.
 */
export async function join(
  db: Db,
  input: JoinInput
): Promise<{ token?: string; needsConfirm: boolean }> {
  const existing = db.get<WaitRow>('SELECT * FROM waitlist WHERE email = ?', input.email);
  const t = token();
  if (existing) {
    if (!mailEnabled()) return { needsConfirm: false };
    // Nuovo link privato: chi non ha confermato riceve la conferma, gli altri il loro stato.
    db.run('UPDATE waitlist SET token_hash = ? WHERE id = ?', hash(t), existing.id);
    if (!existing.confirmed_at) await sendConfirm(existing, t);
    else
      await sendMail(
        existing.email,
        'Sei già nella lista di Bitora Social',
        layout({
          title: 'Sei già in lista',
          lines: ['Ecco il link per vedere la tua posizione e il tuo link da condividere.'],
          button: { label: 'Vedi la mia posizione', url: `${config.appUrl}/?stato=${t}` },
          footer: footer(t),
        })
      );
    return { needsConfirm: true };
  }
  const referrer = input.ref
    ? db.get<{ ref_code: string }>('SELECT ref_code FROM waitlist WHERE ref_code = ?', input.ref)
    : undefined;
  const id = randomUUID();
  const created = now();
  // Senza servizio email non possiamo confermare: l'iscrizione vale subito.
  const confirmed = mailEnabled() ? null : created;
  db.run(
    `INSERT INTO waitlist (id, email, name, business, city, ref_code, referred_by, token_hash, source,
       consent_at, confirmed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.email,
    input.name,
    input.business,
    input.city,
    refCode(),
    referrer?.ref_code ?? null,
    hash(t),
    input.source,
    created,
    confirmed,
    created
  );
  const row = db.get<WaitRow>('SELECT * FROM waitlist WHERE id = ?', id)!;
  if (mailEnabled()) {
    try {
      await sendConfirm(row, t);
    } catch (err) {
      db.run('DELETE FROM waitlist WHERE id = ?', id);
      throw new HttpError(
        502,
        `Non riusciamo a mandarti l'email di conferma: ${(err as Error).message}`
      );
    }
  }
  // Con l'email attiva il link privato arriva solo per posta: la risposta è uguale per tutti.
  return mailEnabled() ? { needsConfirm: true } : { token: t, needsConfirm: false };
}

export function confirm(db: Db, t: string): WaitRow | undefined {
  const row = byToken(db, t);
  if (row && !row.confirmed_at)
    db.run('UPDATE waitlist SET confirmed_at = ? WHERE id = ?', now(), row.id);
  return row ? db.get<WaitRow>('SELECT * FROM waitlist WHERE id = ?', row.id) : undefined;
}

export function leave(db: Db, t: string): boolean {
  const row = byToken(db, t);
  if (!row) return false;
  db.run('DELETE FROM waitlist WHERE id = ?', row.id);
  return true;
}

// ---------- inviti ----------

export interface InviteOut {
  id: string;
  email: string;
  link: string;
  emailed: boolean;
  error?: string;
}

export async function invite(
  db: Db,
  rows: WaitRow[],
  gift: { plan: string; months: number } | null
): Promise<InviteOut[]> {
  const out: InviteOut[] = [];
  for (const row of rows) {
    const t = token();
    db.run(
      'UPDATE waitlist SET invite_token_hash = ?, invited_at = ?, gift_plan = ?, gift_months = ? WHERE id = ?',
      hash(t),
      now(),
      gift?.plan ?? null,
      gift?.months ?? null,
      row.id
    );
    const link = `${config.appUrl}/app#iscriviti?invito=${t}`;
    const item: InviteOut = { id: row.id, email: row.email, link, emailed: false };
    if (mailEnabled()) {
      try {
        await sendMail(
          row.email,
          'Tocca a te: il tuo accesso a Bitora Social',
          layout({
            title: row.name ? `${row.name}, sei dentro` : 'Sei dentro',
            lines: [
              'Il tuo posto in lista d’attesa è arrivato: puoi creare il tuo account di Bitora Social.',
              gift
                ? `Come promesso, per te ${gift.months === 1 ? 'un mese' : `${gift.months} mesi`} del piano ${gift.plan === 'starter' ? 'Bottega' : gift.plan === 'pro' ? 'Pro' : 'Agenzia'} in regalo, già attivo quando entri.`
                : 'Scrivi un’idea, l’AI prepara i post per ogni social, tu controlli e pubblichi.',
              'Il link è personale: usalo con questa email.',
            ],
            button: { label: 'Crea il mio account', url: link },
            footer: {
              text: 'Ricevi questa email perché ti sei iscritto alla lista d’attesa di Bitora Social.',
            },
          })
        );
        item.emailed = true;
      } catch (err) {
        item.error = (err as Error).message;
      }
    }
    out.push(item);
  }
  return out;
}

export const byInvite = (db: Db, t: string) =>
  t
    ? db.get<WaitRow>(
        'SELECT * FROM waitlist WHERE invite_token_hash = ? AND joined_user_id IS NULL',
        hash(t)
      )
    : undefined;

/** Classifica completa per l'admin, già ordinata. */
export function ranking(db: Db) {
  return db.all<WaitRow & { refs: number }>(
    `SELECT w.*, ${REFS} AS refs FROM waitlist w
      ORDER BY (w.confirmed_at IS NULL), refs DESC, w.created_at ASC`
  );
}
