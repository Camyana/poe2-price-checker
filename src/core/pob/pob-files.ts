/**
 * Which of Path of Building (PoE2)'s files the app needs to run its
 * calculations, from PoB's own manifest.xml: every Lua file, its LuaJIT, the
 * passive trees and the icon sheets the app draws from. Its window, fonts and
 * the rest of its art (over 500 MB) are left out.
 *
 * PoB is MIT licensed (Copyright (c) 2016 David Gowor); its LICENSE.md, which
 * also covers the libraries it uses, always goes with the files.
 */

/** Where PoB's releases are published: the branch its own updater reads. */
export const POB_SOURCE = 'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/master';

export interface PobFile {
  /** Path in an installed PoB ("Data/Gems.lua"). */
  name: string;
  /** Path in PoB's repository ("src/Data/Gems.lua"). */
  path: string;
  /** Of the file, or of the file with Windows line endings: PoB's manifest is written on Windows. */
  sha1: string;
}

/** Where each part of the manifest sits in PoB's repository. */
const PART_FOLDERS: Record<string, string> = { default: '', runtime: 'runtime/', program: 'src/', tree: 'src/' };

/** PoB's updater, and its sign-in page: nothing here runs them. */
const NOT_NEEDED = new Set(['UpdateCheck.lua', 'UpdateApply.lua', 'LaunchServer.lua']);

/** PoB's LuaJIT, the UTF-8 module its code loads, and the Visual C++ runtime both need (not on every PC). */
const RUNTIME = new Set(['lua51.dll', 'lua-utf8.dll', 'vcruntime140.dll']);

/** The gem icons Compare and Skills show (pob-engine/skill-icons.ts). */
const GEM_ICONS = 'Data/Skills/gem-icons_64_64_BC1.dds.zst';

/** The passives' icons (pob-engine/tree-data.ts), for the newest tree only: an older one is drawn without. */
const TREE_ICONS = /^TreeData\/([\d_]+)\/(?:skills|legion)_(?:64_64|128_128)_BC1\.dds\.zst$/;

/** PoB's version from its manifest.xml. */
export function manifestVersion(xml: string): string | undefined {
  return /<Version\b[^>]*\bnumber="([^"]+)"/.exec(xml)?.[1];
}

/** -1, 0 or 1: "0.9.0" is older than "0.27.0". No version is the oldest. */
export function compareVersions(a: string | undefined, b: string | undefined): number {
  const parts = (v: string | undefined) => (v ?? '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** A plain path inside PoB's folder: the manifest comes from the internet, so it doesn't get to say where files go. */
function safeName(name: string): boolean {
  return /^[\w-][\w .-]*(\/[\w-][\w .-]*)*$/.test(name) && !name.split('/').some((p) => /[. ]$/.test(p));
}

function needed(part: string, name: string, newestTree: string): boolean {
  switch (part) {
    case 'default':
      return name === 'LICENSE.md';
    case 'program':
      return (name.endsWith('.lua') && !NOT_NEEDED.has(name)) || name === GEM_ICONS;
    case 'tree':
      return /^TreeData\/[\w]+\/tree(?:-legion)?\.(?:lua|json)$/.test(name) || TREE_ICONS.exec(name)?.[1] === newestTree;
    case 'runtime':
      return RUNTIME.has(name) || /^lua\/.+\.lua$/.test(name);
    default:
      return false;
  }
}

/** The files to have, from PoB's manifest.xml. Throws when it isn't one this app can use. */
export function neededFiles(xml: string): PobFile[] {
  const all: { part: string; name: string; sha1: string }[] = [];
  for (const m of xml.matchAll(/<File\b([^>]*)\/>/g)) {
    const attr = (key: string) => new RegExp(`\\b${key}="([^"]*)"`).exec(m[1]!)?.[1];
    const name = attr('name')?.replaceAll('{space}', ' ');
    const part = attr('part');
    const sha1 = attr('sha1')?.toLowerCase();
    if (name && part && sha1 && /^[0-9a-f]{40}$/.test(sha1) && safeName(name)) all.push({ part, name, sha1 });
  }
  const trees = all.map((f) => /^TreeData\/(\d+_\d+)\/tree\.lua$/.exec(f.name)?.[1]).filter((v) => v !== undefined);
  const newest = trees.sort((a, b) => compareVersions(a.replace('_', '.'), b.replace('_', '.'))).at(-1) ?? '';
  const files = all.filter((f) => needed(f.part, f.name, newest)).map((f) => ({ name: f.name, path: `${PART_FOLDERS[f.part]}${f.name}`, sha1: f.sha1 }));
  const names = new Set(files.map((f) => f.name));
  for (const must of ['LICENSE.md', 'Launch.lua', 'Modules/Calcs.lua', 'lua51.dll']) {
    if (!names.has(must)) throw new Error(`Path of Building's file list has no ${must}.`);
  }
  return files;
}

/**
 * The manifest.xml to keep with a copy of those files. It names a branch and
 * platform as an installed PoB's does: without them PoB takes itself for a
 * developer's checkout.
 */
export function localManifest(version: string, files: PobFile[]): string {
  const lines = files.map((f) => `\t<File name="${f.name.replaceAll(' ', '{space}')}" sha1="${f.sha1}" />`);
  return ["<?xml version='1.0' encoding='utf-8'?>", '<PoBVersion>', `\t<Version number="${version}" platform="win32" branch="master" />`, ...lines, '</PoBVersion>', ''].join('\n');
}
