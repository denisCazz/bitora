import { randomUUID } from 'node:crypto';
import { config } from './config.ts';
import { decrypt, encrypt } from './crypto.ts';
import { now, type Db } from './db.ts';
import type { Credentials, Platform } from './providers/types.ts';

export interface AccountRow {
  id: string;
  user_id: string;
  platform: Platform;
  label: string;
  username: string;
  secret_enc: string;
  target_id: string | null;
  service_url: string | null;
  avatar_url: string | null;
  connected_via: 'password' | 'oauth' | 'token' | 'uploadpost';
  expires_at: string | null;
  last_check_at: string | null;
  last_check_ok: number | null;
  last_check_msg: string | null;
  created_at: string;
}

export type PublicAccount = Omit<AccountRow, 'secret_enc'> & { needsReconnect: boolean };

export function toPublic(a: AccountRow): PublicAccount {
  const { secret_enc: _s, ...rest } = a;
  const soon = a.expires_at
    ? new Date(a.expires_at).getTime() - Date.now() < 7 * 86_400_000
    : false;
  return { ...rest, needsReconnect: soon || a.last_check_ok === 0 };
}

export function listAccounts(db: Db, userId: string): AccountRow[] {
  return db.all<AccountRow>(
    'SELECT * FROM social_accounts WHERE user_id = ? ORDER BY created_at',
    userId
  );
}

export function getAccount(db: Db, userId: string, id: string): AccountRow | undefined {
  return db.get<AccountRow>(
    'SELECT * FROM social_accounts WHERE id = ? AND user_id = ?',
    id,
    userId
  );
}

export function credentials(a: AccountRow): Credentials {
  return {
    username: a.username,
    secret: decrypt(a.secret_enc, config.secretKey),
    targetId: a.target_id ?? undefined,
    serviceUrl: a.service_url ?? undefined,
  };
}

export interface UpsertInput {
  platform: Platform;
  label: string;
  username: string;
  secret: string;
  targetId?: string;
  serviceUrl?: string;
  avatarUrl?: string;
  via: AccountRow['connected_via'];
  expiresAt?: string | null;
  checkMsg: string;
}

/** Se lo stesso account viene ricollegato aggiorna il token invece di duplicarlo. */
export function upsertAccount(
  db: Db,
  userId: string,
  input: UpsertInput
): { id: string; created: boolean } {
  const existing = db.get<{ id: string }>(
    `SELECT id FROM social_accounts WHERE user_id = ? AND platform = ?
       AND IFNULL(target_id, '') = ? AND (target_id IS NOT NULL OR username = ?)`,
    userId,
    input.platform,
    input.targetId ?? '',
    input.username
  );
  const enc = encrypt(input.secret, config.secretKey);
  if (existing) {
    db.run(
      `UPDATE social_accounts SET label = ?, username = ?, secret_enc = ?, service_url = ?, avatar_url = ?,
         connected_via = ?, expires_at = ?, last_check_at = ?, last_check_ok = 1, last_check_msg = ? WHERE id = ?`,
      input.label,
      input.username,
      enc,
      input.serviceUrl ?? null,
      input.avatarUrl ?? null,
      input.via,
      input.expiresAt ?? null,
      now(),
      input.checkMsg,
      existing.id
    );
    return { id: existing.id, created: false };
  }
  const id = randomUUID();
  db.run(
    `INSERT INTO social_accounts (id, user_id, platform, label, username, secret_enc, target_id, service_url,
       avatar_url, connected_via, expires_at, last_check_at, last_check_ok, last_check_msg, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    id,
    userId,
    input.platform,
    input.label,
    input.username,
    enc,
    input.targetId ?? null,
    input.serviceUrl ?? null,
    input.avatarUrl ?? null,
    input.via,
    input.expiresAt ?? null,
    now(),
    input.checkMsg,
    now()
  );
  return { id, created: true };
}

export function setCheck(db: Db, id: string, ok: boolean, msg: string) {
  db.run(
    'UPDATE social_accounts SET last_check_at = ?, last_check_ok = ?, last_check_msg = ? WHERE id = ?',
    now(),
    ok ? 1 : 0,
    msg.slice(0, 300),
    id
  );
}
