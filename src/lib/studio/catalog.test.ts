import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectSector, planToText, rulePlan, sanitizePlan } from './catalog';

test('rulePlan riconosce il settore e propone moduli validi', () => {
  const p = rulePlan('Ho una pizzeria a Carmagnola e vorrei gli ordini online');
  assert.equal(p.sector, 'ristorazione');
  assert.ok(p.modules.some(m => m.id === 'ecommerce'));
  assert.ok(p.modules.length >= 2 && p.modules.length <= 4);
  assert.equal(p.source, 'rules');
});

test('detectSector usa "altro" se non riconosce nulla', () => {
  assert.equal(detectSector('ciao come va'), 'altro');
  assert.equal(detectSector('abbiamo tecnici che fanno manutenzione caldaie'), 'tecnici');
});

test('sanitizePlan scarta moduli sconosciuti e testi con prezzi o tempi', () => {
  const p = sanitizePlan(
    {
      sector: 'negozio',
      business: 'Boutique',
      headline: 'Con 990 € sei online in 7 giorni',
      summary: 'Riepilogo onesto.',
      modules: [
        { id: 'sito', why: 'Ti trovano su Google.' },
        { id: 'blockchain', why: 'x' },
        { id: 'ecommerce', why: 'Aumenti le vendite del 40%' },
      ],
      phases: [{ title: 'Fase 1', modules: ['sito', 'ecommerce', 'blockchain'] }],
      question: 'Che gestionale usi?',
    },
    'negozio'
  );
  assert.ok(p);
  assert.deepEqual(
    p.modules.map(m => m.id),
    ['sito', 'ecommerce']
  );
  assert.ok(!/\d/.test(p.headline), 'headline con prezzo/tempo va sostituita');
  assert.ok(!/40%/.test(p.modules[1].why), 'percentuali inventate vanno tolte');
  assert.deepEqual(p.phases[0].modules, ['sito', 'ecommerce']);
});

test('sanitizePlan restituisce null senza moduli validi', () => {
  assert.equal(sanitizePlan({ modules: [{ id: 'x' }] }, ''), null);
  assert.equal(sanitizePlan('non json', ''), null);
});

test('planToText include solo i moduli attivi', () => {
  const p = rulePlan('negozio di scarpe', 'negozio');
  const t = planToText(p, ['sito'], 'richiesta');
  assert.match(t, /Moduli scelti: Sito web/);
  assert.doesNotMatch(t, /Moduli scelti:.*E-commerce/);
});
