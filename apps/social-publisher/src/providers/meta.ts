import { netFetch, ProviderError, type Credentials, type Provider } from './types.ts';

// Facebook e Instagram NON accettano utente e password via API: la Graph API
// vuole un access token ottenuto con il login OAuth di Meta ("Continua con Facebook").
// Per il prototipo si incolla a mano un Page Access Token a lunga durata
// (Graph API Explorer → permessi pages_manage_posts, instagram_content_publish).
// Nella versione finale il cliente cliccherà "Collega Facebook" e il token arriva da solo.

const GRAPH = 'https://graph.facebook.com';

function version(): string {
  return process.env.META_GRAPH_VERSION || 'v23.0';
}

async function graph<T>(
  path: string,
  token: string,
  params: Record<string, string> = {},
  method: 'GET' | 'POST' = 'GET'
): Promise<T> {
  const url = new URL(`${GRAPH}/${version()}/${path}`);
  const body = new URLSearchParams({ ...params, access_token: token });
  let res: Response;
  if (method === 'GET') {
    url.search = body.toString();
    res = await netFetch(url);
  } else {
    res = await netFetch(url, { method, body });
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & {
    error?: { message?: string; code?: number };
  };
  if (!res.ok || data.error) {
    const msg = data.error?.message ?? `HTTP ${res.status}`;
    if (data.error?.code === 190) {
      throw new ProviderError(`Token Meta scaduto o revocato: ricollega l'account (${msg})`, 401);
    }
    throw new ProviderError(`Meta ${path}: ${msg}`, res.status);
  }
  return data as T;
}

function need(creds: Credentials, what: string) {
  if (!creds.secret) throw new ProviderError('Access token mancante');
  if (!creds.targetId) throw new ProviderError(`${what} mancante`);
  return { token: creds.secret, id: creds.targetId };
}

export const facebook: Provider = {
  platform: 'facebook',
  label: 'Facebook (Pagina)',
  auth: 'token',
  maxChars: 63_206,
  requiresImage: false,
  supportsVideo: true,
  notes:
    "Meta non permette il login con password via API. Serve un Page Access Token (OAuth) e l'ID della pagina.",

  async verify(creds) {
    const { token, id } = need(creds, 'ID pagina');
    const page = await graph<{ name: string }>(id, token, { fields: 'name' });
    return { ok: true, displayName: page.name };
  },

  async publish(creds, post) {
    const { token, id } = need(creds, 'ID pagina');
    if (post.videoUrl) {
      const out = await graph<{ id: string }>(
        `${id}/videos`,
        token,
        { file_url: post.videoUrl, description: post.text },
        'POST'
      );
      return { ok: true, id: out.id, url: `https://www.facebook.com/${out.id}` };
    }
    if (post.imageUrl) {
      const out = await graph<{ id: string; post_id?: string }>(
        `${id}/photos`,
        token,
        { url: post.imageUrl, caption: post.text },
        'POST'
      );
      const pid = out.post_id ?? out.id;
      return { ok: true, id: pid, url: `https://www.facebook.com/${pid}` };
    }
    const out = await graph<{ id: string }>(`${id}/feed`, token, { message: post.text }, 'POST');
    return { ok: true, id: out.id, url: `https://www.facebook.com/${out.id}` };
  },
};

async function waitContainer(containerId: string, token: string) {
  // I video/immagini grandi vengono elaborati in modo asincrono prima del publish.
  for (let i = 0; i < 40; i++) {
    const s = await graph<{ status_code?: string }>(containerId, token, { fields: 'status_code' });
    if (!s.status_code || s.status_code === 'FINISHED') return;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') {
      throw new ProviderError(`Instagram: elaborazione media fallita (${s.status_code})`);
    }
    await new Promise(r => setTimeout(r, 3000));
  }
  throw new ProviderError('Instagram: elaborazione media troppo lenta, riprova');
}

export const instagram: Provider = {
  platform: 'instagram',
  label: 'Instagram (Business/Creator)',
  auth: 'token',
  maxChars: 2_200,
  requiresImage: true,
  supportsVideo: true,
  notes:
    "Solo account Business/Creator collegati a una Pagina Facebook. Serve il token Meta e l'ID utente Instagram; ogni post richiede un'immagine con URL pubblico.",

  async verify(creds) {
    const { token, id } = need(creds, 'ID account Instagram');
    const u = await graph<{ username: string }>(id, token, { fields: 'username' });
    return { ok: true, displayName: `@${u.username}` };
  },

  async publish(creds, post) {
    const { token, id } = need(creds, 'ID account Instagram');
    if (!post.imageUrl) throw new ProviderError("Instagram richiede un'immagine (URL pubblico)");
    const container = await graph<{ id: string }>(
      `${id}/media`,
      token,
      { image_url: post.imageUrl, caption: post.text },
      'POST'
    );
    await waitContainer(container.id, token);
    const out = await graph<{ id: string }>(
      `${id}/media_publish`,
      token,
      { creation_id: container.id },
      'POST'
    );
    const info = await graph<{ permalink?: string }>(out.id, token, { fields: 'permalink' }).catch(
      () => ({ permalink: undefined })
    );
    return { ok: true, id: out.id, url: info.permalink };
  },
};
