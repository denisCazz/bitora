// Test d'integrazione: server vero su porta casuale, DB in memoria, servizi esterni simulati.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

process.env.SECRET_KEY = 'x'.repeat(40);
process.env.ADMIN_EMAILS = 'admin@bitora.it';
process.env.STRIPE_SECRET_KEY = 'sk_test_x';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_x';
process.env.STRIPE_PRICE_STARTER = 'price_starter';
process.env.STRIPE_PRICE_PRO = 'price_pro';
process.env.META_APP_ID = 'app';
process.env.META_APP_SECRET = 'appsecret';
process.env.HIGGSFIELD_KEY = 'kid:ksecret';
process.env.ELEVENLABS_API_KEY = 'el';
process.env.ELEVENLABS_VOICE_ID = 'voice123';
process.env.MEDIA_DIR = await mkdtemp(join(tmpdir(), 'sp-media-'));
delete process.env.OPENAI_API_KEY;

const { Db } = await import('../src/db.ts');
const { createApp } = await import('../src/server.ts');

let base = '';
let server: ReturnType<typeof createApp>;
const realFetch = globalThis.fetch;
const external: Array<{ url: string; init?: RequestInit }> = [];
let hfStatus = 'in_progress';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

before(async () => {
  server = createApp(new Db(':memory:'));
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.APP_URL = base;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(base)) return realFetch(input, init);
    external.push({ url, init });
    if (url.includes('createSession'))
      return json({ accessJwt: 'jwt', did: 'did:plc:x', handle: 'bar.bsky.social' });
    if (url.includes('createRecord'))
      return json({ uri: 'at://did:plc:x/app.bsky.feed.post/1', cid: 'c' });
    if (url.includes('graph.facebook.com') && url.includes('oauth/access_token'))
      return json({ access_token: 'usertoken' });
    if (url.includes('graph.facebook.com') && url.includes('me/accounts')) {
      return json({
        data: [
          {
            id: 'p1',
            name: 'Bar Sport',
            access_token: 'pagetoken',
            instagram_business_account: { id: 'ig1', username: 'barsport' },
          },
        ],
      });
    }
    if (url.startsWith('https://api.higgsfield.ai/requests/')) {
      return json(
        hfStatus === 'completed'
          ? { status: 'completed', images: [{ url: 'https://cdn.hf/img.png' }] }
          : { status: hfStatus }
      );
    }
    if (url.startsWith('https://api.higgsfield.ai/'))
      return json({
        request_id: 'req1',
        status_url: 'https://api.higgsfield.ai/requests/req1/status',
      });
    if (url.includes('api.elevenlabs.io'))
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'audio/mpeg' } });
    if (url.includes('api.stripe.com/v1/customers')) return json({ id: 'cus_1' });
    if (url.includes('api.stripe.com/v1/checkout/sessions'))
      return json({ url: 'https://checkout.stripe.com/c/1' });
    if (url.includes('api.stripe.com/v1/coupons')) return json({ id: 'coup_1' });
    if (url.includes('api.stripe.com/v1/subscriptions/sub_1')) {
      return json({
        id: 'sub_1',
        status: 'active',
        customer: 'cus_1',
        cancel_at_period_end: false,
        items: { data: [{ price: { id: 'price_pro' }, current_period_end: 2_000_000_000 }] },
        discounts: [{ coupon: { name: 'Sconto 50%', percent_off: 50 } }],
      });
    }
    return json({ error: 'unexpected ' + url }, 500);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.close();
});

/** Mini client che conserva il cookie di sessione, come un browser. */
function client() {
  let cookie = '';
  return async (
    method: string,
    path: string,
    body?: unknown,
    extra: Record<string, string> = {}
  ) => {
    const res = await realFetch(base + path, {
      method,
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, ...extra },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let data: any = text;
    try {
      data = JSON.parse(text);
    } catch {
      /* non JSON */
    }
    return { status: res.status, data, headers: res.headers };
  };
}

const admin = client();
const mario = client();
let marioId = '';

test('registrazione: chi è in ADMIN_EMAILS diventa admin, gli altri partono dal piano Prova', async () => {
  const a = await admin('POST', '/api/auth/signup', {
    email: 'admin@bitora.it',
    password: 'password-admin-1',
    name: 'Denis',
  });
  assert.equal(a.status, 201);
  assert.equal(a.data.user.role, 'admin');
  const m = await mario('POST', '/api/auth/signup', {
    email: 'Mario@Pizzeria.it',
    password: 'password-mario-1',
    name: 'Mario',
  });
  assert.equal(m.status, 201);
  assert.equal(m.data.user.role, 'user');
  assert.equal(m.data.user.email, 'mario@pizzeria.it');
  assert.equal(m.data.plan.id, 'free');
  marioId = m.data.user.id;
  const dup = await client()('POST', '/api/auth/signup', {
    email: 'mario@pizzeria.it',
    password: 'password-mario-1',
  });
  assert.equal(dup.status, 409);
});

test('login: password errata rifiutata, giusta accettata; senza sessione niente API', async () => {
  const c = client();
  assert.equal((await c('GET', '/api/me')).status, 401);
  assert.equal(
    (await c('POST', '/api/auth/login', { email: 'mario@pizzeria.it', password: 'sbagliata-123' }))
      .status,
    401
  );
  const ok = await c('POST', '/api/auth/login', {
    email: 'mario@pizzeria.it',
    password: 'password-mario-1',
  });
  assert.equal(ok.status, 200);
  assert.equal((await c('GET', '/api/me')).data.user.email, 'mario@pizzeria.it');
});

test('CSRF: scritture senza JSON o da un altro sito vengono rifiutate', async () => {
  assert.equal(
    (
      await mario('POST', '/api/accounts', 'a=b', {
        'Content-Type': 'application/x-www-form-urlencoded',
      })
    ).status,
    415
  );
  assert.equal(
    (await mario('POST', '/api/accounts', {}, { Origin: 'https://evil.example' })).status,
    403
  );
});

test('account Bluesky con password, limite account del piano, pubblicazione', async () => {
  const add = await mario('POST', '/api/accounts', {
    platform: 'bluesky',
    username: 'bar.bsky.social',
    secret: 'app-pass',
  });
  assert.equal(add.status, 201);
  assert.equal('secret_enc' in add.data, false);
  const gen = await mario('POST', '/api/generate', {
    brief: 'Serata quiz giovedì',
    accountIds: [add.data.id],
  });
  assert.equal(gen.data.usedAi, false);
  const pub = await mario('POST', '/api/publish', {
    brief: 'Serata quiz giovedì',
    items: gen.data.items,
  });
  assert.equal(pub.data.results[0].ok, true);
  assert.equal((await mario('GET', '/api/me')).data.usage.posts, 1);
  const hist = await mario('GET', '/api/history');
  assert.equal(hist.data.length, 1);
});

test('OAuth Meta: state obbligatorio, import entro il limite di account del piano', async () => {
  const start = await mario('GET', '/oauth/meta/start');
  assert.equal(start.status, 302);
  const state = new URL(start.headers.get('location')!).searchParams.get('state')!;
  const outcome = (loc: string) => new URLSearchParams(loc.split('?')[1]);
  const bad = await mario('GET', `/oauth/meta/callback?code=c&state=falso`);
  assert.match(outcome(bad.headers.get('location')!).get('errore')!, /Collegamento scaduto/);
  const ok = await mario('GET', `/oauth/meta/callback?code=c&state=${state}`);
  // Prova = 2 account, uno è già Bluesky: entra la Pagina, Instagram resta fuori
  assert.equal(outcome(ok.headers.get('location')!).get('collegati'), '1');
  assert.equal(outcome(ok.headers.get('location')!).get('oltre_limite'), '1');
  const accounts = (await mario('GET', '/api/accounts')).data;
  assert.deepEqual(accounts.map((a: any) => a.platform).sort(), ['bluesky', 'facebook']);
  const extra = await mario('POST', '/api/accounts', {
    platform: 'bluesky',
    username: 'altro.bsky.social',
    secret: 'x',
  });
  assert.equal(extra.status, 402);
});

test('Studio: immagini Higgsfield bloccate dalla quota, video non configurato, voce ElevenLabs', async () => {
  for (let i = 0; i < 3; i++)
    assert.equal(
      (
        await mario('POST', '/api/media/image', {
          prompt: 'pizza margherita su tavolo di legno',
          aspect: '4:5',
        })
      ).status,
      202
    );
  assert.equal((await mario('POST', '/api/media/image', { prompt: 'altra pizza' })).status, 402);
  let lib = (await mario('GET', '/api/media')).data;
  assert.equal(lib[0].status, 'in_progress');
  hfStatus = 'completed';
  lib = (await mario('GET', '/api/media')).data;
  assert.equal(lib[0].url, 'https://cdn.hf/img.png');
  const hfCall = external.find(
    c => c.url === 'https://api.higgsfield.ai/bytedance/seedream/v4/text-to-image'
  )!;
  assert.equal((hfCall.init!.headers as Record<string, string>).Authorization, 'Key kid:ksecret');
  assert.equal(
    (await mario('POST', '/api/media/video', { imageUrl: 'https://cdn.hf/img.png' })).status,
    402
  );
  assert.equal((await mario('POST', '/api/media/voice', { text: 'Ciao' })).status, 402); // Prova: niente voce
});

test('admin: utenti, regalo piano, impersonazione e ritorno', async () => {
  assert.equal((await mario('GET', '/api/admin/users')).status, 403);
  const users = (await admin('GET', '/api/admin/users?q=pizzeria')).data;
  assert.equal(users.length, 1);
  assert.equal(users[0].plan, 'free');
  const gift = await admin('POST', `/api/admin/users/${marioId}/gift`, {
    plan: 'pro',
    months: 3,
    note: 'cliente storico',
  });
  assert.equal(gift.data.plan, 'pro');
  assert.equal(gift.data.planSource, 'gift');
  // Con Pro la voce è inclusa
  const voice = await mario('POST', '/api/media/voice', { text: 'Ciao a tutti' });
  assert.equal(voice.status, 201);
  const file = await realFetch(voice.data.url.replace(/^https?:\/\/[^/]+/, base));
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'audio/mpeg');

  const imp = await admin('POST', `/api/admin/users/${marioId}/impersonate`, {});
  assert.equal(imp.status, 200);
  const me = (await admin('GET', '/api/me')).data;
  assert.equal(me.user.email, 'mario@pizzeria.it');
  assert.equal(me.impersonator.email, 'admin@bitora.it');
  assert.equal(
    (await admin('GET', '/api/admin/users')).status,
    403,
    'mentre impersona non usa il pannello admin'
  );
  await admin('POST', '/api/session/stop-impersonating', {});
  assert.equal((await admin('GET', '/api/me')).data.user.email, 'admin@bitora.it');
  const detail = (await admin('GET', `/api/admin/users/${marioId}`)).data;
  assert.ok(detail.audit.some((a: any) => a.action === 'impersonate_start'));
  assert.ok(detail.audit.some((a: any) => a.action === 'gift'));
});

test('admin: sospensione blocca il login, la riattivazione lo ripristina', async () => {
  await admin('POST', `/api/admin/users/${marioId}/disable`, { disabled: true });
  assert.equal((await mario('GET', '/api/me')).status, 401);
  const c = client();
  assert.equal(
    (
      await c('POST', '/api/auth/login', {
        email: 'mario@pizzeria.it',
        password: 'password-mario-1',
      })
    ).status,
    403
  );
  await admin('POST', `/api/admin/users/${marioId}/disable`, { disabled: false });
  assert.equal(
    (
      await mario('POST', '/api/auth/login', {
        email: 'mario@pizzeria.it',
        password: 'password-mario-1',
      })
    ).status,
    200
  );
});

test('Stripe: checkout, webhook firmato attiva il piano, sconto admin', async () => {
  await admin('POST', `/api/admin/users/${marioId}/gift-remove`, {});
  const co = await mario('POST', '/api/billing/checkout', { plan: 'starter' });
  assert.equal(co.data.url, 'https://checkout.stripe.com/c/1');
  const event = {
    id: 'evt_1',
    type: 'customer.subscription.created',
    data: {
      object: {
        id: 'sub_1',
        status: 'active',
        customer: 'cus_1',
        cancel_at_period_end: false,
        metadata: { user_id: marioId },
        items: { data: [{ price: { id: 'price_starter' }, current_period_end: 2_000_000_000 }] },
      },
    },
  };
  const payload = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', 'whsec_x').update(`${t}.${payload}`).digest('hex');
  assert.equal(
    (await client()('POST', '/webhooks/stripe', payload, { 'Stripe-Signature': `t=${t},v1=bad` }))
      .status,
    400
  );
  assert.equal(
    (
      await client()('POST', '/webhooks/stripe', payload, {
        'Stripe-Signature': `t=${t},v1=${sig}`,
      })
    ).status,
    200
  );
  const me = (await mario('GET', '/api/me')).data;
  assert.equal(me.plan.id, 'starter');
  assert.equal(me.planSource, 'stripe');
  const disc = await admin('POST', `/api/admin/users/${marioId}/discount`, {
    percent: 50,
    months: 3,
  });
  assert.equal(disc.status, 200);
  assert.equal(disc.data.subscription.discount_label, 'Sconto 50%');
  const ov = (await admin('GET', '/api/admin/overview')).data;
  assert.equal(ov.users, 2);
  assert.ok(ov.mrrEur > 0);
});

test('file statici e header di sicurezza', async () => {
  const res = await realFetch(base + '/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy')!, /script-src 'self'/);
  assert.equal((await realFetch(base + '/../package.json')).status, 404);
  assert.equal((await realFetch(base + '/media/..%2Fapp.db')).status, 404);
});
