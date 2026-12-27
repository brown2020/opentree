import { deflateSync } from 'node:zlib';
import { expect, test, type Page, type Route } from '@playwright/test';
import { demoLoginFromEnv, signInWithDemoAccount } from './helpers/auth';

/**
 * What a family brings, from words and files to people, documents, and
 * photos, and back again with Undo. Storage, credits, checks, and database
 * writes are real, on the emulators; only the model that reads is a stand-in
 * (AI_FAKE_MODEL=1), and its answers call themselves test readings.
 */

/** Noise, so that the picture is too large for the stand-in to take it for its small test photograph. */
function png(size: number): Buffer {
  const crc = (data: Buffer) => { let c = ~0; for (const byte of data) { c ^= byte; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const chunk = (type: string, data: Buffer) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header[8] = 8;
  const rows = Buffer.concat(Array.from({ length: size }, (_, y) => Buffer.from([0, ...Array.from({ length: size }, (_, x) => (x * 73 + y * 151 + ((x * y) % 97) * 31) % 256)])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const save = (page: Page) => page.getByRole('button', { name: 'Save to the tree' });
const saved = (page: Page) => page.locator('section', { has: page.getByRole('heading', { name: 'Saved' }) });

test('memories, a letter, and a photo become part of the tree, and can be undone', async ({ page }) => {
  test.skip(!demoLoginFromEnv(), 'E2E_EMAIL and E2E_PASSWORD are not set.');
  test.setTimeout(150_000);
  await signInWithDemoAccount(page);
  await page.route('**/api/research/lookup', (route) => route.fulfill({ json: { people: [], records: [], leads: [] } }));
  // Pictures are stored under the production host name, which the emulator answers for here.
  const storage = process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? '127.0.0.1:9199';
  const picture = async (route: Route, address: string) => {
    const url = new URL(address);
    const reply = await fetch(`http://${storage}${url.pathname}${url.search}`);
    await route.fulfill({ status: reply.status, contentType: reply.headers.get('content-type') ?? 'image/png', headers: { 'Access-Control-Allow-Origin': '*' }, body: Buffer.from(await reply.arrayBuffer()) });
  };
  await page.route('https://firebasestorage.googleapis.com/**', (route) => picture(route, route.request().url()));
  await page.route('**/_next/image?*', (route) => {
    const source = new URL(route.request().url()).searchParams.get('url');
    return source?.startsWith('https://firebasestorage') ? picture(route, source) : route.continue();
  });

  await page.getByRole('button', { name: 'Research a family' }).click();
  await page.getByRole('button', { name: 'Add what you have' }).click();
  await page.waitForURL(/\/tree\/.+\/add$/);
  const treePath = new URL(page.url()).pathname.replace(/\/add$/, '');

  // Words.
  await page.getByRole('textbox', { name: 'What you remember' }).fill('My father Theodore Harrow was born in 1882 in Dunmore. Theodore Harrow married Clara Voss.');
  await page.getByRole('button', { name: 'Read this' }).click();
  await expect(page.getByText('Theodore Harrow married Clara Voss').last()).toBeVisible({ timeout: 30_000 });
  await save(page).click();
  await expect(saved(page).getByRole('link', { name: 'Theodore Harrow' })).toBeVisible({ timeout: 30_000 });

  // A letter and a portrait.
  await page.locator('input[type=file]').setInputFiles([
    { name: 'letter.png', mimeType: 'image/png', buffer: png(120) },
    { name: 'portrait.png', mimeType: 'image/png', buffer: png(8) },
  ]);
  await page.getByRole('button', { name: 'Read these 2' }).click();
  const letter = page.getByRole('region', { name: 'Look at Test letter from Ruth' });
  await expect(letter).toBeVisible({ timeout: 30_000 });
  await save(page).click();
  const photo = page.getByRole('region', { name: 'Look at Test photograph' });
  await expect(photo).toBeVisible({ timeout: 30_000 });
  await photo.getByRole('button', { name: 'Choose someone' }).click();
  await photo.getByPlaceholder(/search/i).fill('Silas');
  await photo.getByRole('option', { name: /Silas Harrow/ }).or(photo.getByRole('button', { name: /Silas Harrow/ })).first().click();
  await save(page).click();
  await expect(saved(page).getByRole('link', { name: 'Silas Harrow' })).toHaveCount(2, { timeout: 30_000 });

  // The photo can be restored, and the original stays.
  await saved(page).getByRole('link', { name: 'Silas Harrow' }).last().click();
  await page.waitForURL(/\/person\//);
  await page.getByRole('button', { name: 'Photos', exact: true }).click();
  const tiles = page.getByRole('button', { name: /Test photograph/ });
  await expect(tiles).toHaveCount(1, { timeout: 20_000 });
  await tiles.first().click();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Restore this photo' });
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(dialog.getByRole('slider')).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Keep both photos' }).click();
  await expect(tiles).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByRole('button', { name: /restored with AI/ })).toHaveCount(1);

  // Everything read here can be taken back later, too.
  await page.goto(`${treePath}/add`);
  await page.getByText(/^Added before/).click();
  for (let left = 3; left > 0; left--) {
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(left, { timeout: 30_000 });
    await page.getByRole('button', { name: 'Undo' }).first().click();
  }
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0, { timeout: 30_000 });
});
