import { getProvider, type PostInput, type PublishResult } from './providers/index.ts';
import type { Store } from './store.ts';

export interface PublishItem extends PostInput {
  accountId: string;
}

export async function publishAll(
  store: Store,
  brief: string,
  items: PublishItem[],
  dryRun = false
) {
  // Ogni account va per conto suo: un errore su Instagram non blocca Bluesky.
  const results = await Promise.all(
    items.map(async item => {
      const account = store.getAccount(item.accountId);
      if (!account) {
        return {
          accountId: item.accountId,
          platform: 'bluesky' as const,
          text: item.text,
          ok: false,
          error: 'Account non trovato',
        };
      }
      const provider = getProvider(account.platform);
      const base = { accountId: account.id, platform: account.platform, text: item.text };
      try {
        if (!item.text?.trim()) throw new Error('Testo vuoto');
        if ([...item.text].length > provider.maxChars) {
          throw new Error(`Testo oltre il limite di ${provider.maxChars} caratteri`);
        }
        if (provider.requiresImage && !item.imageUrl) {
          throw new Error(`${provider.label} richiede un'immagine`);
        }
        if (dryRun) return { ...base, ok: true, url: undefined, error: undefined };
        const out: PublishResult = await provider.publish(store.credentials(account), item);
        return { ...base, ok: true, url: out.url };
      } catch (err) {
        return { ...base, ok: false, error: (err as Error).message };
      }
    })
  );
  if (!dryRun) await store.addHistory({ brief, results });
  return results;
}
