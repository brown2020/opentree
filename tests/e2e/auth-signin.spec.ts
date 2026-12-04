import { expect, test } from '@playwright/test';
import { demoLoginFromEnv, signInWithDemoAccount } from './helpers/auth';

test('login page shows email and password fields', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute(
    'href',
    '/forgot-password',
  );
  await expect(page.getByRole('link', { name: 'Sign up' })).toHaveAttribute('href', '/signup');
});

test('signup page renders without submitting', async ({ page }) => {
  await page.goto('/signup');
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await expect(page.getByLabel('Name')).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Confirm Password')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create Account' })).toBeVisible();
  // Do not submit: this must not create an account.
});

test('unauthenticated visitor is sent to login from the dashboard', async ({ page }) => {
  await page.goto('/settings');
  await expect(page).toHaveURL(/\/login/);
});

test('demo account can sign in with email and password', async ({ page }) => {
  test.skip(
    !demoLoginFromEnv(),
    'E2E_EMAIL and E2E_PASSWORD are not set; signed-in tests are skipped.',
  );
  await signInWithDemoAccount(page);
  await expect(page).not.toHaveURL(/\/login/);
  await expect(
    page.getByRole('heading', { level: 1 }).or(page.getByRole('button', { name: 'New Tree' })).first(),
  ).toBeVisible();
});
