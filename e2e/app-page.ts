import { expect, type ElectronApplication, type Page } from '@playwright/test';

/**
 * The page of an app that opens inside the main window (currency exchange,
 * loot filter designer, money making guides, My sales, overlay appearance),
 * found by a part of its URL such as '/filter-designer/'. Opening one can
 * open the main window too, so the first new page isn't always the app's.
 */
export async function appPage(app: ElectronApplication, part: string, timeout = 15_000): Promise<Page> {
  const find = () => app.windows().find((w) => w.url().includes(part));
  await expect.poll(() => !!find(), { timeout }).toBe(true);
  const page = find()!;
  await page.waitForLoadState('domcontentloaded');
  return page;
}
