import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(__dirname, '..');
const item = (name: string) => readFileSync(join(root, 'test/fixtures/items', name), 'utf8');

let app: ElectronApplication;

test.beforeEach(async () => {
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')),
    },
  });
});

test.afterEach(async () => {
  await app?.close();
});

/** Runs the tier check on item text (what the hotkey does after Ctrl+Alt+C). */
async function checkTiers(text: string): Promise<Page> {
  // The test hooks appear once startup finishes (after the Client.txt lookup).
  await expect
    .poll(() => app.evaluate(() => !!(globalThis as { __poe2pc?: { checkTiers?: unknown } }).__poe2pc?.checkTiers), { timeout: 15_000 })
    .toBe(true);
  await app.evaluate(async (_electron, t) => {
    const hooks = (globalThis as unknown as { __poe2pc: { checkTiers(text: string): Promise<void> } }).__poe2pc;
    await hooks.checkTiers(t);
  }, text);
  const find = () => app.windows().find((w) => w.url().includes('/tiers/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  const page = find()!;
  await page.waitForLoadState('domcontentloaded');
  return page;
}

async function snapshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', `${name}.png`) });
}

test('shows tiers, rolls and the abyss lord mod of an advanced-copied amulet', async () => {
  const page = await checkTiers(item('abyss-amulet-advanced.txt'));
  await expect(page.locator('#item-name')).toHaveText('Doom Clasp');
  await expect(page.locator('#item-meta')).toContainText('Item level 82');

  const mods = page.locator('.mod');
  await expect(mods).toHaveCount(4);
  await expect(mods.nth(0).locator('.tier-badge')).toHaveText('T4/9');
  await expect(mods.nth(0).locator('.affix')).toHaveText('Robust');
  await expect(mods.nth(0).locator('.roll-text')).toContainText('86%');
  await expect(mods.nth(0)).toContainText('Item level 82 can roll up to T1');
  await expect(mods.nth(3).locator('.pill.lord-amanamu')).toHaveText('Amanamu');
  await expect(mods.nth(3)).toHaveClass(/is-desecrated/);

  // The abyss card is folded until asked for.
  await expect(page.locator('.abyss .slots')).toBeHidden();
  await page.locator('.abyss-head').click();
  await expect(page.locator('.abyss .slots')).toBeVisible();
  await expect(page.locator('.abyss')).toContainText('Collarbone');
  await expect(page.locator('.abyss')).toContainText('Already desecrated');

  // The tier ladder opens under the row and marks the current tier.
  await mods.nth(0).locator('.ladder-toggle').click();
  await expect(mods.nth(0).locator('.ladder li')).toHaveCount(9);
  await expect(mods.nth(0).locator('.ladder li.current')).toContainText('T4');
  await snapshot(page, 'tiers-amulet');

  const state = await app.evaluate(() => (globalThis as unknown as { __poe2pc: { tierState(): unknown } }).__poe2pc.tierState());
  expect(state).toMatchObject({ status: 'result', report: { advanced: true, baseKnown: true } });
});

test('lists what desecration can add to a plain-copied rare ring', async () => {
  const page = await checkTiers(item('rare-ring.txt'));
  await expect(page.locator('#item-tags')).toHaveText('Plain copy');
  await expect(page.locator('.tier-warning')).toContainText('Ctrl+Alt+C');
  await expect(page.locator('.abyss')).toContainText('Can desecrate');
  await expect(page.locator('.abyss')).toContainText('Gnawed bones only work up to item level 64');

  await page.locator('.abyss-head').click();
  await page.locator('.lords-toggle').click();
  await expect(page.locator('.lord-group')).toHaveCount(3);
  await snapshot(page, 'tiers-ring');
});
