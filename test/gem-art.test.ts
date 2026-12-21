import { describe, expect, it } from 'vitest';
import { gemArtKey, poecdnGemUrl, supportGemArt, supportIcon } from '../src/core/pob/gem-art';
import icons from '../src/core/pob/support-icons.json';
import data from '../src/core/pob/support-gem-art.json';

// Addresses the CDN serves, as poe.ninja links them.
const CHAIN =
  'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvR2Vtcy9OZXcvTmV3U3VwcG9ydC9DaGFpblN1cHBvcnRHZW0iLCJ3IjoxLCJoIjoxLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/73c4e98976/ChainSupportGem.png';
const MORRIGAN =
  'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvR2Vtcy9OZXcvTmV3U3VwcG9ydC9MaW5lYWdlL01vcnJpZ2Fuc1JlZnVnZSIsInciOjEsImgiOjEsInNjYWxlIjoxLCJyZWFsbSI6InBvZTIifV0/c024e1609e/MorrigansRefuge.png';
const GAS_ARROW =
  'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvR2Vtcy9OZXcvR2FzQ2xvdWRBcnJvd1NraWxsR2VtIiwidyI6MSwiaCI6MSwic2NhbGUiOjEsInJlYWxtIjoicG9lMiJ9XQ/48b4722d94/GasCloudArrowSkillGem.png';

describe('Support gem art', () => {
  it('builds the CDN address the way the site does', () => {
    expect(poecdnGemUrl('2DItems/Gems/New', 'GasCloudArrowSkillGem', '48b4722d94')).toBe(GAS_ARROW);
    expect(supportGemArt('Chain I')).toBe(CHAIN);
    expect(supportGemArt("Mórrigan's Insight")).toBe(MORRIGAN);
  });

  it('matches names whatever their case, accents or apostrophes', () => {
    expect(supportGemArt('chain i')).toBe(CHAIN);
    expect(supportGemArt('Morrigan\u2019s Insight')).toBe(MORRIGAN);
    expect(gemArtKey('  Cloud Of  Vipers ')).toBe('cloud of vipers');
  });

  it("lends a strength's art to another strength of the same gem", () => {
    expect(supportGemArt('Chain IV')).toBe(CHAIN);
    expect(supportGemArt('Chain')).toBe(CHAIN);
  });

  it("knows nothing of skills or made-up gems", () => {
    expect(supportGemArt('Gas Arrow')).toBeUndefined();
    expect(supportGemArt('Martial Tempo')).toBeUndefined();
  });

  it('holds a well-formed row for every support', () => {
    expect(data.gems.length).toBeGreaterThan(500);
    for (const [name, folder, file, check] of data.gems) {
      expect(name).toBeTruthy();
      expect(['s', 'l']).toContain(folder);
      expect(file).toMatch(/^[A-Za-z0-9]+$/);
      expect(check).toMatch(/^[0-9a-f]{10}$/);
    }
  });

  it("gives a support its round skill icon, as the game's skill panel shows it", () => {
    expect(supportIcon('Chain I')).toBe('https://cdn.poe2db.tw/image/art/2dart/skillicons/support/4k/chainsupport.webp');
    expect(supportIcon('chain iv')).toBe(supportIcon('Chain I'));
    expect(supportIcon('Longshot II')).toBe('https://cdn.poe2db.tw/image/art/2dart/skillicons/support/4k/farcombatsupport.webp');
    // Lineage supports have none: they fall back to their gem art.
    expect(supportIcon("Kalisa's Crescendo")).toBeUndefined();
    expect(Object.keys(icons.icons).length).toBeGreaterThan(450);
    for (const file of Object.values(icons.icons)) expect(file).toMatch(/^[a-z0-9_]+$/);
  });
});
