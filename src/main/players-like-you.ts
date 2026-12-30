import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { WebContents } from 'electron';
import { parseItem } from '../core/item/parser';
import type { ParsedItem } from '../core/item/types';
import { SURVEY_SCRIPT, readListScript, type PageSurvey } from '../core/pob/players-page-script';
import {
  TRY_FROM,
  NINJA_BUILDS,
  anointPrice,
  bestLines,
  dpsFloor,
  hasMod,
  modLines,
  modName,
  modTone,
  namesToPlan,
  ninjaLeague,
  planPlayers,
  playersSkills,
  playersUrl,
  priceText,
  readPlayersPage,
  readPlayersUrl,
  searchedName,
  slotFoot,
  standardUniques,
  tryNote,
  usageList,
  verdict,
  whole,
  type Candidate,
  type PlayersGroup,
  type PlayersPage,
  type PlayersPlan,
  type PlayersSkill,
  type PlayersTarget,
  type PlayersTry,
  type SlotAnswer,
  type SlotLine,
  type SlotScene,
  type UsageList,
} from '../core/pob/players';
import { baseClass, pobItemText } from '../core/pob/item';
import { itemArt } from '../core/pob/item-art';
import { supportGemArt, supportIcon } from '../core/pob/gem-art';
import type { PriceChecker } from '../core/pricing/price-checker';
import { buildSearchQuery } from '../core/pricing/query-builder';
import type { PricingContext, SearchDraft } from '../core/pricing/types';
import type { PlayersGroupKind, PlayersGroupView, PlayersOpen, PlayersPick, PlayersRow, PlayersSlotView, PlayersStatLine, PlayersView, SkillOption, UrlResult } from '../shared/trade-market-ipc';
import type { AppWindow } from './hosted-page';
import { log } from './logger';
import { NINJA_PARTITION, ninjaSession } from './ninja-page';
import { ninjaCharacter } from './pob-sources';
import type { PobEngine } from './pob-engine/engine';

/**
 * The Path of Building page's "Players like you" tab: poe.ninja's builds page
 * in a view of its own, which the player opens and the app reads (only what's
 * on it: no request of ours, nothing of their poe.ninja session), then each
 * popular thing the build doesn't have tried on it by Path of Building, and
 * the best stats for each gear slot. The rules and words are core/pob/players.ts.
 */

/** The reader's scripts run beside the page's own, not among them. */
const WORLD = 1021;
/** Rows are read down to this share of the players. */
const READ_TO = 2;
/** How long poe.ninja may take to show its lists (its page asks for them after it loads). */
const PAGE_WAIT_MS = 45_000;
/** Groups kept between sessions: one for each class and skill, newest first. */
const KEEP = 8;
/** Results kept, by build and skill, so going back to one is instant. */
const RESULTS = 6;

/** The build the page has loaded, as this tab needs it. */
export interface PlayersBuild {
  xml: string;
  /** Changes with every change to the build. */
  key: string;
  /** Ascendancy, or the class without one. */
  className: string;
  level: number;
  /** "Trapwright": the character or file it came from. */
  label: string;
  skills?: SkillOption[];
  /** The league in the poe.ninja link the build came from. */
  league?: string;
  /** That link, when it's a character's page. */
  page?: string;
  /** When it was loaded, when that's known. */
  loadedAt?: number;
}

export interface PlayersHost {
  pob?: PobEngine;
  build(): PlayersBuild | undefined;
  /** What stands in the way of Path of Building's numbers, if anything. */
  engineTrouble(): string | undefined;
  context(): Promise<PricingContext>;
  checker(): PriceChecker;
  /** A trade site address that runs a search, in the league on show. */
  tradeUrl(query: Record<string, unknown>, league: string): string;
  send(view: PlayersView): void;
  openExternal(url: string): Promise<void>;
  dataDir: string;
  /** poe.ninja's address (tests have a page of their own). */
  ninja?: string;
}

/** What's kept for one class and skill. */
interface Group {
  id: string;
  ahead?: PlayersPage;
  everyone?: PlayersPage;
  /** The filters last asked for, so opening the page again asks for the same. */
  weapons?: string;
  leftOut: string[];
}

/** Path of Building's answers for one build and target. */
interface Results {
  plan: PlayersPlan;
  /** The names the plan was asked about. */
  asked: string;
  tries: Map<string, PlayersTry | { failed: string }>;
  slots?: { slot: string; name?: string; type?: string; base?: string; rarity?: string; unique?: boolean }[];
  slotAnswers: Map<string, SlotAnswer | { failed: string }>;
}

interface Prices {
  league: string;
  at: number;
  uniques: { name: string; base: string; value: number; icon?: string }[];
  items: { name: string; type: string; value: number; image?: string }[];
  chaos?: number;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/^.*?:\d+: /, '');
const candidateKey = (c: Candidate) => `${c.ask?.kind}|${c.name}|${c.ask?.everywhere ? 1 : 0}`;
const targetId = (t: PlayersTarget) => `${t.group}:${t.skill}:${t.statSet ?? ''}`;

/** poe.ninja names a weapon setup by its two types; the ones it was seen to name just as Path of Building does. */
const WEAPON_TYPES = new Set(['Bow', 'Quiver', 'Wand', 'Sword', 'Shield', 'Crossbow', 'Spear', 'Staff', 'Focus', 'Sceptre']);

export class PlayersLikeYou {
  private seq = 0;
  private groups: Group[] = [];
  private readonly results = new Map<string, Results>();
  /** The skill picked here ("10:1"); else the build's main one. */
  private skill?: string;
  /** The part measured, by skill id ("10:1" -> "10:1:3"). */
  private readonly parts = new Map<string, string>();
  private guest?: WebContents;
  private page?: PlayersView['page'];
  private pageKind: PlayersGroupKind = 'ahead';
  /** Counts reads, so one overtaken by another page stops. */
  private reading = 0;
  private lastRead = '';
  private progress?: PlayersView['progress'];
  private slotProgress?: PlayersView['slotProgress'];
  private wantSlots = false;
  private engineProblem?: string;
  /** The work going on (its key): asked again, it isn't started twice. */
  private working?: string;
  private job = 0;
  private prices?: Prices;
  /** The poe.ninja page of the character last loaded from there: the player's own, as far as the app knows. */
  private me?: string;
  private readonly file: string;
  private readonly ninja: string;

  constructor(private readonly host: PlayersHost) {
    this.file = join(host.dataDir, 'players-like-you.json');
    this.ninja = host.ninja ?? NINJA_BUILDS;
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as { groups?: unknown[]; me?: unknown };
      if (typeof raw.me === 'string' && this.characterAt(raw.me, 'https://poe.ninja')) this.me = raw.me;
      for (const g of (raw.groups ?? []) as Partial<Group>[]) {
        if (typeof g?.id !== 'string') continue;
        const ahead = this.kept(g.ahead);
        const everyone = this.kept(g.everyone);
        this.groups.push({
          id: g.id,
          ...(ahead ? { ahead } : {}),
          ...(everyone ? { everyone } : {}),
          ...(typeof g.weapons === 'string' ? { weapons: g.weapons } : {}),
          leftOut: Array.isArray(g.leftOut) ? g.leftOut.filter((n): n is string => typeof n === 'string').slice(0, 12) : [],
        });
      }
    } catch {
      // Nothing kept yet.
    }
  }

  /** A page kept from before; not one that was a search for a single name (some were, until 2026-12-30). */
  private kept(raw: unknown): PlayersPage | undefined {
    const page = readPlayersPage(raw);
    return page && !searchedName(readPlayersUrl(page.url, this.ninja)) ? page : undefined;
  }

  // ------------------------------------------------------------ the player's own character

  private characterAt(url: string, base = this.ninja): { name: string } | undefined {
    try {
      const u = new URL(url);
      return u.origin === new URL(base).origin ? ninjaCharacter(u) : undefined;
    } catch {
      return undefined;
    }
  }

  /** Where the player's own character is on poe.ninja: its page when it's known, else the builds page to search it on. */
  private mine(build: PlayersBuild | undefined): PlayersView['mine'] {
    const page = build?.page ?? this.me;
    const who = page && this.characterAt(page, 'https://poe.ninja');
    if (page && who) return { url: page, name: who.name };
    const league = build?.league ?? (this.prices ? ninjaLeague(this.prices.league) : undefined);
    return { url: league ? `https://poe.ninja/poe2/builds/${encodeURIComponent(league)}` : 'https://poe.ninja/poe2/builds' };
  }

  // ------------------------------------------------------------ the poe.ninja page

  /** The one <webview> the Path of Building page may have: poe.ninja's builds page, sandboxed, with nothing of the app in it. */
  attach(win: AppWindow): void {
    win.webContents.on('will-attach-webview', (event, prefs, params) => {
      delete prefs.preload;
      prefs.nodeIntegration = false;
      prefs.nodeIntegrationInSubFrames = false;
      prefs.contextIsolation = true;
      prefs.sandbox = true;
      prefs.webSecurity = true;
      prefs.partition = NINJA_PARTITION;
      ninjaSession();
      if (!readPlayersUrl(params.src ?? '', this.ninja)) {
        log.warn(`Players like you: refused a webview for ${params.src}`);
        event.preventDefault();
      }
    });
    win.webContents.on('did-attach-webview', (_e, guest) => this.attachGuest(guest));
  }

  private attachGuest(guest: WebContents): void {
    this.guest = guest;
    guest.setAudioMuted(true);
    const elsewhere = (url: string) => {
      if (/^https:\/\//.test(url)) void this.host.openExternal(url);
    };
    guest.setWindowOpenHandler(({ url }) => {
      elsewhere(url);
      return { action: 'deny' };
    });
    guest.on('will-navigate', (event, url) => {
      if (this.isNinja(url)) return;
      event.preventDefault();
      elsewhere(url);
    });
    guest.on('did-fail-load', (_e, code, description, _url, isMainFrame) => {
      // -3 is a load the page itself stopped (a new address took over).
      if (isMainFrame && code !== -3) this.pageStep('failed', `poe.ninja didn\u2019t open (${description || code}). Check your connection, then try again.`);
    });
    guest.on('did-navigate', () => this.pageMoved());
    // Its filters change the address without a new load.
    guest.on('did-navigate-in-page', (_e, _url, isMainFrame) => {
      if (isMainFrame) this.pageMoved();
    });
    guest.once('destroyed', () => {
      if (this.guest !== guest) return;
      this.guest = undefined;
      this.reading++;
    });
  }

  private isNinja(url: string): boolean {
    try {
      return new URL(url).origin === new URL(this.ninja).origin;
    } catch {
      return false;
    }
  }

  private pageStep(step: NonNullable<PlayersView['page']>['step'], text: string, character?: { url: string; name: string }): void {
    this.page = { kind: this.pageKind, step, message: text, ...(character ? { character } : {}) };
    this.push();
  }

  /** The page shows another address: read it once its lists are there. */
  private pageMoved(): void {
    const guest = this.guest;
    if (!guest) return;
    const url = guest.getURL();
    if (url === this.lastRead) return;
    this.lastRead = url;
    void this.read(guest, ++this.reading, url);
  }

  private async read(guest: WebContents, turn: number, url: string): Promise<void> {
    const gone = () => turn !== this.reading || guest.isDestroyed();
    const run = <T>(code: string) => guest.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]) as Promise<T>;
    const shown = readPlayersUrl(url, this.ninja);
    const build = this.host.build();
    const who = this.characterAt(url);
    if (who) {
      this.pageStep('character', `This is ${who.name}\u2019s own page. Is it you? Load it as your build, or go back to the other players.`, { url: `https://poe.ninja${new URL(url).pathname}`, name: who.name });
      return;
    }
    if (!shown || !build) {
      this.pageStep('failed', 'This isn\u2019t the builds page. Go back to it, and pick a class and a main skill.');
      return;
    }
    const skill = this.picked(build)?.name ?? '';
    if (shown.className !== build.className || shown.skill !== skill) {
      this.pageStep('failed', `This page is for other players. Set the class to ${build.className} and the main skill to ${skill} to compare with them.`);
      return;
    }
    const name = searchedName(shown);
    if (name) {
      this.pageStep('name', `This is a search for \u201c${name}\u201d, not a group to compare with. Click your character to load it as your build, or take the name off to read the page.`);
      return;
    }
    this.pageStep('loading', 'Waiting for poe.ninja\u2019s lists...');
    const dimensions = ['items', `linkedgems-${skill}`, 'allskills', 'anointed', 'weaponmode'];
    try {
      let survey: PageSurvey | undefined;
      let last = '';
      // The page fills in after it loads, and again after each filter: read once it stands still.
      for (const until = Date.now() + PAGE_WAIT_MS; Date.now() < until; ) {
        await new Promise((r) => setTimeout(r, 500));
        if (gone()) return;
        const now = await run<PageSurvey>(SURVEY_SCRIPT);
        const seen = JSON.stringify(now);
        const there = now?.players !== null && (now?.lists ?? []).some((l) => l.dimension === 'items');
        if (now?.players === 0) {
          this.pageStep('failed', 'poe.ninja has no players in this group. Take a filter off the page, or start from less DPS.');
          return;
        }
        if (there && seen === last) {
          survey = now;
          break;
        }
        last = seen;
      }
      if (gone()) return;
      if (!survey) {
        this.pageStep('failed', 'poe.ninja\u2019s lists didn\u2019t show up. If the page asks something, answer it there, then press Read again.');
        return;
      }
      const lists: UsageList[] = [];
      for (const [i, dimension] of dimensions.entries()) {
        const there = survey.lists.find((l) => l.dimension.toLowerCase() === dimension.toLowerCase());
        if (!there) continue;
        this.pageStep('reading', `Reading ${there.title || dimension} (${i + 1} of ${dimensions.length})...`);
        let got = await run<{ rows: UsageList['rows']; complete: boolean }>(readListScript(dimension, READ_TO));
        // A list that stalled gets one more go.
        if (!got.complete && !gone()) got = await run(readListScript(dimension, READ_TO));
        if (gone()) return;
        lists.push({ dimension, title: there.title, rows: got.rows, complete: got.complete });
      }
      const page = readPlayersPage({ url, players: survey.players, at: Date.now(), lists });
      if (!page || !usageList(page, 'items').length) {
        this.pageStep('failed', 'The lists on this page couldn\u2019t be read. poe.ninja may have changed: tell the app\u2019s maker.');
        return;
      }
      const group = this.group(build, skill);
      group[this.pageKind] = page;
      const weapons = shown.other.find(([k]) => k === 'weaponmode')?.[1];
      if (weapons) group.weapons = weapons;
      else delete group.weapons;
      group.leftOut = shown.leftOut;
      this.save();
      this.pageStep('read', `Read ${page.players.toLocaleString('en-GB')} players.`);
      this.start();
    } catch (err) {
      if (gone()) return;
      log.warn('Players like you: reading the page failed', err);
      this.pageStep('failed', 'The page couldn\u2019t be read. Press Read again.');
    }
  }

  /** The page's address for a group, with what's asked changed. */
  async open(raw: unknown): Promise<UrlResult> {
    const ask = (raw && typeof raw === 'object' ? raw : {}) as Partial<PlayersOpen>;
    const build = this.host.build();
    const picked = build && this.picked(build);
    if (!build || !picked) return { ok: false, message: 'Load a build first.' };
    const kind: PlayersGroupKind = ask.kind === 'everyone' ? 'everyone' : 'ahead';
    // The first page asked for starts at the build's own DPS and weapons, which Path of Building is still working out.
    this.start();
    for (let i = 0; i < 200 && !this.currentResults(build)?.slots && !this.engineProblem && this.working; i++) await new Promise((r) => setTimeout(r, 100));
    const group = this.group(build, picked.name);
    if (typeof ask.weapons === 'string') {
      if (ask.weapons) group.weapons = ask.weapons.slice(0, 80);
      else delete group.weapons;
    } else if (group.weapons === undefined && !group.ahead) {
      const own = this.ownWeapons();
      if (own) group.weapons = own;
    }
    if (Array.isArray(ask.leftOut)) group.leftOut = ask.leftOut.filter((n): n is string => typeof n === 'string').slice(0, 12);
    const listed = this.currentResults(build)?.plan.listed;
    const start = typeof ask.minDps === 'number' && ask.minDps >= 0 ? ask.minDps : (this.keptDps(group) ?? dpsFloor(listed ?? 0));
    const q: PlayersGroup = {
      league: build.league ?? ninjaLeague((await this.league()) ?? 'Standard'),
      className: build.className,
      skill: picked.name,
      leftOut: group.leftOut,
      other: group.weapons ? [['weaponmode', group.weapons]] : [],
      ...(kind === 'ahead' && start ? { minDps: start } : {}),
    };
    this.pageKind = kind;
    this.lastRead = '';
    this.page = { kind, step: 'loading', message: 'Opening poe.ninja...' };
    this.push();
    return { ok: true, url: playersUrl(q, this.ninja) };
  }

  private keptDps(group: Group): number | undefined {
    return group.ahead ? readPlayersUrl(group.ahead.url, this.ninja)?.minDps : undefined;
  }

  /** "Bow / Quiver", as poe.ninja lists it, for weapons whose names are the same there. */
  private ownWeapons(): string | undefined {
    const build = this.host.build();
    const slots = build && this.currentResults(build)?.slots;
    const hand = slots?.find((s) => s.slot.startsWith('Weapon 1'))?.type;
    const off = slots?.find((s) => s.slot.startsWith('Weapon 2'))?.type;
    return hand && off && WEAPON_TYPES.has(hand) && WEAPON_TYPES.has(off) ? `${hand} / ${off}` : undefined;
  }

  closed(): PlayersView {
    this.page = undefined;
    this.reading++;
    this.lastRead = '';
    return this.view();
  }

  /** Reads the page on show again (it was read before its lists were all there, or it asked something first). */
  readAgain(): PlayersView {
    this.lastRead = '';
    this.pageMoved();
    return this.view();
  }

  // ------------------------------------------------------------ what's picked

  private picked(build: PlayersBuild): PlayersSkill | undefined {
    const skills = playersSkills(build.skills ?? []);
    return skills.find((s) => s.id === this.skill) ?? skills.find((s) => s.main);
  }

  pick(raw: unknown): PlayersView {
    const pick = (raw && typeof raw === 'object' ? raw : {}) as { skill?: unknown; target?: unknown };
    const build = this.host.build();
    if (build && typeof pick.skill === 'string' && build.skills?.some((s) => s.id === pick.skill)) this.skill = pick.skill;
    if (build && typeof pick.target === 'string') {
      const now = this.picked(build);
      if (now && this.plans.get(this.planKey(build, now))?.targets.some((t) => targetId(t) === pick.target)) this.parts.set(now.id, pick.target);
    }
    return this.view();
  }

  private group(build: PlayersBuild, skill: string): Group {
    const id = `${build.className}|${skill}`;
    let group = this.groups.find((g) => g.id === id);
    if (group) this.groups = [group, ...this.groups.filter((g) => g !== group)];
    else {
      group = { id, leftOut: [] };
      this.groups = [group, ...this.groups].slice(0, KEEP);
    }
    return group;
  }

  private save(): void {
    void writeFile(this.file, JSON.stringify({ version: 1, groups: this.groups, ...(this.me ? { me: this.me } : {}) }), 'utf8').catch((err: unknown) => log.warn('Players like you: could not keep what was read', err));
  }

  // ------------------------------------------------------------ Path of Building's answers

  /** Plans by build and skill: which parts there are to measure. */
  private readonly plans = new Map<string, PlayersPlan>();

  private planKey(build: PlayersBuild, skill: PlayersSkill): string {
    return `${build.key}|${skill.id}`;
  }

  private currentTarget(build: PlayersBuild): PlayersTarget | undefined {
    const skill = this.picked(build);
    const plan = skill && this.plans.get(this.planKey(build, skill));
    if (!skill || !plan) return undefined;
    const wanted = this.parts.get(skill.id);
    return plan.targets.find((t) => targetId(t) === wanted) ?? [...plan.targets].sort((a, b) => b.dps - a.dps)[0];
  }

  private currentResults(build: PlayersBuild): Results | undefined {
    const target = this.currentTarget(build);
    return target && this.results.get(`${build.key}|${targetId(target)}`);
  }

  /** The tab is on show, or something it shows changed: works out what isn't yet. */
  view(): PlayersView {
    const page = this.host.build()?.page;
    if (page && page !== this.me) {
      this.me = page;
      this.save();
    }
    this.start();
    return this.draw();
  }

  slots(): PlayersView {
    this.wantSlots = true;
    return this.view();
  }

  private start(): void {
    const build = this.host.build();
    const pob = this.host.pob;
    const skill = build && this.picked(build);
    if (!build || !pob || !skill || this.host.engineTrouble()) return;
    const group = this.groups.find((g) => g.id === `${build.className}|${skill.name}`);
    const key = [build.key, skill.id, this.parts.get(skill.id) ?? '', group?.ahead?.at ?? 0, group?.everyone?.at ?? 0, this.wantSlots].join('|');
    if (this.working === key) return;
    this.working = key;
    void this.work(++this.job, build, pob, skill, group);
  }

  private async work(job: number, build: PlayersBuild, pob: PobEngine, skill: PlayersSkill, group: Group | undefined): Promise<void> {
    const stale = () => job !== this.job;
    this.engineProblem = undefined;
    this.progress = undefined;
    this.slotProgress = undefined;
    try {
      const [g, n] = skill.id.split(':').map(Number) as [number, number];
      const planKey = this.planKey(build, skill);
      let first = this.plans.get(planKey);
      if (!first) {
        first = await pob.playersPlan(build.xml, { group: g, skill: n });
        this.plans.set(planKey, first);
        for (const old of this.plans.keys()) if (this.plans.size > 12) this.plans.delete(old);
      }
      if (stale()) return;
      const target = this.currentTarget(build);
      if (!target) {
        this.engineProblem = `Path of Building gives ${skill.name} no damage to measure. Pick another skill.`;
        this.push();
        return;
      }
      const key = `${build.key}|${targetId(target)}`;
      const names = group?.ahead ? namesToPlan(group.ahead, skill.name) : { uniques: [], supports: [], anoints: [] };
      const asked = JSON.stringify(names);
      let results = this.results.get(key);
      if (!results || results.asked !== asked) {
        const plan = await pob.playersPlan(build.xml, { group: g, skill: n, target, ...names });
        if (stale()) return;
        results = { plan, asked, tries: results?.tries ?? new Map(), slotAnswers: results?.slotAnswers ?? new Map(), ...(results?.slots ? { slots: results.slots } : {}) };
        this.results.delete(key);
        this.results.set(key, results);
        for (const old of this.results.keys()) if (this.results.size > RESULTS) this.results.delete(old);
      }
      results.slots ??= (await pob.playersSlots(build.xml, target)).slots;
      if (stale()) return;
      this.push();
      void this.fetchPrices().then(() => this.push());
      if (group?.ahead) {
        const { candidates } = planPlayers(group.ahead, results.plan, skill.name, group.everyone);
        const todo = candidates.filter((c) => c.ask && !results.tries.has(candidateKey(c)));
        for (const [i, c] of todo.entries()) {
          this.progress = { done: i, total: todo.length };
          this.push();
          const answer = await pob.playersTry(build.xml, { target, ...c.ask! }).catch((err: unknown) => ({ failed: message(err) }));
          if (stale()) return;
          results.tries.set(candidateKey(c), answer);
        }
        this.progress = undefined;
        this.push();
      }
      if (this.wantSlots) {
        const todo = results.slots.filter((s) => !s.unique && s.rarity !== 'UNIQUE' && !results.slotAnswers.has(s.slot));
        for (const [i, s] of todo.entries()) {
          this.slotProgress = { done: i, total: todo.length };
          this.push();
          const answer = await pob.playersSlot(build.xml, target, s.slot).catch((err: unknown) => ({ failed: message(err) }));
          if (stale()) return;
          results.slotAnswers.set(s.slot, answer);
        }
        this.slotProgress = undefined;
        this.push();
      }
    } catch (err) {
      if (stale()) return;
      log.warn('Players like you: Path of Building could not work it out', err);
      this.engineProblem = message(err);
      this.progress = undefined;
      this.slotProgress = undefined;
      // Asked again, it tries again.
      this.working = undefined;
      this.push();
    }
  }

  // ------------------------------------------------------------ prices

  private async league(): Promise<string | undefined> {
    try {
      return (await this.host.context()).league;
    } catch {
      return undefined;
    }
  }

  /** Uniques, lineage gems and emotions, from poe.ninja's economy lists (their API for apps). */
  private async fetchPrices(): Promise<void> {
    try {
      const ctx = await this.host.context();
      if (this.prices?.league === ctx.league && Date.now() - this.prices.at < 15 * 60_000) return;
      const [uniques, catalog] = await Promise.all([ctx.market?.uniquePrices?.(ctx.league).catch(() => []), ctx.market?.catalog?.(ctx.league).catch(() => undefined)]);
      this.prices = { league: ctx.league, at: Date.now(), uniques: uniques ?? [], items: catalog?.items ?? [], ...(catalog?.rates.chaos ? { chaos: catalog.rates.chaos } : {}) };
    } catch (err) {
      log.warn('Players like you: no prices', err);
    }
  }

  private priceOf(c: Candidate, plan: PlayersPlan): { value?: number; icon?: string } {
    const p = this.prices;
    if (c.kind === 'unique' || c.kind === 'jewel') {
      const all = p?.uniques.filter((u) => u.name === c.name) ?? [];
      const base = plan.uniques[c.name]?.base;
      const hit = all.find((u) => u.base === base) ?? [...all].sort((a, b) => a.value - b.value)[0];
      const icon = hit?.icon ?? (base ? itemArt(base, c.name) : undefined);
      return { ...(hit ? { value: hit.value } : {}), ...(icon ? { icon } : {}) };
    }
    if (c.kind === 'anoint') {
      const recipe = plan.anoints[c.name]?.recipe;
      const value = recipe && p ? anointPrice(recipe, p.items.filter((i) => i.type === 'Delirium')) : undefined;
      return value === undefined ? {} : { value };
    }
    const gem = c.kind === 'lineage' ? p?.items.find((i) => i.type === 'LineageSupportGems' && i.name === c.name) : undefined;
    const icon = supportIcon(c.name) ?? gem?.image ?? supportGemArt(c.name);
    return { ...(gem ? { value: gem.value } : {}), ...(icon ? { icon } : {}) };
  }

  // ------------------------------------------------------------ what the page shows

  private push(): void {
    this.host.send(this.draw());
  }

  private groupView(page: PlayersPage | undefined): PlayersGroupView | undefined {
    if (!page) return undefined;
    const g = readPlayersUrl(page.url, this.ninja);
    const weapons = g?.other.find(([k]) => k === 'weaponmode')?.[1];
    return {
      players: page.players,
      at: page.at,
      ...(g?.minDps ? { minDps: g.minDps } : {}),
      ...(weapons ? { weapons } : {}),
      leftOut: g?.leftOut ?? [],
      other: (g?.other ?? []).filter(([k]) => k !== 'weaponmode').map(([k, v]) => `${k}: ${v}`),
      missing: page.lists.filter((l) => !l.complete).map((l) => l.title || l.dimension),
    };
  }

  private draw(): PlayersView {
    const view: PlayersView = { seq: ++this.seq, state: 'ready', skills: [], targets: [], silent: [], weapons: [], uniques: [], rows: [], owned: [], ...(this.page ? { page: this.page } : {}) };
    const build = this.host.build();
    view.mine = this.mine(build);
    if (!build) return { ...view, state: 'no-build' };
    const trouble = this.host.engineTrouble() ?? (build.skills ? undefined : 'Path of Building is reading the build...');
    const skill = this.picked(build);
    view.skills = playersSkills(build.skills ?? []).map((s) => ({ id: s.id, name: s.name, ...(s.via ? { via: s.via } : {}) }));
    if (trouble || !skill) return { ...view, state: 'engine', message: trouble ?? 'This build has no skill to compare.' };
    view.skill = skill.id;
    const plan = this.plans.get(this.planKey(build, skill));
    const target = this.currentTarget(build);
    view.who = { className: build.className, level: build.level, label: build.label, skill: skill.name, ...(plan?.listed ? { listed: plan.listed } : {}), ...(build.loadedAt ? { loadedAt: build.loadedAt } : {}) };
    view.targets = (plan?.targets ?? []).map((t) => ({ id: targetId(t), name: t.part ?? t.name }));
    if (target) {
      view.target = targetId(target);
      view.measured = target.part ? `the ${target.name} ${target.part.toLowerCase()}` : target.name;
    }
    if (this.engineProblem) view.message = this.engineProblem;
    const group = this.groups.find((g) => g.id === `${build.className}|${skill.name}`);
    const ahead = this.groupView(group?.ahead);
    const everyone = this.groupView(group?.everyone);
    if (ahead) view.ahead = ahead;
    if (everyone) view.everyone = everyone;
    const results = this.currentResults(build);
    if (group?.ahead) {
      view.weapons = usageList(group.ahead, 'weaponmode').filter((r) => r.percent >= 1);
      // With a weapon picked the list only has that one: the page of everyone may have the rest.
      if (view.weapons.length < 2 && group.everyone) view.weapons = usageList(group.everyone, 'weaponmode').filter((r) => r.percent >= 1);
    }
    if (results) {
      view.silent = results.plan.silent;
      if (results.plan.rage) view.rage = true;
      if (group?.ahead) this.drawRows(view, group, results, skill.name);
      this.drawSlots(view, results);
    }
    if (this.progress) view.progress = this.progress;
    if (this.slotProgress) view.slotProgress = this.slotProgress;
    return view;
  }

  private drawRows(view: PlayersView, group: Group, results: Results, skill: string): void {
    const { candidates, owned } = planPlayers(group.ahead!, results.plan, skill, group.everyone);
    view.owned = owned;
    view.standard = standardUniques(group.ahead!, results.plan);
    view.uniques = usageList(group.ahead!, 'items').filter((r) => r.percent >= TRY_FROM && results.plan.uniques[r.name] && !results.plan.worn[r.name]);
    view.rows = candidates.map((c): PlayersRow => {
      const got = c.ask && results.tries.get(candidateKey(c));
      const answer = got && !('failed' in got) ? got : undefined;
      const { value, icon } = this.priceOf(c, results.plan);
      const row: PlayersRow = {
        name: c.name,
        kind: c.kind,
        label: c.label,
        ahead: c.ahead,
        note: answer ? tryNote(c, answer) : got && 'failed' in got ? got.failed : (c.untried ?? ''),
        verdict: verdict(c, answer, value),
      };
      if (c.everyone !== undefined) row.everyone = c.everyone;
      if (icon) row.icon = icon;
      if (value !== undefined) row.price = priceText(value, this.prices?.chaos);
      if (c.ask && !got) row.waiting = true;
      if (answer) {
        row.boss = whole(answer.boss);
        row.map = whole(answer.map);
      }
      return row;
    });
  }

  private drawSlots(view: PlayersView, results: Results): void {
    if (!results.slots) return;
    const label = (s: { slot: string; type?: string }) => (s.slot.startsWith('Weapon') && s.type ? s.type : s.slot);
    view.uniqueSlots = results.slots.filter((s) => s.unique).map((s) => ({ label: label(s), item: s.name ?? '' }));
    view.slots = results.slots
      .filter((s) => !s.unique)
      .map((s): PlayersSlotView => {
        const got = results.slotAnswers.get(s.slot);
        const out: PlayersSlotView = { slot: s.slot, label: label(s), ...(s.name ? { item: s.name } : {}), ...(s.rarity ? { rarity: s.rarity } : {}) };
        if (!got) return { ...out, waiting: true };
        if ('failed' in got) return { ...out, error: got.failed };
        const mods = got.mods ?? [];
        const lines = (scene: SlotScene | undefined): PlayersStatLine[] =>
          bestLines(scene).map((l) => ({ text: modName(l), tone: modTone(l), gain: l.gain, have: hasMod(mods, l), ...(l.from ? { from: l.from } : {}) }));
        const sum = (scene: SlotScene | undefined) => (scene && !scene.none ? { yours: scene.yours, best: scene.best, room: Math.max(0, scene.room) } : { yours: 0, best: 0, room: 0 });
        return {
          ...out,
          boss: sum(got.boss),
          map: sum(got.map),
          lines: { boss: lines(got.boss), map: lines(got.map) },
          foot: { boss: slotFoot(mods, bestLines(got.boss)), map: slotFoot(mods, bestLines(got.map)) },
        };
      });
  }

  // ------------------------------------------------------------ one like it on trade

  /** A search for an item with most of a slot's best stats, on any base of its kind. */
  async trade(rawSlot: unknown, fight: unknown): Promise<UrlResult> {
    const build = this.host.build();
    const results = build && this.currentResults(build);
    const got = typeof rawSlot === 'string' ? results?.slotAnswers.get(rawSlot) : undefined;
    if (!got || 'failed' in got || !got.base) return { ok: false, message: 'That slot isn\u2019t worked out yet.' };
    const best = bestLines(fight === 'boss' ? got.boss : got.map);
    if (!best.length) return { ok: false, message: 'There\u2019s no damage stat to search for on that slot.' };
    try {
      const item = bestItem(got.base, best);
      const draft = await this.host.checker().draft(item, { statMinPercent: 70, exactMins: false });
      if (draft.kind !== 'search') return { ok: false, message: 'That item trades on the currency exchange, not as a listing.' };
      askForMost(draft);
      const ctx = await this.host.context();
      return { ok: true, url: this.host.tradeUrl(buildSearchQuery(draft) as unknown as Record<string, unknown>, ctx.league) };
    } catch (err) {
      log.warn('Players like you: no search for the best stats', err);
      return { ok: false, message: `Couldn\u2019t make a search for it (${message(err)}).` };
    }
  }
}

/** A slot's best stats as an item, for the price checker to find on the trade site. */
export function bestItem(base: string, best: SlotLine[]): ParsedItem {
  const text = ['Rarity: RARE', 'Best Stats', base, 'Item Level: 82', 'Implicits: 0', ...best.flatMap(modLines)].join('\n');
  const itemClass = baseClass(base);
  return parseItem(pobItemText(text, itemClass ? { itemClass } : {}));
}

/** Every stat asked for, on any base, and half of them needed: a listing with all six would be a mirror's price. */
export function askForMost(draft: SearchDraft): void {
  // What the checker adds up itself (open prefixes, totals) isn't one of the stats.
  for (const s of draft.stats) s.enabled = s.source !== 'pseudo';
  for (const p of draft.properties ?? []) p.enabled = false;
  if (draft.base) draft.base.enabled = false;
  const on = draft.stats.filter((s) => s.enabled);
  // A stat that rolls twice, once desecrated, is one on the trade site: the search takes it off the count again.
  const n = new Set(on.map((s) => s.id)).size;
  if (n > 2) {
    draft.statCount = Math.max(2, Math.ceil(n / 2)) + on.length - n;
    draft.statCountTyped = true;
  }
}
