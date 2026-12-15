import { describe, expect, it } from 'vitest';
import { filterDisplayName, filterFileName } from '../src/core/filter/file-names';

describe('filter file names', () => {
  it('adds .filter once and trims', () => {
    expect(filterFileName('  Shadow campaign ')).toEqual({ name: 'Shadow campaign.filter' });
    expect(filterFileName('Shadow.filter')).toEqual({ name: 'Shadow.filter' });
    expect(filterFileName('Shadow.FILTER')).toEqual({ name: 'Shadow.filter' });
    expect(filterDisplayName('My filter.filter')).toBe('My filter');
  });

  it('refuses names Windows cannot use', () => {
    for (const bad of ['', '   ', '.filter', 'a/b', 'a\\b', 'what?', 'x:y', 'star*', 'end.', 'CON', 'lpt1', 'x'.repeat(121)]) {
      expect(filterFileName(bad), bad).toHaveProperty('error');
    }
  });

  it('keeps ordinary punctuation and accents', () => {
    expect(filterFileName("Cam's 1.0 (maps) – strict")).toEqual({ name: "Cam's 1.0 (maps) – strict.filter" });
    expect(filterFileName('Fröhlich')).toEqual({ name: 'Fröhlich.filter' });
  });
});
