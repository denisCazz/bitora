import { credentials, getAccount, setCheck } from './accounts.ts';
import { now, type Db } from './db.ts';
import { randomUUID } from 'node:crypto';
import { addUsage } from './plans.ts';
import { getProvider, type Platform, type PostInput } from './providers/index.ts';
import { publishViaUploadPost } from './providers/uploadpost.ts';

export interface PublishItem extends PostInput {
  accountId: string;
}

export interface PublishResult {
  accountId: string;
  platform: Platform | 'unknown';
  label: string;
  text: string;
  ok: boolean;
  url?: string;
  error?: string;
}

export async function publishAll(
  db: Db,
  userId: string,
  brief: string,
  items: PublishItem[],
  opts: { dryRun?: boolean; byAdminId?: string | null } = {}
): Promise<PublishResult[]> {
  // Ogni account va per conto suo: un errore su Instagram non blocca Bluesky.
  const results = await Promise.all(
    items.map(async (item): Promise<PublishResult> => {
      const account = getAccount(db, userId, item.accountId);
      if (!account) {
        return {
          accountId: item.accountId,
          platform: 'unknown',
          label: '',
          text: item.text,
          ok: false,
          error: 'Account non trovato',
        };
      }
      const provider = getProvider(account.platform);
      const base = {
        accountId: account.id,
        platform: account.platform,
        label: account.label,
        text: item.text,
      };
      try {
        if (!item.text?.trim()) throw new Error('Testo vuoto');
        if ([...item.text].length > provider.maxChars) {
          throw new Error(`Testo oltre il limite di ${provider.maxChars} caratteri`);
        }
        const viaUp = account.connected_via === 'uploadpost';
        // Tramite Upload-Post anche Bluesky accetta video.
        const supportsVideo = provider.supportsVideo || viaUp;
        if (item.videoUrl && !supportsVideo) throw new Error(`${provider.label} non accetta video`);
        if (provider.requiresVideo && !item.videoUrl)
          throw new Error(`${provider.label} richiede un video`);
        if (provider.requiresImage && !item.imageUrl && !item.videoUrl) {
          throw new Error(`${provider.label} richiede un'immagine o un video`);
        }
        if (opts.dryRun) return { ...base, ok: true };
        const out = viaUp
          ? await publishViaUploadPost(userId, account.platform, account.target_id, item)
          : await provider.publish(credentials(account), item);
        addUsage(db, userId, 'posts');
        return { ...base, ok: true, url: out.url };
      } catch (err) {
        const msg = (err as Error).message;
        if ((err as { status?: number }).status === 401) setCheck(db, account.id, false, msg);
        return { ...base, ok: false, error: msg };
      }
    })
  );
  if (!opts.dryRun) {
    db.run(
      'INSERT INTO posts (id, user_id, brief, results_json, by_admin_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      randomUUID(),
      userId,
      brief.slice(0, 2000),
      JSON.stringify(results),
      opts.byAdminId ?? null,
      now()
    );
  }
  return results;
}
