import type { Page } from '@playwright/test';

/** Opens a page of the designer's Simple mode from its rail, opening More first when the page sits behind it. */
export async function openRailPage(page: Page, id: string): Promise<void> {
  const button = page.locator(`.s-rail-btn[data-page="${id}"]`);
  await page.locator('.s-rail-btn[data-page="home"]').waitFor();
  if (!(await button.isVisible())) await page.locator('#s-rail-more').click();
  await button.click();
}
