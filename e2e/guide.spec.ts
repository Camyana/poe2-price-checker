import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(__dirname, '..');
const prefix = '2026/12/09 20:12:33 123456 cff945b9 [INFO Client 4242]';

let app: ElectronApplication;
let logPath: string;

/** Writes lines to the fake Client.txt the way the game does. */
function gameLog(...lines: string[]): void {
  appendFileSync(logPath, lines.map((l) => `${prefix} ${l}\r\n`).join(''));
}

test.beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'poe2pc-guide-'));
  logPath = join(dir, 'Client.txt');
  // History from before the app started: it should pick up where you are.
  writeFileSync(
    logPath,
    [
      `${prefix} [SCENE] Set Source [The Riverbank]`,
      `${prefix} [SCENE] Set Source [Clearfell Encampment]`,
      `${prefix} : Cam (Mercenary) is now level 3`,
    ].join('\r\n') + '\r\n',
  );
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: {
      ...process.env,
      POE2PC_E2E: '1',
      POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')),
      POE2PC_CLIENT_LOG: logPath,
    },
  });
});

test.afterEach(async () => {
  await app?.close();
});

async function guidePage(): Promise<Page> {
  const find = () => app.windows().find((w) => w.url().includes('/guide/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  const page = find()!;
  await page.waitForLoadState('domcontentloaded');
  return page;
}

async function snapshot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(root, 'e2e/screenshots', `${name}.png`) });
}

test('follows zone changes from Client.txt and steps by hand', async () => {
  const page = await guidePage();

  // Caught up from the log history.
  await expect(page.locator('#zone')).toHaveText('Clearfell Encampment');
  await expect(page.locator('#act')).toContainText('Act 1');
  await expect(page.locator('#act-icon')).toHaveText('I');
  await expect(page.locator('.level')).toContainText('you 3');

  gameLog('Generating level 2 area "G1_2" with seed 99', '[SCENE] Set Source [Clearfell]');
  await expect(page.locator('#zone')).toHaveText('Clearfell');
  await expect(page.locator('.level')).toContainText('area 2');
  await expect(page.locator('.reward')).toHaveText(['\u2605 +10% Cold Resistance (Beira)']);
  await expect(page.locator('#upcoming .next-zone').first()).toHaveText('The Grelwood');
  // Side content sits in its own section, not in the objectives.
  await expect(page.locator('#optional .side-zone')).toHaveText(['Mud Burrow']);
  await expect(page.locator('#optional-list li').first()).toContainText('Abandoned Stash');
  await snapshot(page, 'guide');

  // Resting the mouse on an objective for a second opens its detail; leaving closes it.
  const beira = page.locator('#objectives .has-info', { hasText: 'Beira' });
  await beira.hover();
  await page.waitForTimeout(300);
  await expect(beira.locator('.info')).toBeHidden();
  await expect(beira.locator('.info')).toBeVisible({ timeout: 3000 });
  await expect(beira.locator('.info')).toContainText('frost shards');
  await snapshot(page, 'guide-hover');
  await page.locator('#zone').hover();
  await expect(beira.locator('.info')).toBeHidden();

  // Going back to town mid-act keeps your place and says where you are.
  gameLog('[SCENE] Set Source [Clearfell Encampment]');
  await expect(page.locator('#where')).toHaveText('You are in Clearfell Encampment');
  await expect(page.locator('#zone')).toHaveText('Clearfell');

  // Skipping ahead in game moves the guide ahead.
  gameLog(': You have entered The Grelwood.');
  await expect(page.locator('#zone')).toHaveText('The Grelwood');
  await expect(page.locator('#where')).toBeHidden();

  // Manual steps (the hotkeys call the same code).
  await app.evaluate(() => (globalThis as any).__poe2pc.guide.step(1));
  await expect(page.locator('#zone')).toHaveText('The Red Vale');
  await app.evaluate(() => (globalThis as any).__poe2pc.guide.step(-1));
  await expect(page.locator('#zone')).toHaveText('The Grelwood');

  // A level 13 Ogham Village pulls the guide back from later content.
  gameLog('Generating level 52 area "G4_8b" with seed 1', '[SCENE] Set Source [Arastas]');
  await expect(page.locator('#zone')).toHaveText('Arastas');
  gameLog('Generating level 13 area "G1_13_2" with seed 1', '[SCENE] Set Source [Ogham Village]');
  await expect(page.locator('#zone')).toHaveText('Ogham Village');
  await app.evaluate(() => {
    const g = (globalThis as any).__poe2pc.guide;
    g.resetProgress();
  });
  gameLog('[SCENE] Set Source [The Grelwood]');
  await expect(page.locator('#zone')).toHaveText('The Grelwood');

  // Click-through by default; the corner button unlocks it.
  await expect(page.locator('#lock')).toBeHidden();
  await page.locator('#move').click();
  await expect(page.locator('#lock')).toBeVisible();
  await page.locator('#next').click();
  await expect(page.locator('#zone')).toHaveText('The Red Vale');
  await snapshot(page, 'guide-unlocked');
  await page.locator('#lock').click();
  await expect(page.locator('#lock')).toBeHidden();
});

test('shows itself only in zones the guide covers', async () => {
  const page = await guidePage();
  const visible = () => app.evaluate(() => (globalThis as any).__poe2pc.guide.visible as boolean);
  const toggle = () => app.evaluate(() => (globalThis as any).__poe2pc.guide.toggle());

  // Clearfell Encampment (from the log history) is a town the guide lists.
  await expect.poll(visible).toBe(true);

  // Hideouts, endgame maps and towns the guide never visits hide it.
  gameLog('Generating level 65 area "HideoutFelled" with seed 1', '[SCENE] Set Source [Felled Hideout]');
  await expect.poll(visible).toBe(false);
  gameLog('Generating level 70 area "MapSavannah" with seed 1', '[SCENE] Set Source [Savannah]');
  await expect.poll(visible).toBe(false);
  gameLog('Generating level 65 area "Ziggurat Refuge" with seed 1', '[SCENE] Set Source [Ziggurat Refuge]');
  await expect.poll(visible).toBe(false);

  // A campaign zone brings it back, and the route still followed you.
  gameLog('Generating level 2 area "G1_2" with seed 99', '[SCENE] Set Source [Clearfell]');
  await expect.poll(visible).toBe(true);
  await expect(page.locator('#zone')).toHaveText('Clearfell');

  // The hotkey shows it outside the campaign until the next zone change...
  gameLog('[SCENE] Set Source [Felled Hideout]');
  await expect.poll(visible).toBe(false);
  await toggle();
  await expect.poll(visible).toBe(true);
  gameLog('[SCENE] Set Source [Savannah]');
  await expect.poll(visible).toBe(false);
  // ...and closing that look keeps it on for the next campaign zone.
  await toggle();
  await toggle();
  await expect.poll(visible).toBe(false);
  gameLog('[SCENE] Set Source [Mud Burrow]');
  await expect.poll(visible).toBe(true);

  // Hiding it in a campaign zone switches it off until you show it again.
  await toggle();
  await expect.poll(visible).toBe(false);
  gameLog('[SCENE] Set Source [The Grelwood]');
  await page.waitForTimeout(500);
  expect(await visible()).toBe(false);
  await toggle();
  await expect.poll(visible).toBe(true);
});
