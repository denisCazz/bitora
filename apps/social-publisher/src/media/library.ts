import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config.ts';
import { now, type Db } from '../db.ts';
import { checkStatus } from './higgsfield.ts';

export interface MediaRow {
  id: string;
  user_id: string;
  kind: 'image' | 'video' | 'audio';
  provider: 'higgsfield' | 'elevenlabs';
  status: 'queued' | 'in_progress' | 'completed' | 'failed';
  prompt: string;
  request_id: string | null;
  status_url: string | null;
  url: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export function listMedia(db: Db, userId: string, limit = 60): MediaRow[] {
  return db.all<MediaRow>(
    'SELECT * FROM media WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
    userId,
    limit
  );
}

export function insertMedia(
  db: Db,
  row: Omit<MediaRow, 'id' | 'created_at' | 'updated_at'>
): MediaRow {
  const id = randomUUID();
  db.run(
    `INSERT INTO media (id, user_id, kind, provider, status, prompt, request_id, status_url, url, error, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    row.user_id,
    row.kind,
    row.provider,
    row.status,
    row.prompt,
    row.request_id,
    row.status_url,
    row.url,
    row.error,
    now(),
    now()
  );
  return db.get<MediaRow>('SELECT * FROM media WHERE id = ?', id)!;
}

/** Aggiorna i lavori Higgsfield ancora in corso (polling pigro, chiamato quando la UI chiede la libreria). */
export async function refreshPending(db: Db, userId: string) {
  const pending = db.all<MediaRow>(
    "SELECT * FROM media WHERE user_id = ? AND provider = 'higgsfield' AND status IN ('queued','in_progress') AND status_url IS NOT NULL",
    userId
  );
  await Promise.all(
    pending.map(async m => {
      try {
        const s = await checkStatus(m.status_url!);
        const status =
          s.status === 'completed'
            ? 'completed'
            : s.status === 'in_progress' || s.status === 'queued'
              ? s.status
              : 'failed';
        db.run(
          'UPDATE media SET status = ?, url = ?, error = ?, updated_at = ? WHERE id = ?',
          status,
          s.url ?? null,
          s.error ?? null,
          now(),
          m.id
        );
      } catch (err) {
        // Dopo 30 minuti senza risultato si arrende, altrimenti riprova al prossimo giro.
        if (Date.now() - new Date(m.created_at).getTime() > 30 * 60_000) {
          db.run(
            "UPDATE media SET status = 'failed', error = ?, updated_at = ? WHERE id = ?",
            (err as Error).message,
            now(),
            m.id
          );
        }
      }
    })
  );
}

/** I file generati localmente (audio) hanno nome casuale: l'URL stesso fa da chiave. */
export async function saveLocalFile(
  bytes: Buffer,
  ext: string
): Promise<{ name: string; url: string }> {
  await mkdir(config.mediaDir, { recursive: true });
  const name = `${randomUUID()}.${ext}`;
  await writeFile(join(config.mediaDir, name), bytes);
  return { name, url: `${config.appUrl}/media/${name}` };
}

export async function deleteLocalFile(url: string | null) {
  const prefix = `${config.appUrl}/media/`;
  if (!url?.startsWith(prefix)) return;
  const name = url.slice(prefix.length);
  if (!/^[\w-]+\.\w+$/.test(name)) return;
  await unlink(join(config.mediaDir, name)).catch(() => {});
}
