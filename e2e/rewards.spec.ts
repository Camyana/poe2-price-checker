import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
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
    .poll(() => app.evaluate(() => !!(globalThis as { __poe2pc?: { rewardLines?: unknown } }).__poe2pc?.rewardLines), { timeout: 15_000 })
    .toBe(true);
});

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

/** Right-aligned reward rows like the Runes of Aldur page, in screen pixels (OCR output). */
const right = (text: string, y: number, width: number) => ({ text, x: 900 - width, y, width, height: 22 });
const ALDUR = [
  right('Verisium Pile', 300, 146),
  right('1x Chaos Orb', 363, 145),
  right('2x Exalted Orb', 426, 160),
  right('1x Exalted Orb', 489, 158),
];

test('prices each row of a reward list with Currency Exchange prices', async () => {
  const shown = await app.evaluate(async (_e, lines) => {
    return (globalThis as unknown as { __poe2pc: { rewardLines(l: unknown): Promise<boolean> } }).__poe2pc.rewardLines(lines);
  }, ALDUR);
  expect(shown).toBe(true);

  const find = () => app.windows().find((w) => w.url().includes('/reveal/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  const page = find()!;
  const badges = page.locator('.reveal-badge.reward');
  await expect(badges).toHaveCount(4);
  // Mock poe.ninja: a chaos is 6 ex.
  // The mock exchange has no Verisium, so the pile has no price.
  await expect(badges.nth(0)).toContainText('No price found');
  await expect(badges.nth(1).locator('.price')).toHaveText('6 ex');
  await expect(badges.nth(1)).toHaveClass(/is-best/);
  await expect(badges.nth(2).locator('.price')).toHaveText('2 ex');
  await expect(badges.nth(2)).toContainText('1 ex each');
  await expect(page.locator('.reveal-caption')).toContainText('poe.ninja');

  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'reward-prices.png'), omitBackground: true });
});

test('prices the gems of a Runeshape Combinations list on the trade site', async () => {
  const RUNESHAPE = [
    right('Skill Level 20: Conductive Runes', 300, 360),
    right('Support: Concussive Runes', 363, 303),
    right('Skill: Repulsion', 426, 169),
    right('1x Chaos Orb', 489, 145),
  ];
  const shown = await app.evaluate(async (_e, lines) => {
    return (globalThis as unknown as { __poe2pc: { rewardLines(l: unknown): Promise<boolean> } }).__poe2pc.rewardLines(lines);
  }, RUNESHAPE);
  expect(shown).toBe(true);

  const find = () => app.windows().find((w) => w.url().includes('/reveal/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  const page = find()!;
  const badges = page.locator('.reveal-badge.reward');
  await expect(badges).toHaveCount(4);
  // Mock listings ask 4, 5, 6, 7 and 9 ex: the middle of the 3 cheapest is 5 ex.
  await expect(badges.nth(0).locator('.price')).toHaveText('5 ex', { timeout: 20_000 });
  await expect(badges.nth(0)).toContainText('lvl 20');
  await expect(badges.nth(0)).toContainText('42 on trade');
  await expect(badges.nth(2).locator('.price')).toHaveText('5 ex', { timeout: 20_000 });
  await expect(badges.nth(2)).toContainText('any level');
  // A chaos is 6 ex on the mock exchange: still the best row.
  await expect(badges.nth(3)).toHaveClass(/is-best/);
  await expect(page.locator('.reveal-caption')).toContainText('trade site');
  const gemSearch = server.searches.find((b) => JSON.stringify(b).includes('Conductive Runes')) as { query: { filters: unknown } };
  expect(JSON.stringify(gemSearch.query.filters)).toContain('"gem_level":{"min":20}');

  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'reward-prices-runeshape.png'), omitBackground: true });
});

test('falls through to the reveal check when there is no reward list', async () => {
  const shown = await app.evaluate(async () => {
    return (globalThis as unknown as { __poe2pc: { rewardLines(l: unknown): Promise<boolean> } }).__poe2pc.rewardLines([
      { text: 'ALLIES IN YOUR PRESENCE DEAL 51% INCREASED DAMAGE', x: 418, y: 915, width: 595, height: 24 },
    ]);
  });
  expect(shown).toBe(false);
});

test('lines up with a live Runes of Aldur page', async () => {
  // Windows OCR of test/fixtures/reveal/aldur-live.png at 1x (screen pixels).
  const line = (x: number, y: number, width: number, height: number, text: string) => ({ text, x, y, width, height });
  const LIVE = [
    line(305, 85, 82, 27, 'Cuneuv'),
    line(470, 140, 202, 26, 'IX Orb of Alchemy'),
    line(525, 203, 147, 20, 'Verisium Pile'),
    line(306, 266, 365, 20, 'IX Greater Orb of Transmutation'),
    line(314, 329, 357, 20, 'IX Greater Orb of Au mentation'),
    line(528, 392, 144, 20, 'IX Chaos Orb'),
    line(529, 455, 143, 20, '2x Exalted Orb'),
    line(534, 518, 138, 26, '2x Regal Orb'),
    line(536, 581, 136, 26, 'IX Regal Orb'),
    line(515, 644, 157, 20, 'IX Exalted Orb'),
    line(553, 754, 120, 24, 'UUiscovered'),
  ];
  const shown = await app.evaluate(async (_e, lines) => {
    return (globalThis as unknown as { __poe2pc: { rewardLines(l: unknown): Promise<boolean> } }).__poe2pc.rewardLines(lines);
  }, LIVE);
  expect(shown).toBe(true);
  const find = () => app.windows().find((w) => w.url().includes('/reveal/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  const page = find()!;
  await expect(page.locator('.reveal-badge.reward')).toHaveCount(9);
  await expect(page.locator('.reveal-badge.reward').nth(4).locator('.price')).toHaveText('6 ex');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', 'reward-prices-live.png'), omitBackground: true });
});
