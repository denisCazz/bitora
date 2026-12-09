import { config } from '../config.ts';
import { HttpError } from '../http.ts';

// "Continua con Facebook": un solo consenso porta dentro tutte le Pagine del cliente
// e gli account Instagram Business collegati. I Page token ottenuti da un user token
// a lunga durata non scadono (finché il cliente non cambia password o revoca l'app).

export const META_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'business_management',
  'instagram_basic',
  'instagram_content_publish',
];

const redirectUri = () => `${config.appUrl}/oauth/meta/callback`;
const graph = (path: string) => `https://graph.facebook.com/${config.meta.version}/${path}`;

export function metaAuthorizeUrl(state: string): string {
  const u = new URL(`https://www.facebook.com/${config.meta.version}/dialog/oauth`);
  u.search = new URLSearchParams({
    client_id: config.meta.appId,
    redirect_uri: redirectUri(),
    state,
    response_type: 'code',
    scope: META_SCOPES.join(','),
  }).toString();
  return u.toString();
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok || data.error) throw new HttpError(502, `Meta: ${data.error?.message ?? res.status}`);
  return data;
}

export interface MetaTarget {
  platform: 'facebook' | 'instagram';
  label: string;
  username: string;
  targetId: string;
  token: string;
  avatarUrl?: string;
}

export async function metaExchange(code: string): Promise<MetaTarget[]> {
  const base = { client_id: config.meta.appId, client_secret: config.meta.appSecret };
  const short = await getJson<{ access_token: string }>(
    `${graph('oauth/access_token')}?${new URLSearchParams({ ...base, redirect_uri: redirectUri(), code })}`
  );
  const long = await getJson<{ access_token: string }>(
    `${graph('oauth/access_token')}?${new URLSearchParams({
      ...base,
      grant_type: 'fb_exchange_token',
      fb_exchange_token: short.access_token,
    })}`
  );
  const pages = await getJson<{
    data: Array<{
      id: string;
      name: string;
      access_token: string;
      picture?: { data?: { url?: string } };
      instagram_business_account?: { id: string; username?: string; profile_picture_url?: string };
    }>;
  }>(
    `${graph('me/accounts')}?${new URLSearchParams({
      fields:
        'id,name,access_token,picture{url},instagram_business_account{id,username,profile_picture_url}',
      limit: '100',
      access_token: long.access_token,
    })}`
  );
  const out: MetaTarget[] = [];
  for (const p of pages.data) {
    out.push({
      platform: 'facebook',
      label: p.name,
      username: p.name,
      targetId: p.id,
      token: p.access_token,
      avatarUrl: p.picture?.data?.url,
    });
    const ig = p.instagram_business_account;
    if (ig) {
      out.push({
        platform: 'instagram',
        label: ig.username ? `@${ig.username}` : `${p.name} (Instagram)`,
        username: ig.username ?? '',
        targetId: ig.id,
        token: p.access_token,
        avatarUrl: ig.profile_picture_url,
      });
    }
  }
  return out;
}
