import { bluesky } from './bluesky.ts';
import { linkedin } from './linkedin.ts';
import { facebook, instagram } from './meta.ts';
import { ProviderError, type Platform, type Provider } from './types.ts';

/** Piattaforme senza integrazione diretta: si pubblicano solo tramite Upload-Post. */
function viaUploadPost(
  platform: Platform,
  label: string,
  maxChars: number,
  media: { requiresImage?: boolean; requiresVideo?: boolean; supportsVideo?: boolean } = {}
): Provider {
  const fail = async (): Promise<never> => {
    throw new ProviderError(`${label} si collega con il pulsante "Collega i tuoi social"`);
  };
  return {
    platform,
    label,
    auth: 'unsupported',
    maxChars,
    requiresImage: !!media.requiresImage,
    requiresVideo: !!media.requiresVideo,
    supportsVideo: media.supportsVideo ?? true,
    notes: '',
    verify: fail,
    publish: fail,
  };
}

export const providers: Record<Platform, Provider> = {
  bluesky,
  facebook,
  instagram,
  linkedin,
  tiktok: viaUploadPost('tiktok', 'TikTok', 2200, { requiresImage: true }),
  x: viaUploadPost('x', 'X', 280),
  threads: viaUploadPost('threads', 'Threads', 500),
  youtube: viaUploadPost('youtube', 'YouTube', 5000, { requiresImage: true, requiresVideo: true }),
  pinterest: viaUploadPost('pinterest', 'Pinterest', 500, { requiresImage: true }),
  google_business: viaUploadPost('google_business', 'Google Business', 1500),
};

export function getProvider(platform: string): Provider {
  const p = providers[platform as Platform];
  if (!p) throw new Error(`Piattaforma non supportata: ${platform}`);
  return p;
}

export * from './types.ts';
