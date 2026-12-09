export type Platform =
  | 'bluesky'
  | 'facebook'
  | 'instagram'
  | 'linkedin'
  // Queste si collegano solo tramite Upload-Post.
  | 'tiktok'
  | 'x'
  | 'threads'
  | 'youtube'
  | 'pinterest'
  | 'google_business';

/** Credenziali in chiaro, solo in memoria: su disco sono sempre cifrate. */
export interface Credentials {
  /** Username, handle o email con cui il cliente fa login. */
  username: string;
  /** Password (o app password) del cliente, oppure un access token. */
  secret: string;
  /** Id della pagina / profilo business quando la piattaforma lo richiede. */
  targetId?: string;
  /** Server alternativo (es. PDS Bluesky diverso da bsky.social). */
  serviceUrl?: string;
}

export interface PostInput {
  text: string;
  /** URL pubblico di un'immagine da allegare (obbligatorio per Instagram). */
  imageUrl?: string;
  imageAlt?: string;
  /** URL pubblico di un video (Reel Instagram, video Facebook). */
  videoUrl?: string;
}

export interface LoginResult {
  ok: true;
  displayName: string;
}

export interface PublishResult {
  ok: true;
  id: string;
  url?: string;
}

export interface Provider {
  platform: Platform;
  label: string;
  /** 'password' = login con utente e password; 'token' = serve un access token OAuth. */
  auth: 'password' | 'token' | 'unsupported';
  maxChars: number;
  requiresImage: boolean;
  supportsVideo: boolean;
  /** YouTube: solo video. */
  requiresVideo?: boolean;
  /** Spiegazione mostrata in UI: cosa inserire e perché. */
  notes: string;
  verify(creds: Credentials): Promise<LoginResult>;
  publish(creds: Credentials, post: PostInput): Promise<PublishResult>;
}

export class ProviderError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
    this.name = 'ProviderError';
  }
}

/** fetch con errore di rete leggibile ("fetch failed" non dice nulla al cliente). */
export async function netFetch(url: string | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { signal: AbortSignal.timeout(30_000), ...init });
  } catch (err) {
    const cause = (err as { cause?: { code?: string; message?: string } }).cause;
    const host = new URL(String(url)).host;
    throw new ProviderError(
      `Impossibile raggiungere ${host} (${cause?.code ?? cause?.message ?? (err as Error).message})`
    );
  }
}
