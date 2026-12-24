export const prerender = false;

// Temporaneo: serve solo a caricare il video sul disco del server, poi va rimosso.
import type { APIRoute } from 'astro';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, stat, statfs } from 'node:fs/promises';
import path from 'node:path';
import { cartellaNatale, fileVideo } from '../../lib/natale/natale';

const TOKEN_SHA256 = 'ad07933238bb505c89b7e145c9111b3cf00bc01bc1672180e13cbcc5233001a9';
const MAX_BLOCCO = 16 * 1024 * 1024;
const MAX_FILE = 600 * 1024 * 1024;

function autorizzato(request: Request): boolean {
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');
  return timingSafeEqual(
    createHash('sha256').update(token).digest(),
    Buffer.from(TOKEN_SHA256, 'hex')
  );
}

const json = (dati: unknown, status = 200) =>
  new Response(JSON.stringify(dati), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

const parziale = () => path.join(cartellaNatale(), 'video.part');

export const GET: APIRoute = async ({ request }) => {
  if (!autorizzato(request)) return json({ ok: false }, 401);
  const cartella = cartellaNatale();
  await mkdir(cartella, { recursive: true });
  const disco = await statfs(cartella);
  const mount = (await readFile('/proc/mounts', 'utf8').catch(() => ''))
    .split('\n')
    .map(riga => riga.split(' ')[1])
    .filter(m => m && m !== '/' && `${cartella}/`.startsWith(`${m}/`));
  const video = await stat(fileVideo()).catch(() => null);
  return json({
    ok: true,
    cartella,
    mount,
    liberi: disco.bavail * disco.bsize,
    totali: disco.blocks * disco.bsize,
    video: video?.size ?? null,
  });
};

export const PUT: APIRoute = async ({ request, url }) => {
  if (!autorizzato(request)) return json({ ok: false }, 401);
  const offset = Number(url.searchParams.get('offset'));
  const dati = Buffer.from(await request.arrayBuffer());
  if (!Number.isSafeInteger(offset) || offset < 0 || dati.length > MAX_BLOCCO)
    return json({ ok: false }, 400);
  if (offset + dati.length > MAX_FILE) return json({ ok: false }, 413);
  await mkdir(cartellaNatale(), { recursive: true });
  const file = await open(parziale(), offset === 0 ? 'w' : 'r+');
  try {
    await file.write(dati, 0, dati.length, offset);
  } finally {
    await file.close();
  }
  return json({ ok: true });
};

export const POST: APIRoute = async ({ request, url }) => {
  if (!autorizzato(request)) return json({ ok: false }, 401);
  const hash = createHash('sha256');
  for await (const pezzo of createReadStream(parziale())) hash.update(pezzo);
  const sha256 = hash.digest('hex');
  if (sha256 !== url.searchParams.get('sha256')) return json({ ok: false, sha256 }, 409);
  await rename(parziale(), fileVideo());
  return json({ ok: true, sha256 });
};
