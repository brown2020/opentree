import { expect, test } from '@playwright/test';
import { demoLoginFromEnv, signInWithDemoAccount } from './helpers/auth';

test.describe('signed-in main pages', () => {
  test.beforeEach(() => {
    test.skip(
      !demoLoginFromEnv(),
      'E2E_EMAIL and E2E_PASSWORD are not set; signed-in tests are skipped.',
    );
  });

  test('signed-in home dashboard loads', async ({ page }) => {
    await signInWithDemoAccount(page);
    await page.goto('/');
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: 'New Tree' })).toBeVisible();
  });

  test('settings page loads', async ({ page }) => {
    await signInWithDemoAccount(page);
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  });

  test('research or dashboard view loads', async ({ page }) => {
    await signInWithDemoAccount(page);
    await page.goto('/dashboard');
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: 'New Tree' })).toBeVisible();
    const treeId = process.env.E2E_TREE_ID;
    if (treeId) {
      await page.goto(`/tree/${treeId}`);
      await expect(page).not.toHaveURL(/\/login/);
      await expect(page.locator('main')).toBeVisible();
    }
  });
});
