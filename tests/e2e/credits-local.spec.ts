import Stripe from 'stripe';
import { expect, test, type Page } from '@playwright/test';
import { demoLoginFromEnv, signInWithDemoAccount } from './helpers/auth';
import { startStripeMock, useFakeStripeJs } from './helpers/stripe-mock';

/**
 * Buying credits on the way to something else, and spending them on a long
 * research run. Credits, holds, the worker, and the webhook are real, on the
 * emulators; Stripe and the models are stand-ins, so no money moves.
 */
let stripe: Awaited<ReturnType<typeof startStripeMock>>;
test.beforeAll(async () => { stripe = await startStripeMock(); });
test.afterAll(async () => { await stripe.close(); });

const badge = (page: Page) => page.getByRole('link', { name: /AI credits\. Buy more/ });
const credits = async (page: Page) => Number((await badge(page).getAttribute('aria-label'))!.replace(/[^\d]/g, ''));

async function plantTree(page: Page) {
  await page.route('**/api/research/lookup', (route) => route.fulfill({ json: { people: [], records: [], leads: [] } }));
  await page.getByRole('button', { name: 'Research a family' }).click();
  await page.locator('#sketch-self').fill('Maya Harrow');
  await page.locator('#sketch-f').fill('Edmund Harrow');
  await page.getByLabel('Edmund Harrow: born').fill('1840');
  await page.locator('#sketch-f').locator('xpath=..').getByLabel('Has died').check();
  await page.getByLabel('Edmund Harrow: died').fill('1901');
  await page.getByRole('button', { name: 'Create and research' }).click();
  await page.waitForURL(/\/tree\//);
  const panel = page.locator('#research-panel');
  await expect(panel).toBeVisible({ timeout: 30_000 });
  await panel.getByRole('radio', { name: 'AI researcher' }).click();
  return panel;
}

test('someone short of credits buys the $99.99 pack without losing their place, then pauses, resumes, and stops a long search', async ({ page, context }) => {
  test.skip(!demoLoginFromEnv(), 'E2E_EMAIL and E2E_PASSWORD are not set.');
  test.setTimeout(180_000);
  await useFakeStripeJs(context);
  await signInWithDemoAccount(page);
  await expect(badge(page)).toBeVisible();
  const before = await credits(page);
  const panel = await plantTree(page);
  await panel.getByRole('textbox').fill('They came from Cork');
  await panel.getByRole('radio', { name: /A whole branch/ }).check();
  await expect(panel.getByRole('button', { name: 'Start the researcher' })).toBeHidden();
  await panel.getByRole('button', { name: 'Get credits' }).click();

  const offer = page.getByRole('dialog');
  await expect(offer).toContainText('$99.99');
  for (const thing of ['AI research', 'Photo restoration', 'Narrated family books', 'Interviews', 'storybooks']) await expect(offer).toContainText(thing);
  // Leaving the offer goes straight back; a declined card can be corrected.
  await page.keyboard.press('Escape');
  await expect(offer).toBeHidden();
  await panel.getByRole('button', { name: 'Get credits' }).click();
  await offer.getByRole('button', { name: 'Get 10,000 credits' }).click();
  await offer.getByLabel('Card number').fill('4000 0000 0000 0002');
  await offer.getByRole('button', { name: 'Pay $99.99' }).click();
  await expect(offer.getByRole('alert')).toContainText('declined');
  await offer.getByLabel('Card number').fill('4242 4242 4242 4242');
  await offer.getByRole('button', { name: 'Pay $99.99' }).click();
  await expect(offer).toContainText('10,000 credits added', { timeout: 30_000 });
  await offer.getByRole('button', { name: 'Continue' }).click();

  await expect(panel.getByRole('textbox')).toHaveValue('They came from Cork');
  await expect(panel.getByRole('radio', { name: /A whole branch/ })).toBeChecked();
  await panel.getByRole('button', { name: 'Start the researcher' }).click();
  await panel.getByRole('button', { name: 'Pause' }).click({ timeout: 30_000 });
  await expect(panel).toContainText('Paused.', { timeout: 60_000 });
  await panel.getByRole('button', { name: 'Go on', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 30_000 });
  await panel.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(panel).toContainText(/It used \d+ credits/, { timeout: 60_000 });

  // Only what was used is gone.
  const used = Number(/It used (\d+) credits/.exec(await panel.innerText())![1]);
  await page.goto('/credits');
  await expect.poll(() => credits(page), { timeout: 20_000 }).toBe(before + 10_000 - used);
});

test('a bank that takes the buyer to its own page brings them back, and a refund takes the credits back', async ({ page, context }) => {
  test.skip(!demoLoginFromEnv(), 'E2E_EMAIL and E2E_PASSWORD are not set.');
  test.setTimeout(120_000);
  await useFakeStripeJs(context);
  await page.addInitScript(() => { (window as unknown as { stripeRedirects: boolean }).stripeRedirects = true; });
  // Nothing left, whatever the other tests bought.
  await page.route('**/api/credits', async (route) => {
    const response = await route.fetch();
    const summary = await response.json();
    await route.fulfill({ response, json: { ...summary, balance: 20, usable: 20 } });
  });
  await signInWithDemoAccount(page);
  const panel = await plantTree(page);
  await panel.getByRole('textbox').fill('They came from Cork');
  await panel.getByRole('radio', { name: /A long search/ }).check();
  await panel.getByRole('button', { name: 'Get credits' }).click();
  const tree = new URL(page.url()).pathname;
  const offer = page.getByRole('dialog');
  await offer.getByRole('button', { name: /\$9\.99/ }).click();
  await expect(offer.getByLabel('Card number')).toBeVisible();
  await page.unroute('**/api/credits');
  await offer.getByRole('button', { name: 'Pay $9.99' }).click();

  await page.waitForURL(/\/credits\/success/);
  await expect(page.getByRole('heading', { name: '1,000 credits added' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('link', { name: 'Go on where you were' }).click();
  await page.waitForURL((url) => url.pathname === tree);
  await expect(panel.getByRole('textbox')).toHaveValue('They came from Cork', { timeout: 30_000 });
  await expect(panel.getByRole('radio', { name: /A long search/ })).toBeChecked();

  await page.goto('/credits');
  const bought = await credits(page);
  const intent = [...stripe.intents.values()].at(-1)!;
  intent.latest_charge!.amount_refunded = intent.amount;
  const payload = JSON.stringify({ id: 'evt_mock', object: 'event', type: 'charge.refunded', data: { object: { id: intent.latest_charge!.id, object: 'charge', payment_intent: intent.id } } });
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_mock' });
  expect((await page.request.post('/api/stripe/webhook', { data: payload, headers: { 'stripe-signature': 'forged', 'Content-Type': 'text/plain' } })).status()).toBe(400);
  expect((await page.request.post('/api/stripe/webhook', { data: payload, headers: { 'stripe-signature': signature, 'Content-Type': 'text/plain' } })).status()).toBe(200);
  await page.reload();
  await expect(page.getByText('Refunded')).toBeVisible();
  expect(await credits(page)).toBe(bought - 1000);
});
