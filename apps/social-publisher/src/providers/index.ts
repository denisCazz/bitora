import { bluesky } from './bluesky.ts';
import { linkedin } from './linkedin.ts';
import { facebook, instagram } from './meta.ts';
import type { Platform, Provider } from './types.ts';

export const providers: Record<Platform, Provider> = { bluesky, facebook, instagram, linkedin };

export function getProvider(platform: string): Provider {
  const p = providers[platform as Platform];
  if (!p) throw new Error(`Piattaforma non supportata: ${platform}`);
  return p;
}

export * from './types.ts';
