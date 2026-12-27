import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  applyLevel,
  applyTheme,
  blocks,
  customSoundFiles,
  findShareCode,
  FILTER_THEMES,
  foldOffRules,
  formatShareCode,
  ownSoundFiles,
  packShared,
  parseFilter,
  readStyle,
  serializeFilter,
  settleShared,
  unfoldOffRules,
  unpackShared,
} from '../src/core/filter';
import { FilterShare } from '../src/main/filter-share';

const assets = join(__dirname, '../assets/filter-share');
const fixtures = join(__dirname, 'fixtures/filters');
const filters = readdirSync(fixtures).map((f) => [f, readFileSync(join(fixtures, f), 'utf8')] as const);
const share = new FilterShare(assets);
const small = 'Show # $type->currency $tier->s\n\tBaseType == "Divine Orb"\n\tPlayAlertSound 6 300\n\n#Show # off\n#\tRarity Rare\n';

describe('folding switched-off rules', () => {
  it.each(filters)('gives %s back exactly', (_name, text) => {
    const lf = text.replace(/\r\n/g, '\n');
    expect(unfoldOffRules(foldOffRules(lf))).toBe(lf);
  });

  it('takes the # off a switched-off rule only', () => {
    expect(foldOffRules('# note\n#Show # x\n#\tRarity Rare\n\nShow\n\tRarity Rare\n\t# note')).toBe('# note\n~Show # x\n\tRarity Rare\n\nShow\n\tRarity Rare\n\t# note');
  });

  it('gives back every mix of odd lines', () => {
    const odd = ['', '#', '##', '~', '~~', '#~', 'Show', '#Show', '~Show', '#~Show', '#Hide # x', '\tRarity Rare', '#\tRarity Rare', '#\t#~x', '# Show', '#~x', 'Showx', '#Showx'];
    for (const a of odd) for (const b of odd) for (const c of odd) {
      const text = ['#Show', a, b, c].join('\n');
      expect(unfoldOffRules(foldOffRules(text))).toBe(text);
    }
  });
});

describe('share codes', () => {
  it.each(filters)('brings %s back byte for byte', async (name, text) => {
    const code = await share.encode({ name, text });
    expect(code).toMatch(/^BUDDY1-[A-Za-z0-9+/]+-$/);
    expect(await share.decode(code)).toEqual({ name, text: text.replace(/^\ufeff/, '') });
  });

  it('keeps Windows line ends and how the filter speaks', async () => {
    const shared = { name: 'Größe ✓', text: small.replace(/\n/g, '\r\n'), voice: { off: true, offTiers: ['s', 'a'], replaced: ['s'], id: 'arena', scale: 'sample' as const, volume: 150 } };
    expect(await share.decode(await share.encode(shared))).toEqual(shared);
  });

  it('is short for a filter that is NeverSink\'s with another style and strictness', async () => {
    // The newest NeverSink filter is the end of the dictionary, folded.
    const dictionary = zstdDecompressSync(readFileSync(join(assets, '1.txt.zst'))).toString('utf8');
    const neversink = unfoldOffRules(dictionary.slice(dictionary.lastIndexOf('#==', dictionary.lastIndexOf('# VERSION:'))));
    const doc = parseFilter(neversink);
    expect(blocks(doc).length).toBeGreaterThan(500);
    applyTheme(doc, FILTER_THEMES[2]!.id);
    applyLevel(doc, 5);
    const text = serializeFilter(doc);
    const code = await share.encode({ name: 'Mine', text });
    expect(code.length).toBeLessThan(2000);
    expect((await share.decode(code)).text).toBe(text);
  });

  it('opens codes made before: version 1 and its dictionary never change', async () => {
    expect(createHash('sha256').update(readFileSync(join(assets, '1.txt.zst'))).digest('hex')).toBe('158faca917057299ace41f285a27e1dd10b7a95236e85798489afacb73a89a1b');
    expect(await share.decode('BUDDY1-6ZHn+QBwhQEAqHsibmFtZSI6IlNtYWxsIn0Kfm9mZgYASJmiHFVwsbkwtg44ENkDKkD1ARSECLdL-')).toEqual({ name: 'Small', text: small });
  });

  it('is found in a chat message, wrapped or in backticks', async () => {
    const code = await share.encode({ name: 'Small', text: small });
    const wrapped = code.replace(/(.{40})/g, '$1\r\n  ');
    for (const pasted of [`try mine: \`${code}\` - it's good`, `\u200b${wrapped}\n`, code.replace('BUDDY', 'buddy')]) {
      expect((await share.decode(pasted)).text).toBe(small);
    }
  });

  it('says what is wrong with one that does not open', async () => {
    const code = await share.encode({ name: 'Small', text: small });
    await expect(share.decode('hello')).rejects.toThrow('no share code');
    await expect(share.decode(code.slice(0, -20))).rejects.toThrow('cut short');
    // A piece gone from the middle, and any one character changed.
    await expect(share.decode(code.slice(0, 40) + code.slice(50))).rejects.toThrow('damaged');
    for (let i = 7; i < code.length - 2; i += 5) {
      const other = code[i] === 'A' ? 'B' : 'A';
      await expect(share.decode(code.slice(0, i) + other + code.slice(i + 1))).rejects.toThrow('damaged');
    }
    await expect(share.decode(code.replace('BUDDY1', 'BUDDY2'))).rejects.toThrow('Update the app');
    await expect(share.decode(formatShareCode(Buffer.from('nonsense').toString('base64')))).rejects.toThrow('damaged');
  });

  it('turns away a code that unpacks to far too much', async () => {
    const { zstdCompressSync } = await import('node:zlib');
    const bomb = zstdCompressSync(Buffer.alloc(64 * 1024 * 1024));
    await expect(share.decode(formatShareCode(bomb.toString('base64')))).rejects.toThrow('damaged');
  });

  it('ignores settings that make no sense', () => {
    const packed = packShared({ name: 'x', text: small }).replace('{"name":"x"', '{"name":7,"voice":{"id":"../x","offTiers":["s",3,"$"],"replaced":["b"],"volume":9999,"scale":"huge"}');
    expect(unpackShared(packed)).toEqual({ name: 'Shared filter', text: small, voice: { offTiers: ['s'], volume: 300 } });
    expect(() => unpackShared('{"name":"x"}\nnot a filter')).toThrow('does not hold a loot filter');
    expect(() => unpackShared('null\nShow\n')).toThrow('does not hold a loot filter');
  });

  it('knows a whole code from a cut one', () => {
    expect(findShareCode('BUDDY1-abcd-')).toEqual({ version: 1, base64: 'abcd', whole: true });
    expect(findShareCode('BUDDY1-abcd')).toEqual({ version: 1, base64: 'abcd', whole: false });
    expect(findShareCode('nothing')).toBeUndefined();
  });
});

describe('sound files in a shared filter', () => {
  const text = [
    '# @sound "Divine Orb" "sounds/song.mp3" 300',
    '# @sound "Exalted Orb" "\\\\evil\\share\\x.mp3" 300',
    'Import "other.filter"',
    'Show # own alert under it',
    '\tPlayAlertSound 1 200',
    '\tCustomAlertSoundOptional "sounds/air horn.mp3" 200',
    '',
    'Show # a file alone',
    '\tCustomAlertSound "_Woah Jackpot.mp3" 250',
    '',
    'Hide # tucked away',
    '\t#~CustomAlertSound "sounds/gone.mp3" 100',
    '',
    'Show # there',
    '\tCustomAlertSound "here.mp3" 300',
    '',
    'Show # leads out of the folder',
    '\tCustomAlertSound "C:\\Windows\\x.wav" 300',
    '\tCustomAlertSoundOptional "../up.mp3" 300',
    '\tSetFontSize 40',
    '',
  ].join('\n');

  it('lists them, and tells the player\'s own from voices', () => {
    expect(customSoundFiles(text)).toContain('sounds/song.mp3');
    expect(ownSoundFiles('Show\n\tCustomAlertSound "voices/arena/Divine Orb.mp3"\nShow\n\tCustomAlertSound "_Ooh Valuable.mp3"\nShow\n\tCustomAlertSound "sounds/a.mp3"\n')).toEqual(['sounds/a.mp3']);
  });

  it('makes missing ones optional over one of the game\'s alerts, and drops paths out of the folder', () => {
    const out = settleShared(text, new Set(['Here.mp3']));
    const [under, alone, hidden, there, outside] = blocks(parseFilter(out));
    expect(readStyle(under!)).toMatchObject({ alertSound: { id: '1' }, customSound: { file: 'sounds/air horn.mp3', optional: true } });
    expect(readStyle(alone!)).toMatchObject({ alertSound: { id: '2', volume: 250 }, customSound: { file: '_Woah Jackpot.mp3', optional: true } });
    expect(hidden!.lines.every((l) => !l.keyword)).toBe(true);
    expect(out).toContain('\t#~CustomAlertSoundOptional "sounds/gone.mp3" 100');
    expect(there!.lines.map((l) => l.raw)).toEqual(['\tCustomAlertSound "here.mp3" 300']);
    expect(outside!.lines.map((l) => l.raw)).toEqual(['\tSetFontSize 40']);
    expect(out).not.toMatch(/evil|\.\.\/|^Import/m);
    expect(out).toContain('# Import "other.filter" (not in the share code)');
    expect(out).toContain('# @sound "Divine Orb" "sounds/song.mp3" 300');
  });

  it('leaves a filter without sound files as it is', () => {
    for (const [, t] of filters) if (!/CustomAlertSound/.test(t)) expect(settleShared(t, new Set())).toBe(t);
  });
});
