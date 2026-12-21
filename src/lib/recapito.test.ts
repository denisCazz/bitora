import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEmail, isPlausiblePhone, splitRecapito } from './recapito';

test('un solo campo si divide in email o telefono', () => {
  assert.deepEqual(splitRecapito(' a@b.it '), { email: 'a@b.it', telefono: '' });
  assert.deepEqual(splitRecapito('351 000 0000'), { email: '', telefono: '351 000 0000' });
});

test('riconosce recapiti utilizzabili', () => {
  assert.ok(isEmail('mario@example.com'));
  assert.ok(isPlausiblePhone('+39 351 000 0000'));
  assert.ok(isPlausiblePhone('011 000000'));
  assert.ok(!isPlausiblePhone('351 000 0000 ore serali'));
  assert.ok(!isPlausiblePhone('12'));
});
