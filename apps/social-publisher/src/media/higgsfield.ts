import { config } from '../config.ts';
import { HttpError } from '../http.ts';

// Higgsfield: contratto ricavato dall'SDK ufficiale (higgsfield-ai/higgsfield-client).
//   POST {base}/{model-id}            body = argomenti del modello  → { request_id, status_url }
//   GET  {base}/requests/{id}/status  → { status: queued|in_progress|completed|failed|nsfw|canceled, ... }
// Auth: "Authorization: Key KEY_ID:KEY_SECRET".

export type HfStatus = 'queued' | 'in_progress' | 'completed' | 'failed' | 'nsfw' | 'canceled';

function headers() {
  if (!config.higgsfield.key) throw new HttpError(503, 'Generazione immagini non configurata');
  return { Authorization: `Key ${config.higgsfield.key}`, 'Content-Type': 'application/json' };
}

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: headers(),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* non JSON */
  }
  if (!res.ok) {
    const detail = (data.detail as string) || (data.message as string) || text.slice(0, 200);
    throw new HttpError(502, `Higgsfield: ${detail || res.status}`);
  }
  return data as T;
}

export interface Submitted {
  requestId: string;
  statusUrl: string;
}

async function submit(model: string, args: Record<string, unknown>): Promise<Submitted> {
  const out = await call<{ request_id: string; status_url?: string }>(
    `${config.higgsfield.baseUrl}/${model.replace(/^\/+/, '')}`,
    { method: 'POST', body: JSON.stringify(args) }
  );
  if (!out.request_id) throw new HttpError(502, 'Higgsfield: risposta senza request_id');
  return {
    requestId: out.request_id,
    statusUrl: out.status_url || `${config.higgsfield.baseUrl}/requests/${out.request_id}/status`,
  };
}

export const ASPECTS = ['1:1', '4:5', '9:16', '16:9'] as const;

export function submitImage(prompt: string, aspect: string) {
  return submit(config.higgsfield.imageModel, {
    prompt,
    aspect_ratio: (ASPECTS as readonly string[]).includes(aspect) ? aspect : '1:1',
    resolution: '2K',
  });
}

export function submitVideo(imageUrl: string, prompt: string) {
  if (!config.higgsfield.videoModel) throw new HttpError(503, 'Generazione video non configurata');
  return submit(config.higgsfield.videoModel, { image_url: imageUrl, prompt });
}

/** Cerca il primo URL del risultato: images[0].url, video.url, videos[0].url o simili. */
export function findOutputUrl(result: unknown): string | undefined {
  const r = result as Record<string, unknown>;
  const pick = (v: unknown): string | undefined => {
    if (!v) return undefined;
    if (Array.isArray(v)) return pick(v[0]);
    if (typeof v === 'object' && typeof (v as { url?: unknown }).url === 'string')
      return (v as { url: string }).url;
    return undefined;
  };
  return (
    pick(r.images) ??
    pick(r.video) ??
    pick(r.videos) ??
    pick(r.output) ??
    pick((r.result as Record<string, unknown>)?.images)
  );
}

export async function checkStatus(
  statusUrl: string
): Promise<{ status: HfStatus; url?: string; error?: string }> {
  const data = await call<Record<string, unknown>>(statusUrl);
  const status = String(data.status ?? '') as HfStatus;
  if (status === 'completed') {
    const url = findOutputUrl(data);
    return url ? { status, url } : { status: 'failed', error: 'Risultato senza file' };
  }
  if (status === 'nsfw') return { status, error: 'Contenuto bloccato dal filtro di sicurezza' };
  if (status === 'failed')
    return { status, error: String(data.error ?? 'Generazione non riuscita') };
  return { status: status || 'queued' };
}
