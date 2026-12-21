import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';

const root = join(__dirname, '..');
const item = (name: string) => readFileSync(join(root, 'test/fixtures/items', name), 'utf8');
/** Screenshots land in e2e/screenshots/ so you can eyeball the overlay. */
async function snapshot(page: Page, name: string): Promise<void> {
  // Let the compositor paint the transparent window before capturing.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', `${name}.png`) });
}

/** A tooltip line (each one a filter) by its text. */
const line = (page: Page, text: string | RegExp) => page.locator('.tt-line', { has: page.locator('.tt-text', { hasText: text }) });

let server: MockTradeServer;
let app: ElectronApplication;

/** Starts the app with a fresh user data folder (or `userData`), optionally seeded with a config. */
async function launch(config?: object, userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'))): Promise<void> {
  if (config) writeFileSync(join(userData, 'config.json'), JSON.stringify(config));
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_TRADE_BASE_URL: server.url,
      POE2PC_USER_DATA: userData,
    },
  });
  // Wait until the main process has wired everything up.
  await app.evaluate(async () => {
    for (let i = 0; i < 100 && !(globalThis as any).__poe2pc; i++) await new Promise((r) => setTimeout(r, 50));
  });
}

test.beforeEach(async () => {
  server = await startMockTradeServer();
  await launch();
});

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

/** Overlay window height, the screen work area, and how the page fits in it. */
async function fit(page: Page) {
  const win = await app.evaluate(({ BrowserWindow, screen }) => {
    const w = BrowserWindow.getAllWindows().find((b) => b.webContents.getURL().endsWith('/renderer/index.html'))!;
    const bounds = w.getBounds();
    return { height: bounds.height, workArea: screen.getDisplayMatching(bounds).workArea.height };
  });
  const dom = await page.evaluate(() => {
    const content = document.getElementById('content')!;
    const listings = document.querySelector<HTMLElement>('.listings-section .listings');
    return {
      viewport: window.innerHeight,
      panel: document.getElementById('panel')!.offsetHeight,
      scrolls: content.scrollHeight > content.clientHeight || (!!listings && listings.scrollHeight > listings.clientHeight),
    };
  });
  return { ...win, ...dom };
}

/** Triggers a price check as if the hotkey copied this item text. */
async function priceCheck(text: string): Promise<Page> {
  const windowPromise = app.waitForEvent('window');
  await app.evaluate((_electron, t) => {
    void (globalThis as any).__poe2pc.checkText(t);
  }, text);
  const page = await windowPromise;
  await page.waitForLoadState('domcontentloaded');
  return page;
}

test('prices a rare item with stat filters and re-searches after edits', async () => {
  const page = await priceCheck(item('rare-ring.txt'));

  await expect(page.locator('#item-name')).toHaveText('Gloom Loop');
  await expect(page.locator('#item-meta')).toContainText('Sapphire Ring');
  // The challenge league from the mock site, not Standard.
  await expect(page.locator('#league')).toHaveText('Mock League');
  // From the 5 listings (4, 5, 6, 7, 9 ex) of 42: the cheapest, and the
  // expected sale price, the middle of the 3 cheapest.
  await expect(page.locator('.est-fig.cheapest .price')).toHaveText('4 ex');
  await expect(page.locator('.est-fig.expected .price')).toHaveText('5 ex');
  await expect(page.locator('.est-sub')).toContainText('Range: 4–7 ex');
  // 42 listed, but the 5th cheapest asks 2.25× the cheapest.
  await expect(page.locator('.est-rel b')).toHaveText('Moderate');
  await expect(page.locator('.est-score')).toHaveText('65');
  await expect(page.locator('.listing')).toHaveCount(5);
  await expect(page.locator('.results-count')).toHaveText('5/42');
  // Each tooltip line is a filter: rarity, base type, item level, 6 mods, the
  // any-element damage group, 6 pseudo totals and "Not corrupted, mirrored or
  // sanctified". A rare's rarity starts off, its base on.
  await expect(page.locator('.tt-line.selectable')).toHaveCount(17);
  await expect(line(page, /^Item Rarity: Rare/)).toHaveAttribute('aria-checked', 'false');
  // Prefix and suffix tiers in the gutter, like the game's advanced tooltip.
  await expect(page.locator('.tt-gutter:not(:empty)')).toHaveText(['P3', 'P6', 'S3', 'S7']);
  // Totals that are off fold away; the two that are on stay in view.
  await expect(page.locator('.tt-more')).toHaveText('Show 5 more totals');
  await expect(page.locator('.tt-totals .tt-line:visible')).toHaveText([/Total Elemental Resistance: 67/, /Total maximum Life: 82/]);
  await expect(page.locator('.listing .presence.online')).toHaveCount(4);
  // Just the estimate's figures: no chart of the listings.
  await expect(page.locator('.estimate .spread')).toHaveCount(0);
  await snapshot(page, 'rare-ring');
  await page.locator('.tt-more').click();
  await expect(page.locator('.tt-totals .tt-line:visible')).toHaveCount(7);
  await page.locator('.tt-more').click();

  // Hovering a listing shows the item on sale, with the lines the search matched.
  await page.locator('.listing').first().hover();
  const card = page.locator('.item-card');
  await expect(card).toBeVisible();
  await expect(card.locator('.ic-name')).toHaveText('Mind Eye');
  // Total elemental resistance and total life are on: the implicit counts too.
  await expect(card.locator('.ic-mod.matched')).toHaveCount(3);
  await expect(card.locator('.ic-mod.matched')).toContainText(['+29% to Cold Resistance', '+38 to maximum Life', '+19% to Lightning Resistance']);
  await snapshot(page, 'listing-card');
  await page.mouse.move(2, 2);
  await expect(card).toHaveCount(0);

  // The window fits the content: no empty space below the panel and nothing
  // scrolled away, unless the screen is too short for it.
  await expect.poll(async () => {
    const f = await fit(page);
    // A pixel or two spare (see fitWindow, rounded at the overlay's zoom), never less than the panel.
    return f.height >= f.workArea ? f.height === f.workArea : !f.scrolls && f.viewport - f.panel >= 0 && f.viewport - f.panel <= 3;
  }).toBe(true);

  const first = server.searches[0] as any;
  expect(first.query.type).toBe('Sapphire Ring');
  expect(first.query.filters.type_filters.filters.rarity.option).toBe('nonunique');
  // Pseudo totals are preferred: total life replaces the life line.
  const filters = first.query.stats[0].filters;
  const ids = filters.map((f: any) => f.id);
  expect(filters.find((f: any) => f.id === 'pseudo.pseudo_total_life').value).toEqual({ min: 78 });
  expect(filters.find((f: any) => f.id === 'pseudo.pseudo_total_elemental_resistance').value).toEqual({ min: 64 });
  expect(ids).not.toContain('explicit.stat_3299347043');
  // Only valuable mods start on: the tier 6 physical damage roll is left out.
  expect(ids).not.toContain('explicit.stat_3032590688');
  await expect(line(page, 'Adds 4 to 9 Physical Damage').locator('.tt-gutter')).toHaveText('P6');
  await expect(line(page, 'Adds 4 to 9 Physical Damage')).toHaveAttribute('aria-checked', 'false');
  // 3 filters on, so all of them must match.
  expect(first.query.stats[0]).toMatchObject({ type: 'and' });

  // Turn total life off and search again with the Enter shortcut.
  await line(page, 'Total maximum Life').locator('.tt-text').click();
  await expect(line(page, 'Total maximum Life')).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Enter');
  await expect.poll(() => server.searches.length).toBe(2);
  const second = server.searches[1] as any;
  expect(second.query.stats[0].filters.map((f: any) => f.id)).not.toContain('pseudo.pseudo_total_life');
  await expect(page.locator('.listing')).toHaveCount(5);

  // Switching the rarity line on searches rares only.
  await line(page, /^Item Rarity/).locator('.tt-text').click();
  await page.keyboard.press('Enter');
  await expect.poll(() => server.searches.length).toBe(3);
  const third = server.searches[2] as any;
  expect(third.query.filters.type_filters.filters.rarity.option).toBe('rare');
  await expect(line(page, /^Item Rarity/)).toHaveAttribute('aria-checked', 'true');
});

test('unused pseudo totals start folded and fainter on each new item', async () => {
  const page = await priceCheck(item('rare-ring.txt'));
  const more = page.locator('.tt-more');
  const opacity = (row: ReturnType<typeof line>) => row.locator('.tt-text').evaluate((t) => Number(getComputedStyle(t).opacity));
  /** Marks the tooltip, so the next step waits for the new result's. */
  const markOld = () => page.locator('.tooltip').evaluate((t) => t.setAttribute('data-old', ''));
  await expect(more).toHaveText('Show 5 more totals');
  await more.click();
  await expect(more).toHaveText('Hide unused totals');
  await expect(page.locator('.tt-totals .tt-line:visible')).toHaveCount(7);
  // The totals being searched read at full strength, the rest fainter.
  await page.mouse.move(2, 2);
  await expect.poll(() => opacity(line(page, 'Total Elemental Resistance'))).toBe(1);
  await expect.poll(() => opacity(line(page, 'Total Cold Resistance'))).toBeLessThan(1);
  await snapshot(page, 'totals-open');

  // A search from the overlay keeps them open.
  await markOld();
  await page.keyboard.press('Enter');
  await expect.poll(() => server.searches.length).toBe(2);
  await expect(page.locator('.tooltip:not([data-old])')).toBeVisible();
  await expect(more).toHaveText('Hide unused totals');

  // The next item checked starts with them folded again.
  await markOld();
  await app.evaluate((_electron, t) => {
    void (globalThis as any).__poe2pc.checkText(t);
  }, item('rare-ring.txt'));
  await expect(page.locator('.tooltip:not([data-old])')).toBeVisible();
  await expect(more).toHaveText('Show 5 more totals');
  await expect(page.locator('.tt-totals .tt-line:visible')).toHaveCount(2);

  // Switching off a total while they're folded leaves it in view, fainter, to switch back on.
  const life = line(page, 'Total maximum Life');
  await life.locator('.tt-text').click();
  await expect(life).toHaveAttribute('aria-checked', 'false');
  await expect(life).toBeVisible();
  // (Hovered, it brightens: move away first.)
  await page.mouse.move(2, 2);
  await expect.poll(() => opacity(life)).toBeLessThan(1);
  await expect(more).toHaveText('Show 5 more totals');
  // Folding them again (open, then hide) puts it away with the others.
  await more.click();
  await more.click();
  await expect(life).toBeHidden();
  await expect(more).toHaveText('Show 6 more totals');
});

test('searches on defences at 20% quality', async () => {
  const page = await priceCheck(item('rare-body-quality.txt'));

  // Gear quality is shown, not searched: the defences are already compared at max quality.
  await expect(line(page, /^Quality/)).toContainText('+8%');
  await expect(line(page, /^Quality/)).not.toHaveClass(/selectable/);
  const armour = line(page, /^Armour/);
  await expect(armour.locator('.tt-value')).toHaveText('1103');
  await expect(armour.locator('.tt-tag')).toHaveText('q20');
  await expect(armour).toHaveAttribute('aria-checked', 'true');
  // The local armour lines are already in the total, so they start off.
  await expect(line(page, '86% increased Armour')).toHaveAttribute('aria-checked', 'false');
  // The mock stat list (pre-1.0) lacks two of its lines, which show struck through.
  await expect(page.locator('.tt-line.tone-unsearchable')).toHaveCount(2);
  await snapshot(page, 'rare-body-defences');

  const first = server.searches[0] as any;
  expect(first.query.filters.equipment_filters.filters).toEqual({ ar: { min: 1047 } });
  expect(first.query.filters.type_filters.filters.quality).toBeUndefined();

  // Mins start 5% under the item's values (Broad); Quick Price makes them exact.
  await expect(page.locator('.profile', { hasText: 'Broad (−5%)' }).locator('input')).toBeChecked();
  await page.locator('.profile', { hasText: 'Quick Price' }).click();
  await expect(page.locator('.profile', { hasText: 'Quick Price' }).locator('input')).toBeChecked();
  await expect(armour.locator('input[type=number]').first()).toHaveValue('1103');
  // Mark this tooltip, so the next steps wait for the new result's.
  await page.locator('.tooltip').evaluate((t) => t.setAttribute('data-old', ''));
  await page.keyboard.press('Enter');
  await expect.poll(() => server.searches.length).toBe(2);
  await expect(page.locator('.tooltip:not([data-old])')).toBeVisible();
  expect((server.searches[1] as any).query.filters.equipment_filters.filters).toEqual({ ar: { min: 1103 } });

  await armour.locator('.tt-text').click();
  await page.keyboard.press('Enter');
  await expect.poll(() => server.searches.length).toBe(3);
  expect((server.searches[2] as any).query.filters.equipment_filters).toBeUndefined();
});

test('searches weapons on DPS', async () => {
  const page = await priceCheck(item('rare-bow-elemental.txt'));

  const dps = line(page, /^Total DPS/);
  await expect(dps.locator('.tt-value')).toHaveText('188');
  await expect(dps).toHaveAttribute('aria-checked', 'true');
  await expect(line(page, /^Elemental DPS/).locator('.tt-value')).toHaveText('71.3');
  // Damage comes before the mod lines.
  const order = await page.locator('.tt-line .tt-text').allTextContents();
  expect(order.findIndex((t) => t.startsWith('Total DPS'))).toBeLessThan(order.findIndex((t) => /Damage to Attacks|increased/.test(t)));
  // (Which damage mods start off is covered by test/weapons.test.ts; the mock stat list lacks them.)
  await snapshot(page, 'rare-bow-dps');

  const first = server.searches[0] as any;
  expect(first.query.filters.equipment_filters.filters).toEqual({ dps: { min: 178 } });
});

test('prices currency off the Currency Exchange from player listings', async () => {
  const page = await priceCheck(
    'Item Class: Stackable Currency\nRarity: Currency\nOrb of Annulment\n--------\nStack Size: 2/20\n--------\nRemoves a random modifier\n',
  );
  await expect(page.locator('#item-name')).toHaveText('Orb of Annulment');
  await expect(page.locator('#league')).toHaveText('Mock League');
  await expect(line(page, 'Stack Size')).toContainText('2');
  // poe.ninja has no price for it, so the trade site is searched.
  await expect(page.locator('.market.empty')).toContainText('No trades for this yet this league.');
  await expect(page.locator('.hero-price')).toHaveText('4 ex');
  await expect(page.locator('.hero .hero-alt').first()).toHaveText('≈ 0.0571 div');
  await expect(page.locator('.notice')).toContainText('1 div ≈ 70 ex');
  await expect(page.locator('.warning')).toHaveText('Left out 1 offer priced far from the rest, like 1:1 placeholders.');
  await expect(page.locator('.listing')).toHaveCount(4);
  // The divine offer (1 div for 10) is shown in exalted, with what the seller asks.
  await expect(page.locator('.listing').last()).toContainText('7 ex');
  await expect(page.locator('.listing').last()).toContainText('asks 0.1 div');
  await snapshot(page, 'currency');

  // The divine rate comes from the Currency Exchange, so the trade site is asked once.
  const queries = server.exchanges.map((q: any) => q.query);
  expect(queries).toHaveLength(1);
  expect(queries[0]).toMatchObject({ want: ['annul'], have: ['exalted', 'divine'] });

  // Four listings and no filters: a short window, not a full-height one.
  await expect.poll(async () => {
    const f = await fit(page);
    // The window keeps a pixel or two spare (see fitWindow), never less than the panel.
    return !f.scrolls && f.viewport - f.panel >= 0 && f.viewport - f.panel <= 3 && f.height < f.workArea;
  }).toBe(true);
});

test('shows the Currency Exchange price and its history instead of player listings', async () => {
  const page = await priceCheck(
    'Item Class: Stackable Currency\nRarity: Currency\nChaos Orb\n--------\nStack Size: 3/20\n--------\nRemoves a random modifier\n',
  );
  await expect(page.locator('#item-name')).toHaveText('Chaos Orb');
  await expect(page.locator('.market-price')).toHaveText('6 ex');
  await expect(page.locator('.market .hero-alt')).toHaveText('≈ 0.0857 div');
  await expect(page.locator('.market .for-one')).toHaveText('12 for 1 div');
  await expect(page.locator('.market-meta')).toContainText('▲ 12% 7d');
  await expect(page.locator('.market-meta')).toContainText('1235 div traded');
  await expect(page.locator('.market-meta')).toContainText('1 div = 70 ex');

  // 7 days by default: poe.ninja's daily points, latest first in the readout.
  await expect(page.locator('.range.active')).toHaveText('7 days');
  await expect(page.locator('.history-chart .price-line')).toHaveCount(1);
  await expect(page.locator('.history-readout')).toContainText('6 ex · 1200 div traded');
  await expect(page.locator('.history-foot')).toContainText('Only 3 days of trading so far this league.');
  // No player listings, and the trade site is never asked.
  await expect(page.locator('.listing')).toHaveCount(0);
  await expect(page.locator('.hero')).toHaveCount(0);
  await expect(page.locator('.results-source')).toHaveCount(0);
  expect(server.exchanges).toHaveLength(0);
  await snapshot(page, 'currency-chaos');

  // 24 hours: GGG's hourly history, one request per hour.
  await page.locator('.range', { hasText: '24 hours' }).click();
  await expect(page.locator('.range.active')).toHaveText('24 hours');
  await expect(page.locator('.history-foot')).toContainText('via pathofexile.com');
  await expect(page.locator('.history-readout')).toContainText(/[56](\.5)? ex · \d/);
  expect(server.history).toHaveLength(24);
  await snapshot(page, 'currency-chaos-24h');

  // Back to 7 days without asking again.
  await page.locator('.range', { hasText: '7 days' }).click();
  await expect(page.locator('.history-readout')).toContainText('6 ex');
  expect(server.history).toHaveLength(24);
});

test('the close button hides the overlay', async () => {
  const page = await priceCheck(item('unique-body.txt'));
  await expect(page.locator('#item-name')).toHaveText('Bristleboar');
  await page.locator('#close').click();
  await expect
    .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isVisible())))
    .toBe(false);
});

test('caps the window at the screen and scrolls the listings when the content is too tall', async () => {
  // At 2x zoom the rare ring's filters and listings can't fit on any normal screen.
  await app.close();
  await launch({ overlay: { scale: 2 } });
  const page = await priceCheck(item('rare-ring.txt'));
  await expect(page.locator('.listing')).toHaveCount(5);

  await expect.poll(async () => (await fit(page)).height === (await fit(page)).workArea).toBe(true);
  // The header and filters stay put; the listings box scrolls and keeps a few rows visible.
  const listings = await page.evaluate(() => {
    const l = document.querySelector<HTMLElement>('.listings-section .listings')!;
    const panel = document.getElementById('panel')!.getBoundingClientRect();
    return { scrolls: l.scrollHeight > l.clientHeight, visible: l.clientHeight, panelBottom: panel.bottom, viewport: innerHeight };
  });
  expect(listings.scrolls).toBe(true);
  expect(listings.visible).toBeGreaterThan(60);
  expect(listings.panelBottom).toBeLessThanOrEqual(listings.viewport + 1);
});

test('prices an Exceptional base by its plain base and extra socket', async () => {
  // 2026-12-17: the trade site answered "Unknown item base type" for
  // "Exceptional Spiny Talisman"; it only knows "Spiny Talisman".
  const page = await priceCheck(item('normal-talisman-exceptional.txt'));
  await expect(page.locator('#item-name')).toHaveText('Exceptional Spiny Talisman');
  await expect(page.locator('.listing')).toHaveCount(5);
  await expect(line(page, /^Sockets/)).toContainText('3');
  await expect(line(page, /^Sockets/)).toHaveAttribute('aria-checked', 'true');
  // A plain base is compared with plain bases, not cheap magic or rare copies.
  await expect(line(page, /^Item Rarity: Normal/)).toHaveAttribute('aria-checked', 'true');
  await snapshot(page, 'exceptional-base');

  const first = server.searches[0] as any;
  expect(first.query.type).toBe('Spiny Talisman');
  expect(first.query.filters.type_filters.filters.rarity.option).toBe('normal');
  expect(first.query.filters.equipment_filters.filters.total_augment_sockets).toEqual({ min: 3 });
});

test("offers gear's rune sockets as a line to switch on", async () => {
  // 2026-12-20: gear with sockets had no Sockets line to search on.
  const page = await priceCheck(item('rare-helmet-es.txt'));
  await expect(page.locator('.listing')).toHaveCount(5);
  const sockets = line(page, /^Sockets/);
  await expect(sockets).toContainText('1');
  await expect(sockets).toHaveAttribute('aria-checked', 'false');
  expect((server.searches[0] as any).query.filters.equipment_filters?.filters?.total_augment_sockets).toBeUndefined();

  await sockets.locator('.tt-text').click();
  await expect(sockets).toHaveAttribute('aria-checked', 'true');
  await snapshot(page, 'sockets-line');
  await page.keyboard.press('Enter');
  await expect.poll(() => server.searches.length).toBe(2);
  expect((server.searches[1] as any).query.filters.equipment_filters.filters.total_augment_sockets).toEqual({ min: 1 });
});

test('switches the base type off to search every base of the kind', async () => {
  // 2026-12-20: a rare Wyrmscale Coat was only compared with Wyrmscale Coats;
  // the player asked to choose whether the base counts.
  const page = await priceCheck(item('rare-body-quality.txt'));
  await expect(page.locator('.listing')).toHaveCount(5);
  const base = line(page, /^Base Type/);
  await expect(base).toContainText('Elegant Plate');
  await expect(base).toHaveAttribute('aria-checked', 'true');
  expect((server.searches[0] as any).query.type).toBe('Elegant Plate');
  expect((server.searches[0] as any).query.filters.type_filters.filters.category).toBeUndefined();

  await base.locator('.tt-text').click();
  await expect(base).toHaveAttribute('aria-checked', 'false');
  await expect(base).toContainText('Any Body Armour');
  await snapshot(page, 'base-type-off');
  await page.keyboard.press('Enter');
  await expect.poll(() => server.searches.length).toBe(2);
  const second = server.searches[1] as any;
  expect(second.query.type).toBeUndefined();
  expect(second.query.filters.type_filters.filters.category).toEqual({ option: 'armour.chest' });
  // Searching again keeps the choice.
  await expect(base).toHaveAttribute('aria-checked', 'false');
  await expect(base).toContainText('Any Body Armour');
});

test('says the trade site is having trouble and tries again', async () => {
  // The listings fetch answers 502 once, as it did for the player on 2026-12-18.
  server.failures.push({ path: '/api/trade2/fetch/', status: 502, body: '<html>502 Bad Gateway</html>' });
  const page = await priceCheck(item('rare-ring.txt'));
  const card = page.locator('.check-error');
  await expect(card).toHaveClass(/side-site/);
  await expect(card.locator('.check-error-title')).toHaveText('The trade site is having trouble');
  await expect(card.locator('.check-error-text')).toContainText('502 Bad Gateway) while loading the listings');
  await expect(card.locator('.check-error-text')).toContainText('GGG’s side');
  await expect(card.locator('.check-error-detail')).toHaveText('Trade site listings fetch · HTTP 502');
  // No raw request path, and no Min and Max column beside an error.
  await expect(card).not.toContainText('/api/trade2');
  await expect(page.locator('#panel')).not.toHaveClass(/with-side/);
  await snapshot(page, 'error-site');

  // Enter is Try again; the second fetch works.
  await page.keyboard.press('Enter');
  await expect(page.locator('.listing')).toHaveCount(5);
  await expect(page.locator('.check-error')).toHaveCount(0);
});

test('counts down when the trade site says to wait', async () => {
  server.failures.push({ path: '/api/trade2/search/', status: 429, headers: { 'Retry-After': '2' } });
  const page = await priceCheck(item('rare-ring.txt'));
  const card = page.locator('.check-error');
  await expect(card).toHaveClass(/side-busy/);
  await expect(card.locator('.check-error-title')).toHaveText('Too many searches for now');
  const retry = card.locator('.retry');
  await expect(retry).toBeDisabled();
  await expect(retry).toContainText(/Try again in [12]s/);
  await expect(card.locator('.check-error-text')).toContainText('asked to wait 2s');
  await expect.poll(async () => { const f = await fit(page); return f.viewport >= f.panel; }).toBe(true);
  await snapshot(page, 'error-busy');
  await expect(retry).toBeEnabled({ timeout: 5000 });
  await expect(retry).toHaveText(/^Try again/);
  await retry.click();
  await expect(page.locator('.listing')).toHaveCount(5);
});

test('says when the price checker built a search the trade site rejects, and goes back to the filters', async () => {
  const page = await priceCheck(item('rare-ring.txt'));
  await expect(page.locator('.listing')).toHaveCount(5);
  // Turn a filter off, then the search from the overlay is rejected.
  await line(page, /Total maximum Life/).click();
  const rejected = JSON.stringify({ error: { code: 2, message: 'Unknown stat provided: pseudo.pseudo_total_life' } });
  server.failures.push({ path: '/api/trade2/search/', status: 400, body: rejected });
  await page.locator('.button.search').click();

  const card = page.locator('.check-error');
  await expect(card).toHaveClass(/side-app/);
  await expect(card.locator('.check-error-title')).toHaveText('The trade site rejected the search');
  await expect(card.locator('.check-error-text')).toContainText('It said: “Unknown stat provided: pseudo.pseudo_total_life”');
  await expect(card.locator('.check-error-text')).toContainText('on our side, not GGG’s');
  // Trying the same again won't help: no Try again, but Back to the edited filters.
  await expect(card.locator('.retry')).toHaveCount(0);
  await snapshot(page, 'error-app');
  await card.locator('.back').click();
  await expect(page.locator('.check-error')).toHaveCount(0);
  await expect(line(page, /Total maximum Life/)).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#league')).toHaveText('Mock League');
});

test('shows the last check of a unique greyed out while the trade site answers, and under the error when it fails', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'poe2pc-e2e-'));
  const restart = async () => {
    await app.close();
    await launch(undefined, userData);
  };
  await restart();
  const first = await priceCheck(item('unique-body.txt'));
  await expect(first.locator('.listing')).toHaveCount(5);
  // Nothing to show the first time.
  await expect(first.locator('.stale, .stale-note')).toHaveCount(0);
  await expect.poll(() => existsSync(join(userData, 'last-prices.json'))).toBe(true);

  // The next run, with a slow trade site: the last check shows meanwhile, greyed out and dead to the mouse.
  await restart();
  server.delays.push({ path: '/api/trade2/fetch/', ms: 2500 });
  const page = await priceCheck(item('unique-body.txt'));
  const note = page.locator('.stale-note');
  await expect(note).toHaveText(/Checking prices\.\.\.\s*Last check · just now/);
  await expect(page.locator('.tooltip.stale')).toHaveCount(1);
  await expect(page.locator('.stale .listing')).toHaveCount(5);
  expect(await page.locator('.tooltip.stale').evaluate((e) => (e as HTMLElement).inert)).toBe(true);
  expect(await page.locator('.estimate.stale').evaluate((e) => Number(getComputedStyle(e).opacity))).toBeLessThan(1);
  await expect(page.locator('#item-name')).toHaveText('Bristleboar');
  await snapshot(page, 'unique-last-check');
  // Then the new result takes its place.
  await expect(page.locator('.stale, .stale-note')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('.listing')).toHaveCount(5);
  await expect(page.locator('.tooltip')).toHaveCount(1);

  // Another copy, and the trade site fails: the error card, then the last check under it.
  await restart();
  server.failures.push({ path: '/api/trade2/fetch/', status: 502, body: '<html>502 Bad Gateway</html>' });
  const other = await priceCheck(item('unique-body.txt').replace('+30 to maximum Life', '+40 to maximum Life'));
  await expect(other.locator('.check-error')).toBeVisible();
  await expect(other.locator('.stale-note')).toHaveText('Last check (another copy) · just now');
  await expect(other.locator('.tooltip.stale')).toHaveCount(1);
  await snapshot(other, 'unique-last-check-error');
  // Enter is still Try again, not the greyed-out search.
  await other.keyboard.press('Enter');
  await expect(other.locator('.check-error')).toHaveCount(0);
  await expect(other.locator('.stale')).toHaveCount(0);
  await expect(other.locator('.listing')).toHaveCount(5);
});
