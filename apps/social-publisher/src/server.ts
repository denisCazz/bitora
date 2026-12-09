import { timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { generatePosts } from './ai.ts';
import { getProvider, providers, type Platform } from './providers/index.ts';
import { publishAll, type PublishItem } from './publish.ts';
import { Store } from './store.ts';

const PORT = Number(process.env.PORT || 4400);
const HOST = process.env.HOST || '127.0.0.1';
const APP_TOKEN = process.env.APP_TOKEN || '';
const SECRET_KEY = process.env.SECRET_KEY || '';
const DATA_PATH =
  process.env.DATA_PATH || fileURLToPath(new URL('../data/store.json', import.meta.url));
const INDEX = fileURLToPath(new URL('../public/index.html', import.meta.url));

if (APP_TOKEN.length < 12 || SECRET_KEY.length < 16) {
  console.error('Imposta APP_TOKEN (min 12 caratteri) e SECRET_KEY (min 16). Vedi .env.example');
  process.exit(1);
}

const store = await new Store(DATA_PATH, SECRET_KEY).load();

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

function authorized(req: IncomingMessage): boolean {
  const given = Buffer.from((req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''));
  const expected = Buffer.from(APP_TOKEN);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function json<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 1_000_000) throw new HttpError(413, 'Richiesta troppo grande');
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as T;
  } catch {
    throw new HttpError(400, 'JSON non valido');
  }
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

async function route(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://local');
  const method = req.method ?? 'GET';

  if (method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy':
        "default-src 'self'; img-src * data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'",
      'X-Frame-Options': 'DENY',
    });
    res.end(await readFile(INDEX));
    return;
  }
  if (url.pathname === '/health') return send(res, 200, { ok: true });
  if (!url.pathname.startsWith('/api/')) throw new HttpError(404, 'Non trovato');
  if (!authorized(req)) throw new HttpError(401, 'Token non valido');

  if (method === 'GET' && url.pathname === '/api/platforms') {
    return send(
      res,
      200,
      Object.values(providers).map(({ platform, label, auth, maxChars, requiresImage, notes }) => ({
        platform,
        label,
        auth,
        maxChars,
        requiresImage,
        notes,
      }))
    );
  }

  if (method === 'GET' && url.pathname === '/api/accounts') {
    return send(res, 200, store.listAccounts());
  }

  if (method === 'POST' && url.pathname === '/api/accounts') {
    const body = await json<Record<string, unknown>>(req);
    const provider = getProvider(str(body.platform));
    const input = {
      platform: provider.platform,
      client: str(body.client),
      username: str(body.username),
      secret: str(body.secret),
      targetId: str(body.targetId),
      serviceUrl: str(body.serviceUrl),
    };
    if (!input.secret)
      throw new HttpError(
        400,
        provider.auth === 'password' ? 'Password obbligatoria' : 'Token obbligatorio'
      );
    // Prima si prova il login: un account che non entra non viene salvato.
    let displayName = '';
    try {
      displayName = (await provider.verify(input)).displayName;
    } catch (err) {
      throw new HttpError(422, `Login fallito: ${(err as Error).message}`);
    }
    const account = await store.addAccount(input);
    await store.setCheck(account.id, true, `Login OK come ${displayName}`);
    return send(res, 201, { ...account, displayName });
  }

  const accountMatch = url.pathname.match(/^\/api\/accounts\/([\w-]+)(\/verify)?$/);
  if (accountMatch) {
    const [, id, verify] = accountMatch;
    if (method === 'DELETE' && !verify) {
      if (!(await store.removeAccount(id))) throw new HttpError(404, 'Account non trovato');
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && verify) {
      const account = store.getAccount(id);
      if (!account) throw new HttpError(404, 'Account non trovato');
      try {
        const out = await getProvider(account.platform).verify(store.credentials(account));
        await store.setCheck(id, true, `Login OK come ${out.displayName}`);
        return send(res, 200, { ok: true, displayName: out.displayName });
      } catch (err) {
        await store.setCheck(id, false, (err as Error).message);
        return send(res, 200, { ok: false, error: (err as Error).message });
      }
    }
  }

  if (method === 'POST' && url.pathname === '/api/generate') {
    const body = await json<Record<string, unknown>>(req);
    const brief = str(body.brief).trim();
    if (!brief) throw new HttpError(400, 'Scrivi un brief');
    const ids = Array.isArray(body.accountIds) ? body.accountIds.map(str) : [];
    const accounts = ids.map(id => store.getAccount(id)).filter(a => !!a);
    if (!accounts.length) throw new HttpError(400, 'Seleziona almeno un account');
    const out = await generatePosts({
      brief,
      platforms: accounts.map(a => a.platform as Platform),
      business: str(body.business),
      tone: str(body.tone),
    });
    return send(res, 200, {
      usedAi: out.usedAi,
      items: accounts.map(a => ({
        accountId: a.id,
        platform: a.platform,
        text: out.posts[a.platform] ?? brief,
      })),
    });
  }

  if (method === 'POST' && url.pathname === '/api/publish') {
    const body = await json<{ brief?: string; items?: PublishItem[]; dryRun?: boolean }>(req);
    const items = (Array.isArray(body.items) ? body.items : []).map(i => ({
      accountId: str(i.accountId),
      text: str(i.text),
      imageUrl: str(i.imageUrl) || undefined,
      imageAlt: str(i.imageAlt) || undefined,
    }));
    if (!items.length) throw new HttpError(400, 'Niente da pubblicare');
    for (const i of items) {
      if (i.imageUrl && !/^https:\/\//.test(i.imageUrl))
        throw new HttpError(400, "L'immagine deve essere un URL https");
    }
    const results = await publishAll(store, str(body.brief), items, body.dryRun === true);
    return send(res, 200, { results });
  }

  if (method === 'GET' && url.pathname === '/api/history') {
    return send(res, 200, store.history());
  }

  throw new HttpError(404, 'Non trovato');
}

createServer((req, res) => {
  route(req, res).catch((err: Error) => {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) send(res, status, { error: err.message });
    else res.end();
  });
}).listen(PORT, HOST, () => {
  console.log(`Social publisher su http://${HOST}:${PORT}`);
});
