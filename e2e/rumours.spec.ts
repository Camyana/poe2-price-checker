import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';

const root = join(__dirname, '..');
let server: MockTradeServer;
let app: ElectronApplication;

test.beforeEach(async () => {
  server = await startMockTradeServer();
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: server.url,
      POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')),
    },
  });
  await expect
    .poll(() => app.evaluate(() => !!(globalThis as { __poe2pc?: { rumourLines?: unknown } }).__poe2pc?.rumourLines), { timeout: 15_000 })
    .toBe(true);
});

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

type Line = { text: string; x: number; y: number; width: number; height: number };

/**
 * Windows OCR of a real Uncharted Waters panel (Dec 20 2026; the rumours
 * are "It's dry at least...", "Origin of the fall...", "End of the
 * circle..."), moved so its top left corner is at (x, y).
 */
function panel(x: number, y: number, middle = 'OriQiw of fall...'): Line[] {
  const at = (text: string, lx: number, ly: number, width: number, height: number) => ({ text, x: x + lx, y: y + ly, width, height });
  return [
    at('UNCHARTED WATERS', 114, 26, 330, 27),
    at('USE A LOGBOOK TO CHART THE AREA', 97, 82, 366, 19),
    at('ISLAND RUMOURS', 183, 126, 196, 22),
    at('Its at least...', 189, 171, 179, 25),
    at(middle, 181, 216, 195, 31),
    at('Ebd of die circle...', 185, 267, 187, 29),
    at('REQUIRES:', 217, 322, 125, 26),
    at('Expedition Logbook', 187, 364, 235, 27),
  ];
}

async function showRumours(lines: Line[]): Promise<Page> {
  const shown = await app.evaluate(async (_e, l) => {
    return (globalThis as unknown as { __poe2pc: { rumourLines(l: unknown): Promise<boolean> } }).__poe2pc.rumourLines(l);
  }, lines);
  expect(shown).toBe(true);
  const find = () => app.windows().find((w) => w.url().includes('/reveal/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  return find()!;
}

test('says what each Island Rumour leads to, beside the panel', async () => {
  const page = await showRumours(panel(300, 150));
  const tags = page.locator('.reveal-badge.rumour');
  await expect(tags).toHaveCount(3);
  await expect(tags.nth(0)).toContainText("Woodman's Lockers");
  await expect(tags.nth(0)).toContainText('Sloughed Gully');
  await expect(tags.nth(0).locator('.tier')).toHaveText('B');
  await expect(tags.nth(1)).toContainText('Olroth boss');
  await expect(tags.nth(1)).toContainText('Shattered Triskelion');
  await expect(tags.nth(1).locator('.tier')).toHaveText('S');
  await expect(tags.nth(2)).toContainText('Medved boss');
  await expect(page.locator('.rumour-caption')).toContainText('Island Rumours');

  // Right of the panel, clear of its frame, each beside its own row.
  const panelRight = 300 + 97 + 366;
  for (const [i, rowY] of [171, 216, 267].entries()) {
    const box = (await tags.nth(i).boundingBox())!;
    expect(box.x).toBeGreaterThan(panelRight + 30);
    expect(Math.abs(box.y + box.height / 2 - (150 + rowY + 14))).toBeLessThan(4);
  }
  // Rows are about 48 px apart: the tags don't overlap.
  const [a, b] = [(await tags.nth(0).boundingBox())!, (await tags.nth(1).boundingBox())!];
  expect(a.y + a.height).toBeLessThanOrEqual(b.y + 1);

  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'island-rumours.png'), omitBackground: true });
});

test('a rumour read too badly to tell lists what it could be', async () => {
  const page = await showRumours(panel(300, 150, 'fall...'));
  const tags = page.locator('.reveal-badge.rumour');
  await expect(tags).toHaveCount(3);
  await expect(tags.nth(1)).toContainText('Olroth boss or Vorana boss?');
  await expect(tags.nth(1).locator('.tier')).toHaveText('?');
});

test('goes left of a panel at the right edge of the screen', async () => {
  const width = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().bounds.width);
  const left = width - 520;
  const page = await showRumours(panel(left, 150));
  const tags = page.locator('.reveal-badge.rumour');
  await expect(tags).toHaveCount(3);
  await expect(tags.nth(0)).toHaveClass(/flip/);
  const box = (await tags.nth(0).boundingBox())!;
  expect(box.x + box.width).toBeLessThan(left + 97 - 30);
  expect(box.x).toBeGreaterThanOrEqual(0);
});
