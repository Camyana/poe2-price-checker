import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/core/config';
import { inGameTools } from '../src/core/in-game-tools';

describe('in-game tools', () => {
  it('lists each tool with its key and a picture that exists', () => {
    const tools = inGameTools(DEFAULT_CONFIG.hotkeys);
    expect(tools.map((t) => [t.name, t.key])).toEqual([
      ['Price check', 'Ctrl+E'],
      ['Screen check', 'Ctrl+Q'],
      ['Crafting', 'Ctrl+T'],
      ['Mod tiers', 'F6'],
      ['Campaign guide', 'Ctrl+Shift+G'],
    ]);
    for (const t of tools) expect(existsSync(join(__dirname, `../src/renderer/art/${t.art}.png`)), t.art).toBe(true);
  });

  it('follows changed keys, and leaves out a tool that has none', () => {
    const keys = (patch: Partial<typeof DEFAULT_CONFIG.hotkeys>) => inGameTools({ ...DEFAULT_CONFIG.hotkeys, ...patch }).map((t) => `${t.id} ${t.key}`);
    expect(keys({ priceCheck: 'CommandOrControl+D' })[0]).toBe('priceCheck Ctrl+D');
    expect(keys({ tierCheck: '' }).join()).not.toContain('tierCheck');
    // The second screen check key does while the first is off.
    expect(keys({ screenCheck: '', revealCheck: 'F7' })).toContain('screenCheck F7');
    expect(keys({ screenCheck: '', revealCheck: '' }).join()).not.toContain('screenCheck');
  });
});
