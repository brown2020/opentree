import { expect, test, type Page } from '@playwright/test';
import { demoLoginFromEnv, openDemoTree, signInWithDemoAccount } from './helpers/auth';

/**
 * Adds a throwaway person to the QA tree, deletes them from their profile,
 * and checks they stay gone after a reload. Leftovers from an earlier failed
 * run are removed first and again afterwards, so the QA tree keeps only
 * Bob, Carol, and Annie.
 */
const TEMP_FIRST = 'E2ETemp';

async function openPeopleTab(page: Page): Promise<void> {
  await page.getByRole('tab', { name: /^people$/i }).click();
  await expect(page.getByRole('row', { name: /Annie/ })).toBeVisible({ timeout: 20_000 });
}

function tempRows(page: Page) {
  return page.getByRole('row').filter({ hasText: TEMP_FIRST });
}

/** Delete every temp person from the People table (cleanup path). */
async function deleteTempPeople(page: Page): Promise<void> {
  await openPeopleTab(page);
  const rows = tempRows(page);
  for (let left = await rows.count(); left > 0; left = await rows.count()) {
    await rows.first().getByRole('button', { name: 'Delete', exact: true }).click();
    const dialog = page.getByRole('dialog').filter({ hasText: 'Delete Person' });
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(rows).toHaveCount(left - 1, { timeout: 20_000 });
  }
}

test.describe('signed-in delete person', () => {
  test.beforeEach(() => {
    test.skip(!demoLoginFromEnv(), 'E2E_EMAIL and E2E_PASSWORD are not set; signed-in delete person is skipped.');
  });

  test('signed-in: Delete Person removes a temp person and it stays gone after reload', async ({ page }) => {
    const lastName = `Delete${Date.now()}`;
    await signInWithDemoAccount(page);
    await openDemoTree(page);
    const treeUrl = page.url();

    try {
      await deleteTempPeople(page);
      const peopleCount = page.getByText(/^\d[\d,]* people$/);
      const before = await peopleCount.textContent();

      await page.getByRole('button', { name: 'Add Person' }).first().click();
      const addDialog = page.getByRole('dialog').filter({ hasText: 'Add Person to Tree' });
      await addDialog.getByLabel('First Name').fill(TEMP_FIRST);
      await addDialog.getByLabel('Last Name').fill(lastName);
      await addDialog.getByRole('button', { name: 'Add Person' }).click();
      await expect(addDialog).toBeHidden({ timeout: 20_000 });

      const row = page.getByRole('row').filter({ hasText: lastName });
      await expect(row).toBeVisible({ timeout: 20_000 });
      await row.getByRole('link', { name: new RegExp(lastName) }).click();
      await expect(page).toHaveURL(/\/person\//);

      await page.getByRole('button', { name: 'Delete Person' }).click();
      const confirm = page.getByRole('dialog').filter({ hasText: 'Delete Person' });
      await expect(confirm).toContainText(`${TEMP_FIRST} ${lastName}`);
      await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(page).toHaveURL(/\/tree\//, { timeout: 30_000 });

      await page.reload();
      await openPeopleTab(page);
      await expect(page.getByRole('row').filter({ hasText: lastName })).toHaveCount(0);
      for (const name of ['Bob', 'Carol', 'Annie']) {
        await expect(page.getByRole('row', { name: new RegExp(`\\b${name}\\b`) })).toBeVisible();
      }
      await expect(peopleCount).toHaveText(before ?? '');
    } finally {
      // Leave the QA tree as it was even if an assertion failed midway.
      await page.goto(treeUrl);
      await deleteTempPeople(page).catch(() => undefined);
    }
  });
});
