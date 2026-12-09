import { randomBytes } from 'node:crypto';
import { now, type Db } from '../db.ts';
import { HttpError } from '../http.ts';

// Lo "state" OAuth lega la risposta del social all'utente che ha iniziato il collegamento
// (protezione CSRF). Vale 10 minuti e si usa una volta sola.

export function createState(db: Db, userId: string, provider: string): string {
  const state = randomBytes(24).toString('base64url');
  db.run("DELETE FROM oauth_states WHERE created_at < datetime('now', '-1 hour')");
  db.run(
    'INSERT INTO oauth_states (state, user_id, provider, created_at) VALUES (?, ?, ?, ?)',
    state,
    userId,
    provider,
    now()
  );
  return state;
}

export function consumeState(db: Db, state: string, provider: string, userId: string) {
  const row = db.get<{ user_id: string; provider: string; created_at: string }>(
    'SELECT user_id, provider, created_at FROM oauth_states WHERE state = ?',
    state
  );
  db.run('DELETE FROM oauth_states WHERE state = ?', state);
  const fresh = row && Date.now() - new Date(row.created_at).getTime() < 10 * 60_000;
  if (!row || !fresh || row.provider !== provider || row.user_id !== userId) {
    throw new HttpError(400, 'Collegamento scaduto o non valido: riprova');
  }
}
