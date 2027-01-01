import type { LoadFileOptions } from 'electron';

/**
 * What an e2e run tells the pages as they load: the view they open in
 * (POE2PC_VIEW, 'simple' or 'advanced'; playwright.config.ts sets
 * 'advanced', where every control shows) and no welcome on the dashboard
 * unless the test asks for it (POE2PC_WELCOME=1). Nothing outside e2e runs:
 * the pages then remember the player's own pick.
 */
export function pageQuery(): LoadFileOptions | undefined {
  if (process.env.POE2PC_E2E !== '1') return undefined;
  const query: Record<string, string> = {};
  if (process.env.POE2PC_VIEW) query.view = process.env.POE2PC_VIEW;
  if (process.env.POE2PC_WELCOME !== '1') query.welcome = 'off';
  return { query };
}
