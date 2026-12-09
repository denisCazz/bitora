import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { buildPrompt, clamp, generatePosts } from '../src/ai.ts';
import { decrypt, encrypt } from '../src/crypto.ts';
import { bluesky, detectFacets } from '../src/providers/bluesky.ts';
import { instagram } from '../src/providers/meta.ts';
import { findOutputUrl } from '../src/media/higgsfield.ts';
import { verifyWebhook } from '../src/billing/stripe.ts';
import { createHmac } from 'node:crypto';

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

test("Higgsfield: trova l'URL del risultato nei formati più comuni", () => {
  assert.equal(findOutputUrl({ images: [{ url: 'https://a/i.png' }] }), 'https://a/i.png');
  assert.equal(findOutputUrl({ video: { url: 'https://a/v.mp4' } }), 'https://a/v.mp4');
  assert.equal(findOutputUrl({ videos: [{ url: 'https://a/v2.mp4' }] }), 'https://a/v2.mp4');
  assert.equal(findOutputUrl({ status: 'completed' }), undefined);
});

test('Stripe: firma webhook valida, alterata o scaduta', () => {
  const secret = 'whsec_test';
  const payload = Buffer.from('{"id":"evt_1"}');
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex');
  assert.ok(verifyWebhook(payload, `t=${t},v1=${sig}`, secret));
  assert.ok(!verifyWebhook(Buffer.from('{"id":"evt_2"}'), `t=${t},v1=${sig}`, secret));
  assert.ok(!verifyWebhook(payload, `t=${t - 1000},v1=${sig}`, secret));
});
