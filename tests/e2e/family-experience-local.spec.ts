import { expect, test, type Page, type Route } from '@playwright/test';
import { demoLoginFromEnv, signInWithDemoAccount } from './helpers/auth';

/**
 * The family book, an interview with a relative, and a children's storybook.
 * The tree, credits, storage, and the microphone path are real, on the
 * emulators and the browser's test tone; the models are stand-ins
 * (AI_FAKE_MODEL=1), and what they write calls itself a test.
 */
test.use({ permissions: ['microphone'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

/** Speech that finishes at once: test browsers have no voices. */
const quickVoice = (page: Page) => page.addInitScript(() => {
  const said: string[] = [];
  Object.assign(window, { said });
  Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [], cancel: () => undefined, speak: (u: SpeechSynthesisUtterance) => { said.push(u.text); setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent), 60); } } });
});

test('a family reads its book, interviews a relative, and makes a storybook', async ({ page }) => {
  test.skip(!demoLoginFromEnv(), 'E2E_EMAIL and E2E_PASSWORD are not set.');
  test.setTimeout(180_000);
  await quickVoice(page);
  await signInWithDemoAccount(page);
  const storage = process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? '127.0.0.1:9199';
  await page.route('https://firebasestorage.googleapis.com/**', async (route: Route) => {
    const url = new URL(route.request().url());
    const reply = await fetch(`http://${storage}${url.pathname}${url.search}`);
    await route.fulfill({ status: reply.status, contentType: reply.headers.get('content-type') ?? 'image/png', headers: { 'Access-Control-Allow-Origin': '*' }, body: Buffer.from(await reply.arrayBuffer()) });
  });

  // A small tree: two people who have died, and one who has not.
  await page.getByRole('button', { name: 'Research a family' }).click();
  await page.getByRole('button', { name: 'Add what you have' }).click();
  await page.waitForURL(/\/tree\/.+\/add$/);
  const treePath = new URL(page.url()).pathname.replace(/\/add$/, '');
  await page.getByRole('textbox', { name: 'What you remember' }).fill('My father Theodore Harrow was born in 1882 in Dunmore. Theodore Harrow married Clara Voss. Edith Harrow was born in 1941 in Dunmore.');
  await page.getByRole('button', { name: 'Read this' }).click();
  await page.getByRole('button', { name: 'Save to the tree' }).click({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Saved' })).toBeVisible({ timeout: 30_000 });

  // The book tells about those who have died, and only them.
  await page.goto(`${treePath}/family`);
  await page.getByRole('link', { name: /Family book/ }).click();
  const chapter = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Theodore Harrow', level: 2 }) }).last();
  await expect(chapter).toContainText('Dunmore', { timeout: 30_000 });
  await expect(page.getByText('left out')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Edith');
  await chapter.getByRole('button', { name: 'Listen' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeHidden({ timeout: 20_000 });
  expect((await page.evaluate(() => (window as unknown as { said: string[] }).said)).join(' ')).toContain('Dunmore');
  await chapter.getByRole('button', { name: /natural voice/ }).click();
  await chapter.getByRole('button', { name: 'Make it' }).click();
  await expect(chapter.locator('audio')).toBeVisible({ timeout: 30_000 });
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeHidden();
  await expect(chapter).toBeVisible();
  await page.emulateMedia({ media: 'screen' });

  // An interview, spoken and typed.
  await page.goto(`${treePath}/ask`);
  await page.getByRole('button', { name: /Edith Harrow/ }).click();
  await expect(page.getByText('What was your father’s full name?')).toBeVisible();
  await page.getByRole('button', { name: 'Start the interview' }).click();
  await page.getByRole('button', { name: 'Record the answer' }).click();
  await page.waitForTimeout(2000);
  // Going on while it records must not lose the answer, or give it to the next question.
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByPlaceholder('Or write it here').fill('My father Walter Harrow was born in 1910 in Dunmore.');
  await expect.poll(() => page.evaluate(() => Object.values(localStorage).join(' '))).toMatch(/Test recording[\s\S]*Walter|Walter[\s\S]*Test recording/);
  await page.reload();
  await page.getByRole('button', { name: /Edith Harrow/ }).click();
  await page.getByRole('button', { name: 'Go on with the interview' }).click();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('textbox')).toHaveCount(2);
  await expect(page.getByRole('textbox').first()).not.toHaveValue(/Walter/);
  await page.getByRole('button', { name: 'Find people and facts' }).click();
  await page.waitForURL(/\/add$/);
  await expect(page.getByText('Walter Harrow').filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });

  // A storybook that says what it is, and can be kept and deleted.
  await page.goto(`${treePath}/storybook`);
  await expect(page.getByRole('button', { name: /Edith/ })).toHaveCount(0);
  await page.getByRole('button', { name: /Theodore Harrow/ }).click();
  await page.getByRole('button', { name: 'Make the storybook' }).click();
  await expect(page.getByRole('button', { name: 'Keep this storybook' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('No picture')).toHaveCount(0);
  await page.getByRole('button', { name: 'Keep this storybook' }).click();
  await page.waitForURL(/storybook\?book=/, { timeout: 30_000 });
  await expect(page.getByText('A made-up story about a real person. Words and pictures by AI.')).toBeVisible();
  const truth = page.locator('section', { has: page.getByRole('heading', { name: 'What is true?' }) });
  await expect(truth).toContainText('Dunmore');
  await expect(truth).not.toContainText('Atlantis');
  await expect(truth).toContainText('Pepperpot');
  await page.goto(`${treePath}/family`);
  await page.getByRole('link', { name: 'Theodore and the lost button' }).click();
  await page.getByRole('button', { name: 'Delete this storybook' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await page.waitForURL(/\/family$/);
  await expect(page.getByText('Theodore and the lost button')).toHaveCount(0);
});
