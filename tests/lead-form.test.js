/** Il modulo preventivo: è da qui che arrivano i clienti. L'API è simulata. */
import { test, expect } from '@playwright/test';

async function fill(page) {
  await page.fill('#nome', 'Mario Rossi');
  await page.fill('#email', 'mario@example.com');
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
  await expect(page.locator('[data-err="email"]')).toBeVisible();
  await expect(page.locator('[data-err="privacy"]')).toBeVisible();
});

test('a failed send keeps the text and offers other ways to get in touch', async ({ page }) => {
  await page.route('**/api/contact/', route =>
    route.fulfill({ status: 500, json: { ok: false, error: 'Invio non riuscito' } })
  );
  await page.goto('/contattaci/');
  await fill(page);
  await page.getByRole('button', { name: 'Chiedi il preventivo gratuito' }).click();
  await expect(page.getByRole('alert')).toContainText('WhatsApp');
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
