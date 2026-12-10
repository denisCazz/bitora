import { readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSession } from './auth.ts';
import { config } from './config.ts';
import { Db } from './db.ts';
import { HttpError, send } from './http.ts';
import { adminRoutes } from './routes/admin.ts';
import { appRoutes } from './routes/app.ts';
import { authRoutes } from './routes/auth.ts';
import { connectRoutes } from './routes/connect.ts';
import { waitlistRoutes } from './routes/waitlist.ts';
import type { Ctx, Route } from './routes/context.ts';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
};

const CSP = [
  "default-src 'self'",
  "img-src 'self' https: data: blob:",
  "media-src 'self' https: blob:",
  "style-src 'self'",
  "script-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join('; ');

const routes: Route[] = [
  ...authRoutes,
  ...appRoutes,
  ...connectRoutes,
  ...adminRoutes,
  ...waitlistRoutes,
];

async function serveFile(
  res: ServerResponse,
  dir: string,
  rel: string,
  cache: string
): Promise<boolean> {
  const path = normalize(join(dir, rel));
  if (!path.startsWith(dir.endsWith(sep) ? dir : dir + sep)) return false;
  try {
    const s = await stat(path);
    if (!s.isFile()) return false;
    res.writeHead(200, {
      'Content-Type': MIME[extname(path)] ?? 'application/octet-stream',
      'Content-Length': s.size,
      'Cache-Control': cache,
      ...SECURITY_HEADERS,
      ...(extname(path) === '.html' ? { 'Content-Security-Policy': CSP } : {}),
    });
    res.end(await readFile(path));
    return true;
  } catch {
    return false;
  }
}

/**
 * Protezione CSRF: il cookie è SameSite=Lax e in più ogni scrittura sulle API deve arrivare
 * come JSON dalla nostra origine. Un form di un altro sito non può fare né l'una né l'altra cosa.
 */
function checkCsrf(req: IncomingMessage, path: string) {
  if (!path.startsWith('/api/') || req.method === 'GET' || req.method === 'HEAD') return;
  const ct = String(req.headers['content-type'] ?? '');
  if (!ct.startsWith('application/json')) throw new HttpError(415, 'Usa application/json');
  const origin = req.headers.origin;
  if (
    origin &&
    origin !== config.appUrl &&
    origin !== `http://${req.headers.host}` &&
    origin !== `https://${req.headers.host}`
  ) {
    throw new HttpError(403, 'Origine non consentita');
  }
}

export function createApp(db: Db) {
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://local');
    const method = req.method ?? 'GET';
    try {
      if (url.pathname === '/health') return send(res, 200, { ok: true });

      if (method === 'GET' && url.pathname.startsWith('/media/')) {
        const name = url.pathname.slice(7);
        if (
          /^[\w-]+\.\w+$/.test(name) &&
          (await serveFile(res, config.mediaDir, name, 'public, max-age=31536000, immutable'))
        )
          return;
        throw new HttpError(404, 'File non trovato');
      }

      const route = routes.find(r => r.method === method && r.pattern.test(url.pathname));
      if (route) {
        checkCsrf(req, url.pathname);
        const ctx: Ctx = { db, req, res, url, method, session: readSession(db, req) };
        const params = url.pathname.match(route.pattern)!.slice(1);
        await route.handler(ctx, params);
        return;
      }

      if (method === 'GET' && !url.pathname.startsWith('/api/')) {
        // "/" è l'app per chi ha già una sessione; in pre-lancio i visitatori vedono la landing.
        // L'app resta sempre su /app (login admin, inviti).
        let rel = url.pathname.slice(1);
        if (url.pathname === '/')
          rel = config.prelaunch && !readSession(db, req) ? 'landing.html' : 'index.html';
        else if (url.pathname === '/app' || url.pathname === '/app/') rel = 'index.html';
        else if (url.pathname === '/lancio') rel = 'landing.html';
        const cache = rel.endsWith('.html')
          ? 'no-cache'
          : rel.startsWith('fonts/')
            ? 'public, max-age=31536000, immutable'
            : 'no-cache';
        if (await serveFile(res, config.publicDir, rel, cache)) return;
      }
      throw new HttpError(404, 'Non trovato');
    } catch (err) {
      let e = err as HttpError;
      // Un servizio esterno irraggiungibile non è un nostro errore interno: lo diciamo chiaramente.
      if (!(e instanceof HttpError) && (e as Error).message === 'fetch failed') {
        console.error(err);
        e = new HttpError(502, 'Un servizio esterno non risponde. Riprova tra poco.');
      }
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(err);
      if (!res.headersSent) {
        send(res, status, {
          error: status === 500 ? 'Errore interno, riprova' : e.message,
          code: e.code,
        });
      } else res.end();
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (config.secretKey.length < 32) {
    console.error('Imposta SECRET_KEY (almeno 32 caratteri). Vedi .env.example');
    process.exit(1);
  }
  const db = new Db(config.dbPath);
  const server = createApp(db);
  const listen = (host: string) => server.listen(config.port, host);
  server.on('listening', () => {
    const a = server.address();
    console.log(
      `Social publisher su ${config.appUrl} (in ascolto su ${typeof a === 'object' && a ? `${a.address}:${a.port}` : a})`
    );
  });
  // "::" ascolta su IPv6 e IPv4 insieme; dove IPv6 manca si ripiega su IPv4.
  server.once('error', (err: NodeJS.ErrnoException) => {
    if (config.host === '::' && (err.code === 'EAFNOSUPPORT' || err.code === 'EADDRNOTAVAIL'))
      listen('0.0.0.0');
    else throw err;
  });
  listen(config.host);
}
