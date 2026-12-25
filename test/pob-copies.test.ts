import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { compareVersions, localManifest, manifestVersion, neededFiles } from '../src/core/pob/pob-files';
import { PobCopies, type PobCopiesOptions } from '../src/main/pob-engine/copies';
import { copyPob, isFile } from '../src/main/pob-engine/pob-fetch';

const sha1 = (s: string) => createHash('sha1').update(s).digest('hex');

/** PoB's repository as its GitHub serves it, small: path -> content. */
const REPO: Record<string, string> = {
  'LICENSE.md': 'MIT License\n',
  'changelog.txt': 'news\n',
  'src/Launch.lua': 'launch = {}\n',
  'src/UpdateCheck.lua': 'update\n',
  'src/Modules/Calcs.lua': 'calcs\n',
  'src/Data/Gems.lua': 'gems\n',
  'src/Data/Skills/gem-icons_64_64_BC1.dds.zst': 'icons',
  'src/Data/Skills/gem-backgrounds_700_372_BC7.dds.zst': 'big',
  'src/Assets/ring.png': 'art',
  'src/TreeData/0_4/tree.lua': 'old tree\n',
  'src/TreeData/0_4/skills_64_64_BC1.dds.zst': 'old icons',
  'src/TreeData/0_10/tree.lua': 'new tree\n',
  'src/TreeData/0_10/tree.json': '{}',
  'src/TreeData/0_10/skills_64_64_BC1.dds.zst': 'new icons',
  'src/TreeData/0_10/skills-disabled_64_64_BC1.dds.zst': 'grey icons',
  'src/TreeData/legion/tree-legion.lua': 'legion\n',
  'runtime/lua51.dll': 'lua',
  'runtime/SimpleGraphic.dll': 'window',
  'runtime/lua/dkjson.lua': 'json\n',
  'runtime/SimpleGraphic/Fonts/Bitstream Vera.10.tga': 'font',
};

function manifestOf(repo: Record<string, string>, version: string): string {
  const files = Object.entries(repo).map(([path, text]) => {
    const [part, name] = path.startsWith('runtime/')
      ? ['runtime', path.slice(8)]
      : path.startsWith('src/TreeData/')
        ? ['tree', path.slice(4)]
        : path.startsWith('src/')
          ? ['program', path.slice(4)]
          : ['default', path];
    // As PoB writes it: text files hashed with Windows line endings.
    return `\t<File name="${name.replaceAll(' ', '{space}')}" part="${part}" sha1="${sha1(text.replace(/\n/g, '\r\n'))}" />`;
  });
  return `<?xml version='1.0' encoding='UTF-8'?>\n<PoBVersion>\n\t<Version number="${version}" />\n${files.join('\n')}\n</PoBVersion>`;
}

/** A GitHub that has this version out, and what it was asked for. */
function github(version: string, changes: Record<string, string> = {}) {
  const repo = { ...REPO, ...changes };
  const asked: string[] = [];
  const get = async (url: string): Promise<Buffer> => {
    const path = decodeURIComponent(url.replace('https://pob.test/', ''));
    asked.push(path);
    if (path === 'manifest.xml') return Buffer.from(manifestOf(repo, version));
    if (!(path in repo)) throw new Error(`404 ${path}`);
    return Buffer.from(repo[path]!);
  };
  return { get, asked, manifest: manifestOf(repo, version) };
}

const folder = () => mkdtempSync(join(tmpdir(), 'poe2pc-copies-'));
const source = 'https://pob.test';

describe("Path of Building's files", () => {
  it('takes the code, trees and icons, not the window, fonts, art or its updater', () => {
    const files = neededFiles(manifestOf(REPO, '0.27.0'));
    expect(files.map((f) => f.path).sort()).toEqual([
      'LICENSE.md',
      'runtime/lua/dkjson.lua',
      'runtime/lua51.dll',
      'src/Data/Gems.lua',
      'src/Data/Skills/gem-icons_64_64_BC1.dds.zst',
      'src/Launch.lua',
      'src/Modules/Calcs.lua',
      'src/TreeData/0_10/skills_64_64_BC1.dds.zst',
      'src/TreeData/0_10/tree.json',
      'src/TreeData/0_10/tree.lua',
      'src/TreeData/0_4/tree.lua',
      'src/TreeData/legion/tree-legion.lua',
    ]);
    expect(files.find((f) => f.name === 'lua51.dll')?.path).toBe('runtime/lua51.dll');
  });

  it("doesn't let the list name files outside the folder, or go without what PoB needs", () => {
    const evil = manifestOf(REPO, '0.27.0').replace('</PoBVersion>', ['../../evil.lua', '/etc/evil.lua', 'C:/evil.lua', 'Data/../../evil.lua', 'Data/evil.lua.'].map((n) => `<File name="${n}" part="program" sha1="${sha1('x')}" />`).join('') + '</PoBVersion>');
    expect(neededFiles(evil).filter((f) => f.name.includes('evil'))).toEqual([]);
    const { 'runtime/lua51.dll': _, ...without } = REPO;
    expect(() => neededFiles(manifestOf(without, '0.27.0'))).toThrow('lua51.dll');
    expect(() => neededFiles('<html>404</html>')).toThrow();
  });

  it('keeps a manifest PoB reads as an installed copy', () => {
    const xml = localManifest('0.27.0', [{ name: 'a b.lua', path: 'src/a b.lua', sha1: sha1('x') }]);
    expect(manifestVersion(xml)).toBe('0.27.0');
    expect(xml).toContain('<Version number="0.27.0" platform="win32" branch="master" />');
    expect(xml).toContain('name="a{space}b.lua"');
  });

  it('orders versions by number', () => {
    expect(compareVersions('0.9.0', '0.27.0')).toBe(-1);
    expect(compareVersions('1.0', '0.27.0')).toBe(1);
    expect(compareVersions('0.27', '0.27.0')).toBe(0);
    expect(compareVersions('0.1.0', undefined)).toBe(1);
  });

  it('knows a file by its hash with either line ending', () => {
    expect(isFile(Buffer.from('a\nb\n'), sha1('a\r\nb\r\n'))).toBe(true);
    expect(isFile(Buffer.from('a\nb\n'), sha1('a\nb\n'))).toBe(true);
    expect(isFile(Buffer.from('a\nc\n'), sha1('a\r\nb\r\n'))).toBe(false);
  });
});

describe('copying Path of Building', () => {
  it('downloads what a copy at hand lacks, and drops what is no longer in the list', async () => {
    const [first, second] = [join(folder(), 'a'), join(folder(), 'b')];
    const v1 = github('0.27.0');
    expect(await copyPob({ manifest: v1.manifest, target: first, get: v1.get, source })).toEqual({ version: '0.27.0', files: 12, fetched: 12 });
    expect(readFileSync(join(first, 'Launch.lua'), 'utf8')).toBe('launch = {}\n');
    expect(existsSync(join(first, 'installed.cfg'))).toBe(true);

    const v2 = github('0.28.0', { 'src/Data/Gems.lua': 'more gems\n' });
    mkdirSync(join(second, 'Data'), { recursive: true });
    writeFileSync(join(second, 'Data', 'Old.lua'), 'old');
    expect(await copyPob({ manifest: v2.manifest, target: second, reuse: [first], get: v2.get, source })).toEqual({ version: '0.28.0', files: 12, fetched: 1 });
    expect(v2.asked).toEqual(['src/Data/Gems.lua']);
    expect(existsSync(join(second, 'Data', 'Old.lua'))).toBe(false);
    expect(manifestVersion(readFileSync(join(second, 'manifest.xml'), 'utf8'))).toBe('0.28.0');
  });

  it("tries a file again, and gives up on one that isn't what the list says, with no manifest left behind", async () => {
    const target = join(folder(), 'a');
    const hub = github('0.27.0');
    let bad = 1;
    const flaky = async (url: string) => (url.endsWith('Gems.lua') && bad-- > 0 ? Buffer.from('cut sho') : hub.get(url));
    await copyPob({ manifest: hub.manifest, target, get: flaky, source, retryMs: 1 });
    expect(readFileSync(join(target, 'Data', 'Gems.lua'), 'utf8')).toBe('gems\n');

    const other = join(folder(), 'b');
    const wrong = async (url: string) => (url.endsWith('Gems.lua') ? Buffer.from('not it') : hub.get(url));
    await expect(copyPob({ manifest: hub.manifest, target: other, get: wrong, source, retryMs: 1 })).rejects.toThrow('Data/Gems.lua');
    expect(existsSync(join(other, 'manifest.xml'))).toBe(false);
  });
});

describe('which copy of Path of Building runs', () => {
  /** A copy as the installer ships it. */
  async function shipped(version: string): Promise<string> {
    const dir = join(folder(), 'pob');
    const hub = github(version);
    await copyPob({ manifest: hub.manifest, target: dir, get: hub.get, source });
    return dir;
  }
  const copies = (over: Partial<PobCopiesOptions>) =>
    new PobCopies({ dir: join(folder(), 'pob'), appVersion: '1', get: github('0.27.0').get, check: async () => undefined, source, installed: () => undefined, env: {}, needLib: true, ...over });

  it("runs the app's own copy, an installed PoB only without one, and a named folder before all", async () => {
    const own = await shipped('0.27.0');
    const installed = await shipped('0.30.0');
    const there = () => ({ dir: installed, version: '0.30.0' });
    expect(copies({ shipped: own, installed: there }).find()).toEqual({ dir: own, version: '0.27.0' });
    expect(copies({ shipped: join(own, 'nowhere'), installed: there }).find()?.dir).toBe(installed);
    expect(copies({ shipped: own, env: { POE2PC_POB_DIR: installed } }).find()?.dir).toBe(installed);
  });

  it("goes on to the next copy when one doesn't start, until Try again", async () => {
    const own = await shipped('0.27.0');
    const installed = await shipped('0.27.0');
    const c = copies({ shipped: own, installed: () => ({ dir: installed, version: '0.27.0' }) });
    c.reject(c.find()!);
    expect(c.find()?.dir).toBe(installed);
    c.reject(c.find()!);
    expect(c.find()).toBeUndefined();
    c.forgive();
    expect(c.find()?.dir).toBe(own);
  });

  it('takes a newer PoB once it passes its check, and keeps it after a restart', async () => {
    const own = await shipped('0.27.0');
    const dir = join(folder(), 'pob');
    const hub = github('0.28.0', { 'src/Data/Gems.lua': 'more gems\n' });
    const check = vi.fn(async () => undefined);
    const c = copies({ shipped: own, dir, get: hub.get, check });
    expect(await c.update()).toBe(true);
    expect(check).toHaveBeenCalledWith({ dir: join(dir, '0.28.0'), version: '0.28.0' });
    expect(hub.asked).toEqual(['manifest.xml', 'src/Data/Gems.lua']);
    expect(c.find()).toEqual({ dir: join(dir, '0.28.0'), version: '0.28.0' });
    // It looked just now: not again for a few hours.
    expect(await c.update()).toBe(false);
    expect(hub.asked).toHaveLength(2);
    expect(copies({ shipped: own, dir }).find()?.version).toBe('0.28.0');
    // A newer app ships that version itself: the download goes.
    const newer = await shipped('0.28.0');
    expect(copies({ shipped: newer, dir }).find()?.dir).toBe(newer);
    expect(existsSync(join(dir, '0.28.0'))).toBe(false);
  });

  it("stays on the copy that works when a newer PoB doesn't, until the app is updated", async () => {
    const own = await shipped('0.27.0');
    const dir = join(folder(), 'pob');
    let now = 1e12;
    const hub = github('0.28.0');
    const broken = async () => Promise.reject(new Error('bridge.lua: nil'));
    const c = copies({ shipped: own, dir, get: hub.get, check: broken, now: () => now });
    expect(await c.update()).toBe(false);
    expect(c.find()?.dir).toBe(own);
    expect(existsSync(join(dir, '0.28.0'))).toBe(false);
    now += 5 * 60 * 60 * 1000;
    const check = vi.fn(async () => undefined);
    expect(await copies({ shipped: own, dir, get: hub.get, check, now: () => now }).update()).toBe(false);
    expect(check).not.toHaveBeenCalled();
    now += 5 * 60 * 60 * 1000;
    expect(await copies({ shipped: own, dir, get: hub.get, check, now: () => now, appVersion: '2' }).update()).toBe(true);
  });

  it("downloads PoB when there's no copy, saying how far it is", async () => {
    const dir = join(folder(), 'pob');
    const c = copies({ dir });
    expect(c.find()).toBeUndefined();
    const seen: number[] = [];
    expect(await c.download((p) => seen.push(p))).toEqual({ dir: join(dir, '0.27.0'), version: '0.27.0' });
    expect(seen.at(-1)).toBe(100);
    expect(c.find()?.version).toBe('0.27.0');
  });
});
