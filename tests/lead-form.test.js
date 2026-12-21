/** Il modulo preventivo: è da qui che arrivano i clienti. L'API è simulata. */
import { test, expect } from '@playwright/test';

async function fill(page) {
  await page.fill('#nome', 'Mario Rossi');
  await page.fill('#recapito', 'mario@example.com');
  await page.fill('#messaggio', 'Ho una pizzeria e vorrei un sito nuovo');
  await page.check('#privacy');
}

test('footer form preselects the topic and sends the lead', async ({ page }) => {
  let body = '';
  await page.route('**/api/contact/', route => {
    body = route.request().postData() ?? '';
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto('/siti-web-professionali/?utm_source=volantino');
  await expect(page.locator('#argomento')).toHaveValue('siti-web');
  await fill(page);
  await page.getByRole('button', { name: 'Chiedi il preventivo gratuito' }).click();
  await expect(page).toHaveURL(/contattaci\/\?inviato=1/);
  await expect(page.getByRole('heading', { name: 'Richiesta ricevuta.' })).toBeVisible();
  for (const v of ['mario@example.com', 'siti-web', 'volantino', '/siti-web-professionali/'])
    expect(body).toContain(v);
});

test('empty form shows errors and focuses the first field', async ({ page }) => {
  await page.goto('/contattaci/?topic=ecommerce');
  await expect(page.locator('#argomento')).toHaveValue('e-commerce');
  await page.getByRole('button', { name: 'Chiedi il preventivo gratuito' }).click();
  await expect(page.locator('#nome')).toBeFocused();
  await expect(page.locator('#contact-form [data-err="recapito"]')).toBeVisible();
  await expect(page.locator('#contact-form [data-err="privacy"]')).toBeVisible();
});

test('a failed send keeps the text and offers other ways to get in touch', async ({ page }) => {
  await page.route('**/api/contact/', route =>
    route.fulfill({ status: 500, json: { ok: false, error: 'Invio non riuscito' } })
  );
  await page.goto('/contattaci/');
  await fill(page);
  await page.getByRole('button', { name: 'Chiedi il preventivo gratuito' }).click();
  await expect(page.locator('#contact-form [role="alert"]')).toContainText('WhatsApp');
  await expect(page.locator('#messaggio')).toHaveValue(/pizzeria/);
  await expect(page.getByRole('button', { name: 'Chiedi il preventivo gratuito' })).toBeEnabled();
});

test('mobile menu opens, closes and leads to the quote', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(page.locator('#mob-menu a[href="/contattaci/?topic=sito"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#mob-menu')).toBeHidden();
});

test('home shop window: the name reaches the lead, phone is enough', async ({ page }) => {
  let body = '';
  await page.route('**/api/contact/', route => {
    body = route.request().postData() ?? '';
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto('/');
  await page.fill('#via-nome', 'Pizzeria da Mario');
  await page.getByRole('button', { name: 'Guarda il tuo sito' }).click();
  await expect(
    page.getByRole('heading', { name: 'Pizzeria da Mario è in vetrina.' })
  ).toBeVisible();
  await page.locator('[data-via-sector="ristorazione"]').click();

  const form = page.locator('#via-lead');
  await form.locator('[name="nome"]').fill('Mario');
  await form.locator('[name="recapito"]').fill('351 ore serali');
  await form.locator('[name="privacy"]').check();
  await form.getByRole('button').click();
  await expect(form.locator('[data-err="recapito"]')).toBeVisible();
  expect(body).toBe('');

  await form.locator('[name="recapito"]').fill('351 000 0000');
  await form.getByRole('button').click();
  await expect(page.getByRole('heading', { name: 'Richiesta ricevuta.' }).first()).toBeVisible();
  for (const v of ['Pizzeria da Mario', '351 000 0000']) expect(body).toContain(v);
  // Il nome vale anche per il modulo in fondo.
  await expect(page.locator('#azienda')).toHaveValue('Pizzeria da Mario');
});

test('needs tool keeps the name, shows the result and sends the project', async ({ page }) => {
  let body = '';
  await page.route('**/api/contact/', route => {
    body = route.request().postData() ?? '';
    return route.fulfill({ json: { ok: true } });
  });
  await page.route('**/api/studio/', route => route.fulfill({ json: { ok: false } }));
  await page.goto('/progetta/');
  await page.locator('[data-st-sector="tecnici"]').click();
  await page.fill('[data-st-name] [name="business"]', 'Rossi Impianti');
  await page.getByRole('button', { name: 'Dimmi cosa mi serve' }).click();
  const form = page.locator('#st-lead-page');
  await expect(form).toBeVisible({ timeout: 15000 });
  await form.locator('[name="nome"]').fill('Paolo Rossi');
  await form.locator('[name="recapito"]').fill('paolo@example.com');
  await form.locator('[name="privacy"]').check();
  await form.getByRole('button').click();
  await expect(page.getByText('Abbiamo il tuo progetto')).toBeVisible();
  for (const v of ['Rossi Impianti', 'Moduli scelti: ', 'Gestionale', '/progetta/?s=tecnici'])
    expect(body).toContain(v);
});
