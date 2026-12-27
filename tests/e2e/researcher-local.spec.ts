import { expect, test, type Page } from '@playwright/test';
import { demoLoginFromEnv, signInWithDemoAccount } from './helpers/auth';

/**
 * The AI researcher from start to undo, with its real worker, checks, credits,
 * and database writes on the emulators. Only the model and the web pages are
 * stand-ins (AI_FAKE_MODEL=1); they call themselves test sources.
 */

const peopleCount = (page: Page) => page.getByRole('button', { name: /^(Chart center|.*(father|mother)): /i }).count();

async function openPanel(page: Page) {
  const panel = page.locator('#research-panel');
  const grow = page.getByRole('button', { name: /Grow my tree|Researching/ });
  // The page also opens the panel by itself while research is running, so a click can arrive second and close it.
  await expect(async () => {
    if (!(await panel.isVisible())) await grow.click({ timeout: 2000 });
    await expect(panel).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  return panel;
}

test('the AI researcher adds ancestors, keeps leads apart, and can be undone', async ({ page }) => {
  test.skip(!demoLoginFromEnv(), 'E2E_EMAIL and E2E_PASSWORD are not set.');
  test.setTimeout(150_000);
  await signInWithDemoAccount(page);
  await page.route('**/api/research/lookup', (route) => route.fulfill({ json: { people: [], records: [], leads: [] } }));

  await page.getByRole('button', { name: 'Research a family' }).click();
  await page.locator('#sketch-self').fill('Maya Harrow');
  await page.locator('#sketch-f').fill('Daniel Harrow');
  await page.locator('#sketch-ff').fill('Edmund Harrow');
  await page.getByLabel('Edmund Harrow: born').fill('1840');
  await page.locator('#sketch-ff').locator('xpath=..').getByLabel('Has died').check();
  await page.getByLabel('Edmund Harrow: died').fill('1901');
  await page.getByRole('button', { name: 'Create and research' }).click();
  await page.waitForURL(/\/tree\//);

  let panel = await openPanel(page);
  await panel.getByRole('radio', { name: 'AI researcher' }).click();
  await panel.getByText('A first look').click();
  await panel.getByRole('button', { name: 'Start the researcher' }).click();

  // The page can go away while the server carries on.
  await expect(panel.getByRole('button', { name: 'Stop' })).toBeVisible({ timeout: 30_000 });
  await page.goto('/');
  await page.waitForTimeout(3000);
  await page.goBack();
  panel = await openPanel(page);
  await expect(panel.getByRole('button', { name: 'Undo', exact: true })).toBeVisible({ timeout: 90_000 });
  await expect.poll(() => peopleCount(page), { timeout: 20_000 }).toBeGreaterThan(4);
  const found = await peopleCount(page);

  // A lead joins the tree only when someone says so.
  await panel.getByRole('tab', { name: /Leads/ }).click();
  await expect(panel.getByRole('heading', { name: /^Probable/ })).toBeVisible();
  await panel.getByRole('button', { name: 'Add to the tree' }).first().click();
  await expect.poll(() => peopleCount(page), { timeout: 20_000 }).toBe(found + 1);

  await panel.getByRole('button', { name: 'Undo', exact: true }).click();
  await panel.getByRole('button', { name: 'Undo research' }).click();
  await expect.poll(() => peopleCount(page), { timeout: 40_000 }).toBe(3);
  await page.reload();
  await expect.poll(() => peopleCount(page), { timeout: 20_000 }).toBe(3);
});
