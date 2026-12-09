import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { buildPrompt, clamp, generatePosts } from '../src/ai.ts';
import { decrypt, encrypt } from '../src/crypto.ts';
import { bluesky, detectFacets } from '../src/providers/bluesky.ts';
import { instagram } from '../src/providers/meta.ts';
import { publishAll } from '../src/publish.ts';
import { Store } from '../src/store.ts';

const SECRET = 'chiave-di-test-lunga-abbastanza';
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

type Call = { url: string; init?: RequestInit };
function mockFetch(handler: (url: string, init?: RequestInit) => Response): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return calls;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('cifratura: andata e ritorno, e chiave sbagliata fallisce', () => {
  const enc = encrypt('password-segreta', SECRET);
  assert.notEqual(enc, 'password-segreta');
  assert.equal(decrypt(enc, SECRET), 'password-segreta');
  assert.throws(() => decrypt(enc, 'altra-chiave-sbagliata-123'));
});

test('lo store non scrive mai la password in chiaro', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sp-'));
  const path = join(dir, 'store.json');
  const store = await new Store(path, SECRET).load();
  const acc = await store.addAccount({
    platform: 'bluesky',
    client: 'Test',
    username: 'a.bsky.social',
    secret: 'pw-123456',
  });
  const raw = await readFile(path, 'utf8');
  assert.ok(!raw.includes('pw-123456'));
  assert.equal('secretEnc' in store.listAccounts()[0], false);
  assert.equal(store.credentials(store.getAccount(acc.id)!).secret, 'pw-123456');
  const reloaded = await new Store(path, SECRET).load();
  assert.equal(reloaded.listAccounts().length, 1);
});

test('facets Bluesky: offset in byte UTF-8 anche con emoji e accenti', () => {
  const text = 'Città 🍕 promo https://bitora.it/x #pizza';
  const facets = detectFacets(text);
  const bytes = new TextEncoder().encode(text);
  const dec = (f: (typeof facets)[number]) =>
    new TextDecoder().decode(bytes.slice(f.index.byteStart, f.index.byteEnd));
  assert.equal(dec(facets[0]), 'https://bitora.it/x');
  assert.equal(dec(facets[1]), '#pizza');
  assert.equal(facets[1].features[0].tag, 'pizza');
});

test('Bluesky: login con handle e password, poi crea il post', async () => {
  const calls = mockFetch(url => {
    if (url.endsWith('createSession'))
      return json({ accessJwt: 'jwt', did: 'did:plc:abc', handle: 'mario.bsky.social' });
    if (url.endsWith('createRecord'))
      return json({ uri: 'at://did:plc:abc/app.bsky.feed.post/3kxyz', cid: 'c' });
    return json({}, 404);
  });
  const out = await bluesky.publish(
    { username: '@mario.bsky.social', secret: 'app-pass' },
    { text: 'Ciao #carmagnola' }
  );
  assert.equal(out.url, 'https://bsky.app/profile/mario.bsky.social/post/3kxyz');
  const login = JSON.parse(String(calls[0].init?.body));
  assert.deepEqual(login, { identifier: 'mario.bsky.social', password: 'app-pass' });
  const create = JSON.parse(String(calls[1].init?.body));
  assert.equal(create.repo, 'did:plc:abc');
  assert.equal(create.record.text, 'Ciao #carmagnola');
  assert.equal((calls[1].init?.headers as Record<string, string>).Authorization, 'Bearer jwt');
});

test('Bluesky: password sbagliata dà un errore leggibile', async () => {
  mockFetch(() =>
    json({ error: 'AuthenticationRequired', message: 'Invalid identifier or password' }, 401)
  );
  await assert.rejects(
    bluesky.verify({ username: 'x.bsky.social', secret: 'no' }),
    /Invalid identifier or password/
  );
});

test('Instagram senza immagine viene bloccato prima di chiamare Meta', async () => {
  const calls = mockFetch(() => json({}));
  await assert.rejects(
    instagram.publish({ username: '', secret: 't', targetId: '1' }, { text: 'x' }),
    /immagine/
  );
  assert.equal(calls.length, 0);
});

test('publishAll: un account in errore non blocca gli altri; dry run non chiama le API', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sp-'));
  const store = await new Store(join(dir, 's.json'), SECRET).load();
  const b = await store.addAccount({
    platform: 'bluesky',
    client: 'A',
    username: 'a',
    secret: 'p',
  });
  const i = await store.addAccount({
    platform: 'instagram',
    client: 'A',
    username: 'a',
    secret: 't',
    targetId: '1',
  });
  const calls = mockFetch(() => json({}));
  const dry = await publishAll(
    store,
    'brief',
    [
      { accountId: b.id, text: 'ok' },
      { accountId: i.id, text: 'senza foto' },
    ],
    true
  );
  assert.equal(calls.length, 0);
  assert.deepEqual(
    dry.map(r => r.ok),
    [true, false]
  );
  assert.equal(store.history().length, 0);
});

test('AI: prompt con limiti per piattaforma, fallback senza chiave, clamp', async () => {
  const { user } = buildPrompt({ brief: 'promo', platforms: ['bluesky', 'instagram'] });
  assert.match(user, /bluesky: .*300/);
  assert.match(user, /instagram: .*2200/);
  const saved = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  const out = await generatePosts({ brief: 'Serata pizza venerdì', platforms: ['bluesky'] });
  process.env.OPENAI_API_KEY = saved;
  assert.equal(out.usedAi, false);
  assert.equal(out.posts.bluesky, 'Serata pizza venerdì');
  const long = 'parola '.repeat(100);
  const c = clamp(long, 50);
  assert.ok([...c].length <= 50);
  assert.ok(c.endsWith('…'));
});

test('AI: usa la risposta di OpenAI e la taglia se sfora', async () => {
  process.env.OPENAI_API_KEY = 'sk-test';
  mockFetch(() =>
    json({
      choices: [{ message: { content: JSON.stringify({ posts: { bluesky: 'x '.repeat(400) } }) } }],
    })
  );
  const out = await generatePosts({ brief: 'b', platforms: ['bluesky'] });
  delete process.env.OPENAI_API_KEY;
  assert.equal(out.usedAi, true);
  assert.ok([...out.posts.bluesky!].length <= 300);
});
