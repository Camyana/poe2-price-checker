import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(__dirname, '..');
let app: ElectronApplication;

test.beforeEach(async () => {
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, POE2PC_E2E: '1', POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')) },
  });
  await expect
    .poll(() => app.evaluate(() => !!(globalThis as { __poe2pc?: { revealLines?: unknown } }).__poe2pc?.revealLines), { timeout: 15_000 })
    .toBe(true);
});

test.afterEach(async () => {
  await app?.close();
});

/**
 * OCR lines as Windows OCR reads a real Well of Souls screenshot (a sceptre,
 * three "Allies in your Presence" options), in screen pixels. The real
 * screen capture + OCR only runs on Windows; this feeds its output.
 */
const SCEPTRE_REVEAL = [
  { text: 'THE WELL OF SOULS', x: 622, y: 285, width: 190, height: 22 },
  { text: 'ALLIES IN YOUR PRESENCE DEAL 18 TO 28 ADDED ATTACK FIRE', x: 398, y: 684, width: 637, height: 24 },
  { text: 'DAMAGE', x: 672, y: 714, width: 89, height: 20 },
  { text: 'ALLIES IN YOUR PRESENCE DEAL 2 TO 4 ADDED ATTACK', x: 435, y: 792, width: 562, height: 24 },
  { text: 'PHYSICAL DAMAGE', x: 619, y: 822, width: 194, height: 22 },
  { text: 'ALLIES IN YOUR PRESENCE DEAL 51% INCREASED DAMAGE', x: 418, y: 915, width: 595, height: 24 },
  { text: 'CONFIRM', x: 664, y: 1006, width: 101, height: 20 },
];

async function revealPage(): Promise<Page> {
  const find = () => app.windows().find((w) => w.url().includes('/reveal/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  const page = find()!;
  await page.waitForLoadState('domcontentloaded');
  return page;
}

test('puts a tier badge beside each Well of Souls option', async () => {
  await app.evaluate(async (_e, lines) => {
    await (globalThis as unknown as { __poe2pc: { revealLines(l: unknown): Promise<void> } }).__poe2pc.revealLines(lines);
  }, SCEPTRE_REVEAL);
  const page = await revealPage();

  const badges = page.locator('.reveal-badge');
  await expect(badges).toHaveCount(3);
  await expect(badges.nth(0).locator('.tier')).toHaveText('T3/9');
  await expect(badges.nth(1).locator('.tier')).toHaveText('T8-9/9');
  await expect(badges.nth(1)).toContainText('Roll fits two tiers');
  await expect(badges.nth(2).locator('.tier')).toHaveText('T6/8');
  await expect(page.locator('.reveal-caption')).toContainText('Sceptre');

  // Each badge sits on its option's row, to the right of the text.
  const box = await badges.nth(2).boundingBox();
  expect(box!.x).toBeGreaterThan(1035);
  expect(Math.abs(box!.y + box!.height / 2 - 927)).toBeLessThan(4);

  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  // Transparent PNG, so it can be laid over a game screenshot.
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'reveal-badges.png'), omitBackground: true });
});

test('says so when no options are on screen', async () => {
  await app.evaluate(async () => {
    await (globalThis as unknown as { __poe2pc: { revealLines(l: unknown): Promise<void> } }).__poe2pc.revealLines([]);
  });
  const page = await revealPage();
  await expect(page.locator('.reveal-message')).toContainText('No reveal options found');
});

test('shows a small in-progress pill by the cursor, then the result replaces it', async () => {
  type Hooks = { __poe2pc: { revealBusy(c: unknown): Promise<void>; revealLines(l: unknown): Promise<void> } };
  await app.evaluate(async (_e, cursor) => {
    await (globalThis as unknown as Hooks).__poe2pc.revealBusy(cursor);
  }, { x: 500, y: 300 });
  const page = await revealPage();

  const pill = page.locator('.reveal-busy');
  await expect(pill).toContainText('Checking…');
  await expect(pill).toContainText('cancels');
  await expect(pill.locator('.spinner')).toBeVisible();
  // Below-right of the pointer.
  const box = await pill.boundingBox();
  expect(box!.x).toBeGreaterThan(500);
  expect(box!.y).toBeGreaterThan(300);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 200)));
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'reveal-busy.png'), omitBackground: true, clip: { x: box!.x - 10, y: box!.y - 10, width: box!.width + 20, height: box!.height + 20 } });

  await app.evaluate(async (_e, lines) => {
    await (globalThis as unknown as Hooks).__poe2pc.revealLines(lines);
  }, SCEPTRE_REVEAL);
  await expect(page.locator('.reveal-badge')).toHaveCount(3);
  await expect(pill).toHaveCount(0);
});
