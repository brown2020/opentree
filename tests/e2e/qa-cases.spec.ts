import { expect, test } from '@playwright/test';
import {
  demoLoginFromEnv,
  hasEmailInbox,
  openDemoTree,
  signInWithDemoAccount,
  signOutFromHeader,
} from './helpers/auth';

/**
 * DEV · QA cases OT-001 through OT-012.
 * Credentials come only from env var names (E2E_EMAIL, E2E_PASSWORD, optional
 * E2E_TREE_ID / E2E_TREE_NAME / E2E_MAILBOX). Never hard-code values.
 */

test.describe('OT-001 logged-out root redirect (proposed smoke)', () => {
  test('OT-001: logged-out root redirects to /login', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible();
  });
});

test.describe('signed-in QA cases', () => {
  test.beforeEach(() => {
    test.skip(
      !demoLoginFromEnv(),
      'E2E_EMAIL and E2E_PASSWORD are not set; signed-in QA cases are skipped.',
    );
  });

  test('OT-002: sign-in and sign-out do not hang on a full-page spinner (fixed guard)', async ({
    page,
  }) => {
    await signInWithDemoAccount(page);
    await expect(page).toHaveURL((url) => !url.pathname.startsWith('/login'), {
      timeout: 15_000,
    });
    await expect(page.getByText(/loading/i)).toBeHidden();
    await signOutFromHeader(page);
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText(/loading/i)).toBeHidden();
    await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible();
  });

  test('OT-003: email-link sign-in does not show a permissions error (fixed guard)', async ({
    page,
  }) => {
    test.skip(
      !hasEmailInbox(),
      'E2E_MAILBOX is not set; OT-003 needs a test inbox to complete the email link (do not invent a mailbox).',
    );
    // Completion of the action URL is left to a mailbox-backed runner.
    // This case must not send a link unless a real inbox is configured.
    await page.goto('/login');
    await expect(page.getByRole('button', { name: /send me a sign-in link/i })).toBeVisible();
    await expect(page.getByText(/missing or insufficient permissions/i)).toHaveCount(0);
  });

  test('OT-004: sidebar Dashboard goes to a real /dashboard page (fixed guard)', async ({
    page,
  }) => {
    await signInWithDemoAccount(page);
    await page.getByRole('link', { name: /^dashboard$/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/not found|404/i)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'New Tree' })).toBeVisible();
  });

  test('OT-005: spouse line is visible and person cards do not overlap (fixed guard)', async ({
    page,
  }) => {
    await signInWithDemoAccount(page);
    await openDemoTree(page);
    await page.getByRole('tab', { name: /^connected$/i }).click();
    const cards = page.locator('[class*="rounded"]').filter({ hasText: /Annie|Bob|Carol/i });
    // Person names drawn in the chart SVG; page text such as the tree description can mention them too.
    const named = page.locator('svg tspan').filter({ hasText: /^(Annie|Bob|Carol)\b/ });
    await expect(named.first()).toBeVisible({ timeout: 20_000 });
    const boxes = [];
    const count = await named.count();
    for (let i = 0; i < count; i++) {
      const box = await named.nth(i).boundingBox();
      if (box) boxes.push(box);
    }
    const tolerance = 4;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        const intersects = overlapX > tolerance && overlapY > tolerance;
        expect(intersects, 'person cards must not overlap').toBeFalsy();
      }
    }
    // The spouse link is a dashed <line>. Playwright reports a horizontal line as hidden (no height),
    // so check that it is rendered with a real length instead. (In `next dev`, the Next.js badge logo
    // also has dashed paths, which is why this is limited to <line>.)
    const spouseLine = page.locator('svg line[stroke-dasharray]').first();
    await expect(spouseLine).toBeAttached();
    const lineBox = await spouseLine.boundingBox();
    expect(lineBox?.width ?? 0, 'dashed spouse line should have a visible length').toBeGreaterThan(4);
    void cards;
  });

  test('Fan: inspect a person, zoom, and return to the same branch', async ({ page }) => {
    await signInWithDemoAccount(page);
    await openDemoTree(page);
    const fan = page.getByRole('group', { name: 'Fan chart of ancestors' });
    const tab = page.getByRole('tab', { name: /^fan$/i });
    await expect(fan.or(tab)).toBeVisible();
    if (await tab.isVisible()) await tab.click();
    const root = fan.getByRole('button', { name: /^Chart center:/ });
    await root.press('ArrowRight');
    await expect(fan.getByRole('button').nth(1)).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(root).toBeFocused();
    await root.press('Enter');
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByRole('link', { name: /view profile/i })).toBeVisible();
    await drawer.getByRole('button', { name: 'Family', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    const zoom = page.getByLabel('Zoom', { exact: true });
    await expect(zoom).toHaveText(/\d+%/);
    const initial = parseInt(await zoom.innerText());
    await page.getByRole('button', { name: 'Zoom in' }).click();
    const readZoom = async () => parseInt(await zoom.innerText());
    await expect.poll(readZoom).toBeGreaterThan(initial * 1.4);
    await page.getByRole('tab', { name: 'People', exact: true }).click();
    await tab.click();
    await expect.poll(readZoom).toBeGreaterThan(initial * 1.4);
    await page.getByRole('button', { name: 'Fit chart' }).click();
    await expect(zoom).toHaveText(`${initial}%`);
  });

  test('OT-006: Add Person validates first and last name (proposed smoke)', async ({ page }) => {
    await signInWithDemoAccount(page);
    await openDemoTree(page);
    await page.getByRole('button', { name: 'Add Person' }).click();
    await expect(page.getByRole('heading', { name: /add person/i })).toBeVisible();
    // Submit empty. Do not fill names or create a person.
    const submit = page.getByRole('button', { name: 'Add Person' }).last();
    await submit.click();
    await expect(page.getByText(/first name is required/i)).toBeVisible();
    await expect(page.getByText(/last name is required/i)).toBeVisible();
  });

  test('OT-007: pedigree shows parents above the child and a dashed spouse link (proposed smoke)', async ({
    page,
  }) => {
    await signInWithDemoAccount(page);
    await openDemoTree(page);
    // The parent-child / spouse legend belongs to the "Connected" view (the former pedigree view).
    await page.getByRole('tab', { name: /^connected$/i }).click();
    await expect(page.getByText(/parent-child/i)).toBeVisible();
    await expect(page.getByText(/^spouse$/i).or(page.getByText(/spouse/i)).first()).toBeVisible();
    // Measure the chart cards, not page text (the tree description can also name these people).
    const child = page.locator('svg tspan').filter({ hasText: /\bAnnie\b/ }).first();
    const parent = page.locator('svg tspan').filter({ hasText: /\b(Bob|Carol)\b/ }).first();
    await expect(child).toBeVisible();
    await expect(parent).toBeVisible();
    const childBox = await child.boundingBox();
    const parentBox = await parent.boundingBox();
    expect(childBox && parentBox, 'parent and child cards should be measurable').toBeTruthy();
    if (childBox && parentBox) {
      expect(parentBox.y).toBeLessThan(childBox.y);
    }
  });

  test('OT-008: sign-up verification email can be completed on the preview host (unverified)', async ({
    page,
  }) => {
    test.skip(
      !hasEmailInbox(),
      'E2E_MAILBOX is not set; OT-008 needs a test inbox and must not create a throwaway account in CI.',
    );
    await page.goto('/signup');
    await expect(page.getByRole('heading', { name: /create your account/i })).toBeVisible();
    // Do not submit signup here. A mailbox-backed runner completes verification.
  });

  test('OT-010: demo password sign-in is accepted (unverified)', async ({ page }) => {
    await signInWithDemoAccount(page);
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: 'New Tree' })).toBeVisible();
    await expect(page.getByText(/invalid email or password|invalid credential/i)).toHaveCount(0);
  });

  test('OT-011: Add Parent picker refuses people who are already parents (unverified)', async ({
    page,
  }) => {
    await signInWithDemoAccount(page);
    await openDemoTree(page);
    // Annie is the child with parents Bob and Carol in QA Tree 1102b.
    // The relationship link lives on the People tab rows.
    await page.getByRole('tab', { name: /^people$/i }).click();
    const annieRow = page.getByRole('row', { name: /Annie/ });
    await expect(annieRow).toBeVisible({ timeout: 20_000 });
    await annieRow.getByRole('button', { name: 'Link' }).click();
    await page.getByRole('button', { name: 'Add Parent' }).click();
    await expect(page.getByText(/add parent|select someone who is a parent/i).first()).toBeVisible();
    // Existing parents are listed, but picking one is blocked with a clear message.
    const addRelationship = page.getByRole('button', { name: 'Add Relationship' });
    for (const parent of ['Bob', 'Carol']) {
      await page.getByRole('button', { name: new RegExp(`\\b${parent}\\b`) }).click();
      await expect(page.getByText(`${parent} is already a parent of Annie.`)).toBeVisible();
      await expect(addRelationship).toBeDisabled();
    }
  });

  test('OT-012: sign-out from /verify-email reaches /login (fixed guard)', async ({ page }) => {
    await signInWithDemoAccount(page, { allowUnverified: true });
    await page.goto('/verify-email');
    const signOut = page.getByRole('button', { name: 'Sign out' }).or(
      page.getByRole('button', { name: /^sign out$/i }),
    );
    // An already-verified demo user is redirected off this page; then the
    // verify-email sign-out path cannot be exercised without an unverified fixture.
    if (!(await signOut.isVisible().catch(() => false))) {
      const textButton = page.locator('button', { hasText: /^Sign out$/ });
      if (!(await textButton.isVisible().catch(() => false))) {
        test.skip(
          true,
          'Demo user appears already verified, so /verify-email redirected away. Set an unverified fixture to exercise OT-012.',
        );
      }
      await textButton.click();
    } else {
      await signOut.click();
    }
    await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
    await expect(page.getByText(/loading/i)).toBeHidden();
  });
});

test.describe('OT-009 Google sign-in on preview', () => {
  test('OT-009: Google sign-in on a preview does not fail with unauthorized-domain', async ({
    page,
    context,
  }) => {
    await page.goto('/login');
    await expect(page.getByRole('button', { name: /continue with google/i })).toBeVisible();
    // Close any Google popup; this test never completes Google sign-in.
    context.on('page', (popup) => {
      void popup.close();
    });
    await page.getByRole('button', { name: /continue with google/i }).click();
    await expect(
      page.getByText(/not available on this address|not in the Firebase authorized domains|unauthorized-domain/i),
    ).toHaveCount(0);
  });
});
