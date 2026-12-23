import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { appPage } from './app-page';

const root = join(__dirname, '..');
/** Set POE2PC_DESIGNER_FIXTURE to a real filter to screenshot the designer with it. */
const fixture = process.env.POE2PC_DESIGNER_FIXTURE ?? join(root, 'test/fixtures/filters/tiered.filter');

let server: MockTradeServer;
let app: ElectronApplication;
let filterDir: string;
let userData: string;
/** A stand-in PoE2 install folder; empty unless a test copies a sound bank into it. */
let gameDir: string;
/** Set POE2_FILTER_BANK to PoE2's FMOD/Desktop/Four_ItemFilter.bank to test real sound extraction. */
const realBank = process.env.POE2_FILTER_BANK;

test.beforeEach(async ({}, testInfo) => {
  server = await startMockTradeServer();
  filterDir = mkdtempSync(join(tmpdir(), 'poe2pc-filters-'));
  copyFileSync(fixture, join(filterDir, 'My filter.filter'));
  gameDir = mkdtempSync(join(tmpdir(), 'poe2pc-game-'));
  if (testInfo.title.includes('game sounds') && realBank && existsSync(realBank)) {
    mkdirSync(join(gameDir, 'FMOD', 'Desktop'), { recursive: true });
    copyFileSync(realBank, join(gameDir, 'FMOD', 'Desktop', 'Four_ItemFilter.bank'));
  }
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: server.url,
      POE2PC_USER_DATA: (userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'))),
      POE2PC_FILTER_DIR: filterDir,
      // These tests drive the full editor; simple mode has its own (simple-mode.spec.ts).
      POE2PC_DESIGNER_MODE: 'advanced',
      POE2PC_GAME_DIR: gameDir,
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
});

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

async function openDesigner(expected = 'My filter.filter'): Promise<Page> {
  await app.evaluate(() => (globalThis as any).__poe2pc.openFilterDesigner());
  const page = await appPage(app, '/filter-designer/');
  await page.setViewportSize({ width: 1360, height: 860 });
  // The designer opens the newest filter in the folder.
  await expect(page.locator('#file-select')).toHaveValue(new RegExp(`${expected.replace('.', '\\.')}$`));
  return page;
}

/** Opens the detailed Currency tier list (the designer starts on the S/A/B… view). */
async function showCurrencyList(page: Page): Promise<void> {
  if (!(await page.locator('#lists-toggle.open').count())) await page.locator('#lists-toggle').click();
  await page.locator('.category[data-key="currency"]').click();
}

const tierCard = (page: Page, name: string) => page.locator('.tier', { has: page.locator('.tier-name', { hasText: new RegExp(`^${name}$`) }) });

test('loads a filter, moves an item between tiers, restyles a tier and saves', async () => {
  test.skip(!!process.env.POE2PC_DESIGNER_FIXTURE, 'Assertions target the bundled fixture.');
  const page = await openDesigner();

  // Opens on the top tier that is switched on; the detailed Currency list is one click away.
  await expect(page.locator('.category.active .category-name')).toHaveText('A tier');
  await showCurrencyList(page);
  await expect(page.locator('.category.active .category-name')).toHaveText('Currency');
  await expect(page.locator('.tier')).toHaveCount(5);
  await expect(tierCard(page, 'Tier C').locator('.chip-name')).toHaveText(['Exalted Orb', 'Orb of Augmentation']);

  // Search finds the item (with the trade site's data merged in) and shows its tier.
  await page.locator('#search').fill('exal');
  await page.locator('.result', { hasText: 'Exalted Orb' }).click();
  await expect(page.locator('.item-section h2')).toHaveText('Exalted Orb');
  // The item view lists the rules that name it; general ones (a rare-only highlight) only when asked for.
  await expect(page.locator('#item-rules .item-rule')).toHaveCount(1);
  await expect(page.locator('#item-rules .item-rule.always .item-rule-name')).toContainText('Tier C');
  await page.locator('#item-general').check();
  await expect(page.locator('#item-rules .item-rule')).toHaveCount(2);
  await expect(page.locator('#item-rules .item-rule').first()).toContainText('rare');

  // Move it up to Tier A.
  await page.locator('#move-target').selectOption({ label: 'Tier A' });
  await page.locator('#move-button').click();
  await expect(page.locator('#status')).toContainText('Moved Exalted Orb to Currency · Tier A');
  await expect(page.locator('#item-rules .item-rule.always .item-rule-name')).toContainText('Tier A');
  await showCurrencyList(page);
  await tierCard(page, 'Tier A').click();
  await expect(tierCard(page, 'Tier A').locator('.chip-name')).toHaveText(['Divine Orb', 'Exalted Orb', 'Mirror of Kalandra']);
  await expect(tierCard(page, 'Tier C').locator('.chip-name')).toHaveText(['Orb of Augmentation']);

  // Restyle Tier A: smaller font, a cyan beam and a purple star on the minimap.
  await page.locator('#font-size').fill('38');
  await page.locator('#beam-color').selectOption('Cyan');
  await page.locator('#minimap-color').selectOption('Purple');
  await expect(tierCard(page, 'Tier A').locator('.minimap-icon')).toHaveAttribute('fill', '#b15cff');
  await expect(page.locator('#dirty')).toHaveText('Unsaved changes');
  await snapshot(page, 'filter-designer');

  // Undo the minimap change, then save.
  await page.locator('#undo').click();
  await expect(page.locator('#minimap-color')).toHaveValue('Red');
  await page.locator('#save').click();
  await expect(page.locator('#dirty')).toHaveText('Saved');

  const saved = readFileSync(join(filterDir, 'My filter.filter'), 'utf8');
  expect(saved).toContain('\tBaseType == "Divine Orb" "Exalted Orb" "Mirror of Kalandra" # the good stuff\r\n\tSetFontSize 38\r\n');
  expect(saved).toContain('\tPlayEffect Cyan\r\n\tMinimapIcon 0 Red Star\r\n');
  expect(saved).toContain('\tBaseType == "Orb of Augmentation"\r\n');
  // The untouched original is kept next to it.
  expect(existsSync(join(filterDir, 'My filter.filter.bak'))).toBe(true);
  expect(readFileSync(join(filterDir, 'My filter.filter.bak'), 'utf8')).toBe(readFileSync(fixture, 'utf8'));
});

// NeverSink's unique tiers, cut down: a unique on a base no tier names gets the magenta "unknown item" warning.
const UNIQUES_FILTER = [
  'Show # $type->uniques $tier->t1 !apex_stier',
  '\tRarity Unique',
  '\tBaseType == "Abyss Tablet"',
  '\tSetFontSize 45',
  '',
  'Show # %H5 $type->uniques $tier->t3 !uniques_b',
  '\tRarity Unique',
  '\tBaseType == "Ancient Mail"',
  '\tSetFontSize 42',
  '',
  'Show # $type->uniques $tier->restex !utility_unknownitem',
  '\tRarity Unique',
  '\tSetFontSize 45',
  '\tSetBackgroundColor 255 0 255 255',
  '',
].join('\r\n');

test('gives uniques the filter has no tier for a tier by their price', async () => {
  // The mock trade site lists Redbeak and Bluefang on Shortsword, which the filter doesn't name;
  // its poe.ninja prices both at Tier 1.
  writeFileSync(join(filterDir, 'Uniques.filter'), UNIQUES_FILTER);
  const page = await openDesigner('Uniques.filter');
  await expect(page.locator('#status')).toContainText('New uniques got a tier from their poe.ninja price');
  await expect(page.locator('#status')).toContainText('Redbeak, Bluefang');
  await expect(page.locator('#dirty')).toHaveText('Unsaved changes');
  await page.locator('#save').click();
  await expect(page.locator('#dirty')).toHaveText('Saved');
  expect(readFileSync(join(filterDir, 'Uniques.filter'), 'utf8')).toBe(
    UNIQUES_FILTER.replace('BaseType == "Abyss Tablet"', 'BaseType == "Abyss Tablet" "Shortsword"')
      // Its Runemastered copy has no price.
      .replace('"Ancient Mail"', '"Ancient Mail" "Runemastered Shortsword"'),
  );
});

test('takes out a Runemastered base the game no longer has, so the filter loads', async () => {
  const stale = UNIQUES_FILTER.replace('"Abyss Tablet"', '"Abyss Tablet" "Runemastered Lost Jacket" "Runemastered Shortsword" "Shortsword"');
  writeFileSync(join(filterDir, 'Stale.filter'), stale);
  const page = await openDesigner('Stale.filter');
  await expect(page.locator('#status')).toContainText('Took out Runemastered Lost Jacket');
  await expect(page.locator('#dirty')).toHaveText('Unsaved changes');
  await page.locator('#save').click();
  await expect(page.locator('#dirty')).toHaveText('Saved');
  expect(readFileSync(join(filterDir, 'Stale.filter'), 'utf8')).toBe(stale.replace('"Runemastered Lost Jacket" ', ''));
});

test('drags an item onto a disabled tier and switches it on', async () => {
  test.skip(!!process.env.POE2PC_DESIGNER_FIXTURE, 'Assertions target the bundled fixture.');
  const page = await openDesigner();
  await showCurrencyList(page);
  await expect(tierCard(page, 'Tier S')).toHaveClass(/off/);
  // Fire the HTML5 drag events directly: an OS-level mouse drag is flaky on Windows test runs.
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
  await tierCard(page, 'Tier A').locator('.chip', { hasText: 'Mirror of Kalandra' }).dispatchEvent('dragstart', { dataTransfer });
  await tierCard(page, 'Tier S').dispatchEvent('dragover', { dataTransfer });
  await tierCard(page, 'Tier S').dispatchEvent('drop', { dataTransfer });
  await expect(tierCard(page, 'Tier S')).not.toHaveClass(/off/);
  await expect(tierCard(page, 'Tier S').locator('.chip-name')).toHaveText(['Mirror of Kalandra']);
  await page.keyboard.press('Control+z');
  await expect(tierCard(page, 'Tier S')).toHaveClass(/off/);
});

test('registers the designer hotkey next to the price check hotkey', async () => {
  test.skip(!!process.env.POE2PC_DESIGNER_FIXTURE, 'Not needed for screenshots.');
  const [designer, priceCheck] = await app.evaluate(({ globalShortcut }) =>
    ['CommandOrControl+F', 'CommandOrControl+E'].map((a) => globalShortcut.isRegistered(a)),
  );
  // A copy of the app already running (outside the test) owns both hotkeys system-wide.
  test.skip(!designer && !priceCheck, 'Another running copy of the app holds the hotkeys.');
  expect([designer, priceCheck]).toEqual([true, true]);
});

test('lets go of Ctrl+F while another app is in front, so Find works there', async () => {
  test.skip(!!process.env.POE2PC_DESIGNER_FIXTURE, 'Not needed for screenshots.');
  const ctrlF = () => app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('CommandOrControl+F'));
  test.skip(!(await ctrlF()), 'Another running copy of the app holds the hotkeys.');
  const setForeground = (fg: { pid: number; name: string; title: string }) =>
    app.evaluate((_electron, f) => (globalThis as any).__poe2pc.setForeground(f), fg);

  await setForeground({ pid: 1, name: 'chrome', title: 'Google - Chrome' });
  await expect.poll(ctrlF).toBe(false);
  await setForeground({ pid: 2, name: 'PathOfExileSteam', title: 'Path of Exile 2' });
  await expect.poll(ctrlF).toBe(true);
});

test('Ctrl+F opens the designer, but an app page in front keeps it for its own search', async () => {
  test.skip(!!process.env.POE2PC_DESIGNER_FIXTURE, 'Not needed for screenshots.');
  // The apps open as pages in the main window, whose title names the page on show.
  const designerShown = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((w) => w.isVisible() && w.getTitle().startsWith('Loot Filter Designer')),
    );
  await app.evaluate(() => (globalThis as any).__poe2pc.openMoneyGuides());
  const guides = await appPage(app, '/money-guides/');
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/dashboard/'))?.focus();
  });
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.getTitle() ?? '')).toMatch(/^Money/);

  expect(await guides.evaluate(() => document.activeElement?.id)).not.toBe('search');
  await app.evaluate(() => (globalThis as any).__poe2pc.pressDesignerKey());
  await expect.poll(() => guides.evaluate(() => document.activeElement?.id)).toBe('search');
  expect(await designerShown()).toBe(false);

  // With the game in front (no app window focused) the key opens the designer.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/dashboard/'))?.close();
  });
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow() === null)).toBe(true);
  await app.evaluate(() => (globalThis as any).__poe2pc.pressDesignerKey());
  await expect.poll(designerShown).toBe(true);
});

test('falls back to stand-in chimes when the game is not found', async () => {
  test.skip(!!process.env.POE2PC_DESIGNER_FIXTURE, 'Assertions target the bundled fixture.');
  const page = await openDesigner();
  await tierCard(page, 'Tier A').click();
  await expect(page.locator('#sound-source')).toContainText('stand-in chimes');
  await expect(page.locator('#sound-source button')).toHaveText('Find PoE2…');
  await page.locator('#sound-play').click();
  expect(await page.evaluate(() => (window as any).__designerPreview.lastPlayed)).toEqual({ id: '1', source: 'chime' });
});

test('plays the game sounds read from the PoE2 install', async () => {
  test.skip(!realBank || !existsSync(realBank), 'Set POE2_FILTER_BANK to the game sound bank.');
  const page = await openDesigner();
  await tierCard(page, 'Tier A').click();
  await expect(page.locator('#sound-source')).toContainText("game's own sounds (16 found)");
  await page.locator('#sound-id').selectOption('12');
  await page.locator('#sound-play').click();
  expect(await page.evaluate(() => (window as any).__designerPreview.lastPlayed)).toEqual({ id: '12', source: 'game' });
});

/** A short tone as a .wav, standing in for a spoken-name clip. */
function writeClip(path: string): void {
  const rate = 8000;
  const n = rate / 5;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(i / 4) * 8000), 44 + i * 2);
  writeFileSync(path, buf);
}

test('spoken names: matches clips to items, writes [SAY] rules, mutes one and switches off', async () => {
  test.skip(!!process.env.POE2PC_DESIGNER_FIXTURE, 'Assertions target the bundled fixture.');
  for (const name of ['Divine Orb', 'Exalted Orb', '_Woah Jackpot', 'Old League Thing']) writeClip(join(filterDir, `${name}.wav`));
  const file = join(filterDir, 'My filter.filter');
  const page = await openDesigner();

  // On by default: Divine Orb sits on tier A, which plays a sound, so it will say its name.
  await expect(page.locator('#tts-toggle')).toBeChecked();
  await expect(page.locator('#tts-count')).toHaveText('1 item');
  await expect(page.locator('#dirty')).toHaveText('Spoken names not saved');
  await expect(tierCard(page, 'Tier A').locator('.chip.spoken .chip-name')).toHaveText(['Divine Orb']);

  // The clip list says which item each clip names and whether it plays.
  await page.locator('#tts-view').click();
  const group = (status: string) => page.locator(`.tts-group[data-status="${status}"] .tts-item`);
  await expect(group('spoken')).toHaveText(['Divine Orb']);
  await expect(group('quiet')).toHaveText(['Exalted Orb']);
  await expect(group('unknown')).toHaveText(['Old League Thing']);
  await expect(group('reactions')).toHaveText(['Woah Jackpot']);
  await page.locator('.tts-row[data-item="Divine Orb"] .tts-play').click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__designerPreview.lastPlayed))
    .toEqual({ id: 'Divine Orb.wav', source: 'clip' });

  // Saving writes a narrowed copy of tier A, with the clip in place of the alert, above it.
  await page.locator('#save').click();
  await expect(page.locator('#dirty')).toHaveText('Saved');
  let saved = readFileSync(file, 'utf8');
  expect(saved).toContain(
    'Show # [SAY] Divine Orb - spoken copy of the rule below\r\n\tClass == "Stackable Currency"\r\n\tBaseType == "Divine Orb"\r\n',
  );
  expect(saved).toContain('\tCustomAlertSound "Divine Orb.wav" 300\r\n\tPlayEffect Red\r\n\tMinimapIcon 0 Red Star\r\n\r\nShow # $type->currency $tier->a\r\n');

  // Moving Exalted Orb to tier A makes it speak too; switching Divine Orb off keeps its tier sound.
  await page.locator('.tts-row[data-item="Exalted Orb"] .tts-item').click();
  await page.locator('#move-target').selectOption({ label: 'Tier A' });
  await page.locator('#move-button').click();
  await expect(group('spoken')).toHaveText(['Divine Orb', 'Exalted Orb']);
  await page.locator('.tts-row[data-item="Divine Orb"] .switch').click();
  await expect(group('muted')).toHaveText(['Divine Orb']);
  await snapshot(page, 'tts-list');
  await page.locator('#save').click();
  await expect(page.locator('#dirty')).toHaveText('Saved');
  saved = readFileSync(file, 'utf8');
  expect(saved).toContain('[SAY] Exalted Orb');
  expect(saved).not.toContain('[SAY] Divine Orb');

  // Switched off for this filter: saving takes the spoken rules out again.
  await page.locator('label[for="tts-toggle"]').click();
  await expect(page.locator('#tts-count')).toHaveText('off');
  await expect(page.locator('#dirty')).toHaveText('Spoken names not saved');
  await page.locator('#save').click();
  await expect(page.locator('#dirty')).toHaveText('Saved');
  expect(readFileSync(file, 'utf8')).not.toContain('[SAY]');
  expect(JSON.parse(readFileSync(join(userData, 'filter-designer', 'tts-settings.json'), 'utf8'))).toEqual({
    offFor: ['My filter.filter'],
    muted: ['Divine Orb'],
    offTiers: {},
  });
});

test('tier view: restyles a whole tier and switches its spoken names off', async () => {
  test.skip(!!process.env.POE2PC_DESIGNER_FIXTURE, 'Assertions target the bundled fixture.');
  copyFileSync(join(root, 'test/fixtures/filters/parent-tiers.filter'), join(filterDir, 'Parent.filter'));
  for (const name of ['Divine Orb', 'Exalted Orb', 'Omen of Light']) writeClip(join(filterDir, `${name}.wav`));
  const file = join(filterDir, 'Parent.filter');
  const page = await openDesigner('Parent.filter');

  // S, A and B gather the rules of that letter from every tier list; untiered gear stays in the detailed lists.
  await expect(page.locator('.parent-tier .tier-letter')).toHaveText(['S', 'A', 'B']);
  await expect(page.locator('.category.active .category-name')).toHaveText('S tier');
  await expect(page.locator('.list-head')).toHaveText(['Currency', 'Omens', 'Uniques']);
  await expect(page.locator('.tier')).toHaveCount(3);
  await expect(page.locator('#tts-count')).toHaveText('3 items');
  await expect(page.locator('#tier-tts-note')).toHaveText('2 items say their name');

  // One change restyles every S rule; undo takes it back in one step.
  await page.locator('#tier-sound').selectOption('3');
  await page.locator('#tier-beam').selectOption('Orange');
  await expect(page.locator('#tier-beam')).toHaveValue('Orange');
  await page.keyboard.press('Control+z');
  // Back to two red beams and a belt with none: the beam reads as mixed again.
  await expect(page.locator('#tier-beam option:checked')).toHaveText('Mixed (keep)');
  await expect(page.locator('#tier-sound')).toHaveValue('3');

  // Spoken names off for S only: its items keep the tier sound, A still speaks.
  await page.locator('#tier-overrides .switch').click();
  await expect(page.locator('#tier-tts-note')).toHaveText('Off: 2 items keep the tier sound');
  await expect(page.locator('.parent-tier[data-tier="s"] .tier-mute')).toHaveCount(1);
  await expect(page.locator('#tts-count')).toHaveText('1 item');
  await snapshot(page, 'tier-view');

  await page.locator('#save').click();
  await expect(page.locator('#dirty')).toHaveText('Saved');
  const saved = readFileSync(file, 'utf8');
  expect(saved.match(/PlayAlertSound 3 300/g)).toHaveLength(3);
  expect(saved).toContain('[SAY] Exalted Orb');
  expect(saved).not.toContain('[SAY] Divine Orb');
  expect(saved).not.toContain('[SAY] Omen of Light');
  expect(JSON.parse(readFileSync(join(userData, 'filter-designer', 'tts-settings.json'), 'utf8'))).toMatchObject({
    offTiers: { 'Parent.filter': ['s'] },
  });

  // The spoken-names list explains why they are quiet.
  await page.locator('#tts-view').click();
  await expect(page.locator('.tts-group[data-status="tierOff"] .tts-item')).toHaveText(['Divine Orb', 'Omen of Light']);
});

test('rule builder: makes, edits and deletes your own rule', async () => {
  test.skip(!!process.env.POE2PC_DESIGNER_FIXTURE, 'Assertions target the bundled fixture.');
  const file = join(filterDir, 'My filter.filter');
  const page = await openDesigner();
  await expect(page.locator('.category.active .category-name')).toHaveText('A tier');

  await page.locator('#new-rule').click();
  await page.locator('#rb-name').fill('Big exalt stacks');
  await page.locator('#rb-items-input').fill('Exalted Orb');
  await page.locator('#rb-items-input').press('Enter');
  await expect(page.locator('#rb-items .chip-name')).toHaveText(['Exalted Orb']);
  await page.locator('#rb-stack').fill('5');
  await page.locator('#rb-parent').selectOption('a');
  await page.locator('#rb-above').selectOption({ label: 'Tier A' });
  await page.locator('#rb-look').selectOption({ label: 'Tier A' });
  await snapshot(page, 'rule-builder');
  await page.locator('#rb-save').click();

  // It lands in tier A, above the rule it copies the look of, and is selected for styling.
  await expect(page.locator('#rule-builder')).toHaveCount(0);
  await expect(page.locator('.tier .tier-name')).toHaveText(['Big exalt stacks', 'Tier A']);
  await expect(page.locator('.style-section h2')).toHaveText('Big exalt stacks');
  await page.locator('#save').click();
  await expect(page.locator('#dirty')).toHaveText('Saved');
  expect(readFileSync(file, 'utf8')).toContain(
    'Show # $type->currency $tier->custom1 !custom_a Big exalt stacks\r\n\tBaseType == "Exalted Orb"\r\n\tStackSize >= 5\r\n\tSetFontSize 45\r\n',
  );

  // Edit its conditions: the look stays.
  await page.locator('#edit-rule').click();
  await expect(page.locator('#rb-stack')).toHaveValue('5');
  await page.locator('#rb-stack').fill('10');
  await page.locator('#rb-save').click();
  await page.locator('#save').click();
  await expect(page.locator('#dirty')).toHaveText('Saved');
  expect(readFileSync(file, 'utf8')).toContain('\tStackSize >= 10\r\n\tSetFontSize 45\r\n');

  // Delete it; undo brings it back.
  await page.locator('#delete-rule').click();
  await expect(page.locator('.tier .tier-name')).toHaveText(['Tier A']);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.tier .tier-name')).toHaveText(['Big exalt stacks', 'Tier A']);
});

test('item view: every rule that can catch an item, and a new rule from there', async () => {
  test.skip(!!process.env.POE2PC_DESIGNER_FIXTURE, 'Assertions target the bundled fixture.');
  copyFileSync(join(root, 'test/fixtures/filters/parent-tiers.filter'), join(filterDir, 'Parent.filter'));
  const page = await openDesigner('Parent.filter');
  await page.locator('#search').fill('gold ri');
  await page.locator('.result', { hasText: 'Gold Ring' }).click();

  // The class is worked out from the name; only the rare jewellery rule names it.
  await expect(page.locator('.item-head-main h1')).toHaveText('Gold Ring');
  await expect(page.locator('#item-class')).toHaveValue('');
  await expect(page.locator('#item-rules .item-rule-name')).toContainText([/Tier 1/]);
  await page.locator('#item-general').check();
  await page.locator('#item-rarity [data-value="Normal"]').click();
  // As a normal item the rare rule drops out; only the waystone rule is left, as a "maybe" by class.
  await expect(page.locator('#item-rules .item-rule')).toHaveCount(1);
  await expect(page.locator('#item-rules .item-rule')).toContainText('Waystones');
  await expect(page.locator('#item-summary')).toContainText('None is certain');

  // A rule just for it, prefilled with the item, lands on top of the list.
  await page.locator('#item-new-rule').click();
  await expect(page.locator('#rb-items .chip-name')).toHaveText(['Gold Ring']);
  await page.locator('#rb-name').fill('Gold rings');
  await page.locator('#rb-save').click();
  await expect(page.locator('#item-rules .item-rule.always .item-rule-name')).toContainText('Gold rings');
  await snapshot(page, 'item-view');
});

test('screenshot with a real filter', async () => {
  test.skip(!process.env.POE2PC_DESIGNER_FIXTURE, 'Set POE2PC_DESIGNER_FIXTURE to a .filter file.');
  const page = await openDesigner();
  await page.locator('#search').fill('rattling sce');
  await page.locator('.result', { hasText: 'Rattling Sceptre' }).first().click();
  await snapshot(page, 'filter-designer-real');
});

async function snapshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', `${name}.png`) });
}
