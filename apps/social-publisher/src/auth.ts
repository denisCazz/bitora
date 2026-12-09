import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { IncomingMessage } from 'node:http';
import { config } from './config.ts';
import { now, type Db } from './db.ts';
import { cookie, cookies, HttpError } from './http.ts';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
export const SESSION_COOKIE = 'sp_session';
const SESSION_DAYS = 30;

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
  disabled: number;
  stripe_customer_id: string | null;
  created_at: string;
}

export interface Session {
  user: User;
  impersonator: User | null;
  tokenHash: string;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `scrypt:${salt.toString('base64')}:${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, salt, key] = stored.split(':');
  if (algo !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await scryptAsync(password, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

export function validatePassword(pw: string) {
  if (pw.length < 10) throw new HttpError(400, 'La password deve avere almeno 10 caratteri');
  if (pw.length > 200) throw new HttpError(400, 'Password troppo lunga');
}

export function normalizeEmail(email: string): string {
  const e = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 200) {
    throw new HttpError(400, 'Indirizzo email non valido');
  }
  return e;
}

const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

export async function createUser(
  db: Db,
  input: { email: string; password: string; name?: string; role?: 'user' | 'admin' }
): Promise<User> {
  const email = normalizeEmail(input.email);
  validatePassword(input.password);
  if (db.get('SELECT 1 FROM users WHERE email = ?', email)) {
    throw new HttpError(409, 'Esiste già un account con questa email');
  }
  const role = input.role ?? (config.adminEmails.includes(email) ? 'admin' : 'user');
  const id = randomUUID();
  const hash = await hashPassword(input.password);
  db.tx(() => {
    db.run(
      'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      id,
      email,
      (input.name ?? '').trim().slice(0, 100),
      hash,
      role,
      now()
    );
    db.run('INSERT INTO subscriptions (user_id, updated_at) VALUES (?, ?)', id, now());
  });
  return getUser(db, id)!;
}

export function getUser(db: Db, id: string): User | undefined {
  return db.get<User>(
    'SELECT id, email, name, role, disabled, stripe_customer_id, created_at FROM users WHERE id = ?',
    id
  );
}

export function createSession(
  db: Db,
  userId: string,
  impersonatorId: string | null = null
): string {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString();
  db.run(
    'INSERT INTO sessions (token_hash, user_id, impersonator_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    hashToken(token),
    userId,
    impersonatorId,
    now(),
    expires
  );
  return token;
}

export function sessionCookie(token: string): string {
  return cookie(SESSION_COOKIE, token, {
    maxAge: SESSION_DAYS * 86_400,
    secure: config.secureCookies,
  });
}

export function clearCookie(): string {
  return cookie(SESSION_COOKIE, '', { maxAge: 0, secure: config.secureCookies });
}

export function readSession(db: Db, req: IncomingMessage): Session | null {
  const token = cookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db.get<{ user_id: string; impersonator_id: string | null; expires_at: string }>(
    'SELECT user_id, impersonator_id, expires_at FROM sessions WHERE token_hash = ?',
    tokenHash
  );
  if (!row) return null;
  if (row.expires_at < now()) {
    db.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
    return null;
  }
  const user = getUser(db, row.user_id);
  if (!user) return null;
  const impersonator = row.impersonator_id ? (getUser(db, row.impersonator_id) ?? null) : null;
  // Un utente disattivato non entra, ma un admin che lo impersona sì (per assistenza).
  if (user.disabled && !impersonator) return null;
  if (impersonator && (impersonator.role !== 'admin' || impersonator.disabled)) return null;
  return { user, impersonator, tokenHash };
}

export function deleteSession(db: Db, tokenHash: string) {
  db.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
}

/** Limite tentativi di login in memoria: 8 errori in 15 minuti per IP+email. */
const attempts = new Map<string, { n: number; until: number }>();
export function checkLoginRate(key: string) {
  const a = attempts.get(key);
  if (a && a.until > Date.now() && a.n >= 8) {
    throw new HttpError(429, 'Troppi tentativi. Riprova tra qualche minuto.');
  }
}
export function noteLoginFailure(key: string) {
  const a = attempts.get(key);
  if (!a || a.until < Date.now()) attempts.set(key, { n: 1, until: Date.now() + 15 * 60_000 });
  else a.n++;
}
export function clearLoginFailures(key: string) {
  attempts.delete(key);
}

export function audit(
  db: Db,
  actorId: string | null,
  action: string,
  targetUserId: string | null,
  details: unknown = null
) {
  db.run(
    'INSERT INTO audit (actor_id, action, target_user_id, details_json, created_at) VALUES (?, ?, ?, ?, ?)',
    actorId,
    action,
    targetUserId,
    details === null ? null : JSON.stringify(details),
    now()
  );
}
