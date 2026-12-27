import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { appPage } from './app-page';

// The player's own overlay themes: files another program drops in the themes
// folder, and the Overlay appearance page's editor, which writes the same ones.

const root = join(__dirname, '..');
const shots = join(__dirname, 'screenshots');

let server: MockTradeServer;
let app: ElectronApplication;
let userData: string;
let folder: string;

async function launch(): Promise<void> {
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, POE2PC_E2E: '1', POE2PC_TRADE_BASE_URL: server.url, POE2PC_USER_DATA: userData },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
}

test.beforeEach(async () => {
  server = await startMockTradeServer();
  userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  folder = join(userData, 'styles', 'overlay');
  await launch();
  await expect.poll(() => existsSync(join(folder, '_check.json'))).toBe(true);
});

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

async function priceCheck(): Promise<Page> {
  const windowPromise = app.waitForEvent('window');
  const text = readFileSync(join(root, 'test/fixtures/items/rare-body-quality.txt'), 'utf8');
  await app.evaluate((_electron, t) => void (globalThis as any).__poe2pc.checkText(t), text);
  const page = await windowPromise;
  await expect(page.locator('.tt-line').first()).toBeVisible();
  return page;
}

async function openAppearance(): Promise<Page> {
  await app.evaluate(() => void (globalThis as any).__poe2pc.openAppearance());
  const page = await appPage(app, '/appearance/');
  await expect(page.locator('body.ready')).toBeVisible();
  await page.setViewportSize({ width: 1340, height: 860 });
  return page;
}

const rootVar = (page: Page, name: string) =>
  page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
const savedTheme = () => JSON.parse(readFileSync(join(userData, 'config.json'), 'utf8')).appearance?.theme;
const drop = (file: string, theme: object | string) => writeFileSync(join(folder, file), typeof theme === 'string' ? theme : JSON.stringify(theme));
const file = (name: string) => JSON.parse(readFileSync(join(folder, name), 'utf8'));
const check = () => file('_check.json').styles as { file: string; ok: boolean; problems: string[]; notes: string[] }[];

test('takes in a theme an AI agent saves, restyles the open overlay as it changes, and tells the agent its mistakes', async () => {
  // What an agent finds in the folder.
  const guide = readFileSync(join(folder, 'AGENTS.md'), 'utf8');
  expect(guide).toContain('# PoE2 Buddy overlay themes');
  expect(readFileSync(join(folder, 'CLAUDE.md'), 'utf8')).toBe('@AGENTS.md\n');

  const overlay = await priceCheck();
  const page = await openAppearance();
  await expect(page.locator('#own-themes')).toBeHidden();

  // The guide's own example, as an agent would write it.
  const example = /```json\n([\s\S]*?)```/.exec(guide)![1]!;
  drop('deep-sea.json', example);
  const card = page.locator('#own-themes .theme', { hasText: 'Deep Sea' });
  await expect(card).toBeVisible();
  await expect.poll(check).toEqual([{ file: 'deep-sea.json', ok: true, problems: [], notes: [] }]);
  await card.click();
  await expect(card).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => rootVar(overlay, '--accent')).toBe('#35c6c0');
  await expect.poll(savedTheme).toBe('custom:deep-sea');
  await page.screenshot({ path: join(shots, 'custom-theme-page.png') });

  // Saved again with a mistake: the good part shows at once, the bad part is named.
  const next = JSON.parse(example);
  Object.assign(next.colors, { accent: '#ff8800', frme: '#112233', muted: '#223038' });
  drop('deep-sea.json', next);
  await expect.poll(() => rootVar(overlay, '--accent')).toBe('#ff8800');
  await expect.poll(() => check()[0]!.problems).toEqual(['"colors.frme" is not a colour the overlays have (did you mean "frame"?).']);
  expect(check()[0]!.notes[0]).toContain('"muted" (#223038) is hard to read');
  await expect(page.locator('.theme-problem')).toHaveText('1 mistake in the file');

  // Not JSON: the last good version stays.
  drop('deep-sea.json', '{ "name": "Deep Sea", ');
  await expect(page.locator('.theme-problem')).toContainText("deep-sea.json: It isn't valid JSON (line 1)");
  await expect(page.locator('#own-themes').getByRole('button', { name: 'Edit' })).toHaveCount(0);
  expect(check()[0]!.ok).toBe(false);
  expect(await rootVar(overlay, '--accent')).toBe('#ff8800');

  // Still there after a restart.
  drop('deep-sea.json', next);
  await expect.poll(() => check()[0]!.ok).toBe(true);
  await app.close();
  await launch();
  const later = await priceCheck();
  await expect.poll(() => rootVar(later, '--accent')).toBe('#ff8800');
});

test('makes a theme with the editor and writes it to a file', async () => {
  const overlay = await priceCheck();
  const page = await openAppearance();
  await page.locator('.theme', { hasText: 'Amethyst' }).click();
  await page.getByRole('button', { name: 'New theme' }).click();
  const editor = page.locator('#editor');
  await expect(editor).toBeVisible();
  await expect(page.locator('#controls')).toBeHidden();
  await expect(editor.locator('#theme-name')).toHaveValue('My Amethyst');
  expect(file('my-amethyst.json')).toEqual({ name: 'My Amethyst', basedOn: 'amethyst', colors: {} });
  await expect.poll(savedTheme).toBe('custom:my-amethyst');

  await editor.locator('#theme-name').fill('Rose');
  // A main colour brings its shades along.
  await editor.locator('[data-color=accent].main-color input[type=color]').fill('#ff5fa2');
  await expect.poll(() => rootVar(overlay, '--accent')).toBe('#ff5fa2');
  await editor.locator('[data-color=frameBright].main-color .code').fill('#b04a7a');
  await expect.poll(() => rootVar(overlay, '--frame-hi')).toBe('#b04a7a');
  const made = file('my-amethyst.json');
  expect(made.name).toBe('Rose');
  expect(made.colors.accentBright).toMatch(/^#ff[0-9a-f]{4}$/);
  expect(made.colors.edge).toBeTruthy();
  expect(made.colors.text).toBeUndefined();

  // One colour by itself, and back to the base theme's.
  await editor.locator('summary', { hasText: 'Item colours' }).click();
  const mod = editor.locator('.color-row[data-color=mod]');
  await mod.locator('.code').fill('#66ddff');
  await expect.poll(() => rootVar(overlay, '--mod')).toBe('#66ddff');
  await page.screenshot({ path: join(shots, 'custom-theme-editor.png') });
  await mod.getByRole('button', { name: 'Reset Modifier' }).click();
  await expect.poll(() => rootVar(overlay, '--mod')).toBe('#8888ff');

  // An agent changes the file while the editor is open.
  const theirs = file('my-amethyst.json');
  theirs.colors.text = '#ffeef6';
  drop('my-amethyst.json', theirs);
  await expect(editor.locator('[data-color=text].main-color .code')).toHaveValue('#ffeef6');

  await editor.getByRole('button', { name: 'Undo changes' }).click();
  await expect(editor.locator('#theme-name')).toHaveValue('My Amethyst');
  await expect.poll(() => file('my-amethyst.json')).toEqual({ name: 'My Amethyst', basedOn: 'amethyst', colors: {} });
  await editor.getByRole('button', { name: 'Done' }).click();
  await expect(editor).toBeHidden();
  await expect(page.locator('#own-themes .theme-name')).toHaveText('My Amethyst');
});

test('puts a picture behind the panels, faded, in the overlay too', async () => {
  const overlay = await priceCheck();
  const page = await openAppearance();
  await page.getByRole('button', { name: 'New theme' }).click();
  const picture = join(userData, 'My Stars.webp');
  copyFileSync(join(root, 'src/renderer/themes/galaxy.webp'), picture);
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as unknown as typeof dialog.showOpenDialog;
  }, picture);
  await page.getByRole('button', { name: 'Choose picture...' }).click();
  await expect.poll(() => file('my-game-tooltip.json').picture).toBe('my-stars.webp');
  expect(file('my-game-tooltip.json').pictureStrength).toBe(0.3);
  await page.locator('#picture-strength').fill('0.6');
  const panel = () => rootVar(overlay, '--panel-art');
  await expect.poll(panel).toMatch(/my-stars\.webp\?v=\d+"\), 60%\) center top \/ 720px auto$/);
  // This page and the overlay may both load it: their own CSPs apply.
  for (const p of [page, overlay]) {
    const url = /url\("([^"]+)"\)/.exec(await panel())![1]!;
    expect(await p.evaluate((src) => Object.assign(new Image(), { src }).decode().then(() => 'loaded', () => 'blocked'), url)).toBe('loaded');
  }
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(shots, 'custom-theme-picture.png') });
  await overlay.screenshot({ path: join(shots, 'custom-theme-picture-overlay.png'), omitBackground: true });
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect.poll(panel).toBe('none');
});

test("adds a theme from a chat AI's answer, copies one for a friend, and deletes one", async () => {
  const page = await openAppearance();
  const clip = (text: string) => app.evaluate(async ({ clipboard }, t) => clipboard.writeText(t), text);
  const clipboard = () => app.evaluate(async ({ clipboard: c }) => c.readText());

  await clip('nothing here');
  await page.getByRole('button', { name: 'Paste theme' }).click();
  await expect(page.locator('#own-note')).toContainText('There is no theme on the clipboard');

  await clip('Here is your theme:\n\n```json\n{ "name": "Lava Flow", "basedOn": "ember", "colors": { "accent": "#ff4400" } }\n```\nEnjoy!');
  await page.getByRole('button', { name: 'Paste theme' }).click();
  await expect(page.locator('#own-themes .theme[aria-checked=true] .theme-name')).toHaveText('Lava Flow');
  await expect(page.locator('#own-note')).toBeHidden();
  await expect.poll(savedTheme).toBe('custom:lava-flow');

  await page.getByRole('button', { name: 'Copy AI instructions' }).click();
  await expect.poll(clipboard).toContain(`${folder}\n`);
  expect(await clipboard()).toContain('| `accent` | `#d9a74a` |');

  await page.locator('#own-themes').getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Copy theme' }).click();
  await expect.poll(async () => (await clipboard()).startsWith('{')).toBe(true);
  expect(JSON.parse(await clipboard())).toEqual({ name: 'Lava Flow', basedOn: 'ember', colors: { accent: '#ff4400' } });

  // The recycle bin needs a desktop, which test machines may lack.
  await app.evaluate(({ shell }) => {
    shell.trashItem = async (path: string) => process.getBuiltinModule('node:fs').unlinkSync(path);
  });
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('#editor')).toBeHidden();
  await expect.poll(() => readdirSync(folder).includes('lava-flow.json')).toBe(false);
  await expect(page.locator('.theme[aria-checked=true] .theme-name')).toHaveText('Ember');
  await expect.poll(savedTheme).toBe('ember');
});
