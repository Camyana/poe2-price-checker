import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';
import { appPage } from './app-page';

const root = join(__dirname, '..');

let trade: MockTradeServer;
let app: ElectronApplication;
let userData: string;
/** Path of Building's builds folder, with one made-up build in it. */
let builds: string;

/** The cloud's Path of Building checkout and stock LuaJIT, when set up (see pob-headless in the README). */
const pobEnv = {
  POE2PC_POB_DIR: process.env.POE2PC_POB_DIR,
  POE2PC_POB_LUA: process.env.POE2PC_POB_LUA,
  POE2PC_POB_CPATH: process.env.POE2PC_POB_CPATH,
};

async function launch(withPob = false): Promise<void> {
  trade = await startMockTradeServer();
  userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  builds = mkdtempSync(join(tmpdir(), 'poe2pc-pob-'));
  mkdirSync(join(builds, 'Rangers'));
  copyFileSync(join(root, 'test/fixtures/pob/ranger.xml'), join(builds, 'Rangers', 'Storm Ranger.xml'));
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
      // Path of Building's engine only when the test asks for it.
      POE2PC_POB_DIR: withPob ? pobEnv.POE2PC_POB_DIR : '',
      POE2PC_POB_LUA: withPob ? pobEnv.POE2PC_POB_LUA : '',
      POE2PC_POB_CPATH: withPob ? pobEnv.POE2PC_POB_CPATH : '',
    },
  });
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
}

test.afterEach(async () => {
  await app?.close();
  await trade?.close();
});

/** A trade search for a ring with life, as the site's ?q= address takes it. */
function ringSearchUrl(): string {
  const q = {
    query: {
      status: { option: 'securable' },
      type: 'Sapphire Ring',
      stats: [{ type: 'and', filters: [{ id: 'pseudo.pseudo_total_life', value: { min: 30 } }] }],
    },
    sort: { price: 'asc' },
  };
  return `${trade.url}/trade2/search/poe2/Mock%20League?q=${encodeURIComponent(JSON.stringify(q))}`;
}

async function openMarket(url?: string): Promise<Page> {
  await app.evaluate((_e, u) => (globalThis as any).__poe2pc.openTradeMarket(u), url);
  const page = await appPage(app, '/trade-market/');
  // The main window's size, not an emulated one: the trade site's <webview> follows the real size.
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/dashboard/'))!;
    win.setContentSize(1464, 900);
  });
  return page;
}

const snapshot = () => app.evaluate(() => (globalThis as any).__poe2pc.tradeMarket()) as Promise<{ history: any[]; saved: any[]; listings: number; guestUrl?: string }>;

/** Runs a script in the trade site's page (the <webview>). */
const inGuest = (script: string) =>
  app.evaluate(({ webContents }, js) => webContents.getAllWebContents().find((w) => w.getType() === 'webview')!.executeJavaScript(js), script);

/** Screenshots for the change's write-up, when asked for (POE2PC_SHOTS=folder). */
async function shot(page: Page, name: string): Promise<void> {
  if (!process.env.POE2PC_SHOTS) return;
  await page.waitForTimeout(600); // let the slide-ins finish
  // Electron's own capture: Playwright's screenshot draws the <webview> out of place.
  const png = await app.evaluate(async ({ webContents }) => {
    const wc = webContents.getAllWebContents().find((w) => w.getURL().includes('/trade-market/'))!;
    return (await wc.capturePage()).toPNG().toString('base64');
  });
  writeFileSync(join(process.env.POE2PC_SHOTS, `${name}.png`), Buffer.from(png, 'base64'));
}

test('records searches run on the trade site, saves and checks them', async () => {
  await launch();
  const page = await openMarket(ringSearchUrl());
  // Marked as a work in progress, on the page and on the dashboard's rail.
  await expect(page.locator('.wip-badge')).toHaveText('WIP');

  // The site ran the search: it's on show and in the history, named by its base and filters.
  await expect(page.locator('#current .current-title')).toHaveText('Sapphire Ring', { timeout: 20_000 });
  await expect(page.locator('#current .current-details')).toContainText('Mock League');
  await expect(page.locator('#current .current-details')).toContainText('+# total maximum Life ≥ 30');
  await expect(page.locator('#current .current-total')).toHaveText('42 listed');
  await expect(page.locator('#side-list .rec')).toHaveCount(1);
  await expect(page.locator('#side-list .rec .rec-title')).toHaveText('Sapphire Ring');
  // The listings it fetched are kept for Compare, and each has the app's button.
  await expect.poll(async () => (await snapshot()).listings).toBe(3);
  await expect.poll(() => inGuest(`document.querySelectorAll('.resultset .row .poe2pc-compare').length`)).toBe(3);
  expect((await snapshot()).guestUrl).toMatch(/\/trade2\/search\/poe2\/Mock%20League\/search1$/);

  // Save it, then check it for listings without opening it.
  await page.locator('#current .btn.gold').click();
  await expect(page.locator('#current .saved-on')).toBeVisible();
  await expect(page.locator('#saved-count')).toHaveText('1');
  await page.locator('#tab-saved').click();
  const saved = page.locator('#side-list .rec.saved');
  await expect(saved.locator('.rec-title')).toHaveText('Sapphire Ring');
  await expect(saved.locator('.check-line')).toHaveText('Not checked yet');
  const searchesBefore = trade.searches.length;
  await saved.getByRole('button', { name: 'Check' }).click();
  await expect(saved.locator('.check-line')).toContainText('42 listed · from 4 exalted · checked just now');
  expect(trade.searches.length).toBe(searchesBefore + 1);
  await shot(page, 'trade-market-saved');

  // Rename it.
  await saved.getByRole('button', { name: 'Rename' }).click();
  await saved.locator('input.rename').fill('Cheap life rings');
  await saved.locator('input.rename').press('Enter');
  await expect(saved.locator('.rec-title')).toHaveText('Cheap life rings');
  await expect.poll(() => JSON.parse(readFileSync(join(userData, 'trade-market.json'), 'utf8')).saved[0].name).toBe('Cheap life rings');

  // Running it again from the history counts the run.
  await page.locator('#tab-history').click();
  await page.locator('#side-list .rec').first().click();
  await expect.poll(async () => (await snapshot()).history[0]?.runs).toBe(2);
  await expect(page.locator('#side-list .rec .rec-meta')).toContainText('run 2×');

  // Forgetting it empties the history (the saved search stays).
  await page.locator('#side-list .rec .mini-btn').click();
  await expect(page.locator('#side-list .rec')).toHaveCount(0);
  expect((await snapshot()).saved).toHaveLength(1);
});

test('takes searches and pins sent in through the inbox, and pins listings', async () => {
  test.setTimeout(60_000);
  await launch();
  const page = await openMarket(ringSearchUrl());
  await expect(page.locator('#current .current-title')).toHaveText('Sapphire Ring', { timeout: 20_000 });
  await expect.poll(() => inGuest(`document.querySelectorAll('.resultset .row .poe2pc-pin').length`)).toBe(3);

  // Pin a listing on the trade site: it's under Pinned with its price and seller.
  await inGuest(`document.querySelector('.resultset .row .poe2pc-pin').click()`);
  await expect(page.locator('#toast')).toContainText('Pinned Mind Eye');
  expect(await inGuest(`document.querySelector('.resultset .row .poe2pc-pin').textContent`)).toBe('Pinned');
  await expect(page.locator('#pins-count')).toHaveText('1');
  await page.locator('#tab-pins').click();
  const pins = page.locator('#side-list .rec.pin');
  await expect(pins).toHaveCount(1);
  await expect(pins.first().locator('.rec-title')).toHaveText('Mind Eye');
  await expect(pins.first().locator('.pin-price')).toHaveText('4 exalted');
  await expect(pins.first().locator('.rec-details')).toContainText('MockSeller0#0001');
  // Hovering it shows the whole item.
  await pins.first().locator('.pin-body').hover();
  await expect(page.locator('#tooltip .ic-name')).toHaveText('Mind Eye');
  await page.mouse.move(150, 700);

  // Claude drops a search and an item in the inbox folder.
  const bows = { query: { status: { option: 'securable' }, type: 'Double Limb Bow' }, sort: { price: 'asc' } };
  const drop = {
    from: 'Claude',
    note: 'Bows for Gas Arrow under 2 divine',
    searches: [{ url: `${trade.url}/trade2/search/poe2/Mock%20League?q=${encodeURIComponent(JSON.stringify(bows))}`, title: 'Cheap bows' }],
    pins: [
      {
        text: ['Item Class: Boots', 'Rarity: Rare', 'Gale Tread', 'Rawhide Boots', '--------', 'Item Level: 80', '--------', '35% increased Movement Speed', '+80 to maximum Life'].join('\n'),
        price: '3 divine',
        note: 'Fastest boots in budget',
      },
    ],
  };
  writeFileSync(join(userData, 'inbox', 'bows.json'), JSON.stringify(drop));
  await expect(page.locator('#toast')).toHaveText('Claude sent you a search and a pin.');
  // The page shows History (searches first), with a count of what's new on its button.
  await expect(page.locator('#tab-history')).toHaveClass(/active/);
  await expect(page.locator('#side-badge')).toHaveText('2');
  const sent = page.locator('#side-list .rec').first();
  await expect(sent).toHaveClass(/unseen/);
  await expect(sent.locator('.rec-title')).toHaveText('Cheap bows');
  await expect(sent.locator('.rec-details')).toContainText('Double Limb Bow');
  await expect(sent.locator('.from-tag')).toHaveText('Claude');
  await expect(sent.locator('.rec-note')).toContainText('Bows for Gas Arrow under 2 divine');
  await expect(sent.locator('.rec-meta')).toContainText('not run yet');
  // The drop is moved to done/ with what became of it.
  const done = join(userData, 'inbox', 'done');
  await expect.poll(() => readdirSync(done).filter((n) => n.endsWith('.result.json')).length).toBe(1);
  const result = JSON.parse(readFileSync(join(done, readdirSync(done).find((n) => n.endsWith('.result.json'))!), 'utf8'));
  expect(result).toMatchObject({ file: 'bows.json', ok: true, added: ['Search: Cheap bows (Mock League)', 'Pin: Gale Tread, 3 divine'], problems: [] });
  await shot(page, 'trade-market-inbox');

  // Opening it runs it on the site; it isn't new any more but keeps who sent it.
  const before = trade.searches.length;
  await sent.click();
  await expect.poll(() => trade.searches.length).toBe(before + 1);
  expect((trade.searches.at(-1) as { query: { type?: string } }).query.type).toBe('Double Limb Bow');
  await expect(page.locator('#side-badge')).toHaveText('1');
  await expect(page.locator('#side-list .rec').first().locator('.from-tag')).toHaveText('Claude');
  await expect(page.locator('#side-list .rec').first().locator('.rec-meta')).toHaveText('Mock League · 42 listed');
  await expect(page.locator('#side-list .rec').first().locator('.rec-title')).toHaveText('Cheap bows');
  await expect(page.locator('#current .current-title')).toHaveText('Cheap bows');

  // Claude's pin is on top under Pinned, new for a moment.
  await page.locator('#tab-pins').click();
  await expect(pins).toHaveCount(2);
  await expect(pins.first()).toHaveClass(/unseen/);
  await expect(pins.first().locator('.rec-title')).toHaveText('Gale Tread');
  await expect(pins.first().locator('.pin-price')).toHaveText('3 divine');
  await expect(pins.first().locator('.rec-note')).toContainText('Fastest boots in budget');
  await page.mouse.move(150, 700);
  await shot(page, 'trade-market-pins');
  await expect(page.locator('#side-badge')).toBeHidden({ timeout: 8_000 });
  await expect(pins.first()).not.toHaveClass(/unseen/);

  // "Find it" opens the listing's search narrowed to its seller.
  const listingPin = pins.nth(1);
  await listingPin.getByRole('button', { name: 'Find it' }).click();
  await expect.poll(() => trade.searches.length).toBe(before + 2);
  const found = trade.searches.at(-1) as { query: { type?: string; filters?: { trade_filters?: { filters?: { account?: { input?: string } } } } } };
  expect(found.query.type).toBe('Sapphire Ring');
  expect(found.query.filters?.trade_filters?.filters?.account?.input).toBe('MockSeller0#0001');

  // Unpin; the pins are kept in trade-market.json.
  await listingPin.getByRole('button', { name: 'Unpin' }).click();
  await expect(pins).toHaveCount(1);
  await expect.poll(() => JSON.parse(readFileSync(join(userData, 'trade-market.json'), 'utf8')).pins.map((p: { name?: string }) => p.name)).toEqual(['Gale Tread']);

  // A drop that's wrong says so in its result, and adds nothing.
  writeFileSync(join(userData, 'inbox', 'bad.json'), JSON.stringify({ searches: [{ url: `${trade.url}/trade2/search/poe2/Mock%20League/AbCdEf` }] }));
  await expect.poll(() => readdirSync(done).filter((n) => n.endsWith('bad.result.json')).length).toBe(1);
  const bad = JSON.parse(readFileSync(join(done, readdirSync(done).find((n) => n.endsWith('bad.result.json'))!), 'utf8'));
  expect(bad).toMatchObject({ ok: false, added: [] });
  expect(bad.problems[0]).toContain('no ?q=');
  // The app's log is in the settings folder too.
  expect(readFileSync(join(userData, 'logs', 'app.log'), 'utf8')).toContain('inbox bows.json from Claude: 2 added');
});

test("compares a listing with a PoB build: the slot it replaces, swapped on request, and what changes", async () => {
  test.setTimeout(90_000);
  await launch();
  const page = await openMarket(ringSearchUrl());
  await expect(page.locator('#current .current-title')).toHaveText('Sapphire Ring', { timeout: 20_000 });
  await expect.poll(() => inGuest(`document.querySelectorAll('.poe2pc-compare').length`)).toBe(3);

  // No build yet: Compare asks for one, with poe.ninja's steps and PoB's own folder.
  await inGuest(`document.querySelector('.resultset .row .poe2pc-compare').click()`);
  const drawer = page.locator('#build-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('.pending-note')).toBeVisible();
  await expect(drawer.locator('.wiz-way')).toHaveCount(3);
  await expect(drawer.locator('.local-build .local-name')).toHaveText(['Rangers/Storm Ranger']);
  await shot(page, 'trade-market-wizard');

  // Loading it runs the waiting compare.
  await drawer.locator('.local-build').click();
  const compare = page.locator('#compare');
  await expect(compare.locator('.cmp-title')).toHaveText('Mind Eye');
  await expect(compare.locator('.cmp-origin')).toHaveText('Listed for 4 exalted · Sapphire Ring');
  await expect(compare.locator('.cmp-goes')).toHaveText('Goes in Ring 1');
  await expect(compare.locator('.slot.target')).toHaveAttribute('data-slot', 'Ring 1');
  await expect(compare.locator('.slot.choice')).toHaveCount(2);
  await expect(compare.locator('.cmp-card-col').first().locator('.ic-name')).toHaveText('Gloom Loop');
  // Pin it from Compare; pressed again, the pin comes off.
  await compare.locator('.cmp-pin').click();
  await expect(compare.locator('.cmp-pin')).toHaveText('★ Pinned');
  await expect(page.locator('#pins-count')).toHaveText('1');
  await compare.locator('.cmp-pin').click();
  await expect(compare.locator('.cmp-pin')).toHaveText('☆ Pin');
  await expect(page.locator('#pins-count')).toHaveText('');
  // Offensive first: without Path of Building on this PC it says where to get it.
  await expect(compare.locator('.cmp-tab.on')).toHaveText('Offensive');
  const notice = compare.locator('.pob-notice.missing');
  await expect(notice).toContainText('Needs Path of Building');
  await shot(page, 'trade-market-compare-no-pob');
  await notice.getByRole('button', { name: 'Get Path of Building' }).click();
  await expect.poll(() => app.evaluate(() => (globalThis as any).__poe2pc.tradeLinks())).toContainEqual(expect.stringContaining('PathOfBuilding-PoE2/releases'));
  // Defensive: swapping out the ring with the fire resistance leaves fire under the cap.
  await compare.locator('.cmp-tab', { hasText: 'Defensive' }).click();
  await expect(compare.locator('.cmp-tab.on .cmp-tab-count')).toHaveText('3');
  const fire = compare.locator('.effect-row', { hasText: 'Fire Resistance' });
  await expect(fire).toHaveClass(/warn/);
  await expect(fire.locator('.effect-warning')).toHaveText('20% under the cap');
  await expect(compare.locator('.effect-row', { hasText: 'Life' }).first().locator('.effect-values')).toHaveText('2,400→2,367');
  await shot(page, 'trade-market-compare');

  // The guess can be changed: Ring 2 instead.
  await compare.locator('.slot-chip[data-slot="Ring 2"]').click();
  await expect(compare.locator('.cmp-goes')).toHaveText('Goes in Ring 2');
  await expect(compare.locator('.cmp-card-col').first().locator('.ic-name')).toHaveText('Dusk Coil');
  await expect(compare.locator('.effect-row', { hasText: 'Fire Resistance' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(compare).toBeHidden();

  // The build's equipment screen: open a slot and search for items like it.
  await page.locator('#open-build').click();
  await expect(page.locator('#build-btn-text')).toHaveText('Deadeye 90');
  await expect(drawer.locator('#build-title')).toHaveText('Deadeye');
  await expect(drawer.locator('.doll .slot.filled')).toHaveCount(10);
  await drawer.locator('.doll .slot[data-slot="Helmet"]').click();
  await expect(drawer.locator('.slot-detail .ic-name')).toHaveText('Ghoul Veil');
  await page.mouse.move(400, 600);
  await drawer.locator('.drawer-body').evaluate((b) => b.scrollTo(0, 0));
  await shot(page, 'trade-market-build');
  await drawer.locator('.drawer-body').evaluate((b) => b.scrollTo(0, b.scrollHeight));
  await shot(page, 'trade-market-find-like');
  const before = trade.searches.length;
  await drawer.locator('.find-btn', { hasText: 'As good or better' }).click();
  await expect(drawer).toBeHidden();
  await expect.poll(() => trade.searches.length).toBe(before + 1);
  const sent = trade.searches.at(-1) as { query: { type?: string; stats?: { filters: { id: string; value?: { min?: number } }[] }[] } };
  expect(sent.query.type).toBe('Shabby Hood');
  expect(sent.query.stats?.[0]?.filters.length).toBeGreaterThan(0);
});

/** The Path of Building page (opened on a tab if given). */
async function openPob(tab?: string): Promise<Page> {
  await app.evaluate((_e, t) => (globalThis as any).__poe2pc.openPob(t), tab);
  const page = await appPage(app, '/pob/');
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/dashboard/'))!;
    win.setContentSize(1464, 900);
  });
  return page;
}

/** Screenshots of the Path of Building page, when asked for (POE2PC_SHOTS=folder). */
async function pobShot(page: Page, name: string): Promise<void> {
  if (!process.env.POE2PC_SHOTS) return;
  await page.waitForTimeout(500);
  const png = await app.evaluate(async ({ webContents }) => {
    const wc = webContents.getAllWebContents().find((w) => w.getURL().includes('/pob/'))!;
    return (await wc.capturePage()).toPNG().toString('base64');
  });
  writeFileSync(join(process.env.POE2PC_SHOTS, `${name}.png`), Buffer.from(png, 'base64'));
}

const BLANK_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/**
 * The jewel art the page hotlinks from poe2db, without the network: a blank picture, or for screenshots
 * stand-ins named like poe2db's files (RubyJewel.png, Uniques/Voices.png) from the folder POE2PC_E2E_ART.
 */
async function serveJewelArt(page: Page): Promise<void> {
  const dir = process.env.POE2PC_E2E_ART;
  await page.route('https://cdn.poe2db.tw/**', (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^.*\/Jewels\//, '').replace(/\.webp$/, '.png');
    const file = dir ? join(dir, name) : '';
    return route.fulfill({ contentType: 'image/png', body: file && existsSync(file) ? readFileSync(file) : BLANK_PNG });
  });
}

const BOOTS = ['Item Class: Boots', 'Rarity: Rare', 'Gale Tread', 'Rawhide Boots', '--------', 'Evasion Rating: 150 (augmented)', '--------', 'Item Level: 80', '--------', '35% increased Movement Speed', '+80 to maximum Life', '+40% to Cold Resistance'].join('\n');

test('the Path of Building page: loads a build from a PoB code, shows it like PoB, and compares a pasted item', async () => {
  test.setTimeout(60_000);
  await launch();
  // The Trade market sends you there to paste an item.
  const market = await openMarket();
  await expect(market.locator('#paste-item')).toHaveCount(0);
  await market.locator('#open-pob').click();
  const page = await appPage(app, '/pob/');
  // No build yet: it opens on Import build, and the side panel says so.
  await expect(page.locator('.pob-tab.on')).toHaveText('Import');
  await expect(page.locator('.side-empty b')).toHaveText('No build yet');
  await pobShot(page, 'pob-import');
  const xml = readFileSync(join(root, 'test/fixtures/pob/ranger.xml'));
  const code = (await import('node:zlib')).deflateSync(xml).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  await page.locator('#build-link').fill(code);
  await page.locator('#build-link').press('Enter');

  // Loaded: the side panel has the character and PoB's numbers in groups; Items shows the gear.
  await expect(page.locator('.side-name')).toHaveText('Deadeye');
  await expect(page.locator('.side-sub')).toHaveText('Level 90 Ranger');
  await expect(page.locator('.stat-group h3')).toHaveText(['Attributes', 'Defences', 'Resistances']);
  await expect(page.locator('.stat-line', { hasText: 'Lightning' })).toHaveClass(/tone-warn/);
  await expect(page.locator('.stat-line', { hasText: 'Fire' }).locator('.stat-value')).toHaveText('75%+10 over cap');
  await expect(page.locator('.pob-tab.on')).toHaveText('Items');
  await expect(page.locator('.items-doll .doll .slot.filled')).toHaveCount(10);
  await page.locator('.items-doll .slot[data-slot="Helmet"]').click();
  await expect(page.locator('.items-detail .ic-name')).toHaveText('Ghoul Veil');
  // Its rune sits in its socket on the picture, and is named under it; the bow's two sockets are empty.
  await expect(page.locator('.items-detail .ic-rune')).toHaveText('Iron Rune');
  await expect(page.locator('.items-doll .slot[data-slot="Helmet"] .rune-socket:not(.empty)')).toHaveCount(1);
  await expect(page.locator('.items-doll .slot[data-slot="Weapon 1"] .rune-socket.empty')).toHaveCount(2);
  await page.mouse.move(1300, 800);
  await pobShot(page, 'pob-items');
  // "Find one like it" runs the search in the Trade market.
  const before = trade.searches.length;
  await page.locator('.find-btn', { hasText: 'As good or better' }).click();
  await expect.poll(() => trade.searches.length).toBe(before + 1);
  expect((trade.searches.at(-1) as { query: { type?: string } }).query.type).toBe('Shabby Hood');

  // Skills need Path of Building on the PC: it says where to get it.
  const pob = await openPob('skills');
  await expect(pob.locator('.pob-tab.on')).toHaveText('Skills');
  await expect(pob.locator('.pob-notice.missing')).toContainText('Needs Path of Building');

  // Compare an item: three illustrated steps, then the paste box.
  await pob.locator('.pob-tab', { hasText: 'Compare' }).click();
  await expect(pob.locator('.tut-step h3')).toHaveText(['1Copy it in game', '2Paste it here', '3See if it\u2019s better']);
  await expect(pob.locator('.tut-step').first().locator('kbd')).toHaveText(['Ctrl', 'C']);
  await pobShot(pob, 'pob-compare-guide');
  await pob.locator('#paste-text').fill(BOOTS);
  await pob.getByRole('button', { name: 'Compare', exact: true }).click();
  const compare = pob.locator('#compare');
  await expect(compare.locator('.cmp-title')).toHaveText('Gale Tread');
  await expect(compare.locator('.cmp-origin')).toHaveText('Pasted item · Rawhide Boots');
  await expect(compare.locator('.cmp-goes')).toHaveText('Goes in Boots');
  await compare.locator('.cmp-tab', { hasText: 'Other' }).click();
  await expect(compare.locator('.effect-row', { hasText: 'Movement Speed' }).locator('.effect-values')).toHaveText('+5%');
  await expect(compare.locator('.delta-chips')).toContainText('+30 Evasion Rating');
  await pob.keyboard.press('Escape');
  await expect(compare).toBeHidden();

  // Ctrl+V anywhere on the page compares what's on the clipboard.
  await pob.evaluate((text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
  }, BOOTS.replace('Gale Tread', 'Swift Tread'));
  await expect(compare.locator('.cmp-title')).toHaveText('Swift Tread');
  // Pinned from Compare, it's offered under the paste box next time.
  await compare.locator('.cmp-pin').click();
  await expect(compare.locator('.cmp-pin')).toHaveText('★ Pinned');
  await pob.keyboard.press('Escape');
  await expect(pob.locator('.pin-tile b')).toHaveText(['Swift Tread']);
});

/**
 * The made-up build on PoB's 1.0 tree: five passives from the Ranger start to Blur (the last two weapon set 1 only),
 * a path from the start past Hale Traveller to a jewel socket (with the build's Emerald in it), the Deadeye start and Avidity.
 */
async function treeBuildCode(): Promise<string> {
  const spec = `<Spec treeVersion="1_0" classId="2" ascendClassId="1" nodes="13828,49691,31409,50437,35987,46990,24295,37336,56651,43746,38143,16460,24825,29479,50469,32701,26598,14658,57945,7412,52803,45709,38296">
\t\t\t<WeaponSet1 nodes="50437,35987"/>
\t\t\t<Sockets><Socket nodeId="38296" itemId="9"/></Sockets>
\t\t</Spec>`;
  const xml = readFileSync(join(root, 'test/fixtures/pob/ranger.xml'), 'utf8').replace(/<Spec [\s\S]*?<\/Spec>/, spec);
  return (await import('node:zlib')).deflateSync(Buffer.from(xml)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
}

test("the Path of Building page's passive tree: the build's passives lit, weapon set ones apart, a passive read on hover", async () => {
  test.skip(!pobEnv.POE2PC_POB_DIR || !pobEnv.POE2PC_POB_LUA, "needs a Path of Building checkout (its TreeData) and LuaJIT (POE2PC_POB_DIR, POE2PC_POB_LUA)");
  test.setTimeout(90_000);
  await launch(true);
  const code = await treeBuildCode();
  const page = await openPob('import');
  await serveJewelArt(page);
  await page.locator('#build-link').fill(code);
  await page.locator('#build-link').press('Enter');
  await expect(page.locator('.side-name')).toHaveText('Deadeye');
  await page.locator('.pob-tab', { hasText: 'Passive tree' }).click();

  // PoB's tree with the build's counts and its notables as pictures to jump to.
  await expect(page.locator('.tree-canvas')).toBeVisible({ timeout: 30_000 });
  // Points as PoB's top bar counts them: three passives and the jewel socket (the weapon set and ascendancy ones count apart).
  await expect(page.locator('.tree-count small')).toHaveText(['of 123 passive points', 'of 8 ascendancy', 'of 24 weapon set 1'], { timeout: 30_000 });
  await expect(page.locator('.tree-count b')).toHaveText(['20', '2', '2']);
  await page.locator('.tree-side-tab', { hasText: 'Passives' }).click();
  await expect(page.locator('.tree-section h3')).toHaveText(['Ascendancy (1)', 'Notables (2)', 'Jewels (1)']);
  await expect(page.locator('.tree-row b')).toHaveText(['Avidity', 'Blur', 'Hale Traveller', 'Jewel Socket']);
  await expect(page.locator('.tree-row', { hasText: 'Blur' }).locator('small')).toHaveText('Weapon set 1');
  await expect(page.locator('.tree-row', { hasText: 'Jewel Socket' }).locator('small')).toHaveText(/\S/);
  // Its icons come from Path of Building's own art.
  await expect(page.locator('.tree-row', { hasText: 'Blur' }).locator('.tree-icon')).toHaveClass(/has-art/);
  await expect(page.locator('.legend-item')).toHaveText(['Taken', 'Weapon set 1 only', 'Not taken']);

  // A click on a notable brings it to the middle; pointing at it says what it does.
  await page.locator('.tree-row', { hasText: 'Blur' }).click();
  const canvas = page.locator('.tree-canvas');
  const box = (await canvas.boundingBox())!;
  await page.waitForTimeout(300);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const tip = page.locator('.tree-tip');
  await expect(tip).toBeVisible();
  await expect(tip.locator('.tt-name')).toHaveText('Blur');
  await expect(tip.locator('.tt-tag')).toHaveText('Weapon set 1');
  await expect(tip.locator('.tt-stats')).not.toBeEmpty();
  await pobShot(page, 'pob-tree');

  // Find a passive by name, what it does or its kind: every match is listed under the box, and lit on the tree.
  await page.locator('.tree-find').fill('evasion');
  await expect(page.locator('.tree-found')).toHaveText(/^\d+ found$/);
  const results = page.locator('.tree-find-list');
  await expect(results).toBeVisible();
  await expect(results.locator('.tree-find-head')).toHaveText(/^\d+ passives?/);
  await expect(results.locator('.tree-find-row mark').first()).toHaveText(/evasion/i);
  await pobShot(page, 'pob-tree-search');
  await page.locator('.tree-find').fill('blur');
  await expect(results.locator('.tree-find-row').first().locator('.tree-find-name')).toHaveText('Blur');
  await expect(results.locator('.tree-find-row').first().locator('.tree-find-tag')).toHaveText('Set 1');
  // Enter shows it on the tree; Esc closes the list.
  await page.locator('.tree-find').press('Enter');
  await page.locator('.tree-find').press('Escape');
  await expect(results).toBeHidden();
  await page.waitForTimeout(300);
  await page.mouse.move(box.x + box.width / 2 + 1, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(tip.locator('.tt-name')).toHaveText('Blur');
  // The weapon set switch and the ascendancy button are there.
  await page.locator('.tree-tools .seg-btn', { hasText: 'Weapon set 1' }).click();
  await expect(page.locator('.tree-tools .seg-btn.on')).toHaveText('Weapon set 1');
  await page.locator('.tree-tools .btn', { hasText: 'Deadeye' }).click();
  await page.mouse.move(box.x + 5, box.y + box.height - 5);
  await expect(tip).toBeHidden();
  // The ascendancy sits in the middle of the tree, as in game: its notables read like the rest.
  await page.locator('.tree-row', { hasText: 'Avidity' }).click();
  await page.waitForTimeout(300);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(tip.locator('.tt-name')).toHaveText('Avidity');
  await expect(tip.locator('.tt-sub')).toHaveText('Notable · Deadeye');
});

test("the passive tree's edits: take and drop passives, try jewels in sockets, make a jewel", async () => {
  test.skip(!pobEnv.POE2PC_POB_DIR || !pobEnv.POE2PC_POB_LUA, 'needs a Path of Building checkout and LuaJIT (POE2PC_POB_DIR, POE2PC_POB_LUA)');
  test.setTimeout(120_000);
  await launch(true);
  const code = await treeBuildCode();
  const page = await openPob('import');
  await serveJewelArt(page);
  await page.locator('#build-link').fill(code);
  await page.locator('#build-link').press('Enter');
  await expect(page.locator('.side-name')).toHaveText('Deadeye');
  await page.locator('.pob-tab', { hasText: 'Passive tree' }).click();
  await expect(page.locator('.tree-count small').first()).toHaveText('of 123 passive points', { timeout: 30_000 });
  const canvas = page.locator('.tree-canvas');
  const box = (await canvas.boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  // A passive next to the taken ones: pointing at it shows the way, a click takes it and PoB works out what changes.
  const next = await page.evaluate(() => {
    const t = (window as any).pobTree;
    return t.layout.nodes.find((n: { id: number; kind: string; ascendancy?: string }) => n.kind === 'normal' && !n.ascendancy && t.pathFor(n.id).length === 1)?.id as number;
  });
  expect(next).toBeGreaterThan(0);
  await page.evaluate((id) => (window as any).pobTree.centreOn(id), next);
  await page.waitForTimeout(300);
  await page.mouse.move(centre.x + 1, centre.y);
  await page.mouse.move(centre.x, centre.y);
  await expect(page.locator('.tree-tip .tt-action')).toHaveText(/Click to take: 1 point/);
  await page.mouse.click(centre.x, centre.y);
  await expect(page.locator('.tree-side-tab.on')).toHaveText(/What changes/);
  await expect(page.locator('.edit-chip').first()).toHaveText('+1 taken');
  await expect(page.locator('.tree-count').first().locator('.count-delta')).toHaveText('+1', { timeout: 30_000 });
  await expect(page.locator('.tree-side .cmp-tab', { hasText: 'Defensive' })).toBeVisible({ timeout: 30_000 });
  // Undo takes it back.
  await page.locator('.tree-edit .btn', { hasText: 'Undo' }).click();
  await expect(page.locator('.edit-chip')).toHaveCount(0);
  await expect(page.locator('.tree-count b').first()).toHaveText('20');

  // The jewel stash: keep the build's own jewel, make another, try it in the socket.
  await page.locator('.tree-side-tab', { hasText: 'Jewels' }).click();
  const own = page.locator('.jewel-section', { hasText: 'In your build' }).locator('.jewel-row');
  await expect(own).toHaveCount(1);
  await expect(own.locator('b')).toHaveText('Bright Prism');
  await own.locator('.btn', { hasText: 'Keep' }).click();
  const stash = page.locator('.jewel-section', { hasText: 'Your stash' }).locator('.jewel-row');
  await expect(stash).toHaveCount(1);
  await expect(stash.locator('small')).toHaveText(/From your build/);

  await page.locator('.jewel-make-btn').click();
  const maker = page.locator('.jm');
  await expect(maker.locator('.jm-type')).toHaveCount(6, { timeout: 30_000 });
  await expect(maker.locator('.jm-unique').first()).toBeVisible();
  // The game's own art for each jewel.
  await expect(maker.locator('.jm-type[data-base="Time-Lost Ruby"] img.gem-art')).toHaveAttribute('src', /\/Jewels\/SpecialRubyJewel\.webp$/);
  await expect(maker.locator('.jm-unique[data-unique="Grand Spectrum|Emerald"] img.gem-art')).toHaveAttribute('src', /\/Uniques\/GrandSpectrum_Emerald\.webp$/);
  await maker.locator('.jm-type[data-base="Emerald"]').click();
  await maker.locator('.jm-name').fill('Test Glimmer');
  await maker.locator('.jm-search').fill('bows');
  await maker.locator('.jm-mod', { hasText: 'Damage with Bows' }).first().click();
  await expect(maker.locator('.jm-affix-col h4').first()).toHaveText('Prefixes 1/2');
  // PoB reads the jewel: its card and each line it counts.
  await expect(maker.locator('.jm-preview .ic-name')).toHaveText('Test Glimmer');
  await expect(maker.locator('.jm-reading li.ok')).toContainText([/Damage with Bows/], { timeout: 30_000 });
  await pobShot(page, 'pob-jewel-maker');
  await maker.locator('.jm-keep').click();
  await expect(page.locator('.jm-backdrop')).toHaveCount(0);
  await expect(stash).toHaveCount(2);
  await expect(stash.first().locator('b')).toHaveText('Test Glimmer');
  await expect(stash.first().locator('small')).toHaveText(/Made here/);
  await pobShot(page, 'pob-jewel-stash');

  // A click on the taken socket offers the stash; the made jewel goes in and PoB shows what changes.
  await page.evaluate(() => (window as any).pobTree.centreOn(38296));
  await page.waitForTimeout(300);
  await page.mouse.click(centre.x, centre.y);
  const menu = page.locator('.socket-menu');
  await expect(menu).toBeVisible();
  await pobShot(page, 'pob-socket-menu');
  await menu.locator('.sm-option', { hasText: 'Test Glimmer' }).click();
  await page.locator('.tree-side-tab', { hasText: 'What changes' }).click();
  await expect(page.locator('.edit-chip')).toHaveText(['1 socket changed']);
  await expect(page.locator('.tree-side')).toContainText('in place of Bright Prism');
  await expect(page.locator('.tree-side .cmp-tab', { hasText: 'Offensive' })).toBeVisible({ timeout: 30_000 });
  // Emptied, the socket offers the build's own jewel back, once; taking it back leaves no change.
  await page.mouse.click(centre.x, centre.y);
  await menu.locator('.sm-option', { hasText: 'Leave it empty' }).click();
  await expect(page.locator('.tree-side')).toContainText('Emptied');
  await page.mouse.click(centre.x, centre.y);
  await expect(menu.locator('.sm-option', { hasText: "Your build's own" })).toHaveCount(1);
  await menu.locator('.sm-option', { hasText: "Your build's own" }).click();
  await expect(page.locator('.edit-chip')).toHaveCount(0);

  // Unique jewels come with their choices explained, and Esc closes the maker.
  await page.locator('.tree-side-tab', { hasText: 'Jewels' }).click();
  await page.locator('.jewel-make-btn').click();
  await maker.locator('.jm-unique', { hasText: 'Controlled Metamorphosis' }).click();
  await expect(maker.locator('.jm-what')).toContainText('ring');
  await maker.locator('.jm-choice .jm-chip', { hasText: /^Large Ring$/ }).click();
  await expect(maker.locator('.jm-reading li.ok', { hasText: 'Only affects Passives in Large Ring' })).toBeVisible({ timeout: 30_000 });
  // Jewels PoB builds from game data are there too: Megalomaniac allocates three different notables.
  await maker.locator('.jm-unique[data-unique="Megalomaniac|Diamond"]').click();
  await expect(maker.locator('.jm-edit-head img.gem-art')).toHaveAttribute('src', /\/Jewels\/DeliriumJewel\.webp$/);
  await expect(maker.locator('.jm-choice h4')).toHaveText(['Notable 1', 'Notable 2', 'Notable 3']);
  const second = maker.locator('.jm-choice').nth(1);
  await second.locator('.jm-search').fill('Zone of Control');
  await second.locator('.jm-option', { hasText: /^Zone of Control$/ }).click();
  await expect(maker.locator('.jm-reading li.ok', { hasText: 'Allocates Zone of Control' })).toBeVisible({ timeout: 30_000 });
  await pobShot(page, 'pob-jewel-maker-megalomaniac');
  await page.keyboard.press('Escape');
  await expect(page.locator('.jm-backdrop')).toHaveCount(0);

  // The build's own jewel moves to another socket: take the nearest free socket and move Bright Prism into it.
  const target = await page.evaluate(() => {
    const t = (window as any).pobTree;
    const free = t.layout.nodes.filter((n: { id: number; kind: string; ascendancy?: string }) => n.kind === 'jewel' && !n.ascendancy && t.pathFor(n.id).length > 0);
    free.sort((a: { id: number }, b: { id: number }) => t.pathFor(a.id).length - t.pathFor(b.id).length);
    return free[0]?.id as number;
  });
  expect(target).toBeGreaterThan(0);
  await page.evaluate((id) => (window as any).pobTree.centreOn(id), target);
  await page.waitForTimeout(300);
  await page.mouse.click(centre.x, centre.y);
  await expect(page.locator('.tree-count').first().locator('.count-delta')).toHaveText(/^\+\d+$/, { timeout: 30_000 });
  await page.mouse.click(centre.x, centre.y);
  // (The stash's copy of Bright Prism is offered too; this is the build's own.)
  const move = menu.locator('.sm-option', { hasText: 'Moves here from its socket' });
  await expect(move).toContainText('Bright Prism');
  await pobShot(page, 'pob-jewel-move');
  await move.click();
  await page.locator('.tree-side-tab', { hasText: 'What changes' }).click();
  await expect(page.locator('.tree-side')).toContainText('Bright Prism moved to another socket');
  await expect(page.locator('.tree-side')).toContainText('moved to an empty socket');
  // Its old socket now offers it back, and the jewel list says where it went.
  await page.evaluate(() => (window as any).pobTree.centreOn(38296));
  await page.waitForTimeout(300);
  await page.mouse.click(centre.x, centre.y);
  await expect(menu.locator('.sm-option', { hasText: 'Back from where it moved' })).toContainText('Bright Prism');
  await page.keyboard.press('Escape');
  await page.locator('.tree-side-tab', { hasText: 'Jewels' }).click();
  await expect(page.locator('.jewel-section', { hasText: 'In your build' }).locator('.jewel-row small')).toHaveText(/Moved to another socket/);
});

test("Compare shows Path of Building's own numbers: picked skills' DPS, defences and the rest", async () => {
  test.skip(!pobEnv.POE2PC_POB_DIR || !pobEnv.POE2PC_POB_LUA, 'needs a Path of Building checkout and LuaJIT (POE2PC_POB_DIR, POE2PC_POB_LUA)');
  test.setTimeout(150_000);
  await launch(true);
  const page = await openMarket(ringSearchUrl());
  await expect(page.locator('#current .current-title')).toHaveText('Sapphire Ring', { timeout: 20_000 });
  await expect.poll(() => inGuest(`document.querySelectorAll('.poe2pc-compare').length`)).toBe(3);
  await inGuest(`document.querySelector('.resultset .row .poe2pc-compare').click()`);
  await page.locator('#build-drawer .local-build').click();

  const compare = page.locator('#compare');
  await expect(compare.locator('.cmp-goes')).toHaveText('Goes in Ring 1');
  // The build's skills as chips, its main skill (Lightning Arrow, projectile part) picked.
  const chips = compare.locator('.skill-chip');
  await expect(chips.first()).toBeVisible({ timeout: 90_000 });
  await expect(compare.locator('.skill-chip.on')).toHaveCount(1);
  await expect(compare.locator('.skill-chip.on.main')).toContainText('Lightning Arrow');
  await expect(compare.locator('.skill-picker-count')).toHaveText('1 of 3 shown');
  const card = compare.locator('.skill-card:not(.ghost)');
  await expect(card).toHaveCount(1, { timeout: 60_000 });
  await expect(card.locator('.skill-name')).toContainText('Lightning Arrow');
  await expect(card.locator('.skill-dps-values b')).toHaveText(/\d/);
  // Drawn like the game's skill panel: the skill's icon from PoB's own art, its level, its support in a socket.
  await expect(card.locator('.sp-band .gem-icon.big img')).toHaveAttribute('src', /^data:image\/png;base64,/);
  await expect(card.locator('.sp-level')).toHaveText(/Level: \d+/);
  // The build has a bow in each weapon set: the card says which one it was worked out with.
  await expect(card.locator('.sp-set')).toHaveText('Weapon set 1');
  await expect(card.locator('.sp-sockets .gem-icon')).toHaveCount(1);
  await expect(card.locator('.sp-sockets .gem-icon')).toHaveAttribute('title', 'Chain I');
  await expect(compare.locator('.skill-chip .gem-icon img').first()).toBeVisible();
  await expect.poll(() => card.locator('.sp-band .gem-icon.big img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(64);
  // One chip per skill: Lightning Arrow's parts are tabs in its card, the build's own part (Projectile) on show.
  await expect(chips.filter({ hasText: 'Lightning Arrow' })).toHaveCount(1);
  await expect(chips.filter({ hasText: 'Lightning Arrow' }).locator('small')).toHaveText('Projectile · Beam');
  const parts = card.locator('.part-tab');
  await expect(parts).toHaveText([/^Projectile/, /^Beam/]);
  await expect(card.locator('.part-tab.on')).toContainText('Projectile');
  await expect(card.locator('.part-tab .part-value').first()).toHaveText(/\d/);
  await shot(page, 'trade-market-pob-offence');
  const projectile = await card.locator('.skill-part').getAttribute('data-part');
  await parts.nth(1).click();
  await expect(parts.nth(1)).toHaveClass(/\bon\b/);
  await expect(card.locator('.skill-part')).not.toHaveAttribute('data-part', projectile ?? '');
  await shot(page, 'trade-market-pob-offence-part');

  // A second skill: its own card, and the pick is kept for the next compare.
  await chips.filter({ hasText: 'Bow Shot' }).click();
  await expect(card).toHaveCount(2, { timeout: 30_000 });
  await expect(card.nth(1).locator('.skill-name')).toContainText('Bow Shot');
  await expect(compare.locator('.skill-picker-count')).toHaveText('2 of 3 shown');
  await expect(card.nth(1).locator('.part-tab')).toHaveCount(0);
  // Lightning Arrow keeps the part picked.
  await expect(card.first().locator('.part-tab.on')).toContainText('Beam');
  await expect.poll(() => JSON.parse(readFileSync(join(userData, 'trade-market-build.json'), 'utf8')).picked).toEqual(['2:1', '3:1']);

  // Defensive: PoB's sheet, resistances against their cap (the ring swaps fire for lightning).
  await compare.locator('.cmp-tab', { hasText: 'Defensive' }).click();
  const fire = compare.locator('.sheet-row[data-stat="FireResist"]');
  await expect(fire.locator('.delta')).toHaveClass(/down/);
  await expect(compare.locator('.sheet-row[data-stat="LightningResist"] .delta')).toHaveClass(/up/);
  await expect(fire.locator('.res-bar')).toBeVisible();
  await expect(compare.locator('.every-line summary')).toContainText('Unchanged');
  await shot(page, 'trade-market-pob-defence');

  // Other: attributes from PoB, and the item's own lines.
  await compare.locator('.cmp-tab', { hasText: 'Other' }).click();
  await expect(compare.locator('.sheet-row[data-stat="Dex"]')).toBeVisible();
  await shot(page, 'trade-market-pob-other');

  // Ring 2 instead: the numbers are worked out again.
  await compare.locator('.cmp-tab', { hasText: 'Offensive' }).click();
  await compare.locator('.slot-chip[data-slot="Ring 2"]').click();
  await expect(compare.locator('.cmp-goes')).toHaveText('Goes in Ring 2');
  await expect(card).toHaveCount(2, { timeout: 30_000 });
});

test("the Path of Building page's gems: swap, add and set them, see what that does, take it back", async () => {
  test.skip(!pobEnv.POE2PC_POB_DIR || !pobEnv.POE2PC_POB_LUA, 'needs a Path of Building checkout and LuaJIT (POE2PC_POB_DIR, POE2PC_POB_LUA)');
  test.setTimeout(120_000);
  await launch(true);
  const page = await openPob('import');
  await page.locator('.local-build').click();
  await expect(page.locator('.side-name')).toHaveText('Deadeye');
  await page.locator('.pob-tab', { hasText: 'Skills' }).click();
  const main = page.locator('.gem-group.main');
  await expect(main.locator('.skill-name')).toHaveText('Lightning Arrow', { timeout: 40_000 });
  const supports = main.locator('.gem-support:not(.add) .gem-name');
  await expect(supports).toHaveText(['Chain I']);

  // A support clicked: what fits in its place, ranked by the DPS each gives, then swapped.
  await main.locator('.gem-support:not(.add)').click();
  const status = page.locator('.gem-status');
  await expect(status).toHaveText(/^\d+ supports fit$/, { timeout: 30_000 });
  await expect(page.locator('.gem-measure')).toContainText('Lightning Arrow');
  const shares = await page.locator('.gem-row:not(.noted) .gem-change b').allInnerTexts();
  const numbers = shares.map((t) => Number(t.replace('−', '-').replace(/[+%,]/g, '')));
  expect(numbers.length).toBeGreaterThan(20);
  expect(numbers[0]).toBeGreaterThan(0);
  await page.locator('.gem-find').fill('chain ii');
  const chain = page.locator('.gem-row[data-gem="Chain II"]');
  await expect(chain).toBeVisible();
  await chain.click();
  await expect(supports).toHaveText(['Chain II'], { timeout: 30_000 });
  await expect(page.locator('.gem-open h3')).toHaveText('Chain II');
  await expect(page.locator('.side-changed b')).toHaveText('1 gem change');

  // The free socket: one more support, the best one listed.
  await main.locator('.gem-support.add').click();
  await expect(status).toHaveText(/^\d+ supports fit$/, { timeout: 30_000 });
  const best = page.locator('.gem-row').first();
  const name = (await best.getAttribute('data-gem'))!;
  await best.click();
  await expect(supports).toHaveText(['Chain II', name], { timeout: 30_000 });

  // The skill's own level, and what all of it does against the build as imported.
  await main.locator('.gem-lead').click();
  await page.locator('.gem-slider input').first().fill('5');
  await expect(page.locator('.gem-slider b').first()).toHaveText(/^5/);
  await page.locator('[data-side="changes"]').click();
  const rows = page.locator('.change-row');
  await expect(rows).toHaveCount(3, { timeout: 30_000 });
  await expect(rows.first()).toContainText('level 20 → 5');
  await expect(rows.nth(1)).toContainText('in place of Chain I');
  const card = page.locator('.change-effect .skill-card:not(.ghost)');
  await expect(card.locator('.skill-dps-values .before')).toHaveText(/\d/, { timeout: 30_000 });
  await expect(page.locator('.change-effect .cmp-effect')).not.toHaveClass(/stale/);
  const kept = () => JSON.parse(readFileSync(join(userData, 'trade-market-build.json'), 'utf8')) as { xml: string; edits?: { gems?: { skills: string } } };
  await expect.poll(() => kept().edits?.gems?.skills ?? '').toContain('Chain II');
  // The build itself is kept as it was imported.
  expect(kept().xml).not.toContain('Chain II');

  // Ctrl+Z takes the last change back; then the build's own gems, all of them.
  await page.keyboard.press('Control+z');
  await expect(rows).toHaveCount(2, { timeout: 30_000 });
  await page.getByRole('button', { name: "Put my build's gems back" }).click();
  await expect(rows).toHaveCount(0, { timeout: 30_000 });
  await expect(supports).toHaveText(['Chain I']);
  await expect(page.locator('.side-changed')).toHaveCount(0);
  await expect.poll(() => kept().edits).toBeUndefined();

  // A new skill, and out again.
  await page.locator('.gem-new').click();
  await page.locator('.gem-find').fill('tornado shot');
  await page.locator('.gem-row[data-gem="Tornado Shot"]').click();
  const added = page.locator('.gem-group', { has: page.locator('.skill-name', { hasText: 'Tornado Shot' }) });
  await expect(added).toHaveClass(/\bon\b/, { timeout: 30_000 });
  await added.locator('.gem-tools .link', { hasText: 'Take out' }).click();
  await expect(added).toHaveCount(0, { timeout: 30_000 });
});

test('the item creator: make a ring, put it on, change a worn bow, keep an item and open a copied one', async () => {
  test.skip(!pobEnv.POE2PC_POB_DIR || !pobEnv.POE2PC_POB_LUA, 'needs a Path of Building checkout and LuaJIT (POE2PC_POB_DIR, POE2PC_POB_LUA)');
  test.setTimeout(120_000);
  await launch(true);
  const page = await openPob('import');
  await page.locator('.local-build').click();
  await expect(page.locator('.side-name')).toHaveText('Deadeye');
  await page.locator('.pob-tab', { hasText: 'Create item' }).click();
  await expect(page.locator('.im .slot[data-slot="Weapon 1"]')).toBeVisible({ timeout: 40_000 });
  const card = page.locator('.im-card .item-card');
  const wear = page.locator('.im-wear');
  const chip = (slot: string) => page.locator(`.im-slots [data-slot="${slot}"]`);
  const home = page.getByRole('button', { name: 'All items' });
  const kept = () => (JSON.parse(readFileSync(join(userData, 'trade-market-build.json'), 'utf8')) as { edits?: { items?: Record<string, string> } }).edits?.items ?? {};
  await pobShot(page, 'item-creator-start');

  // A new ring: a base, a stat from the list, its tier and its roll.
  await page.locator('.im-kind[data-kind="Ring"]').click();
  await page.locator('.im-tile', { hasText: 'Sapphire Ring' }).click();
  await expect(card).toContainText('Sapphire Ring', { timeout: 20_000 });
  await page.locator('[data-focus="mods"]').fill('maximum life');
  await page.locator('[data-family="# to maximum Life"]').first().click();
  await expect(card).toContainText(/\+\d+ to maximum Life/);
  const life = page.locator('.im-edit [data-mod]').first();
  await life.locator('.im-tier').last().click();
  await expect(life.locator('.im-tier').last()).toHaveClass(/\bon\b/);
  await life.locator('.jm-roll-num').fill('12');
  await life.locator('.jm-roll-num').press('Enter');
  await expect(card).toContainText('+12 to maximum Life');
  await page.keyboard.press('Control+z');
  await expect(card).not.toContainText('+12 to maximum Life');
  // Against the ring it takes the place of, in the slot picked.
  await expect(chip('Ring 1')).toHaveClass(/\bon\b/);
  await expect(page.locator('.im-effect .jm-sub').first()).toContainText('Gloom Loop');
  await expect(page.locator('.im-effect .cmp-tab[data-tab="defence"]')).toHaveText(/\d/, { timeout: 30_000 });

  // Put on: the build wears it on every tab, and it stays over a restart.
  const name = await page.locator('.im-name').inputValue();
  await wear.click();
  await expect(wear).toHaveText('On your character', { timeout: 30_000 });
  await expect(page.locator('.im-effect .change-row')).toContainText(name);
  await expect.poll(() => kept()['Ring 1'] ?? '').toContain(name);
  await page.locator('.pob-tab', { hasText: /^Items$/ }).click();
  await expect(page.locator('.side-changed b')).toHaveText('1 item changed');
  await expect(page.locator('.items-detail .change-row')).toContainText(name);
  await expect(page.locator('.items-detail .change-effect .cmp-tab[data-tab="defence"]')).toHaveText(/\d/, { timeout: 30_000 });
  await page.locator('.slot[data-slot="Ring 1"]').click();
  await expect(page.locator('.items-detail .item-card')).toContainText(name);
  await page.getByRole('button', { name: /build\u2019s own back/ }).click();
  await expect(page.locator('.items-detail .item-card')).toContainText('Gloom Loop', { timeout: 30_000 });
  await expect.poll(kept).toEqual({});

  // A worn bow opens with its stats; a rune in a socket shows on it, and My items keeps it.
  await page.locator('.slot[data-slot="Weapon 1"]').click();
  await page.getByRole('button', { name: 'Edit this item' }).click();
  await expect(page.locator('.im-name')).toHaveValue('Gale Song');
  await expect(card).toContainText('Damage per second');
  await page.locator('.im-tab[data-part="runes"]').click();
  await page.locator('.im-socket').first().click();
  await page.locator('[data-focus="runes"]').fill('iron rune');
  await page.locator('[data-rune="Iron Rune"]').click();
  await expect(page.locator('.im-socket.filled')).toHaveCount(1);
  await expect(card.locator('.mod-rune')).toContainText('increased Physical Damage');
  await expect(card.locator('.ic-rune')).toHaveText(['Iron Rune', 'empty socket']);
  await page.locator('[data-act="keep"]').click();
  await expect(page.locator('[data-act="keep"]')).toHaveText('Save changes');
  await home.click();
  await expect(page.locator('.im-mine-tile')).toContainText('Gale Song');

  // A two-hander leaves no room for the quiver, which comes off with it and goes back with it.
  await page.locator('.im-kind', { hasText: 'Quarterstaves' }).click();
  await page.locator('.im-tile').first().click();
  await expect(page.locator('.im-effect .jm-sub').first()).toContainText('comes off', { timeout: 20_000 });
  await expect(wear).toBeEnabled();
  await wear.click();
  await expect(wear).toHaveText('On your character', { timeout: 30_000 });
  await expect.poll(() => kept()['Weapon 2']).toBe('');
  await home.click();
  await page.locator('.im-kind', { hasText: 'Quivers' }).click();
  await page.locator('.im-tile').first().click();
  await chip('Weapon 2').click();
  await expect(page.locator('.im-hand-note')).toContainText('in your main hand');
  await expect(wear).toBeDisabled();
  await page.locator('.pob-tab', { hasText: /^Items$/ }).click();
  await page.keyboard.press('Control+z');
  await expect.poll(kept).toEqual({});

  // An item copied in game, pasted anywhere on the tab; then the one kept is deleted.
  await page.locator('.pob-tab', { hasText: 'Create item' }).click();
  await home.click();
  await page.locator('.im-paste textarea').fill(
    ['Item Class: Boots', 'Rarity: Rare', 'Storm Track', 'Velour Shoes', '--------', 'Item Level: 80', '--------', '30% increased Movement Speed', '+80 to maximum Life'].join('\n'),
  );
  await page.locator('.im-paste .btn').click();
  await expect(page.locator('.im-name')).toHaveValue('Storm Track');
  await expect(page.locator('.im-edit [data-mod]')).toHaveCount(2);
  await home.click();
  await page.locator('.im-mine-tile .jm-x').click();
  await expect(page.locator('.im-mine-tile')).toHaveCount(0);
});
