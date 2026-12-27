import { clipboard, dialog, type BrowserWindow } from 'electron';
import { copyFile, readdir, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { themeById, type OverlayTheme } from '../core/appearance';
import {
  aiInstructions,
  customTheme,
  PICTURE_MAX,
  readThemeFile,
  THEME_PICTURE,
  themeGuide,
  themeIdOf,
  writeThemeFile,
  type CustomTheme,
  type ThemeFile,
} from '../core/custom-themes';
import { readStyleJson, styleFileName } from '../core/style-file';
import type { OwnThemes } from '../shared/appearance-ipc';
import { log } from './logger';
import { StyleFolder } from './style-folder';

/** Text this long on the clipboard isn't a theme. */
const PASTE_MAX = 200_000;

/**
 * The player's own overlay themes, from the files in styles/overlay/ in the
 * data folder. Files saved there by anything (the Appearance page, an editor,
 * an AI agent) are taken in as they change, and what the app made of them goes
 * to _check.json beside them.
 */
export class OverlayThemes {
  private readonly folder: StyleFolder;
  private list: CustomTheme[] = [];
  /** Pictures in the folder and their addresses. */
  private pictures: Record<string, string> = {};
  /** One look or change at a time. */
  private work: Promise<unknown> = Promise.resolve();

  /** `changed`: a theme or picture is new, different or gone. */
  constructor(
    dir: string,
    private readonly changed: () => void,
  ) {
    this.folder = new StyleFolder({ dir, guide: themeGuide(), changed: () => void this.look(), also: THEME_PICTURE });
  }

  get themes(): OverlayTheme[] {
    return this.list.map((t) => t.theme);
  }

  get state(): OwnThemes {
    return { themes: this.list, pictures: this.pictures };
  }

  /** Makes the folder with its guide, for agents to find, and reads what is there. */
  async start(): Promise<void> {
    try {
      await this.folder.ready();
    } catch (err) {
      log.warn(`Overlay themes: could not make ${this.folder.dir}`, err);
    }
    await this.look();
  }

  close(): void {
    this.folder.close();
  }

  /** Reads the folder again. */
  look(): Promise<void> {
    return this.queue(() => this.read());
  }

  /** A new theme that starts as a copy of this one (built in or the player's own). Returns its id. */
  create(from: string): Promise<string> {
    return this.queue(async () => {
      const own = this.list.find((t) => t.id === from);
      const base = themeById(from);
      const content: ThemeFile = own
        ? { ...own.content, name: `${own.content.name} copy` }
        : { name: `My ${base.name}`, basedOn: base.id, colors: {} };
      return this.add(content.name, writeThemeFile(content));
    });
  }

  save(id: string, content: unknown): Promise<void> {
    return this.queue(async () => {
      const file = this.fileOf(id);
      // From a renderer: read like a file, so only good values are kept.
      const checked = readThemeFile(JSON.stringify(content), file).content;
      if (!checked) return;
      await this.folder.save(file, writeThemeFile(checked));
      await this.read();
    });
  }

  /** Moves the file to the recycle bin. Returns the built-in it was based on. */
  remove(id: string): Promise<string> {
    return this.queue(async () => {
      const file = this.fileOf(id);
      const base = themeById(this.list.find((t) => t.file === file)?.content.basedOn ?? '').id;
      await this.folder.remove(file);
      await this.read();
      return base;
    });
  }

  /** Saves the theme on the clipboard: a file's text, or an AI's answer with one in it. As it came, so its mistakes show on its card. */
  paste(): Promise<{ id: string } | { error: string }> {
    return this.queue(async () => {
      const text = await clipboard.readText();
      const json = text.length > PASTE_MAX ? { error: '' } : readStyleJson(text);
      const { content } = 'raw' in json ? readThemeFile(JSON.stringify(json.raw), 'pasted.json') : { content: null };
      if (!content || !('raw' in json) || (json.raw.name === undefined && !Object.keys(content.colors).length)) {
        const why = 'error' in json && text.includes('{') && json.error ? ` ${json.error}` : '';
        return { error: `There is no theme on the clipboard.${why} Copy the whole theme file or the AI's whole answer first.` };
      }
      return { id: await this.add(content.name === 'pasted' ? 'My theme' : content.name, JSON.stringify(json.raw, null, 2) + '\n') };
    });
  }

  async copy(id: string): Promise<void> {
    const theme = this.list.find((t) => t.id === id);
    if (theme) await clipboard.writeText(writeThemeFile(theme.content));
  }

  async copyInstructions(): Promise<void> {
    await clipboard.writeText(aiInstructions(this.folder.dir));
  }

  open(): Promise<void> {
    return this.folder.open();
  }

  /** Lets the player choose a picture and copies it into the folder. Returns its name there, or null. */
  async choosePicture(parent: BrowserWindow | undefined): Promise<{ file: string } | { error: string } | null> {
    const options = { title: 'Choose a picture', properties: ['openFile' as const], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] };
    const { filePaths } = await (parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options));
    const from = filePaths[0];
    if (!from) return null;
    if (!THEME_PICTURE.test(from)) return { error: 'Choose a PNG, JPG or WebP picture.' };
    if ((await stat(from)).size > PICTURE_MAX) return { error: `That picture is over ${PICTURE_MAX / 1024 / 1024} MB.` };
    return this.queue(async () => {
      await this.folder.ready();
      if (resolve(dirname(from)) === resolve(this.folder.dir)) return { file: basename(from) };
      const ext = extname(from).toLowerCase();
      const taken = (await readdir(this.folder.dir)).filter((f) => f.toLowerCase().endsWith(ext)).map((f) => f.slice(0, -ext.length) + '.json');
      const file = styleFileName(basename(from, extname(from)), taken).replace(/\.json$/, ext);
      await copyFile(from, join(this.folder.dir, file));
      await this.read();
      return { file };
    });
  }

  private async add(name: string, text: string): Promise<string> {
    const file = styleFileName(name, (await this.folder.list()).map((f) => f.file));
    await this.folder.save(file, text);
    await this.read();
    return themeIdOf(file);
  }

  private fileOf(id: string): string {
    const theme = this.list.find((t) => t.id === id);
    if (!theme) throw new Error(`No theme ${id}`);
    return theme.file;
  }

  private async read(): Promise<void> {
    const pictures = await this.findPictures();
    const url = (file: string): string | null => pictures[file] ?? null;
    const list = (await this.folder.list()).map(({ file, text }) => customTheme(file, text, url, this.list.find((t) => t.file === file)));
    await this.folder.report(list.map((t) => ({ file: t.file, ok: !t.stale, problems: t.problems, notes: t.notes })));
    if (JSON.stringify([list, pictures]) === JSON.stringify([this.list, this.pictures])) return;
    this.list = list;
    this.pictures = pictures;
    this.changed();
  }

  /** Each picture's address has its time in it, so a changed one is loaded again. */
  private async findPictures(): Promise<Record<string, string>> {
    const found: Record<string, string> = {};
    for (const name of (await readdir(this.folder.dir).catch(() => [])).filter((n) => THEME_PICTURE.test(n))) {
      const path = join(this.folder.dir, name);
      const info = await stat(path).catch(() => null);
      if (info?.isFile() && info.size <= PICTURE_MAX) found[name] = `${pathToFileURL(path).href}?v=${Math.round(info.mtimeMs)}`;
    }
    return found;
  }

  private queue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.work.then(job);
    this.work = run.catch(() => undefined);
    return run;
  }
}
