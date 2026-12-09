import {
  netFetch,
  ProviderError,
  type Credentials,
  type PostInput,
  type Provider,
} from './types.ts';

// Bluesky (AT Protocol) è l'unica grande piattaforma che accetta ufficialmente
// username + password via API. Consigliata una "App Password"
// (Impostazioni → Privacy e sicurezza → App password): stessa API, revocabile,
// e non dà accesso alle impostazioni dell'account.

const DEFAULT_SERVICE = 'https://bsky.social';
const MAX_GRAPHEMES = 300;
const MAX_IMAGE_BYTES = 1_000_000;

interface Session {
  accessJwt: string;
  did: string;
  handle: string;
}

function service(creds: Credentials): string {
  return (creds.serviceUrl || DEFAULT_SERVICE).replace(/\/+$/, '');
}

async function xrpc<T>(
  base: string,
  method: string,
  init: { body?: unknown; raw?: Uint8Array; contentType?: string; token?: string }
): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  let body: BodyInit | undefined;
  if (init.raw) {
    body = init.raw;
    headers['Content-Type'] = init.contentType ?? 'application/octet-stream';
  } else if (init.body !== undefined) {
    body = JSON.stringify(init.body);
    headers['Content-Type'] = 'application/json';
  }
  const res = await netFetch(`${base}/xrpc/${method}`, { method: 'POST', headers, body });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* risposta non JSON */
  }
  if (!res.ok) {
    const reason = (data.message as string) || (data.error as string) || text.slice(0, 200);
    if (data.error === 'AuthFactorTokenRequired') {
      throw new ProviderError(
        "L'account ha la verifica via email attiva: usa una App Password invece della password principale",
        res.status
      );
    }
    throw new ProviderError(`Bluesky ${method}: ${reason}`, res.status);
  }
  return data as T;
}

async function login(creds: Credentials): Promise<Session> {
  if (!creds.username || !creds.secret) throw new ProviderError('Handle e password obbligatori');
  return xrpc<Session>(service(creds), 'com.atproto.server.createSession', {
    body: { identifier: creds.username.replace(/^@/, ''), password: creds.secret },
  });
}

export function graphemeLength(text: string): number {
  const seg = new Intl.Segmenter('it', { granularity: 'grapheme' });
  let n = 0;
  for (const _ of seg.segment(text)) n++;
  return n;
}

type Facet = {
  index: { byteStart: number; byteEnd: number };
  features: Array<Record<string, string>>;
};

/** Link e hashtag diventano cliccabili solo se dichiarati come "facets" con offset in byte UTF-8. */
export function detectFacets(text: string): Facet[] {
  const enc = new TextEncoder();
  const byteAt = (i: number) => enc.encode(text.slice(0, i)).length;
  const facets: Facet[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s)]+[^\s).,;:!?]/g)) {
    const start = m.index ?? 0;
    facets.push({
      index: { byteStart: byteAt(start), byteEnd: byteAt(start + m[0].length) },
      features: [{ $type: 'app.bsky.richtext.facet#link', uri: m[0] }],
    });
  }
  for (const m of text.matchAll(/(^|\s)#([\p{L}\p{N}_]{1,64})/gu)) {
    const start = (m.index ?? 0) + m[1].length;
    const end = start + 1 + m[2].length;
    facets.push({
      index: { byteStart: byteAt(start), byteEnd: byteAt(end) },
      features: [{ $type: 'app.bsky.richtext.facet#tag', tag: m[2] }],
    });
  }
  return facets;
}

async function uploadImage(base: string, token: string, url: string) {
  const res = await netFetch(url);
  if (!res.ok) throw new ProviderError(`Immagine non scaricabile (${res.status}): ${url}`);
  const contentType = res.headers.get('content-type')?.split(';')[0] ?? 'image/jpeg';
  if (!contentType.startsWith('image/')) throw new ProviderError("L'URL non è un'immagine");
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new ProviderError('Bluesky accetta immagini fino a 1 MB: comprimila prima');
  }
  const out = await xrpc<{ blob: unknown }>(base, 'com.atproto.repo.uploadBlob', {
    raw: bytes,
    contentType,
    token,
  });
  return out.blob;
}

export const bluesky: Provider = {
  platform: 'bluesky',
  label: 'Bluesky',
  auth: 'password',
  maxChars: MAX_GRAPHEMES,
  requiresImage: false,
  supportsVideo: false,
  notes:
    'Login con handle (es. nome.bsky.social) e password. Meglio una App Password: funziona uguale ed è revocabile.',

  async verify(creds) {
    const s = await login(creds);
    return { ok: true, displayName: `@${s.handle}` };
  },

  async publish(creds, post: PostInput) {
    const text = post.text.trim();
    if (!text) throw new ProviderError('Testo vuoto');
    if (post.videoUrl) throw new ProviderError('Bluesky: i video non sono ancora supportati');
    if (graphemeLength(text) > MAX_GRAPHEMES) {
      throw new ProviderError(`Bluesky: massimo ${MAX_GRAPHEMES} caratteri`);
    }
    const s = await login(creds);
    const base = service(creds);
    const record: Record<string, unknown> = {
      $type: 'app.bsky.feed.post',
      text,
      createdAt: new Date().toISOString(),
      langs: ['it'],
    };
    const facets = detectFacets(text);
    if (facets.length) record.facets = facets;
    if (post.imageUrl) {
      const blob = await uploadImage(base, s.accessJwt, post.imageUrl);
      record.embed = {
        $type: 'app.bsky.embed.images',
        images: [{ alt: post.imageAlt ?? '', image: blob }],
      };
    }
    const out = await xrpc<{ uri: string; cid: string }>(base, 'com.atproto.repo.createRecord', {
      token: s.accessJwt,
      body: { repo: s.did, collection: 'app.bsky.feed.post', record },
    });
    const rkey = out.uri.split('/').pop();
    return { ok: true, id: out.uri, url: `https://bsky.app/profile/${s.handle}/post/${rkey}` };
  },
};
