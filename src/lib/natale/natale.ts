import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import type { AstroCookies } from 'astro';
import { env, opsSessionSecret } from '../ops/env';

// Pagina privata /natale_desy/: il video sta sul disco del server, mai nel repo (pubblico).
const PASSWORD_SALT = '4e7ee58385082ede90c8a78f713532f5';
const PASSWORD_HASH = '9fc39faa03357db60c59ad298feb55a56264aafb7335bd80a567234ec771992b';

export const NATALE_COOKIE = 'natale_desy';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 90;
const SEGRETO = opsSessionSecret() || randomBytes(32).toString('hex');

export function cartellaNatale(): string {
  const media = env('EDITORIAL_MEDIA_PATH');
  if (media) return path.join(media, 'natale-desy');
  const stato = env('OPS_STATE_PATH');
  return path.join(stato ? path.dirname(stato) : '/tmp', 'natale-desy');
}

export function fileVideo(): string {
  return path.join(cartellaNatale(), 'video.mp4');
}

// Maiuscole e minuscole sono equivalenti.
export function passwordCorretta(valore: string): boolean {
  const pulita = valore.trim().toLowerCase();
  if (!pulita || pulita.length > 100) return false;
  return timingSafeEqual(scryptSync(pulita, PASSWORD_SALT, 32), Buffer.from(PASSWORD_HASH, 'hex'));
}

function valoreCookie(): string {
  return createHash('sha256').update(`natale:${PASSWORD_HASH}:${SEGRETO}`).digest('hex');
}

export function apriAccesso(cookies: AstroCookies): void {
  cookies.set(NATALE_COOKIE, valoreCookie(), {
    path: '/natale_desy',
    httpOnly: true,
    secure: import.meta.env.PROD,
    sameSite: 'lax',
    maxAge: COOKIE_MAX_AGE,
  });
}

export function haAccesso(cookies: AstroCookies): boolean {
  return cookies.get(NATALE_COOKIE)?.value === valoreCookie();
}
