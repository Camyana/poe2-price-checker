import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { appPage } from './app-page';

/**
 * The app's own copies of Path of Building (pob-engine/copies.ts), with a
 * local stand-in for PoB's GitHub: a PoB checkout (POE2PC_POB_DIR, its src
 * folder) served as whatever version a test needs.
 */
const root = join(__dirname, '..');
const pobSrc = process.env.POE2PC_POB_DIR;
const lua = process.env.POE2PC_POB_LUA;
test.skip(!pobSrc || !lua, 'needs a Path of Building checkout and LuaJIT (POE2PC_POB_DIR, POE2PC_POB_LUA)');

let trade: MockTradeServer;
let app: ElectronApplication;
let hub: Hub;

interface Hub {
  url: string;
  asked: string[];
  close: () => void;
}

const PARTS: Record<string, string> = { default: '', runtime: 'runtime/', program: 'src/', tree: 'src/' };
const sha1 = (data: Buffer) => createHash('sha1').update(data).digest('hex');

/** The checkout's files as its manifest lists them, hashed as they are here. */
function checkout(changes: Record<string, string>): { file: (path: string) => Buffer | undefined; manifest: (version: string) => string } {
  const repo = join(pobSrc!, '..');
  const file = (path: string) => (path in changes ? Buffer.from(changes[path]!) : existsSync(join(repo, path)) ? readFileSync(join(repo, path)) : undefined);
  const manifest = (version: string) =>
    readFileSync(join(repo, 'manifest.xml'), 'utf8')
      .replace(/<Version number="[^"]+"/, `<Version number="${version}"`)
      .replace(/<File\b[^>]*\/>/g, (entry) => {
        const attr = (k: string) => new RegExp(`\\b${k}="([^"]*)"`).exec(entry)?.[1] ?? '';
        const data = file(PARTS[attr('part')]! + attr('name').replaceAll('{space}', ' '));
        return data ? entry.replace(/sha1="[^"]*"/, `sha1="${sha1(data)}"`) : '';
      });
  return { file, manifest };
}

async function startHub(version: string, changes: Record<string, string> = {}, slowMs = 0): Promise<Hub> {
  const { file, manifest } = checkout(changes);
  const list = manifest(version);
  const asked: string[] = [];
  const server: Server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').slice(1));
    asked.push(path);
    const data = path === 'manifest.xml' ? Buffer.from(list) : file(path);
    setTimeout(() => {
      res.statusCode = data ? 200 : 404;
      res.end(data ?? '');
    }, slowMs);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked, close: () => server.close() };
}

/** A copy as the installer ships it: the checkout's needed files (what the hub would give), under an older version. */
async function shippedCopy(version: string): Promise<string> {
  const { copyPob } = await import('../src/main/pob-engine/pob-fetch');
  const { file, manifest } = checkout({});
  const target = join(mkdtempSync(join(tmpdir(), 'poe2pc-shipped-')), 'pob');
  await copyPob({ manifest: manifest(version), target, source: '', get: async (url) => file(decodeURIComponent(url.slice(1)))! });
  return target;
}

async function openSkills(shipped: string, userData: string): Promise<Page> {
  trade = await startMockTradeServer();
  const builds = mkdtempSync(join(tmpdir(), 'poe2pc-pob-'));
  mkdirSync(join(builds, 'Rangers'));
  writeFileSync(join(builds, 'Rangers', 'Storm Ranger.xml'), readFileSync(join(root, 'test/fixtures/pob/ranger.xml')));
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      // The full page; Simple has a spec of its own (pob-simple.spec.ts).
      POE2PC_POB_MODE: 'advanced',
      POE2PC_TRADE_BASE_URL: trade.url,
      POE2PC_USER_DATA: userData,
      POE2PC_FILTER_DIR: mkdtempSync(join(tmpdir(), 'poe2pc-filters-')),
      POE2PC_POB_BUILDS: builds,
      POE2PC_POB_DIR: '',
      POE2PC_POB_SHIPPED: shipped,
      POE2PC_POB_SOURCE: hub.url,
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
  await app.evaluate(() => (globalThis as any).__poe2pc.openPob('import'));
  const page = await appPage(app, '/pob/');
  await page.locator('.local-build').first().click();
  await page.locator('.pob-tab', { hasText: 'Skills' }).click();
  return page;
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.POE2PC_SHOTS) await page.screenshot({ path: join(process.env.POE2PC_SHOTS, `${name}.png`) });
}

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
  hub?.close();
});

test("runs the copy it ships without Path of Building on the PC, then moves to a newer one that works", async () => {
  test.setTimeout(120_000);
  hub = await startHub('0.99.0', { 'src/Data/Essence.lua': `${readFileSync(join(pobSrc!, 'Data/Essence.lua'), 'utf8')}\n-- changed\n` });
  const userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  const page = await openSkills(await shippedCopy('0.1.0'), userData);
  await expect(page.locator('.gem-group', { hasText: 'Lightning Arrow' })).toBeVisible({ timeout: 60_000 });
  // It fetched only the file that changed, tried the new version out, and reads the build with it.
  await expect(page.locator('#engine-chip')).toHaveText('PoB 0.99.0 ready', { timeout: 60_000 });
  await expect(page.locator('.gem-group', { hasText: 'Lightning Arrow' })).toBeVisible({ timeout: 60_000 });
  expect(hub.asked).toEqual(['manifest.xml', 'src/Data/Essence.lua']);
  expect(JSON.parse(readFileSync(join(userData, 'pob', 'copies.json'), 'utf8')).version).toBe('0.99.0');
  await shot(page, 'pob-own-copy');
});

test('stays on the copy it ships when a newer one no longer fits the app', async () => {
  test.setTimeout(120_000);
  hub = await startHub('0.99.0', { 'src/Modules/Calcs.lua': 'error("rewritten")\n' });
  const userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  const page = await openSkills(await shippedCopy('0.1.0'), userData);
  await expect(page.locator('#engine-chip')).toHaveText('PoB 0.1.0 ready', { timeout: 60_000 });
  const copies = join(userData, 'pob', 'copies.json');
  await expect.poll(() => (existsSync(copies) ? JSON.parse(readFileSync(copies, 'utf8')).failed?.version : undefined), { timeout: 60_000 }).toBe('0.99.0');
  await expect(page.locator('#engine-chip')).toHaveText('PoB 0.1.0 ready');
  await expect(page.locator('.gem-group', { hasText: 'Lightning Arrow' })).toBeVisible({ timeout: 60_000 });
});

test('downloads Path of Building when it has no copy, and says so when it cannot', async () => {
  test.setTimeout(120_000);
  hub = await startHub('0.99.0', {}, 20);
  const nowhere = join(tmpdir(), 'poe2pc-no-pob');
  const page = await openSkills(nowhere, mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')));
  await expect(page.locator('.pob-notice.working')).toContainText(/Getting Path of Building, this once\.\.\. \d+%/);
  await shot(page, 'pob-downloading');
  await expect(page.locator('#engine-chip')).toHaveText('PoB 0.99.0 ready', { timeout: 60_000 });
  await expect(page.locator('.gem-group', { hasText: 'Lightning Arrow' })).toBeVisible({ timeout: 60_000 });
  await app.close();
  await trade.close();

  hub.close();
  const offline = await openSkills(nowhere, mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')));
  await expect(offline.locator('.pob-notice.missing')).toContainText('the app has no copy of it', { timeout: 30_000 });
  await expect(offline.locator('.pob-notice.missing').getByRole('button')).toHaveText(['Try again', 'Get Path of Building ↗']);
  await shot(offline, 'pob-no-copy');
});
