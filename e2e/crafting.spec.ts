import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { startNinja } from './mock-ninja';

const root = join(__dirname, '..');
const fixture = (name: string) => readFileSync(join(root, 'test/fixtures/items', `${name}.txt`), 'utf8');

let trade: MockTradeServer;
let ninja: Awaited<ReturnType<typeof startNinja>>;
let app: ElectronApplication;

test.beforeEach(async () => {
  trade = await startMockTradeServer();
  // The real 15 Dec 2026 prices.
  ninja = await startNinja();
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: trade.url,
      POE2PC_NINJA_BASE_URL: ninja.url,
      POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')),
    },
  });
  await expect
    .poll(() => app.evaluate(() => !!(globalThis as { __poe2pc?: { craftText?: unknown } }).__poe2pc?.craftText), { timeout: 15_000 })
    .toBe(true);
});

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
  await ninja?.close();
});

/** Opens the simulator on an item, or as its key does over nothing. */
async function craft(text?: string): Promise<Page> {
  await app.evaluate((_e, t) => (globalThis as unknown as { __poe2pc: { craftText(t?: string): Promise<void> } }).__poe2pc.craftText(t), text);
  const find = () => app.windows().find((w) => w.url().includes('/crafting/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  return find()!;
}

async function bounds() {
  await new Promise((r) => setTimeout(r, 300));
  return app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/crafting/'))!;
    return { ...win.getBounds(), visible: win.isVisible(), focusable: win.isFocusable() };
  });
}

const orb = (page: Page, name: string) => page.locator(`[data-action="${name}"]`);
const affixes = (page: Page) => page.locator('.affix:not(.slot)');
/** Waits for the window to fit its content first: a capture while it resizes fails. */
async function shot(page: Page, name: string): Promise<void> {
  await bounds();
  await page.screenshot({ path: join(root, 'e2e/screenshots', `crafting-${name}.png`), omitBackground: true });
}

test('crafts on a copy of the hovered item, with the odds, the cost and undo', async () => {
  const page = await craft(fixture('rare-ring-advanced'));
  await expect(page.locator('.item-base')).toHaveText('Sapphire Ring');
  await expect(affixes(page)).toHaveCount(2);
  await expect(page.locator('.slot.open')).toHaveCount(4);
  const window = await bounds();
  expect(window).toMatchObject({ visible: true, focusable: false });
  // The window is as tall as its content.
  expect(await page.evaluate(() => document.getElementById('panel')!.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);

  // Pointing at a currency shows what it does and the chance of each mod.
  await orb(page, 'Exalted Orb').hover();
  await expect(page.locator('.info-text')).toContainText('Adds a modifier');
  await expect(page.locator('.roll-for')).toContainText('Exalted Orb');
  await expect(page.locator('.family .chance').first()).toHaveText(/%|on item/);
  await expect(page.locator('.family', { hasText: 'to maximum Life' }).first().locator('.chance')).toHaveText('on item');
  await shot(page, 'start');

  for (const count of [3, 4, 5, 6]) {
    await orb(page, 'Exalted Orb').click();
    await expect(affixes(page)).toHaveCount(count);
  }
  // Full: it says why, and nothing happens.
  await expect(page.locator('.info-text')).toHaveText('No open prefix or suffix.');
  await orb(page, 'Exalted Orb').click({ force: true });
  await expect(affixes(page)).toHaveCount(6);
  await expect(page.locator('.spent-count')).toHaveText(['×4']);
  await expect(page.locator('.total')).toHaveText('4 ex');

  await orb(page, 'Chaos Orb').click();
  await expect(affixes(page)).toHaveCount(6);
  await expect(page.locator('.info-change')).toContainText('Removed:');
  await page.locator('.family').nth(2).click();
  await expect(page.locator('.tier').first()).toBeVisible();
  await shot(page, 'rare');

  // The history: what each step did, and the way back and forth.
  const steps = page.locator('.step');
  await expect(steps).toHaveCount(6);
  await expect(steps.last().locator('.step-change.is-remove')).toHaveCount(1);
  await expect(steps.last().locator('.step-change.is-add')).toHaveCount(1);
  await steps.nth(2).click();
  await expect(affixes(page)).toHaveCount(4);
  await expect(page.locator('.step.undone')).toHaveCount(3);
  await expect(page.locator('.total')).toHaveText('2 ex');
  await steps.last().click();
  await expect(affixes(page)).toHaveCount(6);
  // Folding it away gives the space back; the edge by the inventory stays put.
  const open = await bounds();
  await page.locator('.history-toggle').click();
  await expect(steps).toHaveCount(0);
  const folded = await bounds();
  expect(folded.width).toBeLessThan(open.width - 150);
  expect(folded.x + folded.width).toBe(open.x + open.width);
  await shot(page, 'folded');
  await page.locator('.history-toggle').click();
  await expect(steps).toHaveCount(6);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.spent-count')).toHaveText(['×4']);
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(page.locator('.spent-count')).toHaveText(['×4', '×1']);
  await page.getByRole('button', { name: 'My item' }).click();
  await expect(affixes(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Blank' }).click();
  await expect(affixes(page)).toHaveCount(0);
  await expect(orb(page, 'Orb of Transmutation')).not.toHaveClass(/unusable/);
});

test('uses omens, essences, bones with the Well of Souls, and forgemarks', async () => {
  const page = await craft(fixture('rare-ring-advanced'));

  await page.locator('.omen-group', { hasText: 'Exalt' }).getByRole('button', { name: 'Suffix' }).click();
  await orb(page, 'Exalted Orb').click();
  await orb(page, 'Exalted Orb').click();
  await expect(page.locator('.affix.side-S:not(.slot)')).toHaveCount(3);
  await expect(page.locator('.spent-item')).toHaveCount(2);

  await page.locator('.rail-tab', { hasText: 'Essences' }).click();
  await page.getByRole('button', { name: 'Perfect', exact: true }).click();
  await orb(page, 'Perfect Essence of the Mind').hover();
  await shot(page, 'essences');
  await orb(page, 'Perfect Essence of the Mind').click();
  await expect(page.locator('.affix', { hasText: 'Crafted' })).toHaveCount(1);

  await page.locator('.rail-tab', { hasText: 'Abyss' }).click();
  await orb(page, 'Gnawed Collarbone').hover();
  await expect(page.locator('.info-text')).toContainText('item level 64');
  await orb(page, 'Preserved Collarbone').click();
  await expect(page.locator('.affix.hidden-mod .glyphs')).toHaveAttribute('aria-label', /Unrevealed desecrated/);
  await shot(page, 'bone');
  await page.getByRole('button', { name: 'Reveal at the Well of Souls' }).click();
  await expect(page.locator('.well-choice')).toHaveCount(3);
  // The runes give way to the modifiers.
  await page.waitForTimeout(1300);
  await shot(page, 'well');
  await page.locator('.well-choice').first().click();
  await expect(page.locator('.affix', { hasText: 'Desecrated' })).toHaveCount(1);

  await page.locator('.rail-tab', { hasText: 'Forgemarks' }).click();
  await orb(page, 'Eternal Gold').click();
  await expect(page.locator('.info-text')).toContainText('Click the modifier');
  await shot(page, 'forge');
  await page.locator('.affix.markable').first().click();
  await expect(page.locator('.affix', { hasText: 'Forgemark' })).toHaveCount(1);
  await shot(page, 'forgemark');
  await orb(page, 'Reforging Bench').click();
  await expect(page.locator('.affix', { hasText: 'Fractured' })).toHaveCount(1);
  // What only bones, essences and Bloodvials give is listed under the side it's on.
  await page.locator('.rolls').getByRole('button', { name: 'Suffixes' }).click();
  await page.locator('.jump', { hasText: 'Desecrated' }).click();
  await expect(page.locator('.special.tone-desecrated').first()).toBeInViewport();
  await page.waitForTimeout(500);
  await shot(page, 'special');
  await page.locator('.rolls').getByRole('button', { name: 'Corruption' }).click();
  await expect(page.locator('.special.tone-corrupted').first()).toBeVisible();
});

test('shows every kind of an orb at once', async () => {
  const page = await craft(fixture('rare-ring-advanced'));
  for (const name of ['Exalted Orb', 'Greater Exalted Orb', 'Perfect Exalted Orb', 'Perfect Orb of Transmutation', 'Greater Chaos Orb']) {
    await expect(orb(page, name)).toBeVisible();
  }
  await orb(page, 'Perfect Exalted Orb').hover();
  await expect(page.locator('.info-text')).toContainText('at least level 50');
  await expect(page.locator('.roll-for')).toContainText('Perfect Exalted Orb');
  await orb(page, 'Perfect Exalted Orb').click();
  await expect(affixes(page)).toHaveCount(3);
});

test('sets an item up by hand', async () => {
  const page = await craft(fixture('rare-ring-advanced'));
  await page.getByRole('button', { name: 'Blank' }).click();
  const row = (text: string) => page.locator('.family-row, .tier, .special', { hasText: text }).first();

  // The first one makes it Magic, a second on the same side Rare.
  await row('to maximum Life').locator('.set').click();
  await expect(affixes(page)).toHaveCount(1);
  await expect(page.locator('.banner')).toHaveClass(/rarity-Magic/);
  await row('to maximum Mana').locator('.set').click();
  await expect(page.locator('.banner')).toHaveClass(/rarity-Rare/);

  // A free place brings up its side of the list, specials included.
  await page.locator('.slot.side-S').first().click();
  await expect(page.locator('.list-hint')).toHaveText('+ fills the open suffix');
  await page.locator('.jump', { hasText: 'Desecrated' }).click();
  await page.locator('.special.tone-desecrated .set[aria-disabled="false"]').first().click();
  await expect(page.locator('.affix.tone-desecrated')).toHaveCount(1);
  // One desecrated modifier is all an item can have.
  await expect(page.locator('.special.tone-desecrated .set[aria-disabled="false"]')).toHaveCount(0);

  // A picked modifier: its value, its tier, fractured or not.
  const life = page.locator('.affix', { hasText: 'to maximum Life' });
  const before = await bounds();
  await life.click();
  const steps = await page.locator('.step').count();
  await page.getByRole('slider', { name: /^Value/ }).press('End');
  const top = await life.locator('.range').textContent();
  await expect(life.locator('.tt-text')).toHaveText(new RegExp(`\\+${/-(\d+)/.exec(top!)![1]} to maximum Life`, 'i'));
  await shot(page, 'hand');
  // Its controls don't make the window grow.
  expect((await bounds()).height).toBe(before.height);
  await page.getByRole('button', { name: 'One tier worse' }).click();
  await expect(life.locator('.range')).not.toHaveText(top!);
  await page.getByRole('button', { name: 'Fractured' }).click();
  await expect(life).toHaveClass(/tone-fractured/);
  await expect(page.locator('.step')).toHaveCount(steps + 3);
  // The next one from the list takes its place.
  await row('to Evasion Rating').locator('.set').click();
  await expect(life).toHaveCount(0);
  await expect(affixes(page)).toHaveCount(3);

  // Too high for the item, until the item level says otherwise.
  await page.locator('button.item-level').click();
  await expect(page.locator('.base-editor .rarity-Magic')).toBeDisabled();
  await page.getByRole('slider', { name: 'Item level' }).press('Home');
  await expect(page.locator('.level-now')).toHaveText('1');
  await shot(page, 'hand-level');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('button.item-level')).toHaveText('Item level 1');

  await page.locator('.affix-row').first().hover();
  await page.locator('.affix-row .remove').first().click();
  await expect(affixes(page)).toHaveCount(2);
  // It all cost nothing, and undoes like the rest.
  await expect(page.locator('.spent-item')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(affixes(page)).toHaveCount(3);
});

test('keeps a craft while it is closed, and says what it can’t craft', async () => {
  let page = await craft();
  await expect(page.locator('.message')).toHaveText('Hover an item in game and press Ctrl+T to craft on a copy of it.');
  await craft(fixture('unique-body'));
  await expect(page.locator('.message')).toContainText('Unique items can’t be crafted');
  await shot(page, 'unique');

  const helmet = fixture('rare-helmet-hybrids-advanced');
  await craft(helmet);
  await orb(page, 'Chaos Orb').click();
  await expect(page.locator('.spent-item')).toHaveCount(1);
  await shot(page, 'helmet');
  await page.locator('#close').click();
  await expect.poll(async () => (await bounds()).visible).toBe(false);
  page = await craft(helmet);
  expect((await bounds()).visible).toBe(true);
  await expect(page.locator('.spent-item')).toHaveCount(1);
  await craft(fixture('rare-jewel-advanced'));
  await expect(page.locator('.roll-note')).toContainText('Nobody has published weights');
  await expect(page.locator('.spent-item')).toHaveCount(0);
  await shot(page, 'jewel');
});

test('has a size slider of its own, remembered', async () => {
  const page = await craft(fixture('rare-ring-advanced'));
  const before = await bounds();
  const slider = page.locator('#size');
  await expect(page.locator('#size-value')).toHaveText('100%');
  const zoom = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => [w.webContents.getURL().includes('/crafting/'), w.webContents.getZoomFactor()]));

  // Smallest and largest, by dragging the thumb to either end.
  for (const [end, scale] of [[0, 0.6], [1, 1.5]] as const) {
    const box = (await slider.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + end * box.width, box.y + box.height / 2, { steps: 4 });
    // It waits for the slider to be let go.
    expect((await bounds()).width).not.toBe(Math.round(before.width * scale));
    await page.mouse.up();
    await expect(page.locator('#size-value')).toHaveText(`${scale * 100}%`);
    await expect.poll(async () => (await bounds()).width).toBe(Math.round(before.width * scale));
    const now = await bounds();
    expect(now.x).toBeGreaterThanOrEqual(0);
    // Everything still fits: nothing is cut off at the side or below.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.getElementById('panel')!.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1);
    await shot(page, `size-${scale * 100}`);
  }
  // Only the simulator changed size, and it opens that way next time.
  for (const [mine, factor] of await zoom()) expect(factor).toBeCloseTo(mine ? 1.5 : 1, 2);
  await page.locator('#close').click();
  await craft(fixture('rare-ring-advanced'));
  await expect(page.locator('#size-value')).toHaveText('150%');
  const saved = await app.evaluate(({ app: a }) => a.getPath('userData'));
  expect(JSON.parse(readFileSync(join(saved, 'config.json'), 'utf8')).crafting).toEqual({ scale: 1.5 });
  await page.locator('#size-value').click();
  await expect.poll(bounds).toMatchObject({ x: before.x, width: before.width });
  // Its height was measured at another zoom, so it may be rounded otherwise.
  expect(Math.abs((await bounds()).height - before.height)).toBeLessThanOrEqual(3);
});

test('takes Ctrl+T only while the game is in front', async () => {
  const taken = () => app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('CommandOrControl+T'));
  const front = (fg: { name: string; title: string; pid: number }) =>
    app.evaluate((_e, f) => (globalThis as unknown as { __poe2pc: { setForeground(f: unknown): void } }).__poe2pc.setForeground(f), fg);
  expect(await taken()).toBe(true);
  await front({ name: 'chrome', title: 'New Tab', pid: 1 });
  await expect.poll(taken).toBe(false);
  await front({ name: 'PathOfExileSteam', title: 'Path of Exile 2', pid: 2 });
  await expect.poll(taken).toBe(true);
});
