import { app } from 'electron';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { inflateSync } from 'node:zlib';
import type { LocalBuild } from '../shared/trade-market-ipc';

/**
 * Where Path of Building (PoE2) builds come from: the build files in PoB's
 * own folder, a build code (what PoB's Share button copies), a pobb.in or
 * pastebin link, or a poe.ninja character page.
 */

/** The build's XML, and what it came from. */
export interface LoadedBuild {
  xml: string;
  /** "poe.ninja: Trapwright", "pobb.in", "PoB: Duskwalker", "Build code". */
  label: string;
  /** Item art by the game's item id or by name and base (poe.ninja has it; PoB doesn't). */
  icons?: Map<string, string>;
  /** The poe.ninja character page it was copied from, to load it again. */
  page?: string;
}

export class BuildSourceError extends Error {
  override name = 'BuildSourceError';
}

/** PoB (PoE2) keeps builds in Documents\Path of Building (PoE2)\Builds unless its settings name another folder. */
export async function buildsFolder(): Promise<string> {
  const home = join(app.getPath('documents'), 'Path of Building (PoE2)');
  try {
    // Only the buildPath setting is read: the file holds sign-in tokens too, which are left alone.
    const settings = await readFile(join(home, 'Settings.xml'), 'utf8');
    const custom = /<Misc\b[^>]*\bbuildPath="([^"]+)"/.exec(settings)?.[1];
    if (custom) return resolve(custom.replace(/&amp;/g, '&').replace(/&apos;/g, "'"));
  } catch {
    // No settings: the default folder.
  }
  return join(home, 'Builds');
}

/** Build files in PoB's folder (and one level of sub folders), newest first. */
export async function listLocalBuilds(folder: string, max = 80): Promise<LocalBuild[]> {
  const out: LocalBuild[] = [];
  const walk = async (dir: string, depth: number) => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory() && depth < 1) await walk(path, depth + 1);
      else if (entry.isFile() && /\.xml$/i.test(entry.name)) {
        try {
          const info = await stat(path);
          out.push({ file: path, name: relative(folder, path).replace(/\.xml$/i, '').split(sep).join('/'), modified: info.mtimeMs });
        } catch {
          // Gone since the listing.
        }
      }
    }
  };
  await walk(folder, 0);
  return out.sort((a, b) => b.modified - a.modified).slice(0, max);
}

/** A build file, only from inside PoB's builds folder (the path comes from a web page). */
export async function readLocalBuild(folder: string, file: string): Promise<LoadedBuild> {
  const full = resolve(file);
  const root = resolve(folder);
  if (!full.toLowerCase().startsWith(root.toLowerCase() + sep) || !/\.xml$/i.test(full)) {
    throw new BuildSourceError("That file isn't in Path of Building's builds folder.");
  }
  const xml = await readFile(full, 'utf8');
  return { xml, label: `PoB: ${relative(root, full).replace(/\.xml$/i, '')}` };
}

/** A build code: URL-safe base64 of the zlib-compressed XML. */
export function decodeBuildCode(code: string): string {
  const clean = code.trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]+=*$/.test(clean) || clean.length < 20) throw new BuildSourceError("That doesn't look like a Path of Building code.");
  try {
    const xml = inflateSync(Buffer.from(clean, 'base64')).toString('utf8');
    if (!xml.includes('<PathOfBuilding')) throw new Error('not a build');
    return xml;
  } catch {
    throw new BuildSourceError("That code didn't open as a Path of Building build. Copy it again with PoB's Share > Generate.");
  }
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** The parts of a poe.ninja character address: /poe2/builds/<league>/character/<account>/<name> or /poe2/profile/<account>/<league>/character/<name>. */
export function ninjaCharacter(url: URL): { account: string; league: string; name: string } | undefined {
  const parts = url.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  if (parts[0] !== 'poe2') return undefined;
  if (parts[1] === 'builds' && parts[3] === 'character' && parts[4] && parts[5]) return { league: parts[2]!, account: parts[4], name: parts[5] };
  if (parts[1] === 'profile' && parts[4] === 'character' && parts[2] && parts[3] && parts[5]) return { account: parts[2], league: parts[3], name: parts[5] };
  return undefined;
}

/** poe.ninja's inventory ids, as PoB names the slots. */
type NinjaItem = { itemData?: { id?: unknown; icon?: unknown; name?: unknown; typeLine?: unknown; baseType?: unknown } };

/** Item art from poe.ninja's character model, by the game's item id and by "name|base". */
export function ninjaIcons(model: Record<string, unknown>): Map<string, string> {
  const icons = new Map<string, string>();
  for (const key of ['items', 'flasks', 'jewels']) {
    const list = Array.isArray(model[key]) ? (model[key] as NinjaItem[]) : [];
    for (const entry of list) {
      const d = entry?.itemData;
      if (!d || typeof d.icon !== 'string' || !/^https:\/\//.test(d.icon)) continue;
      if (typeof d.id === 'string') icons.set(d.id, d.icon);
      const name = typeof d.name === 'string' ? d.name : '';
      const base = typeof d.baseType === 'string' ? d.baseType : typeof d.typeLine === 'string' ? d.typeLine : '';
      if (base) icons.set(`${name}|${base}`, d.icon);
      if (typeof d.typeLine === 'string') icons.set(`|${d.typeLine}`, d.icon);
    }
  }
  // Skill gems, supports included: "gem|<name>", for Compare's skill panel.
  const skills = Array.isArray(model.skills) ? (model.skills as { allGems?: { name?: unknown; itemData?: NinjaItem['itemData'] }[] }[]) : [];
  for (const skill of skills) {
    for (const gem of Array.isArray(skill?.allGems) ? skill.allGems : []) {
      const icon = gem?.itemData?.icon;
      const name = typeof gem?.name === 'string' ? gem.name : typeof gem?.itemData?.typeLine === 'string' ? gem.itemData.typeLine : '';
      if (name && typeof icon === 'string' && /^https:\/\//.test(icon)) icons.set(`gem|${name.toLowerCase()}`, icon);
    }
  }
  return icons;
}

/** What the player copied on a poe.ninja character page. */
export interface NinjaCopy {
  code: string;
  /** The page it was copied on. */
  page: string;
  /** The character as the page got it, for its items' pictures. */
  model?: Record<string, unknown>;
}

/** Shows a poe.ninja page and waits for the player to press its "Copy PoB code" button. */
export type NinjaReader = (pageUrl: string) => Promise<NinjaCopy>;

/** The poe.ninja page to open for a link: a character's own page rebuilt from its parts, or the builds page to find one on. */
export function ninjaPageUrl(url: URL): string | undefined {
  const who = ninjaCharacter(url);
  const parts = url.pathname.split('/').filter(Boolean);
  if (!who) return parts[0] === 'poe2' && parts[1] === 'builds' ? `https://poe.ninja${url.pathname}${url.search}` : undefined;
  const e = encodeURIComponent;
  return parts[1] === 'builds'
    ? `https://poe.ninja/poe2/builds/${e(who.league)}/character/${e(who.account)}/${e(who.name)}`
    : `https://poe.ninja/poe2/profile/${e(who.account)}/${e(who.league)}/character/${e(who.name)}`;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isCode = (v: unknown): v is string => typeof v === 'string' && /^\s*[\w+/-]{40,}=*\s*$/.test(v);

/**
 * What one of poe.ninja's answers about a character has in it: its Path of
 * Building code, the character itself, or both. The character's page gets the
 * two apart (the code once its copy button is pressed, seen 2026-12-30); the
 * code has also come inside the character and as plain text.
 */
export function ninjaAnswer(text: string): { code?: string; model?: Record<string, unknown> } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  if (isCode(json)) return { code: json.trim() };
  if (!isRecord(json)) return {};
  const model = isRecord(json.charModel) ? json.charModel : json;
  const code = [json.export, model.pathOfBuildingExport].find(isCode);
  return { ...(code ? { code } : {}), ...(Array.isArray(model.items) ? { model } : {}) };
}

/**
 * A character's build from poe.ninja, copied by the player on its page.
 * poe.ninja's character API isn't for apps (poe.ninja/docs/api), so the app
 * asks it for nothing: the page opens where the player sees it, and the build
 * is what their press of its "Copy PoB code" button brought.
 */
async function fromNinja(url: URL, readNinja: NinjaReader): Promise<LoadedBuild> {
  const page = ninjaPageUrl(url);
  if (!page) throw new BuildSourceError("That poe.ninja page isn't a PoE2 character. Open the character on poe.ninja and copy its address.");
  const got = await readNinja(page);
  const who = ninjaCharacter(new URL(got.page));
  return {
    xml: decodeBuildCode(got.code),
    label: who ? `poe.ninja: ${who.name}` : 'poe.ninja',
    ...(who ? { page: got.page } : {}),
    ...(got.model ? { icons: ninjaIcons(got.model) } : {}),
  };
}

/** What a pasted link is fetched with. */
export interface BuildFetchers {
  fetchImpl: Fetch;
  userAgent: string;
  readNinja: NinjaReader;
}

/**
 * A build from pasted text: a poe.ninja, pobb.in or pastebin link, a build
 * code, or the XML itself.
 */
export async function loadPastedBuild(text: string, { fetchImpl, userAgent, readNinja }: BuildFetchers): Promise<LoadedBuild> {
  const input = text.trim();
  if (!input) throw new BuildSourceError('Paste a poe.ninja character link, a pobb.in link or a PoB code.');
  if (input.startsWith('<')) {
    if (!input.includes('<PathOfBuilding')) throw new BuildSourceError("That isn't a Path of Building build.");
    return { xml: input, label: 'Pasted build' };
  }
  let url: URL | undefined;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    url = undefined;
  }
  // A code has no dots or slashes in it; anything with a host is a link.
  if (url && /\./.test(url.hostname) && /[./]/.test(input)) {
    const host = url.hostname.replace(/^www\./, '');
    if (host === 'poe.ninja') return fromNinja(url, readNinja);
    if (host === 'pobb.in') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      if (!id) throw new BuildSourceError("That pobb.in link has no build in it.");
      const res = await fetchImpl(`https://pobb.in/${encodeURIComponent(id)}/raw`, { headers: { 'User-Agent': userAgent } });
      if (!res.ok) throw new BuildSourceError(`pobb.in answered ${res.status}.`);
      return { xml: decodeBuildCode(await res.text()), label: `pobb.in/${id}` };
    }
    if (host === 'pastebin.com') {
      const id = url.pathname.split('/').filter(Boolean).pop();
      if (!id) throw new BuildSourceError("That pastebin link has no build in it.");
      const res = await fetchImpl(`https://pastebin.com/raw/${encodeURIComponent(id)}`, { headers: { 'User-Agent': userAgent } });
      if (!res.ok) throw new BuildSourceError(`pastebin answered ${res.status}.`);
      return { xml: decodeBuildCode(await res.text()), label: `pastebin/${id}` };
    }
    throw new BuildSourceError('Links from poe.ninja, pobb.in and pastebin work. For anything else, paste the PoB code.');
  }
  return { xml: decodeBuildCode(input), label: 'Build code' };
}
