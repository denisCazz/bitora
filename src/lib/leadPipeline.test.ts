import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatLeadAlert,
  runLeadPipeline,
  sendLeadToCaller,
  notifyLeadTelegram,
} from './leadPipeline';

const lead = {
  name: 'Mario <Rossi>',
  email: 'mario@example.it',
  phone: '+39 333 1234567',
  company: 'Rossi Srl',
  message: 'Vorrei un e-commerce B2B',
  cta: 'contact_form',
  topic: 'ecommerce-b2b',
  answers: { budget: '5-10k', tempi: 'Entro 3 mesi', ruolo: '' },
  utmSource: 'google',
  utmMedium: 'cpc',
};

test('avviso Telegram: dati principali, escape HTML, campi vuoti omessi', () => {
  const text = formatLeadAlert(lead);
  assert.match(text, /Nuovo lead Bitora/);
  assert.match(text, /Mario &lt;Rossi&gt;/);
  assert.match(text, /budget: 5-10k/);
  assert.match(text, /google \/ cpc/);
  assert.doesNotMatch(text, /ruolo/);
});

test('senza configurazione la pipeline non fa nulla e non lancia', async () => {
  const realFetch = globalThis.fetch;
  let called = 0;
  globalThis.fetch = (async () => {
    called++;
    return new Response('{}');
  }) as typeof fetch;
  try {
    await runLeadPipeline(lead);
    assert.equal(called, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('AI Caller e Telegram: payload e autorizzazione corretti, errori assorbiti', async () => {
  const realFetch = globalThis.fetch;
  const calls: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response('{}', { status: 500 });
  }) as typeof fetch;
  process.env.CALLER_INBOUND_URL = 'https://caller.example/inbound';
  process.env.CALLER_INBOUND_TOKEN = 'tok';
  process.env.OPS_TELEGRAM_BOT_TOKEN = 'bot';
  process.env.OPS_TELEGRAM_CHAT_ID = '42';
  try {
    await sendLeadToCaller(lead);
    await notifyLeadTelegram(lead);
    const caller = calls.find(c => c.url === 'https://caller.example/inbound');
    assert.ok(caller);
    assert.equal((caller.init.headers as Record<string, string>).Authorization, 'Bearer tok');
    const body = JSON.parse(String(caller.init.body));
    assert.equal(body.source, 'bitora');
    assert.equal(body.topic, 'ecommerce-b2b');
    assert.deepEqual(body.details, { budget: '5-10k', tempi: 'Entro 3 mesi' });
    const tg = calls.find(c => c.url.includes('api.telegram.org/botbot/sendMessage'));
    assert.ok(tg);
    assert.equal(JSON.parse(String(tg.init.body)).chat_id, '42');
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.CALLER_INBOUND_URL;
    delete process.env.CALLER_INBOUND_TOKEN;
    delete process.env.OPS_TELEGRAM_BOT_TOKEN;
    delete process.env.OPS_TELEGRAM_CHAT_ID;
  }
});
