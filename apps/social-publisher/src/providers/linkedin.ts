import { netFetch, ProviderError, type Provider } from './types.ts';

// LinkedIn non offre login con password via API: serve un token OAuth con
// scope w_member_social (profilo personale) o w_organization_social (pagina aziendale).

const API = 'https://api.linkedin.com';

function headers(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'LinkedIn-Version': process.env.LINKEDIN_VERSION || '202511',
    'X-Restli-Protocol-Version': '2.0.0',
    'Content-Type': 'application/json',
  };
}

async function author(token: string, targetId?: string): Promise<{ urn: string; name: string }> {
  if (targetId?.startsWith('urn:li:')) return { urn: targetId, name: targetId };
  const res = await netFetch(`${API}/v2/userinfo`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    sub?: string;
    name?: string;
    message?: string;
  };
  if (!res.ok || !data.sub) {
    throw new ProviderError(
      `LinkedIn: token non valido (${data.message ?? res.status})`,
      res.status
    );
  }
  return { urn: `urn:li:person:${data.sub}`, name: data.name ?? data.sub };
}

export const linkedin: Provider = {
  platform: 'linkedin',
  label: 'LinkedIn',
  auth: 'token',
  maxChars: 3_000,
  requiresImage: false,
  supportsVideo: false,
  notes:
    "LinkedIn non permette il login con password via API. Serve un token OAuth; per una pagina aziendale indica l'URN (urn:li:organization:123).",

  async verify(creds) {
    if (!creds.secret) throw new ProviderError('Access token mancante');
    const a = await author(creds.secret, creds.targetId);
    return { ok: true, displayName: a.name };
  },

  async publish(creds, post) {
    if (!creds.secret) throw new ProviderError('Access token mancante');
    if (post.imageUrl || post.videoUrl)
      throw new ProviderError('LinkedIn: immagini e video non ancora supportati nel prototipo');
    const a = await author(creds.secret, creds.targetId);
    const res = await netFetch(`${API}/rest/posts`, {
      method: 'POST',
      headers: headers(creds.secret),
      body: JSON.stringify({
        author: a.urn,
        commentary: post.text,
        visibility: 'PUBLIC',
        distribution: {
          feedDistribution: 'MAIN_FEED',
          targetEntities: [],
          thirdPartyDistributionChannels: [],
        },
        lifecycleState: 'PUBLISHED',
        isReshareDisabledByAuthor: false,
      }),
    });
    if (!res.ok) {
      throw new ProviderError(`LinkedIn: ${(await res.text()).slice(0, 300)}`, res.status);
    }
    const id = res.headers.get('x-restli-id') ?? '';
    return { ok: true, id, url: id ? `https://www.linkedin.com/feed/update/${id}/` : undefined };
  },
};
