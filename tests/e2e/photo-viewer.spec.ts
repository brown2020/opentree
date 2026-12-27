import { expect, test, type Locator, type Page } from '@playwright/test';
import { demoLoginFromEnv, openDemoTree, signInWithDemoAccount } from './helpers/auth';

/**
 * Regression for the photo viewer: its full-screen "close" backdrop used to
 * paint over the image and buttons, so a real mouse click on Delete or
 * Set as Profile closed the viewer instead. Works on one photo of Bob in the
 * QA tree: the local seed's "E2E viewer photo" (Firestore rules refuse the
 * emulator's own download URLs, so the app can't record uploads there), or
 * otherwise a synthetic 1x1 PNG uploaded through the app. Drives every viewer
 * control with mouse, touch, and keyboard, then deletes that photo (also on
 * failure).
 */
const SEEDED_CAPTION = 'E2E viewer photo';
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test.use({ viewport: { width: 1440, height: 900 }, hasTouch: true });

function tiles(page: Page): Locator {
  return page.getByRole('button', { name: /^(View photo|E2E viewer photo)$/ });
}

function viewer(page: Page): Locator {
  return page.locator('[data-photo-lightbox]');
}

/** The topmost element at the control's center must be the control itself, not an overlay. */
async function expectReceivesPointer(control: Locator): Promise<void> {
  await expect(control).toBeVisible();
  const hitsControl = await control.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return !!hit && el.contains(hit);
  });
  expect(hitsControl, `${await control.textContent()} is covered by another element`).toBe(true);
}

async function openPhotosOfBob(page: Page): Promise<void> {
  await openDemoTree(page);
  await page.getByRole('tab', { name: /^people$/i }).click();
  const bob = page.getByRole('row', { name: /\bBob\b/ });
  await expect(bob).toBeVisible({ timeout: 20_000 });
  await bob.getByRole('link', { name: /Bob/ }).first().click();
  await expect(page).toHaveURL(/\/person\//);
  const url = new URL(page.url());
  await page.goto(`${url.pathname}/photos${url.search}`);
  await expect(page.getByText(/Drag & drop files here/)).toBeVisible({ timeout: 20_000 });
}

async function openNewestPhoto(page: Page): Promise<Locator> {
  await tiles(page).first().click();
  const dialog = viewer(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe('signed-in photo viewer', () => {
  test.beforeEach(() => {
    test.skip(!demoLoginFromEnv(), 'E2E_EMAIL and E2E_PASSWORD are not set; signed-in photo viewer is skipped.');
  });

  test('signed-in: viewer controls work with mouse, touch, and keyboard; backdrop, close, and Escape close it', async ({
    page,
  }) => {
    await signInWithDemoAccount(page);
    await openPhotosOfBob(page);
    await expect(page.getByText(/^No photos yet/).or(tiles(page).first())).toBeVisible({ timeout: 20_000 });
    const useSeeded = (await page.getByRole('button', { name: SEEDED_CAPTION }).count()) > 0;
    const before = await tiles(page).count();
    let pending = useSeeded;

    try {
      if (!useSeeded) {
        await page.locator('input[type="file"]').setInputFiles({
          name: 'e2e-photo-viewer.png',
          mimeType: 'image/png',
          buffer: PNG_1X1,
        });
        const uploadError = page.getByText(/Couldn't upload|was refused/);
        await expect(tiles(page).nth(before).or(uploadError)).toBeVisible({ timeout: 30_000 });
        await expect(uploadError).toHaveCount(0);
        await expect(tiles(page)).toHaveCount(before + 1);
        pending = true;
      }
      const after = await tiles(page).count();

      let dialog = await openNewestPhoto(page);
      const setAsProfile = dialog.getByRole('button', { name: 'Set as Profile' });
      const deleteButton = dialog.getByRole('button', { name: 'Delete', exact: true });
      const closeButton = dialog.getByRole('button', { name: 'Close photo' });
      await expectReceivesPointer(setAsProfile);
      await expectReceivesPointer(deleteButton);
      await expectReceivesPointer(closeButton);

      // Mouse: Delete opens the confirmation; Cancel returns to the viewer.
      const box = (await deleteButton.boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      const confirm = page.getByRole('dialog').filter({ hasText: 'Delete Photo' });
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: 'Cancel' }).click();
      await expect(confirm).toBeHidden();
      await expect(dialog).toBeVisible();

      // Escape closes the viewer.
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();

      // Touch: Set as Profile takes effect and the viewer stays open.
      dialog = await openNewestPhoto(page);
      await setAsProfile.tap();
      await expect(setAsProfile).toBeHidden();
      await expect(dialog.getByRole('alert')).toHaveCount(0);
      await expect(dialog).toBeVisible();

      // Clicking the backdrop beside the photo closes the viewer.
      await page.mouse.click(20, 450);
      await expect(dialog).toBeHidden();

      // Keyboard: Enter on Delete opens the confirmation, Escape dismisses only
      // the confirmation, and the close button closes the viewer.
      dialog = await openNewestPhoto(page);
      await expect(closeButton).toBeFocused();
      await deleteButton.focus();
      await page.keyboard.press('Enter');
      await expect(confirm).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(confirm).toBeHidden();
      await expect(dialog).toBeVisible();
      await closeButton.click();
      await expect(dialog).toBeHidden();

      // Touch: Delete and confirm removes the photo and closes the viewer.
      dialog = await openNewestPhoto(page);
      await deleteButton.tap();
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(tiles(page)).toHaveCount(after - 1, { timeout: 30_000 });
      pending = false;
      await expect(dialog).toBeHidden();
      await expect(page.getByText(/Couldn't delete/)).toHaveCount(0);
    } finally {
      // Remove the test photo even if an assertion failed midway.
      const remaining = await tiles(page).count();
      if (pending && remaining > 0) {
        await (async () => {
          await page.keyboard.press('Escape');
          await page.keyboard.press('Escape');
          if (!(await viewer(page).isVisible())) await tiles(page).first().click({ timeout: 5_000 });
          await viewer(page).getByRole('button', { name: 'Delete', exact: true }).click({ timeout: 5_000 });
          await page
            .getByRole('dialog')
            .filter({ hasText: 'Delete Photo' })
            .getByRole('button', { name: 'Delete', exact: true })
            .click({ timeout: 5_000 });
          await expect(tiles(page)).toHaveCount(remaining - 1, { timeout: 30_000 });
        })().catch(() => undefined);
      }
    }
  });
});
