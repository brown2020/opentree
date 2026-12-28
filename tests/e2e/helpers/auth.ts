import { expect, type Page } from '@playwright/test';

/**
 * Demo credentials come only from environment variables.
 * Never hard-code, print, or log their values.
 */
export function demoLoginFromEnv(): { email: string; password: string } | null {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  if (!email || !password) return null;
  return { email, password };
}

export function requireDemoLogin(): { email: string; password: string } {
  const login = demoLoginFromEnv();
  if (!login) {
    throw new Error(
      'E2E_EMAIL and E2E_PASSWORD must be set (GitHub Actions secrets or a local env file that is not committed).',
    );
  }
  return login;
}

export async function signInWithDemoAccount(
  page: Page,
  options: { allowUnverified?: boolean } = {},
): Promise<void> {
  const { email, password } = requireDemoLogin();
  await page.goto('/login');
  await expect(page.getByLabel('Email')).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign In' }).click();
  // The form and the guest guard can both leave the page; waitForURL fails when the second cancels the first.
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
  if (!options.allowUnverified) {
    // The app holds unverified accounts on /verify-email, so every signed-in page would time out.
    await Promise.race([
      page.waitForURL((url) => url.pathname.startsWith('/verify-email'), { timeout: 15_000 }),
      page.locator('header button[aria-haspopup="true"]').waitFor({ state: 'visible', timeout: 15_000 }),
    ]).catch(() => undefined);
    if (new URL(page.url()).pathname.startsWith('/verify-email')) {
      throw new Error(
        'The E2E account (E2E_EMAIL) has not verified its email address, so the app keeps it on /verify-email. ' +
          'Mark it verified (Firebase console → Authentication → the user) or complete the verification link, then re-run.',
      );
    }
  }
}

export function isVercelPreview(): boolean {
  const base = process.env.PLAYWRIGHT_BASE_URL ?? '';
  return /\.vercel\.app/i.test(base);
}

export function hasEmailInbox(): boolean {
  return Boolean(process.env.E2E_MAILBOX);
}

/** Open the demo tree without creating a new one. Prefers E2E_TREE_ID, then the QA tree name. */
export async function openDemoTree(page: Page): Promise<void> {
  const treeId = process.env.E2E_TREE_ID;
  if (treeId) {
    await page.goto(`/tree/${treeId}`);
    await expect(page).toHaveURL(/\/tree\//);
    return;
  }
  await page.goto('/dashboard');
  // An unset Actions secret arrives as an empty string, so fall back on empty too.
  const name = process.env.E2E_TREE_NAME || 'QA Tree 1102b';
  const treeLink = page.getByRole('link', { name: new RegExp(name, 'i') });
  // The dashboard loads its trees asynchronously, so wait for the link instead of counting once.
  await treeLink.first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
  if ((await treeLink.count()) === 0) {
    throw new Error(
      `No tree named "${name}" was visible. Set E2E_TREE_ID or E2E_TREE_NAME (values stay in env; do not commit them).`,
    );
  }
  await treeLink.first().click();
  await expect(page).toHaveURL(/\/tree\//);
}

export async function signOutFromHeader(page: Page): Promise<void> {
  await page.locator('header button[aria-haspopup="true"]').click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
}
