import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { startNinja } from './mock-ninja';
import { appPage } from './app-page';

// The Style page's "Your styles": the editor, and files the player's AI writes.
const root = join(__dirname, '..');
const fixture = join(root, 'test/fixtures/filters/themes.filter');
/** Set POE2PC_STYLE_FIXTURE to a real NeverSink filter for screenshots with it. */
const realFilter = process.env.POE2PC_STYLE_FIXTURE;
const shots = join(root, 'e2e/screenshots');

let trade: MockTradeServer;
let ninja: Awaited<ReturnType<typeof startNinja>>;
let app: ElectronApplication;
let filterDir: string;
let styles: string;

async function launch(filter: string): Promise<Page> {
  trade = await startMockTradeServer();
  ninja = await startNinja();
  filterDir = mkdtempSync(join(tmpdir(), 'poe2pc-filters-'));
  copyFileSync(filter, join(filterDir, 'My filter.filter'));
  const userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  styles = join(userData, 'styles', 'loot-filter');
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: trade.url,
      POE2PC_NINJA_BASE_URL: ninja.url,
      POE2PC_USER_DATA: userData,
      POE2PC_FILTER_DIR: filterDir,
      POE2PC_GAME_DIR: mkdtempSync(join(tmpdir(), 'poe2pc-game-')),
      POE2PC_DESIGNER_MODE: 'simple',
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
  await app.evaluate(() => (globalThis as any).__poe2pc.openFilterDesigner());
  const page = await appPage(app, '/filter-designer/');
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.locator('#s-wiz-close').click();
  await page.locator('.s-rail-btn[data-page="style"]').click();
  return page;
}

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
  await ninja?.close();
});

const saved = () => readFileSync(join(filterDir, 'My filter.filter'), 'utf8');
const check = () => JSON.parse(readFileSync(join(styles, '_check.json'), 'utf8')).styles as { file: string; ok: boolean; problems: string[] }[];
const card = (page: Page, file: string) => page.locator(`.s-style-own[data-file="${file}"] .s-style-card`);

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(shots, { recursive: true });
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

/** Sets a colour input the way its picker does. */
const pick = (page: Page, selector: string, value: string) =>
  page.locator(selector).evaluate((el, v) => {
    (el as HTMLInputElement).value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);

test('make a style with the editor, use it, change it, and go back to NeverSink byte for byte', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await launch(fixture);
  await expect(page.locator('#s-no-styles')).toBeVisible();
  // Opening the fixture brings its renamed items up to date (renamed-bases.ts), so that is what to come back to.
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  const original = saved();

  await page.locator('#s-style-new').click();
  await expect(page.locator('.s-ed-drop')).toHaveCount(73);
  await page.locator('.s-ed-drop[data-slot="currencyA"]').click();
  await pick(page, '#s-ed-panel input[type="color"][data-part="background"]', '#a01030');
  await expect(page.locator('.s-ed-drop[data-slot="currencyA"] .item-label')).toHaveCSS('background-color', 'rgb(160, 16, 48)');

  // Ctrl+Z takes back the colour, not something in the filter; a typed code works like the picker.
  await page.locator('.s-ed-looks').click({ position: { x: 2, y: 2 } });
  await page.keyboard.press('Control+z');
  await expect(page.locator('.s-ed-drop[data-slot="currencyA"] .item-label')).toHaveCSS('background-color', 'rgb(245, 105, 90)');
  await page.locator('#s-ed-panel .s-ed-hex[data-part="background"]').fill('#a01030');

  // Text you can't read gets a word; a name is needed, and not one of the app's own.
  await page.locator('#s-ed-panel .s-ed-hex[data-part="text"]').fill('#a01038');
  await expect(page.locator('.s-ed-hint')).toContainText('Hard to read');
  await page.locator('#s-ed-panel .s-ed-hex[data-part="text"]').fill('#ffffff');
  await expect(page.locator('.s-ed-hint')).toBeEmpty();
  await page.locator('#s-ed-save').click();
  await expect(page.locator('#s-ed-problem')).toHaveText('Give the style a name.');
  await page.locator('#s-ed-name').fill('Frost');
  await page.locator('#s-ed-save').click();
  await expect(page.locator('#s-ed-problem')).toContainText('one of the app\'s own styles');
  await page.locator('#s-ed-name').fill('Cherry Cola');
  await page.locator('#s-ed-save').click();

  // It is a file, a card, and what the filter is in now.
  await expect(card(page, 'cherry-cola.json')).toHaveClass(/active/);
  await expect(page.locator('#status')).toContainText('Cherry Cola style');
  expect(JSON.parse(readFileSync(join(styles, 'cherry-cola.json'), 'utf8'))).toMatchObject({ name: 'Cherry Cola', basedOn: 'neversink', colors: { currencyA: { text: '#ffffff', background: '#a01030' } } });
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toContain('# STYLE:    Cherry Cola\n# @look currencyA #ffffffff #ffffffff #a01030ff\n');
  expect(saved()).toContain('SetBackgroundColor 160 16 48 255');

  // A change to it reaches the filter that is in it.
  await card(page, 'cherry-cola.json').hover();
  await page.locator('.s-style-own [data-do="edit"]').click();
  await expect(page.locator('#s-ed-name')).toHaveValue('Cherry Cola');
  await page.locator('.s-ed-drop[data-slot="uniqueC"]').click();
  await page.locator('#s-ed-panel input[type="checkbox"][data-part="background"]').check();
  await page.locator('#s-ed-panel .s-ed-hex[data-part="background"]').fill('#20100880');
  await page.locator('#s-ed-save').click();
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toContain('SetBackgroundColor 32 16 8 128');

  await page.locator('.s-style-card[data-theme="neversink"]').click();
  await expect(page.locator('.s-style-card[data-theme="neversink"]')).toHaveClass(/active/);
  await expect(card(page, 'cherry-cola.json')).not.toHaveClass(/active/);
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toBe(original);
});

test('a file an AI writes shows up by itself, with its mistakes named', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await launch(fixture);
  await expect(page.locator('#s-no-styles')).toBeVisible();
  // The guide is there before any style is.
  await expect.poll(() => existsSync(join(styles, 'AGENTS.md'))).toBe(true);
  expect(readFileSync(join(styles, 'CLAUDE.md'), 'utf8').trim()).toBe('@AGENTS.md');

  const write = (name: string, background: string, more = '') =>
    writeFileSync(join(styles, 'lime.json'), `{ "name": "${name}", "description": "Sour", "colors": { "jackpot": { "text": "#ffffff", "background": "${background}" }${more} } }`);
  write('Lime', '#208020', ', "currencyZ": { "text": "#ffffff" }');
  await expect(card(page, 'lime.json').locator('.s-style-name')).toHaveText('Lime');
  await expect(page.locator('.s-style-trouble[data-file="lime.json"]')).toContainText('there is no look with this name');
  await expect.poll(() => check().find((s) => s.file === 'lime.json')).toMatchObject({ ok: true, problems: [expect.stringContaining('currencyZ')] });

  await card(page, 'lime.json').click();
  await expect(card(page, 'lime.json')).toHaveClass(/active/);

  // The AI has another go: the card says so, and a click brings the filter along.
  write('Lime', '#30c030');
  await expect(card(page, 'lime.json')).toHaveClass(/changed/);
  await expect(page.locator('.s-style-trouble')).toHaveCount(0);
  await card(page, 'lime.json').click();
  await expect(card(page, 'lime.json')).not.toHaveClass(/changed/);
  await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  expect(saved()).toContain('SetBackgroundColor 48 192 48 255');

  // A broken file is named, not used, and the filter keeps its colours; then the style is only in the filter.
  writeFileSync(join(styles, 'lime.json'), '{ "name": "Lime", ');
  await expect(page.locator('.s-style-trouble.bad')).toContainText('lime.json can\'t be used');
  await expect.poll(() => check().find((s) => s.file === 'lime.json')?.ok).toBe(false);
  await expect(page.locator('#s-my-styles .s-style-card.active .s-style-name')).toHaveText('Lime');
  await page.locator('#s-style-keep').click();
  await expect(card(page, 'lime-2.json')).toHaveClass(/active/);
  await expect(card(page, 'lime-2.json')).not.toHaveClass(/changed/);
  await expect(page.locator('#s-style-keep')).toHaveCount(0);

  // Deleting one asks for the recycle bin, and leaves the filter its colours.
  await app.evaluate(({ shell }) => {
    shell.trashItem = async (path) => void ((globalThis as any).trashed = path);
  });
  await card(page, 'lime-2.json').hover();
  await page.locator('.s-style-own[data-file="lime-2.json"] [data-do="delete"]').click();
  await expect(page.locator('#status')).toContainText('Its file is in the recycle bin');
  expect(await app.evaluate(() => (globalThis as any).trashed)).toBe(join(styles, 'lime-2.json'));
  rmSync(join(styles, 'lime-2.json'));
  await expect(page.locator('#s-style-keep')).toBeVisible();
  await expect(page.locator('#s-my-styles .s-style-card.active')).toBeVisible();
});

test('instructions to copy for any AI, and its answer pasted back', async () => {
  test.skip(!!realFilter, 'Assertions target the bundled fixture.');
  const page = await launch(fixture);
  await page.locator('#s-style-ai').click();
  await page.locator('#style-wish').fill('Everything purple');
  await page.locator('#style-copy').click();
  await expect(page.locator('#style-copy')).toHaveText('Copied');
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  expect(copied).toContain('Everything purple');
  expect(copied).toContain(styles);
  expect(copied).toContain('| `currencyA` |');

  await page.locator('#style-answer').fill('I made this, enjoy!');
  await expect(page.locator('#style-answer-result .warn')).toBeVisible();
  await expect(page.locator('#style-add')).toBeDisabled();
  await page.locator('#style-answer').fill('Here you go:\n```json\n{ "name": "Plum", "colors": { "jackpot": { "background": "#e0c0ff", "text": "#400060" } } }\n```\nEnjoy!');
  await expect(page.locator('#style-answer-result .sh-found-name')).toHaveText('Plum');
  await page.locator('#style-add').click();
  await expect(page.locator('#style-ai')).toHaveCount(0);
  await expect(card(page, 'plum.json')).toHaveClass(/active/);

  // The same name again takes the old one's place.
  await page.locator('#s-style-ai').click();
  await page.locator('#style-answer').fill('{ "name": "plum", "colors": { "jackpot": { "background": "#ffffff", "text": "#400060" } } }');
  await expect(page.locator('#style-answer-result')).toContainText('takes its place');
  await page.locator('#style-add').click();
  await expect(page.locator('#s-my-styles .s-style-own')).toHaveCount(1);
  expect(JSON.parse(readFileSync(join(styles, 'plum.json'), 'utf8')).colors.jackpot.background).toBe('#ffffff');
  // The setup wizard offers it as well.
  await page.locator('#s-open-setup').click();
  while ((await page.locator('.s-wizard-title').textContent()) !== 'Pick a style') await page.locator('#s-wiz-next').click();
  await expect(page.locator('.s-wizard .s-style-card')).toHaveCount(6);
});

test('custom style screenshots with a real filter', async () => {
  test.skip(!realFilter, 'Set POE2PC_STYLE_FIXTURE to a real NeverSink filter.');
  const page = await launch(realFilter!);
  const file = process.env.POE2PC_STYLE_FILE;
  if (file) copyFileSync(file, join(styles, 'demo.json'));
  if (file) await card(page, 'demo.json').click();
  await page.mouse.move(5, 5);
  await shot(page, 'custom-style-page');
  await page.locator('#s-style-ai').click();
  await shot(page, 'custom-style-ai');
  await page.keyboard.press('Escape');
  await page.locator('#s-style-new').click();
  await page.locator('.s-ed-drop[data-slot="currencyA"]').click();
  await shot(page, 'custom-style-editor');
});
