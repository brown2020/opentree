import { expect, test } from '@playwright/test';
import { demoLoginFromEnv, signInWithDemoAccount } from './helpers/auth';

test('login form validates an empty submit', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByText('Please enter a valid email address')).toBeVisible();
  await expect(page.getByText('Password is required')).toBeVisible();
});

test('forgot-password form is reachable', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page).toHaveURL(/\/forgot-password/);
  await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send reset link' })).toBeVisible();
  // Do not submit: that would send a reset email.
});

test('signup form fields are present and are not submitted', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Name').fill('QA');
  await page.getByLabel('Email').fill('qa-not-submitted@example.com');
  await expect(page.getByRole('button', { name: 'Create Account' })).toBeVisible();
  // Do not click Create Account.
});

test('settings or add-person form is reachable once signed in', async ({ page }) => {
  test.skip(
    !demoLoginFromEnv(),
    'E2E_EMAIL and E2E_PASSWORD are not set; signed-in tests are skipped.',
  );
  await signInWithDemoAccount(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'New Tree' }).click();
  // CreateTreeModal: assert the form, do not create a tree on every run.
  await expect(page.getByLabel(/tree name/i).or(page.getByRole('textbox').first())).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
});
