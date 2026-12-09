import { config } from '../config.ts';
import {
  netFetch,
  ProviderError,
  type Platform,
  type PostInput,
  type PublishResult,
} from './types.ts';

// Upload-Post (api.upload-post.com) fa da strato di pubblicazione: ogni utente Bitora ha un
// "profilo" Upload-Post, il cliente collega i suoi social dalla pagina white-label che ci
// restituisce generate-jwt, e noi pubblichiamo per conto di quel profilo con la nostra API key.
// Così nessun token dei social passa da noi e non servono app Meta/LinkedIn/TikTok approvate.

/** Piattaforme che pubblichiamo tramite Upload-Post (chiavi come le usa la loro API). */
export const UP_PLATFORMS: Platform[] = [
  'instagram',
  'facebook',
  'linkedin',
  'tiktok',
  'x',
  'threads',
  'youtube',
  'pinterest',
  'bluesky',
  'google_business',
];

export const uploadPostEnabled = () => !!config.uploadpost.key;

/** Nome del profilo Upload-Post di un utente: deterministico, nessuna colonna in più. */
export const profileName = (userId: string) =>
  `${config.uploadpost.prefix}${userId.replace(/-/g, '')}`;

export class UploadPostError extends ProviderError {
  readonly code?: string;

  constructor(message: string, status?: number, code?: string) {
    super(message, status);
    this.code = code;
    this.name = 'UploadPostError';
  }
}

async function up<T>(
  method: string,
  path: string,
  body?: FormData | Record<string, unknown>,
  timeoutMs = 60_000
): Promise<T> {
  if (!config.uploadpost.key) throw new UploadPostError('Upload-Post non è configurato', 503);
  const headers: Record<string, string> = { Authorization: `Apikey ${config.uploadpost.key}` };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await netFetch(`${config.uploadpost.baseUrl}${path}`, {
    method,
    headers,
    body: payload,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text.slice(0, 200) };
  }
  if (!res.ok) {
    const msg = String(data.message || data.error || `Errore Upload-Post (${res.status})`);
    // 401 qui significa che è sbagliata la NOSTRA chiave, non l'account del cliente.
    if (res.status === 401)
      throw new UploadPostError(
        'Servizio di pubblicazione non autorizzato: controlla la chiave Upload-Post',
        503
      );
    throw new UploadPostError(msg, res.status, data.error_code as string | undefined);
  }
  return data as T;
}

// ---------- profili e collegamento ----------

export interface UpSocialAccount {
  username?: string;
  handle?: string;
  display_name?: string;
  social_images?: string;
  reauth_required?: boolean;
}

export interface UpProfile {
  username: string;
  social_accounts?: Record<string, UpSocialAccount | string | null>;
}

export interface UpPage {
  id: string;
  name: string;
  picture?: string | null;
}

/** Crea il profilo se non c'è (409 = esiste già, va bene così). */
export async function ensureProfile(userId: string, displayName: string): Promise<string> {
  const username = profileName(userId);
  try {
    await up('POST', '/uploadposts/users', {
      username,
      display_name: displayName.slice(0, 100) || undefined,
    });
  } catch (err) {
    if ((err as UploadPostError).status !== 409) throw err;
  }
  return username;
}

export async function getProfile(userId: string): Promise<UpProfile | null> {
  try {
    const out = await up<{ profile: UpProfile }>(
      'GET',
      `/uploadposts/users/${encodeURIComponent(profileName(userId))}`
    );
    return out.profile;
  } catch (err) {
    if ((err as UploadPostError).status === 404) return null;
    throw err;
  }
}

export async function deleteProfile(userId: string): Promise<void> {
  try {
    await up('DELETE', '/uploadposts/users', { username: profileName(userId) });
  } catch (err) {
    if ((err as UploadPostError).status !== 404) throw err;
  }
}

/** Link (valido 48 ore) alla pagina dove il cliente collega i social, con il nostro marchio. */
export async function connectUrl(userId: string, displayName: string): Promise<string> {
  const username = await ensureProfile(userId, displayName);
  const out = await up<{ access_url?: string; url?: string }>(
    'POST',
    '/uploadposts/users/generate-jwt',
    {
      username,
      redirect_url: `${config.appUrl}/#account?up=1`,
      redirect_button_text: 'Torna a Bitora Social',
      connect_title: 'Collega i tuoi social a Bitora Social',
      connect_description:
        'Scegli i social su cui vuoi pubblicare. Accedi direttamente al sito di ciascun social: la password non passa da noi.',
      platforms: UP_PLATFORMS,
      show_calendar: false,
      ...(config.uploadpost.logoUrl ? { logo_image: config.uploadpost.logoUrl } : {}),
    }
  );
  const url = out.access_url || out.url;
  if (!url) throw new UploadPostError('Upload-Post non ha restituito il link di collegamento', 502);
  return url;
}

export async function disconnectPlatform(userId: string, platform: Platform): Promise<void> {
  try {
    await up('DELETE', '/uploadposts/users/social', {
      profile_username: profileName(userId),
      social_platform: platform,
    });
  } catch (err) {
    if ((err as UploadPostError).status !== 404) throw err;
  }
}

export async function facebookPages(userId: string): Promise<UpPage[]> {
  const out = await up<{ pages?: UpPage[] }>(
    'GET',
    `/uploadposts/facebook/pages?profile=${encodeURIComponent(profileName(userId))}`
  ).catch(err => {
    if ((err as UploadPostError).status === 404) return { pages: [] };
    throw err;
  });
  return out.pages ?? [];
}

export async function linkedinPages(userId: string): Promise<UpPage[]> {
  const out = await up<{ pages?: UpPage[] }>(
    'GET',
    `/uploadposts/linkedin/pages?profile=${encodeURIComponent(profileName(userId))}`
  ).catch(err => {
    if ((err as UploadPostError).status === 404) return { pages: [] };
    throw err;
  });
  return out.pages ?? [];
}

/** Un social collegato è un oggetto con almeno un identificativo (stringhe vuote/null = no). */
export function connectedAccounts(profile: UpProfile | null): [Platform, UpSocialAccount][] {
  const out: [Platform, UpSocialAccount][] = [];
  for (const [key, v] of Object.entries(profile?.social_accounts ?? {})) {
    if (!UP_PLATFORMS.includes(key as Platform)) continue;
    if (!v || typeof v !== 'object') continue;
    if (!v.username && !v.handle && !v.display_name) continue;
    out.push([key as Platform, v]);
  }
  return out;
}

// ---------- pubblicazione ----------

const firstLine = (s: string, max: number) =>
  [...(s.split('\n').find(l => l.trim()) ?? s).trim()].slice(0, max).join('') || 'Post';

async function download(url: string): Promise<Blob> {
  const res = await netFetch(url);
  if (!res.ok) throw new ProviderError(`Immagine non raggiungibile (${res.status})`);
  const type = res.headers.get('content-type') || 'image/jpeg';
  if (!type.startsWith('image/')) throw new ProviderError('Il file allegato non è un’immagine');
  const buf = await res.arrayBuffer();
  if (buf.byteLength > 20_000_000) throw new ProviderError('Immagine troppo grande (max 20 MB)');
  return new Blob([buf], { type });
}

interface SyncResponse {
  success?: boolean;
  message?: string;
  request_id?: string;
  job_id?: string;
  results?: Record<
    string,
    { success?: boolean; url?: string; post_id?: string; error?: string; message?: string }
  >;
}

interface StatusResponse {
  status?: string;
  results?: { platform: string; success?: boolean; post_url?: string | null; message?: string }[];
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Se Upload-Post passa in asincrono (video lunghi) aspettiamo un po' l'esito. */
async function waitStatus(requestId: string, platform: string): Promise<PublishResult> {
  for (let i = 0; i < config.uploadpost.pollTries; i++) {
    await sleep(config.uploadpost.pollMs);
    const st = await up<StatusResponse>(
      'GET',
      `/uploadposts/status?request_id=${encodeURIComponent(requestId)}`
    );
    const r = st.results?.find(x => x.platform === platform) ?? st.results?.[0];
    if (r && r.success === false) throw new ProviderError(r.message || 'Pubblicazione rifiutata');
    if (r?.success) return { ok: true, id: requestId, url: r.post_url ?? undefined };
  }
  // Ancora in lavorazione: lo diamo per inviato, l'esito finale lo vede Upload-Post.
  return { ok: true, id: requestId };
}

export async function publishViaUploadPost(
  userId: string,
  platform: Platform,
  targetId: string | null,
  post: PostInput
): Promise<PublishResult> {
  const fd = new FormData();
  fd.append('user', profileName(userId));
  fd.append('platform[]', platform);
  let path: string;
  if (post.videoUrl) {
    path = '/upload';
    fd.append('video', post.videoUrl);
  } else if (post.imageUrl) {
    path = '/upload_photos';
    fd.append('photos[]', await download(post.imageUrl), 'immagine');
  } else {
    path = '/upload_text';
  }

  // YouTube e Pinterest vogliono un titolo corto e il testo come descrizione.
  if (platform === 'youtube' || platform === 'pinterest') {
    fd.append('title', firstLine(post.text, 100));
    fd.append('description', post.text);
  } else {
    fd.append('title', post.text);
  }
  if (platform === 'linkedin') {
    if (path !== '/upload_text') fd.append('linkedin_description', post.text);
    fd.append('target_linkedin_page_id', targetId || 'personal');
  }
  if (platform === 'facebook') {
    if (targetId) fd.append('facebook_page_id', targetId);
    if (path === '/upload') fd.append('facebook_description', post.text);
  }
  if (platform === 'instagram' && path === '/upload') fd.append('media_type', 'REELS');

  const out = await up<SyncResponse>('POST', path, fd, 180_000);
  const r = out.results?.[platform] ?? Object.values(out.results ?? {})[0];
  if (r) {
    if (r.success === false)
      throw new ProviderError(r.error || r.message || 'Pubblicazione rifiutata');
    return { ok: true, id: r.post_id || out.request_id || '', url: r.url };
  }
  if (out.request_id) return waitStatus(out.request_id, platform);
  if (out.success === false) throw new ProviderError(out.message || 'Pubblicazione rifiutata');
  return { ok: true, id: out.job_id || '' };
}
