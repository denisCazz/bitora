export const prerender = false;

import type { APIRoute } from 'astro';
import { stat } from 'node:fs/promises';
import { fileVideo, haAccesso } from '../../lib/natale/natale';

const BASE = {
  'Content-Type': 'video/mp4',
  'Accept-Ranges': 'bytes',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
};

export const GET: APIRoute = async ({ cookies, request }) => {
  if (!haAccesso(cookies)) {
    return new Response('Accesso negato', {
      status: 403,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const file = fileVideo();
  const info = await stat(file).catch(() => null);
  if (!info) return new Response('Video non trovato', { status: 404 });

  let inizio = 0;
  let fine = info.size - 1;
  let status = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      inizio = Number(range[1]);
      if (range[2]) fine = Math.min(Number(range[2]), fine);
    } else {
      inizio = Math.max(0, info.size - Number(range[2]));
    }
    if (inizio > fine) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${info.size}` },
      });
    }
    status = 206;
  }

  const headers: Record<string, string> = { ...BASE, 'Content-Length': String(fine - inizio + 1) };
  if (status === 206) headers['Content-Range'] = `bytes ${inizio}-${fine}/${info.size}`;
  // Il corpo lo invia server.mjs (inviaFile): Astro ignora il backpressure e
  // terrebbe in memoria l'intero video per ogni client lento.
  headers['X-Invia-File'] = JSON.stringify({ file, start: inizio, end: fine });
  return new Response(null, { status, headers });
};
