import { shell } from 'electron';
import { watch, type FSWatcher } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { log } from './logger';

/** What the app made of one style file: written to _check.json for whoever wrote the file to read. */
export interface StyleCheck {
  file: string;
  /** The style can be used, maybe without the parts named in problems. */
  ok: boolean;
  problems: string[];
  /** Things that work but may not be meant, such as text that is hard to read. */
  notes?: string[];
}

export interface StyleFile {
  file: string;
  text: string;
}

export interface StyleFolderOptions {
  dir: string;
  /** AGENTS.md: how to write a style, for people and AI agents. Rewritten when it differs from the file, so it always describes this version of the app. */
  guide: string;
  /** Style files were added, changed or removed: once for a burst of changes. */
  changed: () => void;
  /** Other files a style uses (a theme's picture): a change to one counts too. */
  also?: RegExp;
}

/** A file this big isn't a style. */
const FILE_MAX = 256 * 1024;
/** A burst of folder events is one change (ms). */
const BURST_MS = 200;
const GUIDE = 'AGENTS.md';
const CHECK = '_check.json';

/** The bare name of a style file: no folders, nothing Windows refuses. Names starting with "_" or "." are the app's own. */
export function isStyleFileName(name: string): boolean {
  return /^[^\\/:*?"<>|\u0000-\u001f._][^\\/:*?"<>|\u0000-\u001f]*\.json$/i.test(name) && name.length <= 120;
}

/**
 * A folder of the player's own styles (overlay themes, loot filter styles):
 * one JSON file each, written by the app's editor, by hand or by the player's
 * AI agent, and picked up as soon as it is saved. The app puts the guide
 * beside them as AGENTS.md (CLAUDE.md points to it), which coding agents read
 * by themselves. What a style holds is its owner's business
 * (src/core/style-file.ts has the parts they share).
 */
export class StyleFolder {
  private watcher: FSWatcher | null = null;
  private burst?: ReturnType<typeof setTimeout>;
  private closed = false;

  constructor(private readonly opts: StyleFolderOptions) {
    // Not made here: without a folder there is nothing to watch yet.
    void stat(opts.dir).then(
      () => this.watch(),
      () => undefined,
    );
  }

  get dir(): string {
    return this.opts.dir;
  }

  /** Makes the folder and its guide if they are missing, and watches it. */
  async ready(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await this.keep(GUIDE, this.opts.guide);
    await this.keep('CLAUDE.md', `@${GUIDE}\n`);
    this.watch();
  }

  /** Every style file with its text, by name. Empty without the folder. */
  async list(): Promise<StyleFile[]> {
    let names: string[];
    try {
      names = await readdir(this.dir);
    } catch {
      return [];
    }
    const files: StyleFile[] = [];
    for (const file of names.filter(isStyleFileName).sort((a, b) => a.localeCompare(b))) {
      try {
        const info = await stat(join(this.dir, file));
        if (!info.isFile() || info.size > FILE_MAX) continue;
        files.push({ file, text: (await readFile(join(this.dir, file), 'utf8')).replace(/^\uFEFF/, '') });
      } catch (err) {
        // Gone since, or held by whatever is writing it: its next change brings it back.
        log.warn(`Styles: could not read ${file}`, err);
      }
    }
    return files;
  }

  async save(file: string, text: string): Promise<void> {
    const path = this.path(file);
    await this.ready();
    await writeFile(path, text, 'utf8');
  }

  /** To the recycle bin, so a style deleted by mistake can be had back. */
  async remove(file: string): Promise<void> {
    await shell.trashItem(this.path(file));
  }

  /** Shows the folder in Explorer. */
  async open(): Promise<void> {
    await this.ready();
    const error = await shell.openPath(this.dir);
    if (error) throw new Error(error);
  }

  /** Writes what became of each style to _check.json, after every look: an agent has no other way to see it. */
  async report(checks: StyleCheck[]): Promise<void> {
    const styles = checks.map(({ file, ok, problems, notes = [] }) => ({ file, ok, problems, notes }));
    const text = JSON.stringify({ checkedAt: new Date().toISOString(), styles }, null, 2) + '\n';
    // Without the folder there is nobody to tell.
    await writeFile(join(this.dir, CHECK), text, 'utf8').catch(() => undefined);
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.burst);
    this.watcher?.close();
    this.watcher = null;
  }

  private path(file: string): string {
    if (!isStyleFileName(file)) throw new Error(`Not a style file name: ${file}`);
    return join(this.dir, file);
  }

  private async keep(name: string, text: string): Promise<void> {
    const path = join(this.dir, name);
    if ((await readFile(path, 'utf8').catch(() => null)) !== text) await writeFile(path, text, 'utf8');
  }

  private watch(): void {
    if (this.watcher || this.closed) return;
    try {
      this.watcher = watch(this.dir, (_event, name) => {
        const counts = name === null || isStyleFileName(name) || !!this.opts.also?.test(name);
        if (!counts) return;
        clearTimeout(this.burst);
        this.burst = setTimeout(() => this.opts.changed(), BURST_MS);
      });
      // The folder was deleted or moved: ready() makes and watches a new one.
      this.watcher.on('error', () => {
        this.watcher?.close();
        this.watcher = null;
      });
    } catch (err) {
      log.warn(`Styles: could not watch ${this.dir}`, err);
    }
  }
}
