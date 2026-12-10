// Pre-lancio: landing, lista d'attesa con doppio opt-in, classifica a inviti, inviti con regalo.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';

process.env.SECRET_KEY = 'y'.repeat(40);
process.env.ADMIN_EMAILS = 'boss@bitora.it';
process.env.PRELAUNCH = '1';
process.env.RESEND_API_KEY = 're_test';
process.env.WAITLIST_OFFER = 'Offerta di prova';

const { Db } = await import('../src/db.ts');
const { createApp } = await import('../src/server.ts');

let base = '';
let server: ReturnType<typeof createApp>;
const realFetch = globalThis.fetch;
/** Email "spedite": destinatario, oggetto, testo. */
const mails: { to: string; subject: string; text: string }[] = [];

before(async () => {
  server = createApp(new Db(':memory:'));
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(base)) return realFetch(input, init);
    if (url === 'https://api.resend.com/emails') {
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer re_test');
      const b = JSON.parse(String(init!.body));
      mails.push({ to: b.to[0], subject: b.subject, text: b.text });
      return new Response(JSON.stringify({ id: 'm1' }), { status: 200 });
    }
    return new Response('{}', { status: 500 });
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.close();
});

function client(ip = '10.0.0.1') {
  let cookie = '';
  return async (method: string, path: string, body?: unknown) => {
    const res = await realFetch(base + path, {
      method,
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, 'X-Forwarded-For': ip },
      body: body === undefined ? undefined : JSON.stringify(body),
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

/** Link privato dall'ultima email mandata a quell'indirizzo. */
const linkFor = (to: string, re: RegExp) => {
  const m = mails.filter(x => x.to === to).at(-1)!;
  return m.text.match(re)![1];
};

const boss = client('10.0.0.9');

test('pre-lancio: "/" mostra la landing ai visitatori, /app resta l’app; iscrizione solo con invito', async () => {
  const home = await realFetch(base + '/');
  assert.match(await home.text(), /lista d'attesa/i);
  assert.match(await (await realFetch(base + '/app')).text(), /app\.js/);
  const pub = (await client()('GET', '/api/public')).data;
  assert.equal(pub.prelaunch, true);
  assert.equal(pub.offer, 'Offerta di prova');
  assert.equal(pub.total, null);
  const nope = await client()('POST', '/api/auth/signup', {
    email: 'qualcuno@x.it',
    password: 'password-lunga-1',
  });
  assert.equal(nope.status, 403);
  assert.equal(nope.data.code, 'invite_required');
  // L'admin entra sempre e, con la sessione, "/" è l'app.
  assert.equal(
    (
      await boss('POST', '/api/auth/signup', {
        email: 'boss@bitora.it',
        password: 'password-boss-1',
      })
    ).status,
    201
  );
  assert.match(String((await boss('GET', '/')).data), /app\.js/);
});

test('lista d’attesa: consenso obbligatorio, doppio opt-in, risposta uguale per chi è già iscritto', async () => {
  const c = client('10.0.0.2');
  assert.equal((await c('POST', '/api/waitlist', { email: 'anna@bar.it' })).status, 400);
  assert.equal(
    (await c('POST', '/api/waitlist', { email: 'non-email', consent: true })).status,
    400
  );
  // Trappola per bot: risposta finta, nessuna iscrizione e nessuna email.
  const bot = await c('POST', '/api/waitlist', { email: 'bot@x.it', consent: true, website: 'x' });
  assert.equal(bot.status, 200);
  assert.equal(mails.length, 0);

  const first = await c('POST', '/api/waitlist', {
    email: 'Anna@Bar.it',
    name: 'Anna',
    business: 'Bar',
    consent: true,
  });
  assert.equal(first.status, 201);
  assert.deepEqual(first.data, { needsConfirm: true, status: null });
  assert.equal(mails.at(-1)!.to, 'anna@bar.it');
  const again = await c('POST', '/api/waitlist', { email: 'anna@bar.it', consent: true });
  assert.deepEqual(again.data, first.data);
  // La seconda email ha un nuovo link: il primo non vale più.
  const token = linkFor('anna@bar.it', /conferma\?t=([\w-]+)/);
  const conf = await c('GET', `/lista/conferma?t=${token}`);
  assert.equal(conf.status, 302);
  assert.match(conf.headers.get('location')!, /stato=.*confermato=1/);
  const st = (await c('POST', '/api/waitlist/status', { token })).data;
  assert.equal(st.confirmed, true);
  assert.equal(st.position, 1);
  assert.match(st.shareUrl, /\?ref=\w+$/);
  assert.equal(
    (await c('GET', '/lista/conferma?t=falso')).headers.get('location'),
    '/?errore=link'
  );
});

test('classifica: gli amici confermati fanno salire chi li ha invitati', async () => {
  const join = async (email: string, ref = '', ip = '10.0.1.1') => {
    await client(ip)('POST', '/api/waitlist', { email, consent: true, ref });
    const t = linkFor(email, /conferma\?t=([\w-]+)/);
    await client(ip)('GET', `/lista/conferma?t=${t}`);
    return t;
  };
  const tBruno = await join('bruno@negozio.it');
  const bruno = (await client()('POST', '/api/waitlist/status', { token: tBruno })).data;
  assert.equal(bruno.position, 2);
  await join('c1@x.it', bruno.refCode, '10.0.1.2');
  // Un amico che non conferma non conta.
  await client('10.0.1.3')('POST', '/api/waitlist', {
    email: 'c2@x.it',
    consent: true,
    ref: bruno.refCode,
  });
  const after = (await client()('POST', '/api/waitlist/status', { token: tBruno })).data;
  assert.equal(after.referrals, 1);
  assert.equal(after.position, 1);
  assert.equal(after.total, 3);
});

test('limite iscrizioni per rete', async () => {
  const c = client('10.9.9.9');
  const codes: number[] = [];
  for (let i = 0; i < 7; i++)
    codes.push((await c('POST', '/api/waitlist', { email: `r${i}@x.it`, consent: true })).status);
  assert.deepEqual(codes, [201, 201, 201, 201, 201, 201, 429]);
});

test('admin: classifica, CSV sicuro, inviti con regalo, iscrizione con invito, cancellazione', async () => {
  const anon = client();
  assert.equal((await anon('GET', '/api/admin/waitlist')).status, 401);
  const list = (await boss('GET', '/api/admin/waitlist')).data;
  assert.equal(list.stats.confirmed, 3);
  assert.equal(list.rows[0].email, 'bruno@negozio.it');

  await client('10.0.2.1')('POST', '/api/waitlist', {
    email: 'formula@x.it',
    name: '=HYPERLINK("http://male")',
    consent: true,
  });
  const csv = (await boss('GET', '/api/admin/waitlist.csv')).data as string;
  assert.match(csv, /"'=HYPERLINK/);

  const inv = await boss('POST', '/api/admin/waitlist/invite', {
    count: 1,
    giftPlan: 'starter',
    giftMonths: 2,
  });
  assert.equal(inv.status, 200);
  assert.equal(inv.data.length, 1);
  assert.equal(inv.data[0].email, 'bruno@negozio.it');
  assert.equal(inv.data[0].emailed, true);
  const token = linkFor('bruno@negozio.it', /invito=([\w-]+)/);

  const bruno = client('10.0.3.1');
  const info = await bruno('POST', '/api/auth/invite', { invite: token });
  assert.equal(info.data.email, 'bruno@negozio.it');
  assert.deepEqual(info.data.gift, { plan: 'Bottega', months: 2 });
  const wrong = await bruno('POST', '/api/auth/signup', {
    email: 'altro@x.it',
    password: 'password-bruno-1',
    invite: token,
  });
  assert.equal(wrong.status, 403);
  const ok = await bruno('POST', '/api/auth/signup', {
    email: 'bruno@negozio.it',
    password: 'password-bruno-1',
    invite: token,
  });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.plan.id, 'starter');
  assert.equal(ok.data.planSource, 'gift');
  // L'invito vale una volta sola.
  assert.equal((await client()('POST', '/api/auth/invite', { invite: token })).status, 404);

  const after = (await boss('GET', '/api/admin/waitlist')).data;
  assert.equal(after.stats.joined, 1);
  const anna = after.rows.find((r: any) => r.email === 'anna@bar.it');
  assert.equal((await boss('DELETE', `/api/admin/waitlist/${anna.id}`)).status, 200);
});

test('chi si cancella dal link nell’email esce dalla lista', async () => {
  await client('10.0.4.1')('POST', '/api/waitlist', { email: 'esco@x.it', consent: true });
  const t = linkFor('esco@x.it', /esci=([\w-]+)/);
  assert.equal((await client()('POST', '/api/waitlist/leave', { token: t })).status, 200);
  assert.equal((await client()('POST', '/api/waitlist/status', { token: t })).status, 404);
});
