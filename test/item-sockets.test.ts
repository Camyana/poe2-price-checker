import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { pobItemText } from '../src/core/pob/item';
import { runeArt } from '../src/core/pob/item-art';
import { itemSockets, namedSockets } from '../src/core/pob/item-sockets';

describe('rune sockets', () => {
  const pob = (sockets: string, ...runes: string[]) => {
    const text = ['Rarity: RARE', 'Grim Song', 'Dualstring Bow', 'Item Level: 80', `Sockets: ${sockets}`, ...runes.map((r) => `Rune: ${r}`), 'Implicits: 0', '+80 to Accuracy Rating'].join('\n');
    return itemSockets(parseItem(pobItemText(text)), text);
  };

  it('names the runes of a Path of Building item, with their pictures', () => {
    const [first, second, third] = pob('S S S', 'Perfect Iron Rune', 'None', "Kolr's Hunt");
    expect(first).toEqual({ rune: 'Perfect Iron Rune', icon: runeArt('Perfect Iron Rune') });
    expect(first!.icon).toMatch(/^https:.*\.webp$/);
    expect(second).toEqual({});
    expect(third!.rune).toBe("Kolr's Hunt");
  });

  it('leaves sockets without a rune empty, and has none when there are none', () => {
    expect(pob('S S', 'Iron Rune').map((s) => s.rune)).toEqual(['Iron Rune', undefined]);
    expect(itemSockets(parseItem('Rarity: Normal\nIron Ring'), 'Rarity: Normal\nIron Ring')).toEqual([]);
  });

  it("keeps a rune it has no picture of", () => {
    expect(namedSockets(1, ['No Such Rune'])).toEqual([{ rune: 'No Such Rune' }]);
  });

  it("doesn't guess the runes of an item copied in game", () => {
    const copy = (rune: string) =>
      ['Item Class: Boots', 'Rarity: Rare', 'Storm Track', 'Velour Shoes', '--------', 'Sockets: S S ', '--------', 'Item Level: 80', '--------', ...(rune ? [rune, '--------'] : []), '+80 to maximum Life'].join('\n');
    const read = (text: string) => itemSockets(parseItem(text), text);
    expect(read(copy('12% increased Movement Speed (rune)'))).toEqual([{ rune: '' }, { rune: '' }]);
    expect(read(copy(''))).toEqual([{}, {}]);
  });
});
