import { config } from '../config.ts';
import { HttpError } from '../http.ts';

// "Continua con LinkedIn": profilo personale (w_member_social). Le pagine aziendali
// richiedono la Community Management API approvata da LinkedIn: aggiungere gli scope
// in LINKEDIN_SCOPES quando arriva l'approvazione. I token durano 60 giorni.

const redirectUri = () => `${config.appUrl}/oauth/linkedin/callback`;

export function linkedinAuthorizeUrl(state: string): string {
  const u = new URL('https://www.linkedin.com/oauth/v2/authorization');
  u.search = new URLSearchParams({
    response_type: 'code',
    client_id: config.linkedin.clientId,
    redirect_uri: redirectUri(),
    state,
    scope: config.linkedin.scopes,
  }).toString();
  return u.toString();
}

export async function linkedinExchange(code: string) {
  const res = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri(),
      client_id: config.linkedin.clientId,
      client_secret: config.linkedin.clientSecret,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const tok = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
  };
  if (!res.ok || !tok.access_token) {
    throw new HttpError(502, `LinkedIn: ${tok.error_description ?? res.status}`);
  }
  const info = await fetch('https://api.linkedin.com/v2/userinfo', {
    headers: { Authorization: `Bearer ${tok.access_token}` },
  });
  const me = (await info.json().catch(() => ({}))) as {
    sub?: string;
    name?: string;
    picture?: string;
  };
  if (!me.sub) throw new HttpError(502, 'LinkedIn: profilo non leggibile');
  return {
    token: tok.access_token,
    expiresAt: new Date(Date.now() + (tok.expires_in ?? 5_184_000) * 1000).toISOString(),
    urn: `urn:li:person:${me.sub}`,
    name: me.name ?? 'LinkedIn',
    avatarUrl: me.picture,
  };
}
