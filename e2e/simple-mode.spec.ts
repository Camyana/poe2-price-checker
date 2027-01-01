import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { startNinja } from './mock-ninja';
import { appPage } from './app-page';
import { openRailPage } from './designer-pages';

// The designer's simple mode: setup wizard, Home, Loot, Class, Items, Prices and Sounds.
const root = join(__dirname, '..');
const fixtures = join(root, 'test/fixtures/filters');
/** Set POE2PC_DESIGNER_FIXTURE to a real NeverSink filter to screenshot every page with it. */
const realFilter = process.env.POE2PC_DESIGNER_FIXTURE;
const shots = join(root, 'e2e/screenshots');

let trade: MockTradeServer;
let ninja: Awaited<ReturnType<typeof startNinja>>;
let starter: { url: string; close(): Promise<void> } | undefined;
let app: ElectronApplication;
let filterDir: string;
let userData: string;

/** Serves a filter the way GitHub serves NeverSink's. */
async function startStarter(file: string): Promise<{ url: string; close(): Promise<void> }> {
  const server: Server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end(readFileSync(file));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/neversink.filter`, close: () => new Promise((r) => server.close(() => r())) };
}

/** A short tone as a .wav, so voice previews have something to decode. */
function tone(ms = 120, hz = 440): Buffer {
  const rate = 8000;
  const n = Math.round((rate * ms) / 1000);
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 8000), i * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

/** A voices folder with two small packs, laid out like the app's (see scripts/voices.mjs). */
function makeVoices(): string {
  const dir = mkdtempSync(join(tmpdir(), 'poe2pc-voices-'));
  const packs = [
    { id: 'arena', name: 'Arena Announcer', blurb: 'Booming arena callouts.', files: ['Divine Orb.wav', 'Mirror of Kalandra.wav', '_Woah Jackpot.wav'], sample: ['Divine Orb.wav', '_Woah Jackpot.wav'] },
    { id: 'shipai', name: 'Ship AI', blurb: 'Calm starship computer.', files: ['Divine Orb.wav', '_Woah Jackpot.wav'] },
  ] as { id: string; name: string; blurb: string; files: string[]; sample?: string[] }[];
  packs.forEach((p, order) => {
    mkdirSync(join(dir, p.id));
    for (const f of [...p.files, 'preview-intro.wav']) writeFileSync(join(dir, p.id, f), tone());
    const meta = { id: p.id, name: p.name, blurb: p.blurb, order, preview: { intro: 'preview-intro.wav', item: 'Divine Orb.wav' }, ...(p.sample ? { sample: p.sample } : {}) };
    writeFileSync(join(dir, p.id, 'pack.json'), JSON.stringify(meta));
  });
  return dir;
}

/**
 * `voices`: a voices folder (POE2PC_VOICES_DIR); without one the app has no
 * packs. `clips`: a folder whose .mp3/.wav clips are copied next to the filter.
 */
async function launch(fixture: string | null, voices?: string, clips?: string): Promise<Page> {
  trade = await startMockTradeServer();
  ninja = await startNinja();
  starter = await startStarter(join(fixtures, 'build-strictness.filter'));
  filterDir = mkdtempSync(join(tmpdir(), 'poe2pc-filters-'));
  if (fixture) copyFileSync(fixture, join(filterDir, 'My filter.filter'));
  if (clips) for (const f of readdirSync(clips)) if (/\.(mp3|wav)$/i.test(f)) copyFileSync(join(clips, f), join(filterDir, f));
  userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: trade.url,
      POE2PC_NINJA_BASE_URL: ninja.url,
      POE2PC_STARTER_URL: starter.url,
      POE2PC_USER_DATA: userData,
      POE2PC_FILTER_DIR: filterDir,
      POE2PC_GAME_DIR: mkdtempSync(join(tmpdir(), 'poe2pc-game-')),
      POE2PC_VOICES_DIR: voices ?? '',
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
  await app.evaluate(() => (globalThis as any).__poe2pc.openFilterDesigner());
  const page = await appPage(app, '/filter-designer/');
  // Previews and alert sounds stay silent on the machine running the tests.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.webContents.setAudioMuted(true)));
  await page.setViewportSize({ width: 1360, height: 860 });
  return page;
}

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
  await ninja?.close();
  await starter?.close();
});

const saved = () => readFileSync(join(filterDir, 'My filter.filter'), 'utf8');

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(shots, { recursive: true });
  // Right after the window opens, Electron can refuse a capture once ("Unable to capture screenshot").
  for (let attempt = 0; ; attempt++) {
    try {
      await page.screenshot({ path: join(shots, `${name}.png`) });
      return;
    } catch (err) {
      if (attempt === 2) throw err;
      await page.waitForTimeout(300);
    }
  }
}

/** Opens with the wizard closed. */
async function openSimple(fixture: string, voices?: string): Promise<Page> {
  const page = await launch(fixture, voices);
  await expect(page.locator('#s-wizard')).toBeVisible();
  await page.locator('#s-wiz-close').click();
  await expect(page.locator('#s-wizard')).toHaveCount(0);
  return page;
}

test('setup wizard: filter, class, loot level, then save and how to load it in game', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await launch(join(fixtures, 'build-strictness.filter'));

  // Simple mode is the default: the rail, no sidebar, and setup opens by itself the first time.
  await expect(page.locator('body')).toHaveClass(/mode-simple/);
  await expect(page.locator('.layout')).toBeHidden();
  await expect(page.locator('#s-wizard')).toBeVisible();
  await expect(page.locator('.s-stepper li')).toHaveText(['1Filter', '2Class', '3Chase', '4Loot', '5Style', '6Play']);
  await expect(page.locator('.s-file.active .s-file-name')).toHaveText('My filter');

  // Class: Shadow switches off other classes' campaign gear.
  await page.locator('#s-wiz-next').click();
  await expect(page.locator('.s-wizard-title')).toHaveText('Your class');
  await page.locator('.s-class[data-class="Shadow"]').click();
  await expect(page.locator('.s-class.active')).toHaveAttribute('data-class', 'Shadow');

  // Chase: its own step; Enter in the search picks the best match.
  await page.locator('#s-wiz-next').click();
  const wiz = page.locator('#s-wizard');
  await expect(page.locator('.s-wizard-title')).toHaveText('Bases to chase');
  await wiz.locator('.ch-search').fill('warmonger');
  await wiz.locator('.ch-search').press('Enter');
  await expect(wiz.locator('.ch-row[data-chase="Warmonger Bow"]')).toBeVisible();

  // Loot: hovering a level previews what changes; clicking picks it.
  await page.locator('#s-wiz-next').click();
  await expect(wiz.locator('.s-level-name')).toHaveText('Semi-Strict');
  await wiz.locator('.s-bar[data-level="4"]').hover();
  await expect(wiz.locator('.s-level-name')).toHaveText('Very Strict');
  // The drop pile marks what that level would hide, and the band says where it fits.
  await expect(wiz.locator('.s-drop.lose').first()).toBeVisible();
  await expect(wiz.locator('.s-drop.lose').first()).toContainText('Orb of Augmentation');
  await expect(wiz.locator('.s-pile-delta')).toHaveText(/^\d+ more hidden$/);
  await expect(wiz.locator('.s-stage.on')).toHaveText('Maps');
  await expect(wiz.locator('.s-tierchip.lose').first()).toBeVisible();
  await wiz.locator('.s-bar[data-level="3"]').click();
  await expect(wiz.locator('.s-bar.active')).toHaveAttribute('data-level', '3');
  await page.mouse.move(5, 5);
  await expect(wiz.locator('.s-level-name')).toHaveText('Strict');

  // Style: NeverSink's own look is the one in use; another is one click (see style-page.spec.ts).
  await page.locator('#s-wiz-next').click();
  await expect(page.locator('.s-wizard-title')).toHaveText('Pick a style');
  await expect(wiz.locator('.s-style-card.active')).toHaveAttribute('data-theme', 'neversink');

  // Play: save, then the menu path with the filter's name, and the reload command.
  await page.locator('#s-wiz-next').click();
  await expect(page.locator('.s-wizard-title')).toHaveText('Ready to play');
  await expect(wiz.locator('.s-path b')).toHaveText('My filter');
  await expect(wiz.locator('.s-play-save')).toBeEnabled();
  await wiz.locator('.s-play-save').click();
  await expect(wiz.locator('.s-play-save')).toHaveText('Saved');
  expect(saved()).toContain('# TYPE:     3-STRICT');
  expect(saved()).toMatch(/# BUILD: +class=Shadow;/);
  expect(saved()).toContain('$type->chase $tier->warmongerbow Warmonger Bow');
  // Reload in game: e2e runs only note which filter asked, they never type into a real window.
  await wiz.locator('.s-reload').click();
  await expect(page.locator('#status')).toHaveText('Reloaded the filter in game.');
  expect(await app.evaluate(() => (globalThis as any).__poe2pc.filterReloads())).toEqual(['My filter.filter']);

  // Back steps back; Done closes it and remembers.
  await page.locator('#s-wiz-back').click();
  await expect(page.locator('.s-wizard-title')).toHaveText('Pick a style');
  await page.locator('#s-wiz-next').click();
  await page.locator('#s-wiz-next').click();
  await expect(page.locator('#s-wizard')).toHaveCount(0);

  // Home sums it up.
  await expect(page.locator('#s-filter-name')).toHaveText('My filter');
  await expect(page.locator('.s-tile[data-page="loot"] .s-tile-value')).toHaveText('Strict');
  await expect(page.locator('.s-tile[data-page="class"] .s-tile-value')).toHaveText('Shadow');
  await expect(page.locator('.s-tile[data-page="chase"] .s-tile-value')).toHaveText('1 base');
  await expect(page.locator('#save')).toHaveText('Saved');

  // The setup button opens it again; Escape closes it.
  await page.locator('#s-open-setup').click();
  await expect(page.locator('#s-wizard')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#s-wizard')).toHaveCount(0);
});

test('no filter yet: setup gets NeverSink\'s filter', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await launch(null);
  await expect(page.locator('#s-wizard')).toBeVisible();
  await expect(page.locator('.s-file:not(.special)')).toHaveCount(0);
  await expect(page.locator('#s-get-neversink')).toHaveClass(/suggested/);
  await expect(page.locator('#s-wiz-next')).toBeDisabled();
  await shot(page, 'simple-wizard-no-filter');

  await page.locator('#s-get-neversink').click();
  await expect(page.locator('.s-file.active .s-file-name')).toHaveText('NeverSink');
  await expect(page.locator('#s-wiz-next')).toBeEnabled();
  expect(existsSync(join(filterDir, 'NeverSink.filter'))).toBe(true);
  expect(readFileSync(join(filterDir, 'NeverSink.filter'), 'utf8')).toBe(readFileSync(join(fixtures, 'build-strictness.filter'), 'utf8'));
  await expect(page.locator('#file-pill')).toHaveText('NeverSink');

  // A second download never overwrites the first.
  await page.locator('#s-get-neversink').click();
  await expect(page.locator('.s-file.active .s-file-name')).toHaveText('NeverSink (2)');
});

test('rename: from Home and from the wizard; the file and its backup follow', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await openSimple(join(fixtures, 'build-strictness.filter'));
  copyFileSync(join(fixtures, 'parent-tiers.filter'), join(filterDir, 'Other.filter'));
  writeFileSync(join(filterDir, 'My filter.filter.bak'), 'backup');
  await page.locator('.s-rail-btn[data-page="home"]').click();
  await expect(page.locator('#s-filter-name')).toHaveText('My filter');

  // Escape leaves the name as it was.
  await page.locator('.s-rename[data-rename="hero"]').click();
  const input = page.locator('.s-rename-input[data-rename="hero"]');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('My filter');
  await input.fill('Nope');
  await input.press('Escape');
  await expect(page.locator('#s-filter-name')).toHaveText('My filter');

  // A name Windows can't use, or one taken by another filter, is refused and the box stays open.
  await page.locator('.s-rename[data-rename="hero"]').click();
  await input.fill('maps/strict');
  await input.press('Enter');
  await expect(page.locator('#status')).toContainText("can't have");
  await expect(input).toBeVisible();
  await input.fill('other');
  await input.press('Enter');
  await expect(page.locator('#status')).toContainText('already a filter called Other');
  await expect(input).toBeVisible();

  // Enter renames the file; the backup goes along, and nothing else is written.
  await input.fill('Shadow campaign');
  await input.press('Enter');
  await expect(page.locator('#s-filter-name')).toHaveText('Shadow campaign');
  await expect(page.locator('#status')).toContainText('Renamed to Shadow campaign');
  await expect(page.locator('#file-pill')).toContainText('Shadow campaign');
  expect(existsSync(join(filterDir, 'Shadow campaign.filter'))).toBe(true);
  expect(existsSync(join(filterDir, 'My filter.filter'))).toBe(false);
  expect(readFileSync(join(filterDir, 'Shadow campaign.filter.bak'), 'utf8')).toBe('backup');
  expect(readFileSync(join(filterDir, 'Shadow campaign.filter'), 'utf8')).toBe(readFileSync(join(fixtures, 'build-strictness.filter'), 'utf8'));

  // Edits still save to the renamed file.
  await page.locator('.s-rail-btn[data-page="loot"]').click();
  await page.locator('.s-bar[data-level="4"]').click();
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(readFileSync(join(filterDir, 'Shadow campaign.filter'), 'utf8')).toContain('# TYPE:     4-VERY-STRICT');
  expect(existsSync(join(filterDir, 'My filter.filter'))).toBe(false);

  // The wizard's last step shows the name the game lists, and renames there too (clicking away keeps it).
  await page.locator('#s-open-setup').click();
  for (let i = 0; i < 8 && (await page.locator('.s-wizard-title').textContent()) !== 'Ready to play'; i++) await page.locator('#s-wiz-next').click();
  await expect(page.locator('#s-wizard .s-path b')).toHaveText('Shadow campaign');
  await page.locator('.s-rename[data-rename="play"]').click();
  const playInput = page.locator('.s-rename-input[data-rename="play"]');
  await playInput.fill('Shadow maps');
  await page.locator('.s-wizard-title').click();
  await expect(page.locator('#s-wizard .s-path b')).toHaveText('Shadow maps');
  expect(existsSync(join(filterDir, 'Shadow maps.filter'))).toBe(true);
  expect(existsSync(join(filterDir, 'Shadow campaign.filter'))).toBe(false);
  await shot(page, 'simple-rename-wizard');
  await page.keyboard.press('Escape');
  await page.locator('.s-rail-btn[data-page="home"]').click();
  await expect(page.locator('#s-filter-name')).toHaveText('Shadow maps');
  await page.locator('.s-rename[data-rename="hero"]').click();
  await shot(page, 'simple-rename-home');
});

test('setup fits a small window with many filters: the list scrolls, the buttons stay in view', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await launch(join(fixtures, 'build-strictness.filter'));
  for (let i = 1; i <= 15; i++) copyFileSync(join(fixtures, 'parent-tiers.filter'), join(filterDir, `Filter number ${i}.filter`));
  await page.locator('#s-wiz-close').click();
  await page.reload();
  await page.setViewportSize({ width: 820, height: 520 });
  await page.locator('#s-open-setup').click();
  await expect(page.locator('.s-file')).toHaveCount(16);
  await expect(page.locator('#s-get-neversink')).toBeInViewport();
  await expect(page.locator('#s-open-file')).toBeInViewport();
  await expect(page.locator('#s-wiz-next')).toBeInViewport();
  const body = page.locator('.s-wizard-body');
  expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await page.locator('.s-file').last().scrollIntoViewIfNeeded();
  await expect(page.locator('.s-file').last()).toBeInViewport();
  await expect(page.locator('#s-wiz-next')).toBeInViewport();
  await shot(page, 'simple-wizard-many-filters-small');
  // Outside the wizard, the rail is taller than the window: it scrolls, and so does the page.
  await page.keyboard.press('Escape');
  await page.locator('#s-rail-more').click();
  const fits = await page.evaluate(() => {
    const simple = document.querySelector('.simple')!.getBoundingClientRect();
    const pageEl = document.querySelector('.s-page')!;
    const rail = document.querySelector('.s-rail')!;
    return { pageBottom: pageEl.getBoundingClientRect().bottom, simpleBottom: simple.bottom, railScrolls: rail.scrollHeight > rail.clientHeight };
  });
  expect(fits.pageBottom).toBeLessThanOrEqual(fits.simpleBottom + 1);
  expect(fits.railScrolls).toBe(true);
  await page.locator('.s-page').evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect(page.locator('.s-home .s-play')).toBeInViewport();
});

test('loot and class pages, and the switch to the full editor and back', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await openSimple(join(fixtures, 'build-strictness.filter'));

  await page.locator('.s-rail-btn[data-page="loot"]').click();
  await page.locator('.s-bar[data-level="0"]').click();
  await expect(page.locator('.s-level-name')).toHaveText('Soft');
  await expect(page.locator('#save')).toHaveText('Save');
  // Arrow keys step through the levels.
  await page.locator('.s-bar[data-level="0"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.s-bar.active')).toHaveAttribute('data-level', '1');
  await page.locator('#undo').click();
  await expect(page.locator('.s-bar.active')).toHaveAttribute('data-level', '0');
  // Typical drops for the campaign or for maps.
  await expect(page.locator('.s-stage.on')).toHaveText('Campaign');
  await page.locator('.s-seg-btn[data-scene="maps"]').click();
  await expect(page.locator('.s-seg-btn[data-scene="maps"]')).toHaveClass(/active/);
  await expect(page.locator('.s-pile-count')).toContainText('of 18 show');
  await expect(page.locator('.s-drop', { hasText: 'Divine Orb' })).not.toHaveClass(/gone/);

  await page.locator('.s-rail-btn[data-page="class"]').click();
  await page.locator('.s-class[data-class="Witch"]').click();
  await expect(page.locator('.s-class.active')).toHaveAttribute('data-class', 'Witch');
  await page.locator('#s-gear summary').click();
  await expect(page.locator('.s-chip[data-gear="wands"]')).toHaveClass(/active/);
  await page.locator('.s-chip[data-gear="bows"]').click();
  await expect(page.locator('.s-chip[data-gear="bows"]')).toHaveClass(/active/);
  // Witch gear plus bows is no class any more.
  await expect(page.locator('.s-class.active')).toHaveCount(0);

  // Advanced shows the full editor on the same filter, with the edits; Simple comes back.
  await page.locator('#mode-toggle .view-option:not(.on)').click();
  await expect(page.locator('body')).toHaveClass(/mode-advanced/);
  await expect(page.locator('.layout')).toBeVisible();
  await expect(page.locator('#simple')).toBeHidden();
  await expect(page.locator('#dirty')).toHaveText('Unsaved changes');
  await page.locator('#build-view').click();
  await expect(page.locator('#bx-level-name')).toHaveText('Soft');
  await page.locator('#mode-toggle .view-option:not(.on)').click();
  await expect(page.locator('body')).toHaveClass(/mode-simple/);
  await expect(page.locator('.s-chip[data-gear="bows"]')).toHaveClass(/active/);

  await page.keyboard.press('Control+s');
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toContain('# TYPE:     0-SOFT');
});

/** What the Items page offers for every item, in this order. */
const TIERS = ['s', 'a', 'b', 'c', 'd', 'e', 'hide', 'default'];

test('items: search, pick a look, hide it: picks are overrides at the top, listed with a reset', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await openSimple(join(fixtures, 'currency-tiers.filter'));

  await page.keyboard.press('Control+f');
  await expect(page.locator('.s-page')).toHaveAttribute('data-page', 'items');
  await expect(page.locator('#s-search')).toBeFocused();
  await page.locator('#s-search').fill('chaos');
  await page.locator('.s-result[data-item="Chaos Orb"]').click();
  await expect(page.locator('#s-item-name')).toHaveText('Chaos Orb');
  // The same tiers for every item, on its default until one is picked.
  expect(await page.locator('.s-look').evaluateAll((tiles) => tiles.map((t) => (t as HTMLElement).dataset.look))).toEqual(TIERS);
  await expect(page.locator('.s-look.active')).toHaveAttribute('data-look', 'default');
  await expect(page.locator('#s-item-default')).toContainText('B tier by default');
  await shot(page, 'simple-items-fixture');

  await page.locator('.s-look[data-look="s"]').click();
  await expect(page.locator('.s-look.active')).toHaveAttribute('data-look', 's');
  await expect(page.locator('#status')).toContainText('Chaos Orb is now S tier');
  // The default stays known, whatever is picked.
  await expect(page.locator('#s-item-default')).toContainText('B tier by default');
  await page.locator('.s-look[data-look="hide"]').click();
  await expect(page.locator('.s-look.active')).toHaveAttribute('data-look', 'hide');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  let text = saved().replace(/\r\n/g, '\n');
  const tier = (letter: string) => new RegExp(`\\$type->currency \\$tier->${letter} [^\\n]*\\n(?:[^\\n]*\\n)*?\\s*BaseType == ([^\\n]*)`).exec(text)?.[1] ?? '';
  // The tier list keeps it in B; the override at the top hides it.
  expect(tier('b')).toContain('"Chaos Orb"');
  expect(tier('exhide')).not.toContain('"Chaos Orb"');
  const firstRule = /^(?:Show|Hide)[^\n]*\n(?:\t[^\n]*\n)*/m.exec(text)?.[0] ?? '';
  expect(firstRule).toMatch(/^Hide # \$type->overrides \$tier->custom\d+ Chaos Orb\n\tBaseType == "Chaos Orb"\n/);
  expect(text).toContain("# Your overrides: looks picked on the loot filter designer's Items page.");

  // The empty search lists it under "Your overrides"; its reset gives the filter's look back.
  await page.locator('#s-search').fill('');
  await expect(page.locator('#s-overrides')).toHaveText('Your overrides');
  await expect(page.locator('.s-override-row')).toHaveCount(1);
  await expect(page.locator('.s-override-row')).toHaveAttribute('data-override', 'Chaos Orb');
  await shot(page, 'simple-items-overrides');
  await page.locator('.s-override-row .s-override-reset').click();
  await expect(page.locator('#status')).toContainText('Chaos Orb is back to its default');
  await expect(page.locator('.s-override-row')).toHaveCount(0);
  await expect(page.locator('.s-look.active')).toHaveAttribute('data-look', 'default');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  text = saved().replace(/\r\n/g, '\n');
  expect(text).toBe(readFileSync(join(fixtures, 'currency-tiers.filter'), 'utf8').replace(/\r\n/g, '\n'));
});

test('items: an uncut gem level gets an override of its own, and hides', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await openSimple(join(fixtures, 'uncut-gems.filter'));
  const gem = 'Uncut Skill Gem (Level 18)';

  await page.keyboard.press('Control+f');
  await page.locator('#s-search').fill('skill gem 18');
  await page.locator(`.s-result[data-item="${gem}"]`).click();
  await expect(page.locator('#s-item-name')).toHaveText(gem);
  // The same tiers as any item, though the filter cuts gems up by level.
  expect(await page.locator('.s-look').evaluateAll((tiles) => tiles.map((t) => (t as HTMLElement).dataset.look))).toEqual(TIERS);
  await expect(page.locator('.s-look.active')).toHaveAttribute('data-look', 'default');

  await page.locator('.s-look[data-look="hide"]').click();
  await expect(page.locator('.s-look.active')).toHaveAttribute('data-look', 'hide');
  await expect(page.locator('#status')).toContainText(`${gem} is hidden`);
  await shot(page, 'simple-items-uncut-gem');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  let text = saved().replace(/\r\n/g, '\n');
  expect(text).toContain('Hide # $type->overrides $tier->custom1 Uncut Skill Gem (Level 18)\n\tBaseType "Uncut Skill Gem"\n\tGemLevel 18\n');
  expect(text).not.toMatch(/BaseType[^\n]*\(Level 18\)/);

  // Back to its default: the override goes again.
  await page.locator('.s-look[data-look="default"]').click();
  await expect(page.locator('.s-look.active')).toHaveAttribute('data-look', 'default');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  text = saved().replace(/\r\n/g, '\n');
  expect(text).not.toContain('GemLevel 18\n\tSetFontSize 18');
  expect(text).toBe(readFileSync(join(fixtures, 'uncut-gems.filter'), 'utf8').replace(/\r\n/g, '\n'));
});

test('items: a filter that names a gem level in a tier is repaired on open', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const broken = join(mkdtempSync(join(tmpdir(), 'poe2pc-broken-')), 'broken.filter');
  writeFileSync(
    broken,
    readFileSync(join(fixtures, 'uncut-gems.filter'), 'utf8').replace(
      'BaseType == "Chance Shard" "Transmutation Shard"',
      'BaseType == "Chance Shard" "Transmutation Shard" "Uncut Skill Gem (Level 18)"',
    ),
  );
  const page = await openSimple(broken);
  await expect(page.locator('#status')).toContainText('Fixed Uncut Skill Gem (Level 18) (hidden): it is now one of your overrides, at the top of the filter.');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  const text = saved().replace(/\r\n/g, '\n');
  expect(text).not.toMatch(/BaseType[^\n]*\(Level 18\)/);
  expect(text).toContain('\tBaseType "Uncut Skill Gem"\n\tGemLevel 18\n');
  await page.keyboard.press('Control+f');
  await page.locator('#s-search').fill('skill gem 18');
  await page.locator('.s-result[data-item="Uncut Skill Gem (Level 18)"]').click();
  await expect(page.locator('.s-look.active')).toHaveAttribute('data-look', 'hide');
});

test('prices: re-tier currency by today\'s prices', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await openSimple(join(fixtures, 'currency-tiers.filter'));
  await openRailPage(page, 'prices');
  await expect(page.locator('#s-price-count')).toHaveText(/^\d+$/);
  const n = Number(await page.locator('#s-price-count').textContent());
  expect(n).toBeGreaterThan(3);
  await expect(page.locator('#s-price-list .s-price-row').first()).toContainText('Mirror of Kalandra');
  await expect(page.locator('#s-price-list .s-price-row').first()).toContainText('618 div');
  await page.locator('#s-price-update').click();
  await expect(page.locator('#s-price-update')).toHaveText('Done');
  await expect(page.locator('#status')).toContainText(`${n} items re-tiered by price`);
  // Home says so too.
  await page.locator('.s-rail-btn[data-page="home"]').click();
  await expect(page.locator('.s-tile[data-page="prices"] .s-tile-value')).toHaveText('Up to date');
  // "All prices" opens the full Currency tab.
  await openRailPage(page, 'prices');
  await page.locator('#s-price-all').click();
  await expect(page.locator('.tiers-head h1')).toHaveText('Currency');
});

// NeverSink's unique tiers, cut down: Lamellar Mail (30 div) sits in Tier 3, Assassin Garb (4 ex) in Tier 1.
const UNIQUE_TIERS_FILTER = [
  'Show # $type->uniques $tier->t1 !apex_stier',
  '\tRarity Unique',
  '\tBaseType == "Assassin Garb" "Maji Platemail"',
  '\tSetFontSize 45',
  '\tSetTextColor 255 0 0 255',
  '\tSetBackgroundColor 255 255 255 255',
  '',
  'Show # %H8 $type->uniques $tier->t2 !uniques_a',
  '\tRarity Unique',
  '\tBaseType == "Plumed Cap"',
  '\tSetFontSize 45',
  '\tSetBackgroundColor 188 96 37 255',
  '',
  'Show # %H5 $type->uniques $tier->t3 !uniques_b',
  '\tRarity Unique',
  '\tBaseType == "Ancient Mail" "Lamellar Mail" "Shortsword"',
  '\tSetFontSize 42',
  '\tSetTextColor 188 96 37 255',
  '',
  'Show # %H4 $type->uniques $tier->hideable !uniques_c',
  '\tRarity Unique',
  '\tBaseType == "Torn Gloves"',
  '\tSetFontSize 40',
  '',
  'Show # $type->uniques $tier->restex !utility_unknownitem',
  '\tRarity Unique',
  '\tSetBackgroundColor 255 0 255 255',
  '',
].join('\r\n');

test('items: a unique and its base each have their own pick, and their default to go back to', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const fixture = join(mkdtempSync(join(tmpdir(), 'poe2pc-uniques-')), 'uniques.filter');
  writeFileSync(fixture, UNIQUE_TIERS_FILTER);
  const page = await openSimple(fixture);
  await page.locator('.s-rail-btn[data-page="items"]').click();
  await page.locator('#s-search').fill('redbeak');
  await page.locator('.s-result-unique[data-unique$="|Shortsword"]').click();
  expect(await page.locator('.s-look').evaluateAll((tiles) => tiles.map((t) => (t as HTMLElement).dataset.look))).toEqual(TIERS);
  await expect(page.locator('.s-look.active')).toHaveAttribute('data-look', 'default');
  await expect(page.locator('#s-item-default')).toContainText('B tier by default');
  await page.locator('.s-look[data-look="s"]').click();
  await expect(page.locator('.s-look.active')).toHaveAttribute('data-look', 's');
  await expect(page.locator('#s-item-default')).toContainText('B tier by default');
  await shot(page, 'simple-items-unique');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  let text = saved();
  expect(text).toMatch(/^Show # \$type->overrides \$tier->custom1 !custom_s Unique Shortsword\r\n\tBaseType == "Shortsword"\r\n\tRarity Unique\r\n/m);
  // It stays in its own tier: the pick is on top.
  expect(text).toContain('\tBaseType == "Ancient Mail" "Lamellar Mail" "Runemastered Shortsword" "Shortsword"\r\n');

  // Its base is a pick of its own, which leaves the unique alone.
  await page.locator('#s-search').fill('shortsword');
  await page.locator('.s-result[data-item="Shortsword"]').click();
  await expect(page.locator('.s-look.active')).toHaveAttribute('data-look', 'default');
  await page.locator('.s-look[data-look="hide"]').click();
  await page.locator('#s-search').fill('');
  await expect(page.locator('.s-override-row')).toHaveCount(2);
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  text = saved();
  expect(text).toMatch(/^Hide # \$type->overrides \$tier->custom2 Shortsword\r\n\tBaseType == "Shortsword"\r\n\tRarity Normal Magic Rare\r\n/m);

  await page.locator('.s-override-row .s-override-reset').first().click();
  await page.locator('.s-override-row .s-override-reset').first().click();
  await expect(page.locator('#s-overrides')).toHaveCount(0);
  await expect(page.locator('.s-look.active')).toHaveAttribute('data-look', 'default');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).not.toContain('overrides');
});

test('prices: update unique tiers by poe.ninja prices', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const fixture = join(mkdtempSync(join(tmpdir(), 'poe2pc-uniques-')), 'uniques.filter');
  writeFileSync(fixture, UNIQUE_TIERS_FILTER);
  const page = await openSimple(fixture);
  await openRailPage(page, 'prices');
  await expect(page.locator('#s-unique-count')).toHaveText('2');
  const rows = page.locator('#s-unique-list .s-unique-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('The Fallen Formation');
  await expect(rows.first()).toContainText('Tier 1');
  await expect(rows.first().locator('.s-unique-arrow.up')).toHaveCount(1);
  await expect(rows.nth(1)).toContainText("Cospri's Will");
  await expect(rows.nth(1)).toContainText('Can be hidden');
  await shot(page, 'simple-unique-tiers');
  await page.locator('#s-unique-update').click();
  await expect(page.locator('#s-unique-update')).toHaveText('Done');
  await expect(page.locator('#status')).toContainText('2 unique bases re-tiered by price: 1 up, 1 down.');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  const text = saved();
  expect(text).toContain('\tBaseType == "Lamellar Mail" "Maji Platemail"\r\n');
  expect(text).toContain('\tBaseType == "Ancient Mail" "Runemastered Shortsword" "Shortsword"\r\n');
  expect(text).toContain('\tBaseType == "Assassin Garb" "Torn Gloves"\r\n');
  // Undo puts them back in one step.
  await page.keyboard.press('Control+z');
  await expect(page.locator('#s-unique-count')).toHaveText('2');
});

test('prices: tier prices S to D and a Hide tier, in ex, chaos or div, shared with the Currency tab', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await openSimple(join(fixtures, 'currency-tiers.filter'));
  await openRailPage(page, 'prices');
  const tile = (k: string) => page.locator(`.s-tierprice[data-tier="${k}"]`);
  const amount = (k: string) => page.locator(`.s-tierprice-amount[data-tier="${k}"]`);
  await page.locator('#s-tierprices-fold > summary').click();
  // S to E, then Hide. E has no price of its own: it takes what is cheaper than D.
  await expect(page.locator('#s-tierprices .s-tierprice')).toHaveCount(7);
  await expect(page.locator('#s-tierprices .s-tierprice').last()).toHaveAttribute('data-tier', 'hide');
  await expect(amount('e')).toHaveCount(0);
  await expect(tile('e')).toContainText('Below D');
  // Defaults: S 1 div (shown in ex too), Hide at 0 hides nothing.
  await expect(amount('s')).toHaveValue('1');
  await expect(tile('s').locator('.s-seg-btn.active')).toHaveText('div');
  await expect(tile('s').locator('.s-tierprice-kicker')).toHaveText(/^≈ [\d,]+ ex · \d+ items?$/);
  await expect(tile('e').locator('.s-tierprice-kicker')).toHaveText(/^\d+ items?$/);
  await expect(amount('hide')).toHaveValue('0');
  await expect(tile('hide').locator('.s-tierprice-kicker')).toHaveText('0: hide nothing');
  await expect(tile('hide')).not.toHaveClass(/\bon\b/);
  // Each tier previews the look its items get, from the currency list.
  await expect(tile('s').locator('.s-tierprice-look')).toHaveAttribute('data-look', 's');
  await expect(tile('s').locator('.s-tierprice-look .item-label')).toBeVisible();
  // A is off between S and B, so A-priced currency drops as B.
  await expect(tile('a').locator('.s-tierprice-look')).toHaveAttribute('data-look', 'b');
  await expect(tile('a').locator('.s-tierprice-as')).toHaveText('as B');
  // The strictness hides E.
  await expect(tile('e').locator('.s-tierprice-look')).toHaveClass(/\bhidden\b/);
  await expect(tile('e').locator('.s-tierprice-look .item-label')).toHaveClass(/hidden-item/);
  await expect(tile('hide').locator('.s-tierprice-look')).toHaveCount(0);
  const before = Number(await page.locator('#s-price-count').textContent());
  const sBefore = Number((await tile('s').locator('.s-tierprice-kicker').textContent())!.match(/(\d+) items?$/)![1]);

  // S at 20 ex takes more items. Tab still moves on (to S's currency).
  await page.locator('.s-tierprice[data-tier="s"] .s-seg-btn[data-unit="exalted"]').click();
  await expect(tile('s').locator('.s-seg-btn.active')).toHaveText('ex');
  await amount('s').fill('20');
  await amount('s').press('Tab');
  await expect(tile('s').locator('.s-seg-btn[data-unit="exalted"]')).toBeFocused();
  await expect(amount('s')).toHaveValue('20');
  const sAfter = Number((await tile('s').locator('.s-tierprice-kicker').textContent())!.match(/(\d+) items?$/)![1]);
  expect(sAfter).toBeGreaterThan(sBefore);

  // A tier that needs more than S can't get anything.
  await amount('a').fill('25');
  await amount('a').press('Enter');
  await expect(tile('a')).toHaveClass(/bad/);
  await expect(tile('a').locator('.s-tierprice-kicker')).toHaveText('Nothing lands here');
  await amount('a').fill('15');
  await amount('a').press('Enter');
  await expect(tile('a')).not.toHaveClass(/bad/);

  // The Hide tier hides what is cheaper than its price.
  const eBefore = Number((await tile('e').locator('.s-tierprice-kicker').textContent())!.match(/(\d+) items?$/)![1]);
  await amount('hide').fill('0.1');
  await amount('hide').press('Enter');
  await expect(tile('hide')).toHaveClass(/\bon\b/);
  await expect(tile('hide').locator('.s-tierprice-kicker')).toHaveText(/^Hidden · \d+ items?$/);
  const hidden = Number((await tile('hide').locator('.s-tierprice-kicker').textContent())!.match(/(\d+) items?$/)![1]);
  expect(hidden).toBeGreaterThan(0);
  await expect(tile('hide').locator('.s-tierprice-look .item-label')).toHaveClass(/hidden-item/);
  await expect(tile('e').locator('.s-tierprice-kicker')).toHaveText(`${eBefore - hidden} item${eBefore - hidden === 1 ? '' : 's'}`);
  // Hiding at D's price or more leaves nothing for E.
  await amount('hide').fill('0.25');
  await amount('hide').press('Enter');
  await expect(tile('e')).toHaveClass(/bad/);
  await expect(tile('e').locator('.s-tierprice-kicker')).toHaveText('Nothing lands here');
  await amount('hide').fill('0.1');
  await amount('hide').press('Enter');
  await expect(tile('e')).not.toHaveClass(/bad/);
  await page.locator('#s-tierprices').scrollIntoViewIfNeeded();
  await shot(page, 'simple-tier-prices-hide');

  // The Currency tab has the same prices.
  await page.locator('#s-price-all').click();
  await expect(page.locator('#cx-min-s')).toHaveValue('20');
  await expect(page.locator('#cx-unit-s')).toHaveValue('exalted');
  await expect(page.locator('#cx-min-e')).toHaveValue('0.1');
  await page.locator('#mode-toggle .view-option:not(.on)').click();
  await expect(page.locator('body')).toHaveClass(/mode-simple/);

  // Update moves cheap items into their list's Hide rule.
  await page.locator('#s-price-update').click();
  await expect(page.locator('#status')).toContainText(/re-tiered by price, \d+ of them hidden\./);
  await page.keyboard.press('Control+z');

  // Reset brings the defaults back.
  await page.locator('#s-tierprice-reset').click();
  await expect(amount('s')).toHaveValue('1');
  await expect(tile('s').locator('.s-seg-btn.active')).toHaveText('div');
  await expect(amount('hide')).toHaveValue('0');
  await expect(page.locator('#s-price-count')).toHaveText(String(before));
});

test('sounds: one sound for a whole tier', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await openSimple(join(fixtures, 'currency-tiers.filter'));
  await page.locator('.s-rail-btn[data-page="sounds"]').click();
  const s = page.locator('.s-sound-select[data-tier="s"]');
  // Untouched tiers are on their default, and there is nothing to reset.
  await expect(s).toHaveValue('default');
  const own = (await s.locator('option:checked').textContent())!;
  expect(own).toMatch(/^Default \((Sound \d+|Mixed)\)$/);
  await expect(page.locator('#s-sounds-reset')).toBeDisabled();
  await s.selectOption('5');
  await expect(page.locator('#status')).toContainText('S tier plays sound 5');
  await expect(page.locator('.s-sound-select[data-tier="s"]')).toHaveValue('5');
  await page.locator('.s-sound-select[data-tier="e"]').selectOption('none');
  await expect(page.locator('.s-sound-select[data-tier="e"]')).toHaveValue('none');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toMatch(/\$tier->s [^\n]*\n(?:\t[^\n]*\n)*?\tPlayAlertSound 5 /);

  // Default says what it brings back, and does so for one tier or for all of them.
  await expect(s.locator('option').first()).toHaveText(own);
  await s.selectOption('default');
  await expect(page.locator('#status')).toContainText('S tier is back to its default sounds.');
  await expect(s).toHaveValue('default');
  await s.selectOption('none');
  await shot(page, 'sounds-tier-changed');
  await page.locator('#s-sounds-reset').click();
  await expect(page.locator('#status')).toContainText('Every tier is back to its default sounds.');
  await expect(s.locator('option:checked')).toHaveText(own);
  await expect(page.locator('.s-sound-select[data-tier="e"]')).toHaveValue('default');
  await expect(page.locator('#s-sounds-reset')).toBeDisabled();
  await shot(page, 'sounds-tier-default');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toBe(readFileSync(join(fixtures, 'currency-tiers.filter'), 'utf8'));
});

/** Fills the filter folder like a player's: a loose sound, a voice's reaction, a clip named after an item, a sound pack. */
function addPlayerSounds(): void {
  mkdirSync(join(filterDir, 'my pack/loud'), { recursive: true });
  for (const f of ['gong.wav', '_Woah Jackpot.wav', 'Divine Orb.wav', 'my pack/loud/air raid.wav']) writeFileSync(join(filterDir, f), tone());
}

const pickerGroups = (page: Page) => page.locator('.sp-group > summary').allTextContents();

test('sounds: a sound file from the PoE folder for a whole tier, and back', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await openSimple(join(fixtures, 'currency-tiers.filter'));
  addPlayerSounds();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.locator('.s-rail-btn[data-page="sounds"]').click();
  const own = page.locator('.s-sound-own[data-tier="s"]');
  const select = page.locator('.s-sound-select[data-tier="s"]');
  const picker = page.locator('#sound-picker');

  // Every sound file already there is found, in folders too; clips named after items get a group of their own.
  await own.click();
  await expect(picker.locator('h2')).toHaveText('Sound for all of S tier');
  await expect.poll(() => pickerGroups(page)).toEqual(['In your PoE folder2', 'my pack/loud1', 'Item names in your PoE folder1']);
  await page.locator('#sp-search').fill('raid');
  await expect(picker.locator('.sp-row')).toHaveText(['air raid']);
  await picker.locator('.sp-row').click();
  await expect(picker.locator('.sp-row.active')).toHaveAttribute('data-file', 'my pack/loud/air raid.wav');
  await expect.poll(() => page.evaluate(() => (window as any).__designerPreview.lastPlayed)).toEqual({ id: 'my pack/loud/air raid.wav', source: 'clip' });
  await page.locator('#sp-volume').fill('200');
  // Divine Orb has a clip, and a spoken name plays over its tier's sound: keeping it is a choice, and shown.
  const row = page.locator('.s-sound-row[data-tier="s"]');
  await expect(page.locator('#sp-over')).toContainText('Divine Orb says its name now.');
  await expect(page.locator('#sp-names-replace')).toBeChecked();
  await shot(page, 'sounds-picker-tier');
  await page.locator('#sp-names-keep').check();
  await page.locator('#sp-use').click();
  await expect(picker).toHaveCount(0);
  await expect(select.locator('option:checked')).toHaveText('air raid');
  await expect(page.locator('#status')).toContainText('S tier plays air raid. Divine Orb still says its name.');
  await expect(row.locator('.sound-warn')).toHaveText('Divine Orb still says its name. Untick TTS to play this sound for all of S tier.');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toContain('# [SAY] Divine Orb');

  // Left as it opens, the sound goes to every item in the tier.
  await own.click();
  await page.locator('#sp-use').click();
  await expect(page.locator('#status')).toContainText('S tier plays air raid instead of spoken names.');
  await expect(row.locator('.sound-warn')).toHaveCount(0);
  await expect(row.locator('.s-sound-tts input')).not.toBeChecked();
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).not.toContain('[SAY]');
  // The tier's alert stays as what plays if the file is ever gone.
  expect(saved()).toMatch(/\$tier->s [^\n]*\n(?:\t[^\n]*\n)*?\tPlayAlertSound \d+[^\n]*\n(?:\t[^\n]*\n)*?\tCustomAlertSoundOptional "my pack\/loud\/air raid.wav" 200\n/);

  // A reaction clip is copied under a plain name: lines playing "_…" follow the chosen voice.
  await own.click();
  await picker.locator('.sp-row[data-file="_Woah Jackpot.wav"]').click();
  await page.locator('#sp-use').click();
  await expect(select.locator('option:checked')).toHaveText('Woah Jackpot');
  expect(existsSync(join(filterDir, 'sounds/Woah Jackpot.wav'))).toBe(true);

  // Back to what the filter played by itself, spoken names included: the picked sound had replaced them.
  await own.click();
  await picker.locator('.sp-chip[data-sound="default"]').click();
  await page.locator('#sp-use').click();
  await expect(page.locator('#status')).toContainText('S tier is back to its default sounds, spoken names too.');
  await expect(select).toHaveValue('default');
  await expect(row.locator('.s-sound-tts input')).toBeChecked();
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).not.toMatch(/@sound|CustomAlertSoundOptional/);
  expect(saved()).toContain('# [SAY] Divine Orb');

  // Names the player switched off by hand stay off.
  await row.locator('.s-sound-tts input').uncheck();
  await select.selectOption('3');
  await select.selectOption('default');
  await expect(page.locator('#status')).toContainText('S tier is back to its default sounds.');
  await expect(row.locator('.s-sound-tts input')).not.toBeChecked();
  await row.locator('.s-sound-tts input').check();

  // A tier's row is styled after an item everyone knows. A sound meant for that item alone goes on the item.
  await expect(row.locator('.item-label')).toHaveText('S tier');
  await own.click();
  await page.locator('#sp-only').click();
  await expect(picker.locator('h2')).toHaveText('Sound for Divine Orb');
  await picker.locator('.sp-row[data-file="gong.wav"]').click();
  await page.locator('#sp-use').click();
  await expect(page.locator('#item-sound-rows .item-sound-row')).toHaveAttribute('data-item', 'Divine Orb');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toMatch(/# \[SOUND\] Divine Orb [^\n]*\n(?:\t[^\n]*\n)*?\tCustomAlertSoundOptional "gong.wav" 300\n/);
  expect(saved()).toContain('# @sound "Divine Orb" "gong.wav" 300');
});

test('sounds: an item and a unique with their own sound, added from a file', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await openSimple(join(fixtures, 'currency-tiers.filter'));
  const before = saved();
  const files = mkdtempSync(join(tmpdir(), 'poe2pc-sounds-'));
  writeFileSync(join(files, 'air horn.wav'), tone(200, 660));
  writeFileSync(join(files, 'fake.mp3'), 'not a sound');
  const picker = page.locator('#sound-picker');

  // Items page: a sound for one item, whatever tier it is in.
  await page.locator('.s-rail-btn[data-page="items"]').click();
  await page.locator('#s-search').fill('divine orb');
  await page.locator('.s-result[data-item="Divine Orb"]').click();
  await expect(page.locator('#item-sound')).toContainText('As its tier');
  await page.locator('#item-sound-choose').click();
  await expect(picker.locator('h2')).toHaveText('Sound for Divine Orb');
  await expect(picker.locator('.sp-empty')).toBeVisible();
  await page.locator('#sp-files').setInputFiles([join(files, 'fake.mp3'), join(files, 'air horn.wav')]);
  await expect(page.locator('#sp-error')).toHaveText('fake.mp3: that isn\'t a sound this app can play.');
  await expect(picker.locator('.sp-row.active')).toHaveAttribute('data-file', 'sounds/air horn.wav');
  await page.locator('#sp-use').click();
  await expect(page.locator('#item-sound .item-sound-name')).toHaveText('air horn');
  expect(readdirSync(join(filterDir, 'sounds'))).toEqual(['air horn.wav']);
  await shot(page, 'sounds-item');

  // It follows the item to another tier, and a hidden item says why it is quiet.
  await page.locator('#s-looks .s-look[data-look="b"]').click();
  await expect(page.locator('#item-sound .item-sound-name')).toHaveText('air horn');
  await page.locator('#s-looks .s-look[data-look="hide"]').click();
  await expect(page.locator('#item-sound .sound-warn')).toHaveText('The filter hides it, so its sound won\'t play.');
  await page.locator('#s-looks .s-look[data-look="default"]').click();
  await expect(page.locator('#item-sound .sound-warn')).toHaveCount(0);

  // Sounds page: a game sound for a unique, found by its name and set for its base.
  await page.locator('.s-rail-btn[data-page="sounds"]').click();
  await expect(page.locator('#item-sound-rows .item-sound-row')).toHaveCount(1);
  await page.locator('#item-sound-search').fill('redbeak');
  await page.locator('#item-sound-results .s-result[data-item="Shortsword"]').click();
  await expect(picker.locator('h2')).toHaveText('Sound for every unique Shortsword');
  await picker.locator('.sp-chip[data-sound="6"]').click();
  await page.locator('#sp-use').click();
  await expect(page.locator('#item-sound-rows .item-sound-row')).toHaveCount(2);
  await shot(page, 'sounds-page');

  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  const text = saved();
  expect(text).toContain('# @sound "Divine Orb" "sounds/air horn.wav" 300');
  expect(text).toContain('# @sound unique "Shortsword" alert 6 300');
  expect(text).toMatch(/# \[SOUND\] Divine Orb [^\n]*\n(?:\t[^\n]*\n)*?\tBaseType == "Divine Orb"\n(?:\t[^\n]*\n)*?\tCustomAlertSoundOptional "sounds\/air horn.wav" 300\n/);
  expect(text).toMatch(/# \[SOUND\] Unique Shortsword [^\n]*\n(?:\t[^\n]*\n)*?\tPlayAlertSound 6 300\n/);

  // The written rules come off when the filter is opened again; the picks stay, and clear without a trace.
  await page.reload();
  await expect(page.locator('#item-sound-rows .item-sound-row')).toHaveCount(2);
  await expect(page.locator('#save')).toHaveText('Saved');
  for (let i = 0; i < 2; i++) await page.locator('.item-sound-row [title="Back to its tier\'s sound"]').first().click();
  await expect(page.locator('.item-sound-row')).toHaveCount(0);
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toBe(before);
});

test('advanced: own sound files in the tier panel, a rule and an item', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await openSimple(join(fixtures, 'currency-tiers.filter'));
  addPlayerSounds();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.locator('#mode-toggle .view-option:not(.on)').click();
  const tier = page.locator('#tier-overrides');
  const picker = page.locator('#sound-picker');
  await tier.locator('.sound-choose').click();
  await picker.locator('.sp-row[data-file="gong.wav"]').dblclick();
  await expect(tier.locator('.sound-file')).toHaveText('gong');

  // One rule of that tier back to a game sound: the file would play over it.
  await page.locator('.tier').first().click();
  await expect(page.locator('#rule-sound-file .sound-file')).toHaveText('gong');
  await page.locator('#sound-id').selectOption('4');
  await expect(page.locator('#rule-sound-file .sound-file')).toHaveText('None');

  // The rule's default, then the whole tier's.
  await page.locator('#sound-id').selectOption('default');
  await expect(page.locator('#sound-id option[value="default"]')).toHaveCount(0);
  await page.locator('#tier-sound').selectOption('default');
  await expect(tier.locator('.sound-file')).toHaveText('None');
  await expect(page.locator('#tier-sound option[value="default"]')).toHaveCount(0);

  await page.locator('#search').fill('exalted orb');
  await page.locator('.result', { hasText: 'Exalted Orb' }).first().click();
  await page.locator('#item-sound-choose').click();
  await picker.locator('.sp-chip[data-sound="none"]').click();
  await page.locator('#sp-use').click();
  await expect(page.locator('#item-sound .item-sound-name')).toHaveText('Silent');
  await shot(page, 'sounds-advanced');
});

test('setup: a Voice step switches spoken names on and picks the voice for every filter', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await launch(join(fixtures, 'currency-tiers.filter'), makeVoices());
  const wiz = page.locator('#s-wizard');
  await expect(wiz).toBeVisible();
  const steps = await page.locator('.s-stepper li').allTextContents();
  expect(steps.slice(-2).map((s) => s.replace(/^\d+/, ''))).toEqual(['Voice', 'Play']);
  for (let i = 0; i < steps.length && (await page.locator('.s-wizard-title').textContent()) !== 'Pick a voice'; i++) {
    await page.locator('#s-wiz-next').click();
  }
  await expect(page.locator('.s-wizard-title')).toHaveText('Pick a voice');

  // On by default, in the first pack; each card says how many items it would name here.
  await expect(wiz.locator('#s-wiz-voice-on')).toBeChecked();
  await expect(wiz.locator('.s-voice-card')).toHaveCount(2);
  await expect(wiz.locator('.s-voice-card.active')).toHaveAttribute('data-voice', 'arena');
  await expect(wiz.locator('.s-voice-card[data-voice="arena"] .s-voice-count')).toHaveText('Names 2 items');
  await expect(wiz.locator('.s-voice-card[data-voice="shipai"] .s-voice-count')).toHaveText('Names 1 item');

  // Sample or Full: Full by default; Sample names only the pack's sample here.
  const scale = wiz.locator('#s-wiz-voice-scale');
  await expect(scale.locator('.s-seg-btn.active')).toHaveAttribute('data-scale', 'full');
  await expect(scale.locator('[data-scale="sample"] .s-scale-n')).toHaveText('1');
  await expect(scale.locator('[data-scale="full"] .s-scale-n')).toHaveText('2');
  await scale.locator('[data-scale="sample"]').click();
  await expect(scale.locator('.s-seg-btn.active')).toHaveAttribute('data-scale', 'sample');
  await expect(wiz.locator('.s-voice-card[data-voice="arena"] .s-voice-count')).toHaveText('Names 1 item');

  // A preview plays without picking the voice.
  await wiz.locator('.s-voice-card[data-voice="shipai"] .s-voice-intro').click();
  await expect(wiz.locator('.s-voice-card.active')).toHaveAttribute('data-voice', 'arena');
  await expect(page.locator('#status')).not.toContainText('Could not play');

  await wiz.locator('.s-voice-card[data-voice="shipai"]').click();
  await expect(wiz.locator('.s-voice-card.active')).toHaveAttribute('data-voice', 'shipai');
  await expect(wiz.locator('#s-wiz-voice-on-state')).toHaveText('1 item · Ship AI');
  // Ship AI has no sample: nothing to choose.
  await expect(scale).toHaveCount(0);
  // The in-game voice volume set here is the default for every filter.
  await expect(wiz.locator('#s-wiz-voice-volume-game')).toHaveValue('300');
  await wiz.locator('#s-wiz-voice-volume-game').fill('120');
  await expect(wiz.locator('.s-voice-volume-row .vv-value')).toHaveText('120%');

  // Saving copies the pack into the game folder and the spoken rule plays it from there.
  await page.locator('#s-wiz-next').click();
  await expect(page.locator('.s-wizard-title')).toHaveText('Ready to play');
  await wiz.locator('.s-play-save').click();
  await expect(wiz.locator('.s-play-save')).toHaveText('Saved');
  expect(saved()).toContain('CustomAlertSound "voices/shipai/Divine Orb.wav" 120');
  expect(existsSync(join(filterDir, 'voices', 'shipai', 'Divine Orb.wav'))).toBe(true);
  expect(existsSync(join(filterDir, 'voices', 'shipai', '_Woah Jackpot.wav'))).toBe(true);
  expect(existsSync(join(filterDir, 'voices', 'shipai', 'preview-intro.wav'))).toBe(false);
  expect(existsSync(join(filterDir, 'voices', 'arena'))).toBe(false);

  // The wizard's pick is the default for every filter.
  const settings = JSON.parse(readFileSync(join(userData, 'filter-designer', 'tts-settings.json'), 'utf8'));
  expect(settings.voice).toBe('shipai');
  expect(settings.voiceFor).toBeUndefined();
  expect(settings.scale).toBe('sample');
  expect(settings.scaleFor).toBeUndefined();
  expect(settings.voiceVolume).toBe(120);
  expect(settings.voiceVolumeFor).toBeUndefined();
});

test('voice volume: one in-game volume on every spoken rule, set on the Voice page or in Advanced', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await openSimple(join(fixtures, 'currency-tiers.filter'), makeVoices());
  await openRailPage(page, 'voice');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  // Not set: the spoken rules play at their tier's volume, as before.
  expect(saved()).toContain('CustomAlertSound "voices/arena/Divine Orb.wav" 300');
  const slider = page.locator('#s-voice-volume-game');
  await expect(slider).toHaveValue('300');
  // Its own control, apart from the preview volume, and it says it is for the game.
  await expect(page.locator('.s-voice-volume-row .vv-where')).toHaveText('in game');
  await expect(page.locator('#s-voice-volume')).toHaveValue('80');

  // 150%: the filter needs saving, and every spoken rule plays at 150.
  await slider.fill('150');
  await expect(page.locator('.s-voice-volume-row .vv-value')).toHaveText('150%');
  await expect(page.locator('#save')).toHaveText('Save');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toContain('CustomAlertSound "voices/arena/Divine Orb.wav" 150');
  expect(saved()).toContain('CustomAlertSound "voices/arena/Mirror of Kalandra.wav" 150');
  expect(saved()).not.toMatch(/voices\/arena\/[^"]+" 300/);
  const settings = JSON.parse(readFileSync(join(userData, 'filter-designer', 'tts-settings.json'), 'utf8'));
  expect(settings.voiceVolumeFor).toEqual({ 'My filter.filter': 150 });
  expect(settings.voiceVolume).toBeUndefined();
  // A voice preview plays at it too, so it sounds as it will in game.
  await page.locator('.s-voice-card[data-voice="arena"] .s-voice-item').click();
  await expect.poll(() => page.evaluate(() => (window as any).__designerPreview.lastClipVolume)).toBe(150);

  // Advanced: the same volume on the Spoken names page; 200 there rewrites the rules.
  await page.locator('#mode-toggle .view-option:not(.on)').click();
  await page.locator('#tts-view').click();
  const adv = page.locator('#tts-voice-volume');
  await expect(adv).toHaveValue('150');
  await adv.fill('200');
  await expect(page.locator('.tts-volume-row .vv-value')).toHaveText('200%');
  await page.locator('#save').click();
  await expect.poll(() => saved()).toContain('CustomAlertSound "voices/arena/Divine Orb.wav" 200');
  expect(saved()).not.toContain('" 150');

  // Back in Simple: 200 there too. Names off: no voice volume to set.
  await page.locator('#mode-toggle .view-option:not(.on)').click();
  await expect(slider).toHaveValue('200');
  await page.locator('label.switch:has(#s-voice-on)').click();
  await expect(page.locator('#s-voice-on')).not.toBeChecked();
  await expect(slider).toHaveCount(0);
});

test('voice scale: Sample speaks only the sample, Full every clip, the same in Advanced; TTS boxes per tier on the Sounds page', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await openSimple(join(fixtures, 'currency-tiers.filter'), makeVoices());
  await openRailPage(page, 'voice');
  const scale = page.locator('#s-voice-scale');
  await expect(scale.locator('.s-seg-btn.active')).toHaveAttribute('data-scale', 'full');
  await expect(page.locator('#s-voice-on-state')).toHaveText('2 items · Arena Announcer');

  // Sample for this filter: Mirror of Kalandra goes quiet, Divine Orb still speaks.
  await scale.locator('[data-scale="sample"]').click();
  await expect(scale.locator('.s-seg-btn.active')).toHaveAttribute('data-scale', 'sample');
  await expect(page.locator('#s-voice-on-state')).toHaveText('1 item · Arena Announcer');
  await expect(page.locator('.s-voice-card[data-voice="arena"] .s-voice-count')).toHaveText('Names 1 item');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toContain('CustomAlertSound "voices/arena/Divine Orb.wav" 300');
  expect(saved()).not.toContain('Mirror of Kalandra.wav');
  // Only the sample (and its reaction) is copied into the game folder.
  expect(existsSync(join(filterDir, 'voices', 'arena', 'Divine Orb.wav'))).toBe(true);
  expect(existsSync(join(filterDir, 'voices', 'arena', '_Woah Jackpot.wav'))).toBe(true);
  expect(existsSync(join(filterDir, 'voices', 'arena', 'Mirror of Kalandra.wav'))).toBe(false);
  let settings = JSON.parse(readFileSync(join(userData, 'filter-designer', 'tts-settings.json'), 'utf8'));
  expect(settings.scaleFor).toEqual({ 'My filter.filter': 'sample' });
  expect(settings.scale).toBeUndefined();

  // Advanced shows the same scale beside the voice; Full there brings every clip back.
  await page.locator('#mode-toggle .view-option:not(.on)').click();
  const top = page.locator('#tts-scale');
  await expect(top).toBeVisible();
  await expect(top.locator('.s-seg-btn.active')).toHaveAttribute('data-scale', 'sample');
  await expect(page.locator('#tts-count')).toHaveText('1 item');
  await top.locator('[data-scale="full"]').click();
  await expect(top.locator('.s-seg-btn.active')).toHaveAttribute('data-scale', 'full');
  await expect(page.locator('#tts-count')).toHaveText('2 items');
  await page.locator('#save').click();
  await expect.poll(() => saved()).toContain('CustomAlertSound "voices/arena/Mirror of Kalandra.wav" 300');
  // A voice with no sample has no scale to pick.
  await page.locator('#tts-voice').selectOption('shipai');
  await expect(top).toBeHidden();
  await page.locator('#tts-voice').selectOption('arena');
  await expect(top).toBeVisible();

  // Back in Simple: Full on the Voice page too.
  await page.locator('#mode-toggle .view-option:not(.on)').click();
  await expect(scale.locator('.s-seg-btn.active')).toHaveAttribute('data-scale', 'full');
  settings = JSON.parse(readFileSync(join(userData, 'filter-designer', 'tts-settings.json'), 'utf8'));
  expect(settings.scaleFor).toEqual({ 'My filter.filter': 'full' });

  // Sounds page: a TTS box per tier, the same setting as the Voice page's tier chips.
  await page.locator('.s-rail-btn[data-page="sounds"]').click();
  const boxS = page.locator('.s-sound-tts[data-tier="s"] input');
  await expect(page.locator('.s-sound-tts')).not.toHaveCount(0);
  await expect(boxS).toBeChecked();
  await boxS.uncheck();
  await expect(boxS).not.toBeChecked();
  await expect(page.locator('.s-sound-tts[data-tier="s"]')).not.toHaveClass(/\bon\b/);
  await openRailPage(page, 'voice');
  await expect(page.locator('.s-voice-tier[data-tier="s"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#s-voice-on-state')).toHaveText('0 items · Arena Announcer');
  await page.locator('.s-voice-tier[data-tier="s"]').click();
  await page.locator('.s-rail-btn[data-page="sounds"]').click();
  await expect(boxS).toBeChecked();

  // Names off: no TTS boxes, and no scale on the Voice page.
  await page.locator('label.switch:has(#s-tts)').click();
  await expect(page.locator('#s-tts')).not.toBeChecked();
  await expect(page.locator('.s-sound-tts')).toHaveCount(0);
  await openRailPage(page, 'voice');
  await expect(scale).toHaveCount(0);
});

test('voice page: names on and off, a voice for this filter, tiers that speak, and the same voice in Advanced', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await openSimple(join(fixtures, 'currency-tiers.filter'), makeVoices());
  await expect(page.locator('.s-tile[data-page="voice"] .s-tile-value')).toHaveText('Arena Announcer');
  await openRailPage(page, 'voice');
  await expect(page.locator('.s-head h1')).toHaveText('Voice');
  await expect(page.locator('#s-voice-on')).toBeChecked();
  await expect(page.locator('#s-voice-on-state')).toHaveText('2 items · Arena Announcer');

  // Tiers that speak: S off keeps its alert sound, then back on.
  const tierS = () => page.locator('.s-voice-tier[data-tier="s"]');
  await expect(tierS()).toHaveAttribute('aria-pressed', 'true');
  await tierS().click();
  await expect(tierS()).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#s-voice-on-state')).toHaveText('0 items · Arena Announcer');
  await tierS().click();
  await expect(page.locator('#s-voice-on-state')).toHaveText('2 items · Arena Announcer');

  // A voice for this filter, with its Divine Orb previewed.
  await page.locator('.s-voice-card[data-voice="shipai"]').click();
  await expect(page.locator('.s-voice-card.active')).toHaveAttribute('data-voice', 'shipai');
  await page.locator('.s-voice-card[data-voice="shipai"] .s-voice-item').click();
  await expect(page.locator('#status')).not.toContainText('Could not play');
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toContain('CustomAlertSound "voices/shipai/Divine Orb.wav" 300');
  expect(saved()).not.toContain('voices/arena');
  const settings = JSON.parse(readFileSync(join(userData, 'filter-designer', 'tts-settings.json'), 'utf8'));
  expect(settings.voiceFor).toEqual({ 'My filter.filter': 'shipai' });

  // Advanced shows the same voice next to its switch; picking there rewrites the spoken rules.
  await page.locator('#mode-toggle .view-option:not(.on)').click();
  await expect(page.locator('#tts-voice')).toBeVisible();
  await expect(page.locator('#tts-voice')).toHaveValue('shipai');
  await page.locator('#tts-voice').selectOption('arena');
  await expect(page.locator('#tts-count')).toHaveText('2 items');
  await page.locator('#save').click();
  await expect.poll(() => saved()).toContain('CustomAlertSound "voices/arena/Mirror of Kalandra.wav" 300');
  expect(saved()).not.toContain('voices/shipai');

  // Off: the spoken rules come out on save.
  await page.locator('#mode-toggle .view-option:not(.on)').click();
  await expect(page.locator('.s-head h1')).toHaveText('Voice');
  await expect(page.locator('.s-voice-card.active')).toHaveAttribute('data-voice', 'arena');
  await page.locator('label.switch:has(#s-voice-on)').click();
  await expect(page.locator('#s-voice-on')).not.toBeChecked();
  await expect(page.locator('#s-voice-on-state')).toHaveText('Off');
  await expect(page.locator('.s-voice-card.active')).toHaveCount(0);
  await expect(page.locator('.s-voice-tier')).toHaveCount(0);
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).not.toContain('[SAY]');
});

test('preview volume: one slider for every preview, applied to what is playing, remembered after a reload', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await openSimple(join(fixtures, 'currency-tiers.filter'), makeVoices());
  const gain = () => page.evaluate(() => (window as any).__designerPreview.previewGain() as number | undefined);
  const top = page.locator('#preview-volume');
  await expect(top).toHaveValue('80');
  await expect(page.locator('.topbar .pv-value')).toHaveText('80%');

  // A voice preview plays at the slider's volume, and moving the slider changes it while it plays.
  await openRailPage(page, 'voice');
  await expect(page.locator('#s-voice-volume')).toHaveValue('80');
  await page.locator('.s-voice-card[data-voice="arena"] .s-voice-intro').click();
  await expect.poll(gain).toBeCloseTo(0.8, 3);
  await top.fill('30');
  await expect.poll(gain).toBeCloseTo(0.3, 3);
  await expect(page.locator('#s-voice-volume')).toHaveValue('30');
  await expect(page.locator('.s-voice-page .pv-value')).toHaveText('30%');

  // The page's slider moves the top one too; alert previews on the Sounds page use it.
  await page.locator('#s-voice-volume').fill('45');
  await expect(top).toHaveValue('45');
  await page.locator('.s-rail-btn[data-page="sounds"]').click();
  await expect(page.locator('#s-sounds-volume')).toHaveValue('45');
  await page.locator('.s-sound-play:not([disabled])').first().click();
  await expect.poll(() => page.evaluate(() => (window as any).__designerPreview.lastPlayed?.source)).toBe('chime');
  // The gain moves on the audio thread: wait for it rather than read it once.
  await expect.poll(gain).toBeCloseTo(0.45, 3);

  // Remembered: after a reload the slider and the next preview are still at 45%.
  await page.reload();
  await expect(page.locator('#preview-volume')).toHaveValue('45');
  expect(await page.evaluate(() => localStorage.getItem('fd.previewVolume'))).toBe('0.45');
  await expect(page.locator('#s-sounds-volume')).toHaveValue('45');
  await page.locator('.s-sound-play:not([disabled])').first().click();
  await expect.poll(gain).toBeCloseTo(0.45, 3);
});

test('voice screenshots: the Voice page and the wizard step', async () => {
  test.skip(!process.env.POE2PC_VOICE_SHOTS, 'Set POE2PC_VOICE_SHOTS=1 (with POE2PC_DESIGNER_FIXTURE, POE2PC_VOICE_PACKS and POE2PC_VOICE_CLIPS for real ones).');
  const page = await launch(realFilter ?? join(fixtures, 'currency-tiers.filter'), process.env.POE2PC_VOICE_PACKS || makeVoices(), process.env.POE2PC_VOICE_CLIPS);
  await expect(page.locator('#s-wizard')).toBeVisible();
  for (let i = 0; i < 8 && (await page.locator('.s-wizard-title').textContent()) !== 'Pick a voice'; i++) await page.locator('#s-wiz-next').click();
  await expect(page.locator('.s-wizard-title')).toHaveText('Pick a voice');
  // A pack, so Sample or Full shows (the filter folder's own clips have no sample).
  if (!(await page.locator('#s-wiz-voice-scale').count())) await page.locator('#s-wizard .s-voice-card:not([data-voice="original"])').first().click();
  await expect(page.locator('#s-wiz-voice-scale')).toBeVisible();
  await shot(page, 'voice-wizard-step');
  await page.locator('#s-wiz-close').click();
  await openRailPage(page, 'voice');
  await expect(page.locator('.s-voice-card').first()).toBeVisible();
  await expect(page.locator('#s-voice-scale')).toBeVisible();
  await shot(page, 'voice-page');
  await page.locator('.s-rail-btn[data-page="sounds"]').click();
  await expect(page.locator('.s-sound-row').first()).toBeVisible();
  await shot(page, 'voice-sounds-page');
  await openRailPage(page, 'voice');
  await page.locator('.topbar').screenshot({ path: join(shots, 'voice-topbar.png') });
  await page.locator('#mode-toggle .view-option:not(.on)').click();
  await expect(page.locator('#tts-voice')).toBeVisible();
  await page.locator('.topbar').screenshot({ path: join(shots, 'voice-topbar-advanced.png') });
});

test('screenshots of every page', async () => {
  const page = await launch(realFilter ?? join(fixtures, 'build-strictness.filter'));
  const tag = realFilter ? 'real' : 'fixture';
  await expect(page.locator('#s-wizard')).toBeVisible();
  await shot(page, `simple-wizard-1-filter-${tag}`);
  await page.locator('#s-wiz-next').click();
  await page.locator('.s-class[data-class="Shadow"]').click();
  await shot(page, `simple-wizard-2-class-${tag}`);
  await page.locator('#s-wiz-next').click();
  await page.locator('#s-wizard .ch-search').fill('warmonger');
  await page.locator('#s-wizard .ch-search').press('Enter');
  await expect(page.locator('#s-wizard .ch-row')).toHaveCount(1);
  await shot(page, `simple-wizard-3-chase-${tag}`);
  await page.locator('#s-wiz-next').click();
  await page.locator('.s-bar[data-level="4"]').hover();
  await shot(page, `simple-wizard-4-loot-${tag}`);
  await page.mouse.move(5, 5);
  await page.locator('#s-wiz-next').click();
  await shot(page, `simple-wizard-5-style-${tag}`);
  await page.locator('#s-wiz-next').click();
  await shot(page, `simple-wizard-6-play-${tag}`);
  await page.locator('#s-wiz-next').click();
  await expect(page.locator('#s-wizard')).toHaveCount(0);
  await shot(page, `simple-home-${tag}`);
  for (const p of ['loot', 'class', 'chase', 'prices', 'sounds'] as const) {
    await openRailPage(page, p);
    if (p === 'prices') await expect(page.locator('#s-price-count, .s-note').first()).toBeVisible();
    if (p === 'loot') await page.locator('.s-bar[data-level="1"]').hover();
    await shot(page, `simple-${p}-${tag}`);
    if (p === 'loot') {
      await page.locator('.s-seg-btn[data-scene="maps"]').click();
      await page.locator('.s-bar[data-level="5"]').hover();
      await shot(page, `simple-loot-maps-${tag}`);
      await page.locator('.s-seg-btn[data-scene="campaign"]').click();
    }
  }
  await page.locator('.s-rail-btn[data-page="items"]').click();
  await shot(page, `simple-items-start-${tag}`);
  await page.locator('#s-search').fill('Exalted');
  await page.locator('.s-result').first().click();
  await shot(page, `simple-items-${tag}`);
});
