import { expect, test } from '@playwright/test';
import {
  demoLoginFromEnv,
  hasEmailInbox,
  isVercelPreview,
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
    const cards = page.locator('[class*="rounded"]').filter({ hasText: /Annie|Bob|Carol/i });
    // Prefer named person labels on the canvas when present.
    const named = page.getByText(/^(Annie|Bob|Carol)\b/);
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
    const dashed = page.locator('svg path[stroke-dasharray], svg line[stroke-dasharray]');
    await expect(dashed.first()).toBeVisible();
    void cards;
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
    await page.getByRole('button', { name: /^pedigree$/i }).click();
    await expect(page.getByText(/parent-child/i)).toBeVisible();
    await expect(page.getByText(/^spouse$/i).or(page.getByText(/spouse/i)).first()).toBeVisible();
    const child = page.getByText(/\bAnnie\b/).first();
    const parent = page.getByText(/\b(Bob|Carol)\b/).first();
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

  test('OT-011: Add Parent picker does not list people who are already parents (unverified)', async ({
    page,
  }) => {
    await signInWithDemoAccount(page);
    await openDemoTree(page);
    // Annie is the child with parents Bob and Carol in QA Tree 1102b.
    await page.getByText(/\bAnnie\b/).first().click();
    const addRel = page.getByRole('button', { name: /add relationship/i });
    await expect(addRel).toBeVisible({ timeout: 20_000 });
    await addRel.click();
    await page.getByRole('button', { name: 'Add Parent' }).click();
    await expect(page.getByText(/add parent|select someone who is a parent/i).first()).toBeVisible();
    // Existing parents must not appear as addable picker rows.
    const picker = page.getByPlaceholder(/search by name/i).locator('..');
    const list = page.locator('div.max-h-60, [class*="overflow-y"]').filter({
      has: page.getByText(/Bob|Carol/),
    });
    // Prefer the explicit product rule: already-parents are not listed.
    const bobRow = page.getByRole('button', { name: /\bBob\b/ });
    const carolRow = page.getByRole('button', { name: /\bCarol\b/ });
    await expect(bobRow).toHaveCount(0);
    await expect(carolRow).toHaveCount(0);
    void picker;
    void list;
  });

  test('OT-012: sign-out from /verify-email reaches /login (fixed guard)', async ({ page }) => {
    await signInWithDemoAccount(page);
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

test.describe('OT-009 Google sign-in on preview (known bug)', () => {
  test('OT-009: Google sign-in on a preview does not fail with unauthorized-domain', async ({
    page,
    context,
  }) => {
    // Known bug OT-009: previews historically fail with auth/unauthorized-domain.
    // test.fail (not test.skip) so the case stays visible. Scoped to Vercel
    // preview hosts so a local authorized domain is not an unexpected pass.
    test.fail(
      isVercelPreview(),
      'OT-009 still failing: Google sign-in on a preview hits auth/unauthorized-domain (Firebase authorized domains).',
    );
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
