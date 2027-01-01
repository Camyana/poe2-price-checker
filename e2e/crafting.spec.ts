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
  // The real 15 Dec 2026 prices, with 24 Dec's for the runes, which it has none of.
  ninja = await startNinja({ Runes: [["Uhtred's Sidereus", 0.405, 112], ["Serle's Triumph", 0.555, 67]], Currency: [["Artificer's Orb", 0.0033, 39]] });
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

/** Opens the simulator on an item, or as its key does over nothing, with everything there is or in the simple view it starts in. */
async function craft(text?: string, view: 'Simple' | 'Advanced' = 'Advanced'): Promise<Page> {
  await app.evaluate((_e, t) => (globalThis as unknown as { __poe2pc: { craftText(t?: string): Promise<void> } }).__poe2pc.craftText(t), text);
  const find = () => app.windows().find((w) => w.url().includes('/crafting/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  const page = find()!;
  await page.locator('.view', { hasText: view }).click();
  await expect(page.locator('.view', { hasText: view })).toHaveAttribute('aria-pressed', 'true');
  return page;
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
/** Uses a Chaos Orb, again if it brings back the very modifier it took, as happens once in a while. */
async function chaos(page: Page, removed: string): Promise<void> {
  await expect(async () => {
    await orb(page, 'Chaos Orb').click();
    if (await page.locator(removed).count()) return;
    await page.getByRole('button', { name: 'Undo' }).click();
    throw new Error('The same modifier came back');
  }).toPass({ timeout: 10_000 });
}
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
  expect(await page.evaluate(() => document.getElementById('app')!.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);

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

  await chaos(page, '.info-change');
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

test('compares every way to get one modifier', async () => {
  // A rare bow with one prefix, high enough for the best physical damage.
  const lines = fixture('rare-bow-desecrated-advanced').replace('Item Level: 80', 'Item Level: 82').split(/\r?\n/);
  const drop = (from: string, count: number) => lines.splice(lines.findIndex((l) => l.includes(from)), count);
  drop('"Cruel"', 2);
  drop('"Conqueror\'s"', 3);
  drop('"of Amanamu"', 3);
  const page = await craft(lines.join('\n'));
  await expect(affixes(page)).toHaveCount(3);

  // A bone shows how often it offers each modifier, its own ones too.
  await page.locator('.rail-tab', { hasText: 'Abyss' }).click();
  await orb(page, 'Ancient Jawbone').hover();
  await expect(page.locator('.roll-for')).toContainText('offered by Ancient Jawbone');
  await expect(page.locator('.special.tone-desecrated .chance').first()).toHaveText(/%/);
  await shot(page, 'bone-odds');

  await page.getByRole('button', { name: /^Best odds: \(170-179\)% increased Physical Damage$/ }).first().click();
  await expect(page.locator('.compare-target')).toContainText('T1');
  const way = (id: string) => page.locator(`[data-way="${id}"]`);
  await expect(way('Ancient Jawbone')).toContainText(/–.*%about 1 in \d/);
  await expect(way('Perfect Exalted Orb')).toContainText(/%1 in \d/);
  await expect(page.locator('.way').first()).toHaveAttribute('data-way', 'Ancient Jawbone');
  await expect(page.locator('.answer-best')).toContainText('Best chance: Ancient Jawbone with Omen of Sinistral Necromancy and Omen of Abyssal Echoes');
  await shot(page, 'compare');

  // Its other ways, without omens at all, and by what a hit costs.
  await way('Ancient Jawbone').click();
  await expect(page.locator('.way-other')).toHaveCount(3);
  await shot(page, 'compare-open');
  await page.getByRole('button', { name: 'With omens' }).click();
  await expect(page.locator('.way-omen')).toHaveCount(0);
  await expect(page.locator('.answer-best')).toContainText('Best chance: Ancient Jawbone,');
  await page.getByRole('button', { name: 'Cost' }).click();
  await expect(page.locator('.answer-best')).toContainText('Cheapest:');
  await shot(page, 'compare-cost');
  await page.getByRole('button', { name: 'Chance', exact: true }).click();
  await page.getByRole('button', { name: 'With omens' }).click();

  // A tier worse will do; then the item changes, and the odds with it.
  await page.getByRole('button', { name: 'One tier worse will do' }).click();
  await expect(page.locator('.compare-target')).toContainText('T2');
  await expect(page.locator('.compare-target')).toContainText('or better');
  // On the prefixes, where the modifier it's compared for goes.
  await page.locator('.omen-group', { hasText: 'Bone' }).getByRole('button', { name: 'Prefix' }).click();
  await orb(page, 'Ancient Jawbone').click();
  await expect(way('Well of Souls')).toBeVisible();
  await expect(way('Ancient Jawbone')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.locator('.family-row').first()).toBeVisible();
});

/** The two screens, by the switch at the top. */
const screen = (page: Page, name: 'Craft' | 'Find a path') => page.locator('.mode', { hasText: name }).click();
const pathTab = (page: Page, name: 'Stats' | 'Path' | 'Follow') => page.locator('.path-tab', { hasText: name });
/** The + of a stat, and what it's now part of. */
const want = (page: Page, text: string) => page.locator('#path .family-row', { hasText: text }).first().locator('.want');

test('crafts with runes: a socket first, then the modifiers it lets in', async () => {
  const page = await craft(fixture('rare-boots-speed'));
  await page.locator('.rail-tab', { hasText: 'Runes' }).click();
  // Only what works on boots.
  await expect(orb(page, "Kolr's Hunt")).toHaveCount(0);
  await orb(page, "Uhtred's Sidereus").hover();
  await expect(page.locator('.info-text')).toContainText('No empty socket');
  await orb(page, "Artificer's Orb").click();
  await expect(page.locator('#item .socket')).toHaveCount(1);
  await orb(page, "Uhtred's Sidereus").click();
  await expect(page.locator('#sim .tooltip')).toContainText('Can roll Chronomancy modifiers');
  await expect(page.locator('#sim .family-row', { hasText: 'while Sprinting' }).locator('.chance')).toHaveText(/%/);
  await shot(page, 'runes');
  await expect(page.locator('.spent-count')).toHaveText(['×1', '×1']);
});

test('finds the cheapest path to the stats picked, and follows it', async () => {
  test.setTimeout(90_000);
  const page = await craft(fixture('rare-boots-speed'));
  const open = await bounds();
  await screen(page, 'Find a path');
  await expect(page.locator('#sim')).toBeHidden();
  await expect(page.locator('.want-row')).toHaveCount(0);
  await expect(page.locator('.plan-find')).toHaveAttribute('aria-disabled', 'true');
  expect((await bounds()).width).toBe(open.width);

  // A stat's best tier with its +, or one of its tiers.
  await page.locator('#path .family-row', { hasText: 'increased Movement Speed' }).first().locator('.family').click();
  await page.locator('#path .tier', { hasText: '30% increased Movement Speed' }).getByRole('button').click();
  await want(page, 'to Fire Resistance').click();
  await want(page, 'to Cold Resistance').click();
  await expect(page.locator('.want-row')).toHaveCount(3);
  await expect(page.locator('.want-row').first()).toContainText('30% increased Movement Speed or better');
  // Tier by tier, and out again.
  const fire = page.locator('.want-row', { hasText: 'Fire' });
  await fire.getByRole('button', { name: 'One tier worse will do' }).click();
  await expect(fire).toContainText('or better');
  await page.locator('.want-row', { hasText: 'Cold' }).getByRole('button', { name: /^Leave out/ }).click();
  await expect(page.locator('.want-row')).toHaveCount(2);
  await shot(page, 'path-stats');

  await page.locator('.plan-find').click();
  await expect(page.locator('.plan-summary')).toContainText(/(ex|div)on average/, { timeout: 60_000 });
  await expect(page.locator('.plan-spread')).toContainText('9 in 10 under', { timeout: 15_000 });
  await expect(page.locator('.chart .bar')).not.toHaveCount(0);
  await expect(page.locator('.plan-step').last()).toContainText('start on a new base');
  await expect(page.locator('.shopping-row')).not.toHaveCount(0);
  await page.locator('.plan-step').nth(1).click();
  await expect(page.locator('.plan-when')).toHaveCount(1);
  await shot(page, 'path-route');

  // Step by step: it names each currency in turn, and uses it on a copy.
  await pathTab(page, 'Follow').click();
  await expect(page.locator('.next-box .step-name')).toHaveText(/Orb/);
  const first = await page.locator('.next-box .step-name').textContent();
  await page.getByRole('button', { name: 'Do it here' }).click();
  const done = page.locator('#path .step');
  await expect(done).toHaveCount(2);
  await expect(done.last()).toContainText(first!);
  // Back to the white base, then all of it, base after base.
  await done.first().click();
  await expect(page.locator('#path .step.undone')).toHaveCount(1);
  await page.getByRole('button', { name: 'Run until one is finished' }).click();
  await expect(page.locator('.next-box')).toContainText('It has every stat you want.', { timeout: 15_000 });
  await expect(page.locator('.next-box')).toContainText(/Finished after [\d,]+ bases?/);
  await expect(page.locator('#path .affix.good')).toHaveCount(2);
  await shot(page, 'path-follow');
  // It can go on in the other screen.
  await page.getByRole('button', { name: 'Open it in Craft' }).click();
  await expect(page.locator('#path')).toBeHidden();
  await expect(page.locator('#sim .affix', { hasText: 'increased Movement Speed' })).toHaveCount(1);

  // Another kind of item has a target of its own; this one is still there afterwards.
  await screen(page, 'Find a path');
  await craft(fixture('rare-ring-advanced'));
  await expect(page.locator('#path .item-base').first()).toHaveText('Sapphire Ring');
  await expect(page.locator('.want-row')).toHaveCount(0);
  await page.getByRole('button', { name: 'Take your item’s stats' }).click();
  await expect(page.locator('.want-row')).not.toHaveCount(0);
  await craft(fixture('rare-boots-speed'));
  await expect(page.locator('.want-row')).toHaveCount(2);
  await expect(page.locator('.target-cost')).toBeVisible();
});

test('finds a path through a rune, and says its cost is rough', async () => {
  test.setTimeout(90_000);
  const page = await craft(fixture('rare-boots-speed'));
  await screen(page, 'Find a path');
  await want(page, 'increased Cooldown Recovery Rate').click();
  await expect(page.locator('.needs')).toContainText("Uhtred's Sidereus");
  // With one rune that stays, there's no socket left for another.
  await expect(page.locator('#path .slot.extra')).toHaveCount(0);
  await page.locator('.plan-find').click();
  await expect(page.locator('.plan-step', { hasText: "Uhtred's Sidereus" })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.plan-warning')).toContainText('so the cost is rough');
  await expect(page.locator('.shopping-row', { hasText: "Artificer's Orb" })).toContainText(/×\d/);
});

test('starts a path from a blue base, picked or your own', async () => {
  test.setTimeout(90_000);
  const page = await craft(fixture('rare-boots-speed'));
  await screen(page, 'Find a path');
  await want(page, 'increased Movement Speed').click();
  await want(page, 'to Fire Resistance').click();
  await page.locator('.plan-find').click();
  await expect(page.locator('.plan-summary')).toBeVisible({ timeout: 60_000 });

  // The rarest stat is a first guess at what it has; one a side is all that fits.
  await page.locator('.segment', { hasText: 'Blue base' }).click();
  const chip = (text: string) => page.locator('.start-chip', { hasText: text });
  await expect(chip('Movement Speed')).toHaveAttribute('aria-pressed', 'true');
  await expect(chip('Fire Resistance')).toHaveAttribute('aria-pressed', 'false');
  await chip('Movement Speed').click();
  await expect(page.locator('.plan-find')).toHaveAttribute('aria-disabled', 'true');
  await chip('Movement Speed').click();
  await page.locator('.plan-find').click();
  await expect(page.locator('.plan-summary')).toContainText('From a white base at 5 ex it was', { timeout: 60_000 });
  await expect(page.locator('.shopping-row', { hasText: 'Blue base' })).toHaveCount(1);
  await expect(page.locator('.plan-step', { hasText: 'Transmutation' })).toHaveCount(0);
  await shot(page, 'path-blue');
  await pathTab(page, 'Follow').click();
  await expect(page.locator('#path .affix.good')).toHaveCount(1);
  await expect(page.locator('#path .step').first()).toContainText('Blue base');

  // A blue item from the game: what it has is what the base has.
  const own = "Item Class: Boots\nRarity: Magic\nRunner's Vaal Greaves of the Brute\n--------\nArmour: 310\n--------\nRequires: Level 70, 120 Str\n--------\nItem Level: 82\n--------\n25% increased Movement Speed\n+12 to Strength";
  await craft(own);
  await pathTab(page, 'Stats').click();
  await page.getByRole('button', { name: 'Your item’s', exact: true }).click();
  await expect(chip('Movement Speed')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.start-other')).toHaveText([/25% increased Movement Speed/, /\+12 to Strength/]);
});

test('goes on searching with the window closed, and with another item on it', async () => {
  test.setTimeout(90_000);
  const page = await craft(fixture('rare-boots-speed'));
  await screen(page, 'Find a path');
  for (const text of ['increased Movement Speed', 'to maximum Life', 'to Fire Resistance']) await want(page, text).click();
  await page.locator('.plan-find').click();
  await expect(page.locator('.plan-progress')).toBeVisible();
  await craft(fixture('rare-ring-advanced'));
  await expect(page.locator('.target-end')).toContainText('Still searching for Vaal Greaves');
  await page.locator('#close').click();
  await expect.poll(async () => (await bounds()).visible).toBe(false);
  await expect(page.locator('.target-end')).toContainText('Still searching');
  await page.waitForTimeout(12_000);
  await craft(fixture('rare-boots-speed'));
  // Not seen yet, so the path comes first and not the way along it.
  await expect(page.locator('.plan-summary')).toBeVisible({ timeout: 30_000 });
  await expect(pathTab(page, 'Path')).toHaveAttribute('aria-current', 'step');
});

test('says when a path rests on guesses, and can be stopped', async () => {
  const page = await craft(fixture('rare-jewel-advanced'));
  await screen(page, 'Find a path');
  await page.locator('#path .family-row .want').first().click();
  await page.locator('.plan-find').click();
  await expect(page.locator('.plan-warning')).toContainText('Nobody has published weights', { timeout: 30_000 });

  // Many at once take long enough to watch.
  await craft(fixture('rare-ring-advanced'));
  for (const side of ['P', 'S']) for (let i = 0; i < 2; i++) await page.locator(`#path .stat-column.side-${side} .family-row .want[aria-disabled="false"]:not(.on)`).first().click();
  await expect(page.locator('.want-row')).toHaveCount(4);
  await page.locator('.plan-find').click();
  await expect(page.locator('.plan-progress')).toContainText('best so far', { timeout: 30_000 });
  await shot(page, 'path-searching');
  await page.getByRole('button', { name: 'Stop searching' }).click();
  await expect(page.locator('.plan-progress')).toHaveCount(0);
  await expect(page.locator('.plan-find')).toBeVisible();
});

test('keeps a craft while it is closed, and says what it can’t craft', async () => {
  let page = await craft();
  await expect(page.locator('.message')).toHaveText('Point at an item in game, then pressCtrlT');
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
    expect(await page.evaluate(() => document.getElementById('app')!.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1);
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

// ---------------------------------------------------------------- the simple view

test('opens in the simple view: orbs in words, and what a click would do shown on the item', async () => {
  const page = await craft(fixture('rare-ring-advanced'), 'Simple');
  const simple = page.locator('#simple');
  await expect(page.locator('#sim')).toBeHidden();
  await expect(page.locator('.mode')).toHaveText(['Try it', 'Plan it']);
  await expect(simple.locator('.item-base')).toHaveText('Sapphire Ring');
  const stats = simple.locator('.s-affix:not(.s-empty)');
  await expect(stats).toHaveCount(2);
  await expect(simple.locator('.s-empty')).toHaveCount(4);
  await expect(orb(page, 'Exalted Orb')).toContainText('Add a stat');
  await expect(orb(page, 'Exalted Orb')).toHaveClass(/next/);
  await shot(page, 'simple');
  // The window is as tall as its content.
  expect(await page.evaluate(() => [document.getElementById('app')!.scrollHeight - window.innerHeight, document.documentElement.scrollWidth - window.innerWidth])).toEqual([0, 0]);

  await orb(page, 'Exalted Orb').hover();
  await expect(simple.locator('.would-add')).toHaveCount(2);
  await expect(simple.locator('.s-list .s-title')).toHaveText('Adds one of these');
  await expect(simple.locator('.s-row').first()).toContainText('%');
  await orb(page, 'Orb of Annulment').hover();
  await expect(simple.locator('.would-go')).toHaveText([/82.*50%/, /35%.*50%/]);
  await shot(page, 'simple-remove');
  await orb(page, 'Vaal Orb').hover();
  await expect(simple.locator('.s-fate')).toHaveCount(4);
  // One that doesn't work on it says why, in plain words, and does nothing.
  await orb(page, 'Orb of Transmutation').hover();
  await expect(simple.locator('.s-about')).toContainText('Only for white items');
  await orb(page, 'Orb of Transmutation').click({ force: true });
  await expect(stats).toHaveCount(2);

  await orb(page, 'Exalted Orb').click();
  await expect(stats).toHaveCount(3);
  await expect(simple.locator('.s-happened .came')).toHaveCount(1);
  await expect(simple.locator('.s-spent')).toHaveText('Spent1 ex');
  await chaos(page, '.s-happened .went');
  await expect(simple.locator('.s-happened .went')).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(stats).toHaveCount(2);

  // Stronger orbs take the place of the plain ones.
  await page.getByRole('button', { name: 'Perfect', exact: true }).click();
  await orb(page, 'Perfect Exalted Orb').hover();
  await expect(simple.locator('.s-about')).toContainText('No stats under level 50');
  await page.getByRole('button', { name: 'Start fresh' }).click();
  await expect(stats).toHaveCount(0);
  await expect(orb(page, 'Perfect Orb of Transmutation')).toHaveClass(/next/);
  await page.getByRole('button', { name: 'My item' }).click();
  await expect(stats).toHaveCount(2);

  // The craft goes on in the full view, and back; the view is remembered.
  await orb(page, 'Perfect Exalted Orb').click();
  await page.locator('.view', { hasText: 'Advanced' }).click();
  await expect(affixes(page)).toHaveCount(3);
  await expect(simple).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('crafting.view'))).toBe('advanced');
  await page.locator('.view', { hasText: 'Simple' }).click();
  await expect(stats).toHaveCount(3);
});

test('shows the best ways to a stat simply, and tries one', async () => {
  const page = await craft(fixture('rare-ring-advanced'), 'Simple');
  const simple = page.locator('#simple');
  await simple.locator('.s-row', { hasText: /^Mana\d/ }).click();
  const ways = simple.locator('.s-way');
  await expect(simple.locator('.s-title')).toContainText('Mana');
  await expect(ways).toHaveCount(5);
  await expect(simple.locator('.s-want-text')).toHaveText('+(165-179) to maximum Mana');
  await simple.locator('.s-more').click();
  expect(await ways.count()).toBeGreaterThan(5);
  await simple.getByRole('button', { name: 'Good', exact: true }).click();
  await expect(simple.locator('.s-want-text')).not.toHaveText('+(165-179) to maximum Mana');
  await expect(simple.getByRole('button', { name: 'Good', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await shot(page, 'simple-ways');
  const chance = async () => simple.locator('.s-way-luck b').allTextContents();
  const lucky = await chance();
  await simple.getByRole('button', { name: 'Cheapest first' }).click();
  expect(await chance()).not.toEqual(lucky);

  // A way brings its omens, on that one use only.
  await simple.getByRole('button', { name: 'Luckiest first' }).click();
  await simple.locator('.s-more').click();
  await simple.locator('[data-way$="Collarbone"]').first().getByRole('button', { name: 'Try' }).click();
  await simple.locator('.s-affix', { hasText: 'Reveal' }).click();
  await expect(simple.locator('.s-offer')).toHaveCount(3);
  await shot(page, 'simple-well');
  await simple.locator('.s-offer').first().click();
  await expect(simple.locator('.s-affix.tone-desecrated:not(.hidden-mod)')).toHaveCount(1);
  await expect(ways.first()).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(ways).toHaveCount(0);

  // Nothing more can be done with a corrupted one but to start over.
  await orb(page, 'Vaal Orb').click();
  await expect(simple.locator('.s-title')).toContainText('It’s corrupted');
  await simple.getByRole('button', { name: 'Try a white one' }).click();
  await expect(orb(page, 'Orb of Transmutation')).toHaveClass(/next/);
});

test('plans an item in pictures: pick, see the cost, craft it', async () => {
  test.setTimeout(90_000);
  const page = await craft(fixture('rare-boots-speed'), 'Simple');
  await page.locator('.mode', { hasText: 'Plan it' }).click();
  const simple = page.locator('#simple');
  const tile = (name: string) => simple.locator('.s-stat').filter({ has: page.locator('.s-name', { hasText: new RegExp(`^${name}$`) }) });
  await expect(simple.locator('.s-big')).toHaveAttribute('aria-disabled', 'true');
  await expect(simple.locator('.s-group.picks .s-stat').first()).toHaveText('Movement Speed');
  await tile('Movement Speed').click();
  await tile('Fire Resistance').click();
  await tile('Life').click();
  await expect(simple.locator('.s-want')).toHaveCount(3);
  // Good at first; the bars ask for more or less.
  const speed = simple.locator('.s-want', { hasText: 'Movement Speed' });
  await expect(speed.locator('[aria-pressed="true"]')).toHaveAttribute('aria-label', 'Good Movement Speed');
  const least = await speed.locator('b').textContent();
  await speed.getByRole('button', { name: 'Best Movement Speed' }).click();
  await expect(speed.locator('b')).not.toHaveText(least!);
  await speed.getByRole('button', { name: 'Any Movement Speed' }).click();
  await simple.getByRole('button', { name: 'Leave out Life' }).click();
  await expect(tile('Life')).toHaveAttribute('aria-pressed', 'false');
  await shot(page, 'simple-plan');

  await simple.getByRole('button', { name: 'Find the cheapest way' }).click();
  await expect(simple.locator('.s-stop')).toHaveText([/^Lucky/, /^Usual/, /^Unlucky/], { timeout: 60_000 });
  await expect(simple.locator('.s-frame').last()).toContainText('Start over');
  await expect(simple.locator('.s-buy')).not.toHaveCount(0);
  await shot(page, 'simple-cost');

  // One orb at a time, on a practice item.
  await simple.getByRole('button', { name: 'Start crafting' }).click();
  await expect(simple.locator('.s-say-name')).toContainText('Orb');
  await expect(simple.locator('.s-check.not-yet')).toHaveCount(2);
  await simple.getByRole('button', { name: 'Use it' }).click();
  await expect(simple.locator('.s-affix:not(.s-want):not(.s-empty)')).not.toHaveCount(0);
  await shot(page, 'simple-craft');
  const skip = simple.getByRole('button', { name: 'Skip to a finished one' });
  const again = simple.getByRole('button', { name: 'New item' });
  if (!(await skip.isVisible())) await again.click();
  await skip.click();
  await expect(simple.locator('.s-say-title')).toHaveText('Done!', { timeout: 15_000 });
  await expect(simple.locator('.s-want.has')).toHaveCount(2);

  // The item from the game goes along with it, and the full view has the same plan.
  const own = fixture('rare-boots-speed');
  await craft(fixture('rare-ring-advanced'), 'Simple');
  await craft(own, 'Simple');
  await expect(simple.locator('.s-tally')).toContainText('Your item');
  await page.locator('.view', { hasText: 'Advanced' }).click();
  await expect(page.locator('.want-row')).toHaveCount(2);
  await expect(page.locator('.follow-head')).toContainText('Your item');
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
