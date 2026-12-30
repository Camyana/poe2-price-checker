import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BOARD_PNG, built, covered, dealt, HAND_PNG, MEDALLIONS, readPng, REWARDS_PNG, writePng } from '../test/temple-shot';
import { startMockTradeServer, type MockTradeServer } from './mock-trade-server';

const root = join(__dirname, '..');
let server: MockTradeServer;
let app: ElectronApplication;

/** A real Temple Console without cards, and with five of them and four medallions (test/temple-shot.ts). */
const TEMPLE = readFileSync(BOARD_PNG).toString('base64');
const HAND = readFileSync(HAND_PNG).toString('base64');
/** A dot in place of the rooms' icons, which come from poe2db's CDN. */
const ART = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="59" height="59"><circle cx="29" cy="29" r="22" fill="#c9a660"/></svg>');

type Hooks = {
  templeShot(png: string): Promise<boolean>;
  templeState(): { board: ({ id: string } | null)[]; hand: { cards: unknown[]; rewards: unknown[] }; medallions: unknown[] } | null;
  templeScreen(png: string): void;
  screenCheck(lines: Record<string, unknown[]>): Promise<string[]>;
};
const hook = <T>(run: (hooks: Hooks, arg: string) => T, arg = ''): Promise<Awaited<T>> =>
  app.evaluate((_e, [body, a]) => (new Function('hooks', 'arg', `return (${body})(hooks, arg)`) as (h: unknown, a: unknown) => T)((globalThis as { __poe2pc?: unknown }).__poe2pc, a), [run.toString(), arg] as const) as Promise<Awaited<T>>;

test.beforeEach(async () => {
  server = await startMockTradeServer();
  app = await electron.launch({
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env: { ...process.env, POE2PC_E2E: '1', POE2PC_TRADE_BASE_URL: server.url, POE2PC_USER_DATA: mkdtempSync(join(tmpdir(), 'poe2pc-e2e-')) },
  });
  await app.context().route('https://cdn.poe2db.tw/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: ART }));
  await expect
    .poll(() => app.evaluate(() => !!(globalThis as { __poe2pc?: { templeShot?: unknown } }).__poe2pc?.templeShot), { timeout: 15_000 })
    .toBe(true);
});

test.afterEach(async () => {
  await app?.close();
  await server?.close();
});

async function planner(): Promise<Page> {
  const find = () => app.windows().find((w) => w.url().includes('/temple/'));
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true);
  return find()!;
}

const visible = () =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.webContents.getURL().includes('/temple/') && w.isVisible()));

test('marks where the dealt cards go, and only those', async () => {
  expect(await hook((h, png) => h.templeShot(png), TEMPLE)).toBe(true);
  const page = await planner();
  const ready = (view: string) => expect(page.locator('body')).toHaveAttribute('data-ready', view, { timeout: 20_000 });
  await ready('cards');
  const state = (await hook((h) => h.templeState()))!;
  expect(state.board.filter(Boolean)).toHaveLength(36);
  // No cards on screen: the board is left clear.
  await expect(page.locator('#content')).toContainText('No room cards on screen');
  await expect(page.locator('#plan > *')).toHaveCount(0);

  // The player adds two by hand.
  await page.getByRole('button', { name: 'Add cards' }).click();
  await page.getByRole('button', { name: 'Add Garrison' }).click();
  await page.getByRole('button', { name: 'Add Armoury' }).click();
  await expect(page.locator('.square')).toHaveCount(2, { timeout: 20_000 });
  await ready('cards');
  await expect(page.locator('.square.now')).toHaveCount(2);
  await expect(page.locator('.section .card .number')).toHaveText(['1', '2']);
  const cells = (squares: string) => page.locator(squares).evaluateAll((nodes) => nodes.map((n) => Number((n as SVGElement).dataset.cell)));
  const cards = await cells('.square');
  for (const cell of cards) expect(state.board[cell]).toBeNull();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.picker')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/temple-cards.png' });

  // The full plan has the same places for them, and every room after them.
  await page.getByRole('button', { name: 'Full plan' }).click();
  await ready('plan');
  expect(await cells('.square.now')).toEqual(cards);
  const all = await cells('.square');
  expect(all.length).toBeGreaterThan(10);
  for (const cell of all) expect(state.board[cell]).toBeNull();
  await expect(page.locator('.summary')).toContainText('up from 20 now');
  await page.screenshot({ path: 'test-results/temple-plan.png' });
});

test('follows the player through the hand, the medallions included', async () => {
  await hook((h, png) => h.templeScreen(png), HAND);
  expect(await hook((h, png) => h.templeShot(png), HAND)).toBe(true);
  const page = await planner();
  const ready = () => expect(page.locator('body')).toHaveAttribute('data-ready', 'cards', { timeout: 20_000 });
  await ready();
  const marks = () =>
    page.locator('.square.now').evaluateAll((nodes) => nodes.map((n) => ({ cell: Number((n as SVGElement).dataset.cell), room: (n as SVGElement).dataset.room!, number: n.querySelector('.badge text')!.textContent })));
  const before = await marks();
  // Two Synthflesh Labs and an Armoury have a place, and the room medallions keep; each number is beside its card or medallion too.
  expect(before.map((m) => m.number)).toEqual(before.map((_, n) => String(n + 1)));
  await expect(page.locator('.square.medallion')).toHaveCount(0);
  await expect(page.locator('.keep-note', { hasText: 'keep for later' })).toHaveCount(2);
  await expect(page.locator('#plan > .badge')).toHaveCount(before.length + 2);
  // The two Quipolatl's Medallions, on two rooms.
  await expect(page.locator('.use.tier')).toHaveCount(2);
  await expect(page.locator('#content')).toContainText('Raise the');
  await page.screenshot({ path: 'test-results/temple-medallions.png' });

  // The top card, a Synthflesh Lab, goes down on its square, and the other four close up.
  const lab = before.find((m) => m.room === 'synthflesh')!;
  const F6 = 5 * 9 + 5;
  const next = writePng(built(dealt(readPng(HAND_PNG), [1, 2, 3, 4]), lab.cell, F6)).toString('base64');
  await hook((h, png) => h.templeScreen(png), next);
  await expect.poll(async () => (await hook((h) => h.templeState()))!.hand.cards.length, { timeout: 10_000 }).toBe(4);
  await ready();
  // Every other mark stays on its square, numbered from 1 again.
  const after = await marks();
  expect(after.map(({ cell, room }) => ({ cell, room }))).toEqual(before.filter((m) => m !== lab).map(({ cell, room }) => ({ cell, room })));
  expect(after.map((m) => m.number)).toEqual(after.map((_, n) => String(n + 1)));
  await page.screenshot({ path: 'test-results/temple-followed.png' });
  // The console closes, and the plan goes with it.
  const { data, width, height } = readPng(HAND_PNG);
  await hook((h, png) => h.templeScreen(png), writePng({ data: new Uint8Array(data.length).fill(90), width, height }).toString('base64'));
  await expect.poll(visible, { timeout: 10_000 }).toBe(false);
});

test('plans a room medallion like a card when the cards leave it a place', async () => {
  await hook((h, png) => h.templeShot(png), writePng(dealt(readPng(HAND_PNG), [0])).toString('base64'));
  const page = await planner();
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'cards', { timeout: 20_000 });
  await expect(page.locator('.square.medallion[data-room="armoury"]')).toHaveCount(1);
  await expect(page.locator('.square.now[data-room="synthflesh"]')).toHaveCount(1);
  await expect(page.locator('.section .card .number.tool')).toHaveCount(3);
});

test('places the cards with no medallions on screen, and those dealt after it opened', async () => {
  const cards = covered(readPng(HAND_PNG), MEDALLIONS);
  const [with5, none] = [cards, dealt(cards, [])].map((picture) => writePng(picture).toString('base64'));
  // A screen whose picture can change with nothing clicked.
  await app.evaluate(({ nativeImage }, png) => {
    const g = globalThis as unknown as { onScreen: Electron.NativeImage };
    const real = nativeImage.createFromBuffer.bind(nativeImage);
    g.onScreen = real(Buffer.from(png, 'base64'));
    nativeImage.createFromBuffer = () => ({ getSize: () => g.onScreen.getSize(), crop: (r: Electron.Rectangle) => g.onScreen.crop(r) }) as Electron.NativeImage;
    (globalThis as unknown as { __poe2pc: Hooks }).__poe2pc.templeScreen('');
    nativeImage.createFromBuffer = real;
  }, none!);
  expect(await hook((h, png) => h.templeShot(png), none)).toBe(true);
  const page = await planner();
  await expect(page.locator('#content')).toContainText('No room cards on screen', { timeout: 20_000 });
  // Past the first look.
  await page.waitForTimeout(1500);
  await app.evaluate(({ nativeImage }, png) => void ((globalThis as unknown as { onScreen: unknown }).onScreen = nativeImage.createFromBuffer(Buffer.from(png, 'base64'))), with5!);
  await expect.poll(async () => (await hook((h) => h.templeState()))!.hand.cards.length, { timeout: 10_000 }).toBe(5);
  expect((await hook((h) => h.templeState()))!.medallions).toEqual([]);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'cards', { timeout: 20_000 });
  await expect(page.locator('.square.now[data-room="synthflesh"]')).toHaveCount(2);
  await expect(page.locator('.square.now[data-room="armoury"]')).toHaveCount(1);
  await expect(page.locator('.square.medallion')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/temple-no-medallions.png' });
});

test('reads cards that were still being dealt when it opened', async () => {
  await hook((h, png) => h.templeScreen(png), HAND);
  // The first look, with nothing clicked, already sees them.
  await hook((h, png) => h.templeShot(png), writePng(dealt(covered(readPng(HAND_PNG), MEDALLIONS), [])).toString('base64'));
  await expect.poll(async () => (await hook((h) => h.templeState()))!.hand.cards.length, { timeout: 2_000 }).toBe(5);
});

test('heads for the Architect or Atziri when asked to', async () => {
  await hook((h, png) => h.templeShot(png), HAND);
  const page = await planner();
  const ready = () => expect(page.locator('body')).toHaveAttribute('data-ready', 'cards', { timeout: 20_000 });
  await ready();
  const choice = (name: string) => page.locator('.choices').getByRole('button', { name });
  await expect(choice('Snake')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.way')).toHaveCount(0);
  await choice('Architect').click();
  await expect(choice('Architect')).toHaveAttribute('aria-pressed', 'true');
  await ready();
  await expect(page.locator('.way')).toHaveText(/^The Architect: (these cards reach it|\d+ more rooms? after these cards)\.$/);
  await expect(page.locator('.square.now')).not.toHaveCount(0);
  await page.screenshot({ path: 'test-results/temple-architect.png' });
  await choice('Atziri').click();
  await ready();
  // The Royal Access Chamber comes from the Architect.
  await expect(page.locator('.way')).toHaveText([/^Atziri's Chamber: \d+ more rooms? after these cards\.$/, /^Royal Access Chamber: the Architect has it once killed\./]);
  // Kept for the next temple: one that reaches her door.
  await hook((h, png) => h.templeShot(png), TEMPLE);
  await expect(page.locator('.way').first()).toHaveText("Atziri's Chamber: reached.");
  await expect(choice('Atziri')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: 'test-results/temple-atziri.png' });
});

test("marks the Restricted Rooms to take at the Architect's console", async () => {
  const REWARDS = readFileSync(REWARDS_PNG).toString('base64');
  await hook((h, png) => h.templeScreen(png), REWARDS);
  await hook((h, png) => h.templeShot(png), REWARDS);
  const page = await planner();
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'cards', { timeout: 20_000 });
  const marks = () => page.locator('.square.now').evaluateAll((nodes) => nodes.map((n) => `${(n as SVGElement).dataset.cell} ${(n as SVGElement).dataset.room}`));
  const [A3, G4, I4, B5] = [18, 33, 35, 37];
  const loot = [`${G4} reward-currency`, `${I4} reward-currency`, `${A3} reward-gem`];
  expect(await marks()).toEqual(loot);
  await expect(page.locator('.section .card .number')).toHaveText(['1', '2', '3']);
  await expect(page.locator('#plan > .badge')).toHaveCount(3);
  await expect(page.locator('.section .card.keep')).toHaveCount(3);
  await expect(page.locator('.way')).toContainText('chase Atziri to have it placed');
  await page.screenshot({ path: 'test-results/temple-rewards.png' });

  // The way to Atziri needs the Royal Access Chamber.
  const choice = (name: string) => page.locator('.choices').getByRole('button', { name });
  await choice('Atziri').click();
  expect(await marks()).toEqual([`${G4} access`, `${I4} reward-currency`, `${A3} reward-currency`]);
  await expect(page.locator('.way')).toContainText('before the Royal Access Chamber');
  await page.screenshot({ path: 'test-results/temple-rewards-atziri.png' });
  await choice('Snake').click();

  // One the player doesn't want.
  await page.getByRole('button', { name: 'Fix cards' }).click();
  await page.locator('.section .card', { hasText: 'Vault of Reverence' }).getByRole('button').click();
  expect(await marks()).toEqual([...loot.slice(0, 2), `${A3} reward-unique`]);
  await page.getByRole('button', { name: 'Done' }).click();

  // The first goes down, and the others close up.
  const next = writePng(built(dealt(readPng(REWARDS_PNG), [0, 2, 3, 4, 5], 6), G4, B5)).toString('base64');
  await hook((h, png) => h.templeScreen(png), next);
  await expect.poll(async () => (await hook((h) => h.templeState()))!.hand.rewards.length, { timeout: 10_000 }).toBe(5);
  await expect.poll(marks).toEqual(loot.slice(1));
});

test('shows the snake an emptied board would take', async () => {
  await hook((h, png) => h.templeShot(png), TEMPLE);
  const page = await planner();
  await page.getByRole('button', { name: 'Clean board' }).click();
  // The quick plan first; the longer look goes on behind it.
  await expect(page.locator('body')).toHaveAttribute('data-view', 'fresh', { timeout: 20_000 });
  expect(Number(await page.locator('.summary .big b').textContent())).toBeGreaterThan(40);
  await expect(page.locator('.looking')).toBeVisible();
  await page.getByRole('button', { name: 'My cards' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'cards');
  await expect(page.locator('#plan > *')).toHaveCount(0);
});

test('opens on an all but empty temple by its title; the hotkey closes it', async () => {
  const lines = await app.evaluate(({ screen }) => {
    const { x, y, width, height } = screen.getPrimaryDisplay().bounds;
    return [{ text: 'TEMPLE CONSOLE', x: x + width / 2 - 100, y: y + height * 0.02, width: 200, height: height * 0.016 }];
  });
  await hook((h, l) => h.screenCheck({ full: JSON.parse(l) as unknown[] }), JSON.stringify(lines));
  const page = await planner();
  await expect.poll(visible).toBe(true);
  await page.getByRole('button', { name: 'Full plan' }).click();
  await expect(page.locator('.square').first()).toBeAttached({ timeout: 20_000 });
  expect((await hook((h) => h.templeState()))!.board.filter(Boolean)).toEqual([expect.objectContaining({ id: 'path' })]);

  expect(await hook((h) => h.screenCheck({}))).toEqual([]);
  await expect.poll(visible).toBe(false);
});

test('takes clicks only while the pointer is over its panel', async () => {
  expect(await hook((h, png) => h.templeShot(png), HAND)).toBe(true);
  const page = await planner();
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'cards', { timeout: 20_000 });
  // The pointer goes where the test says, and what the window is told about clicks is kept.
  await app.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/temple/'))!;
    const g = globalThis as unknown as { pointer: { x: number; y: number }; clickThrough: unknown[][] };
    g.pointer = { x: 0, y: 0 };
    g.clickThrough = [];
    screen.getCursorScreenPoint = () => ({ x: win.getBounds().x + g.pointer.x, y: win.getBounds().y + g.pointer.y });
    win.setIgnoreMouseEvents = (...args: unknown[]) => void g.clickThrough.push(args);
  });
  const point = (x: number, y: number) => app.evaluate((_e, p) => void ((globalThis as unknown as { pointer: unknown }).pointer = p), { x: Math.round(x), y: Math.round(y) });
  const told = () => app.evaluate(() => (globalThis as unknown as { clickThrough: unknown[][] }).clickThrough.at(-1));
  const panel = (await page.locator('#panel').boundingBox())!;
  await point(panel.x + panel.width / 2, panel.y + 5);
  await expect.poll(told).toEqual([false]);
  await point(panel.x - 5, panel.y + 5);
  // Never with `forward`: its mouse hook would hold up the game.
  await expect.poll(told).toEqual([true]);
  await point(panel.x + panel.width - 5, panel.y + panel.height - 5);
  await expect.poll(told).toEqual([false]);
});

test('leaves every other screen to the rest of the screen check', async () => {
  const reads = await hook((h) => h.screenCheck({}));
  expect(reads[0]).toBe('full');
  expect(await visible()).toBe(false);
});
