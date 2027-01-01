/**
 * The dashboard window: feature tiles on the left; on the right the in-game
 * tools as pictures (how-to.ts) over this play session's stats, or a
 * settings page (Keybinds, General). Talks to main through window.dashboard
 * (src/shared/dashboard-ipc.ts). Main sends fresh state every few seconds
 * and on new log lines; the clocks tick here in between.
 */
import { classArt, classArtCss } from '../../core/class-art';
import { FEATURE_GROUPS, isViewId, tileIcon, waystoneArt, type FeatureId, type FeatureTile, type ViewId } from '../../core/dashboard';
import { gbPerHour, RECORD_PRESETS, recordPreset } from '../../core/maps';
import { inGameTools } from '../../core/in-game-tools';
import { formatAmount, priceIn, UNIT_SHORT } from '../../core/pricing/exchange-lookup';
import { KEYBIND_GROUPS, type HotkeyId, type KeybindRow } from '../../core/keybinds';
import { formatApprox, formatClock, formatDuration, formatTimeOfDay, formatXp } from '../../core/session/format';
import { xpToNext } from '../../core/session/xp';
import type { CharacterStats, SessionSnapshot, SessionStats, ZoneKind } from '../../core/session';
import type { UpdateBanner } from '../../core/update-status';
import type { DashboardBridge, DashboardState, MapsPreview, MapsSettings, MapsState } from '../../shared/dashboard-ipc';
import { el, makeButton } from './dom';
import { artImage, closeHowTo, needsWelcome, openHowTo, toolCards } from './how-to';
import { MapLibrary } from './map-library';
import { MontagePanel } from './montage-panel';

declare global {
  interface Window {
    dashboard: DashboardBridge;
  }
}

const api = window.dashboard;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let state: DashboardState | null = null;
/** When `state` arrived: running clocks add the time since. */
let receivedAt = Date.now();
let tilesKey = '';
let charactersKey = '';
let settingsKey = '';
let updateKey = '';
let toolsKey = '';
/** The welcome has been looked at this run (shown or not). */
let welcomed = false;
/** Art URLs that didn't load (offline, or the trade site moved them): they aren't asked for again. */
const failedArt = new Set<string>();

// ---------------------------------------------------------------- helpers

/** A number with its label; `tip` explains it on hover, `icon` stands by it. */
function stat(label: string, value: string, tip?: string, sub?: string, icon?: keyof typeof LINE_ICONS): HTMLElement {
  const box = el('div', 'stat');
  if (icon) {
    box.classList.add('with-icon');
    box.append(lineIcon(icon, 22));
  }
  box.append(el('span', 'stat-label', label), el('span', 'stat-value', value));
  if (sub) box.append(el('span', 'stat-sub', sub));
  if (tip) box.title = tip;
  return box;
}

const ZONE_LABELS: Record<ZoneKind, string> = {
  map: 'Maps',
  hideout: 'Hideout',
  town: 'Towns',
  campaign: 'Campaign',
  other: 'Other areas',
};

const KIND_NAMES: Record<ZoneKind, string> = {
  map: 'Map',
  hideout: 'Hideout',
  town: 'Town',
  campaign: 'Campaign',
  other: 'Area',
};

/** The trade site's art for a Currency Exchange id ("waystone-16"), unless it failed to load. */
function artUrl(id: string): string | undefined {
  const url = state?.art[id];
  return url && !failedArt.has(url) ? url : undefined;
}

/** An item picture; if it fails to load, it just goes. */
function artImg(url: string, cls: string): HTMLImageElement {
  const img = el('img', cls);
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  img.addEventListener('error', () => {
    failedArt.add(url);
    img.remove();
  });
  img.src = url;
  return img;
}

// ---------------------------------------------------------------- feature tiles

function renderTiles(tiles: FeatureTile[], page: string): void {
  const key = JSON.stringify([tiles, page]);
  if (key === tilesKey) return;
  tilesKey = key;
  const box = $('tiles');
  box.replaceChildren(
    homeButton(page === 'home'),
    ...FEATURE_GROUPS.map((g) => {
      const section = el('section', 'tile-group');
      section.dataset.group = g.id;
      const head = el('div', 'tile-group-head');
      head.append(el('h2', undefined, g.name));
      const list = el('div', 'tiles');
      list.append(...tiles.filter((t) => t.group === g.id).map((t) => tileButton(t, t.id === page)));
      section.append(head, list);
      return section;
    }),
  );
}

/** A rail button: its icon and name, or the icon alone while the rail is collapsed. */
function railButton(id: FeatureId | 'home', name: string, cls: string, active: boolean, key = '', wip = false): HTMLButtonElement {
  const tile = el('button', `tile${cls}${active ? ' active' : ''}${wip ? ' wip' : ''}`);
  tile.type = 'button';
  tile.setAttribute('aria-label', `${name}${wip ? ', work in progress' : ''}${key ? ` (${key})` : ''}`);
  if (active) tile.setAttribute('aria-current', 'page');
  const icon = el('img', 'tile-icon');
  icon.src = tileIcon(id);
  icon.alt = '';
  icon.draggable = false;
  // The rail is redrawn when a page opens: decoded with it, the icons don't blink.
  icon.decoding = 'sync';
  const text = el('span', 'tile-text');
  text.append(el('span', 'tile-name', name));
  // Work in progress: a small tag after the name (a dot on the collapsed rail).
  if (wip) text.append(el('span', 'wip-tag', 'WIP'));
  if (key) text.append(el('span', 'keycap', key));
  tile.append(icon, text);
  return tile;
}

/** The way back to the session stats while an app's page shows. */
function homeButton(active: boolean): HTMLButtonElement {
  const tile = railButton('home', 'Dashboard', ' home', active);
  tile.dataset.feature = 'home';
  tile.title = 'Dashboard: this session, your character and maps';
  tile.addEventListener('click', () => void api.home().then(apply));
  return tile;
}

/** A page's heading: its icon from the rail, and its name. */
function pageHeading(id: FeatureId, name: string): HTMLElement[] {
  const icon = el('img', 'view-icon');
  icon.src = tileIcon(id);
  icon.alt = '';
  icon.draggable = false;
  icon.decoding = 'sync';
  return [icon, el('h1', undefined, name)];
}

function tileButton(t: FeatureTile, active: boolean): HTMLButtonElement {
  const tile = railButton(t.id, t.name, t.unavailable ? ' unavailable' : '', active, t.key, t.wip);
  tile.dataset.feature = t.id;
  tile.title = t.unavailable ? `${t.name}: not in this version yet` : `${t.name}${t.wip ? ' (work in progress)' : ''}: ${t.blurb}`;
  if (t.unavailable) tile.setAttribute('aria-disabled', 'true');
  tile.addEventListener('click', () => {
    if (!t.unavailable) void api.launch(t.id).then(apply);
  });
  return tile;
}

// ---------------------------------------------------------------- in-game tools

/** The tools that have a key, as the Keybinds page has them now. */
function currentTools(s: DashboardState): ReturnType<typeof inGameTools> {
  return inGameTools(Object.fromEntries(s.keybinds.map((k) => [k.id, k.accelerator])) as Record<HotkeyId, string>);
}

/** The how-to on a tool, or the welcome without one. */
function showHowTo(start?: string): void {
  if (!state) return;
  openHowTo({
    tools: currentTools(state),
    tiles: state.tiles,
    ...(start ? { start } : {}),
    launch: (id) => void api.launch(id).then(apply),
  });
}

function renderTools(s: DashboardState): void {
  const tools = currentTools(s);
  const key = JSON.stringify(tools);
  if (key === toolsKey) return;
  toolsKey = key;
  $('tools').replaceChildren(...toolCards(tools, showHowTo));
  $('tools-card').hidden = !tools.length;
}

// ---------------------------------------------------------------- session

/** Nothing played yet, or no log to read it from: a picture and what to do, in place of empty cards. */
function renderNoSession(): void {
  const s = state!;
  const box = $('no-session');
  const missing = !s.logPath;
  const text = el('div', 'no-session-text');
  if (s.loading) text.append(el('strong', undefined, "Reading the game's log..."));
  else if (missing) {
    text.append(
      el('strong', undefined, 'Where is Path of Exile 2?'),
      el('span', undefined, 'Pick Client.txt in the logs folder of the game.'),
      makeButton('Find it...', chooseLog, 'btn primary'),
    );
  } else text.append(el('strong', undefined, 'Play Path of Exile 2'), el('span', undefined, 'Your time, maps and levels show up here.'));
  box.replaceChildren(artImage('camp', 'no-session-art'), text);
}

/** Milliseconds since the state arrived, while the game runs. */
function live(): number {
  return state?.snapshot.running ? Math.max(0, Date.now() - receivedAt) : 0;
}

function renderGamePill(snap: SessionSnapshot): void {
  const pill = $('game');
  const afk = snap.session?.afkNow;
  pill.className = `game-pill${snap.running ? (afk ? ' afk' : ' on') : ''}`;
  pill.textContent = snap.running ? (afk ? 'In game, AFK' : 'In game') : 'Game not running';
}

function renderSession(snap: SessionSnapshot): void {
  const s = snap.session;
  $('no-session').hidden = !!s;
  $('session-card').hidden = !s;
  $('maps-card').hidden = !s;
  $('character-card').hidden = !s && !snap.character;
  if (!s) {
    renderNoSession();
    return;
  }
  const extra = live();
  const button = $<HTMLButtonElement>('new-session');
  const note = $('session-note');
  const clock = $('clock');
  const label = $('clock-label');
  $('session-title').textContent = snap.running ? 'This session' : 'Last session';
  button.hidden = !snap.running;
  button.textContent = s.reset ? 'Count from launch' : 'New session';
  button.title = s.reset
    ? `Count from when the game started (${formatTimeOfDay(s.gameStart)}) again.`
    : 'Restart the counters from now, without restarting the game.';
  note.textContent = s.reset ? `Counting since ${formatTimeOfDay(s.start)} (game started ${formatTimeOfDay(s.gameStart)})` : '';

  clock.textContent = formatClock(s.durationMs + extra);
  clock.className = snap.running ? 'clock' : 'clock off';
  label.textContent = snap.running
    ? `${s.partial ? 'At least since' : 'Since'} ${formatTimeOfDay(s.start)}`
    : `${formatTimeOfDay(s.start)} to ${formatTimeOfDay(s.end)}, ${dayWord(s.end)}`;

  renderZone(snap, s, extra);

  const ticking = snap.running && !s.afkNow && !!s.zone ? extra : 0;
  const maps = s.maps.length;
  $('stats').replaceChildren(
    stat('Maps', String(maps), undefined, undefined, 'map'),
    stat('Average map', s.avgMapMs ? formatDuration(s.avgMapMs) : '-', 'Over finished maps', undefined, 'clock'),
    stat('Deaths', String(s.deaths), undefined, undefined, 'skull'),
  );
  $('stats-more').replaceChildren(
    stat('Playing', formatDuration(s.activeMs + ticking), 'Time in zones, not away from the keyboard'),
    stat('Away', formatDuration(s.afkMs + (s.afkNow ? extra : 0)), 'Away from the keyboard (AFK)'),
    stat('Maps an hour', s.mapsPerHour ? s.mapsPerHour.toFixed(1) : '-'),
  );

  const kinds = (Object.keys(ZONE_LABELS) as ZoneKind[]).filter((k) => s.zones[k] > 0 || (s.zone?.kind === k && extra > 0));
  const zoneMs = (k: ZoneKind) => s.zones[k] + (s.zone?.kind === k ? extra : 0);
  const total = kinds.reduce((a, k) => a + zoneMs(k), 0) || 1;
  $('zone-bar').replaceChildren(
    ...kinds.map((k) => {
      const seg = el('span', `k-${k}`);
      seg.style.width = `${(zoneMs(k) / total) * 100}%`;
      return seg;
    }),
  );
  $('zone-legend').replaceChildren(
    ...kinds.map((k) => {
      const item = el('span');
      item.append(el('i', `k-${k}`), `${ZONE_LABELS[k]} `, el('b', undefined, formatDuration(zoneMs(k))));
      return item;
    }),
  );

  const t = snap.today;
  const today = $('today');
  today.replaceChildren(
    'Today ',
    el('b', undefined, formatDuration(t.playedMs + extra)),
    ' \u00b7 ',
    el('b', undefined, String(t.maps)),
    t.maps === 1 ? ' map' : ' maps',
    ' \u00b7 ',
    el('b', undefined, String(t.levels)),
    t.levels === 1 ? ' level' : ' levels',
  );
}

function renderZone(snap: SessionSnapshot, s: SessionStats, extra: number): void {
  const box = $('zone');
  if (!snap.running) {
    box.replaceChildren(el('div', 'zone-name', 'Game closed'), el('div', 'zone-meta', 'Stats are from the last time you played.'));
    return;
  }
  const z = s.zone;
  if (!z) {
    box.replaceChildren(el('div', 'zone-name', 'Character select'), el('div', 'zone-meta', 'Or loading into the game.'));
    return;
  }
  const meta = el('div', 'zone-meta', `${KIND_NAMES[z.kind]} \u00b7 level ${z.areaLevel} \u00b7 ${formatDuration(snap.now - z.since + extra)}`);
  meta.title = `${KIND_NAMES[z.kind]}, area level ${z.areaLevel}, here for that long`;
  const name = el('div', 'zone-name', z.name);
  const stone = z.kind === 'map' ? artUrl(waystoneArt(z.areaLevel)) : undefined;
  if (stone) name.prepend(artImg(stone, 'waystone'));
  if (z.xpPercent !== undefined) {
    meta.append(' \u00b7 ');
    meta.append(el('span', z.xpPercent >= 100 ? 'ok' : 'warn', z.xpPercent >= 100 ? 'Full XP' : `~${z.xpPercent}% XP`));
  }
  box.replaceChildren(name, meta);
}

function dayWord(time: number): string {
  const d = new Date(time);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'today';
  if (d.toDateString() === yesterday.toDateString()) return 'yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
}

// ---------------------------------------------------------------- character

/**
 * The character's class or ascendancy painting: a round portrait by the
 * name and a faded copy behind the card. Both are kept between redraws
 * (the card redraws every second) and only show once the sheet has loaded.
 */
const portrait = el('div', 'char-portrait');
portrait.setAttribute('aria-hidden', 'true');
let portraitUrl = '';
let portraitReady = false;

function setClassArt(characterClass: string | undefined): void {
  const backdrop = $('char-backdrop');
  const art = classArt(characterClass);
  const wanted = art && !failedArt.has(art.url) ? art : undefined;
  const key = wanted?.url ?? '';
  if (key === portraitUrl) return;
  portraitUrl = key;
  portraitReady = false;
  backdrop.classList.remove('shown');
  if (!wanted) return;
  for (const [node, zoom] of [
    [portrait, 1.3],
    [backdrop, 1],
  ] as const) {
    const css = classArtCss(wanted, zoom);
    node.style.backgroundImage = `url("${wanted.url}")`;
    node.style.backgroundSize = css.size;
    node.style.backgroundPosition = css.position;
  }
  const probe = new Image();
  probe.addEventListener('load', () => {
    if (portraitUrl !== key) return;
    portraitReady = true;
    backdrop.classList.add('shown');
    if (state) renderCharacter(state.snapshot);
  });
  probe.addEventListener('error', () => failedArt.add(wanted.url));
  probe.src = wanted.url;
}

function renderCharacterPicker(snap: SessionSnapshot, picked: string): void {
  const key = JSON.stringify([snap.characters.map((c) => [c.name, c.level, c.characterClass]), picked, snap.character?.name]);
  if (key === charactersKey) return;
  charactersKey = key;
  const select = $<HTMLSelectElement>('character');
  const auto = el('option', undefined, snap.character?.auto ? `Automatic (${snap.character.name})` : 'Automatic');
  auto.value = '';
  select.replaceChildren(
    auto,
    ...snap.characters.map((c) => {
      const o = el('option', undefined, `${c.name}, ${c.characterClass} ${c.level}`);
      o.value = c.name;
      return o;
    }),
  );
  select.value = snap.characters.some((c) => c.name === picked) ? picked : '';
  select.hidden = !snap.characters.length;
}

function renderCharacter(snap: SessionSnapshot): void {
  const body = $('character-body');
  const c = snap.character;
  setClassArt(c?.characterClass);
  if (!c) {
    body.replaceChildren(el('p', 'empty', state?.loading ? "Reading the game's log..." : 'Shows after your next level-up.'));
    return;
  }
  const extra = snap.running && snap.session && !snap.session.afkNow && snap.session.zone ? live() : 0;
  const top = el('div', 'char-top');
  top.append(el('span', 'char-name', c.name), el('span', 'char-class', c.characterClass));
  if (c.levelsGained > 0) top.append(el('span', 'gain', `+${c.levelsGained} this session`));
  const hero = el('div', 'char-hero');
  if (portraitReady) hero.append(portrait);
  hero.append(top, el('span', 'char-level', `Level ${c.level}`));
  const parts: HTMLElement[] = [hero];
  if (c.guessed) {
    parts.push(
      el(
        'p',
        'guess-note',
        'Not you? Pick your character above.',
      ),
    );
  }

  if (c.level >= 100) {
    parts.push(el('p', 'empty', 'Level 100: nothing left to gain.'));
  } else if (c.xpPerHour && c.progress !== undefined && c.nextLevelMs !== undefined) {
    // Experience since the last refresh, at the measured rate.
    const gainedNow = (c.xpPerHour * extra) / 3_600_000;
    const progress = Math.min(0.99, c.progress + gainedNow / xpToNext(c.level));
    const nextMs = Math.max(0, c.nextLevelMs - extra);
    const bar = el('div', 'progress');
    bar.title = 'An estimate: the game logs no experience numbers, so it is measured between level-ups.';
    const track = el('div', 'progress-track');
    const fill = el('div', 'progress-fill estimate');
    fill.style.width = `${Math.round(progress * 1000) / 10}%`;
    track.append(fill);
    const meta = el('div', 'progress-meta');
    meta.append(
      el('span', undefined, `~${Math.round(progress * 100)}% to level ${c.level + 1}`),
      el('span', undefined, nextMs >= 60_000 ? `~${formatApprox(nextMs)} to go` : 'Any moment'),
    );
    bar.append(track, meta);
    parts.push(bar);
    const stats = el('div', 'char-stats');
    stats.append(
      stat('XP per hour', formatXp(c.xpPerHour), rateTip(c.rateLevels)),
      stat('XP this session', c.sessionXp !== undefined ? `~${formatXp(c.sessionXp + gainedNow)}` : '-', 'Estimated'),
      lastLevel(c),
    );
    parts.push(stats);
  } else if (c.xpPerHour && c.stale && c.sinceLevelMs !== undefined && c.levelMs !== undefined) {
    const note = el('p', 'empty', 'XP per hour is back at your next level-up.');
    note.title =
      `${formatApprox(c.sinceLevelMs)} of play since level ${c.level}, and a level has been taking about ${formatApprox(c.levelMs)}, ` +
      'so some of that play was likely on another character.';
    parts.push(note);
    const stats = el('div', 'char-stats');
    stats.append(
      stat('XP per hour', formatXp(c.xpPerHour), rateTip(c.rateLevels)),
      stat('Time per level', formatApprox(c.levelMs), 'At that rate'),
      lastLevel(c),
    );
    parts.push(stats);
  } else {
    parts.push(el('p', 'empty', 'XP per hour shows after two level-ups.'));
  }
  body.replaceChildren(...parts);
}

function rateTip(levels: number | undefined): string {
  return `Over the last ${levels === 1 ? 'level' : `${levels ?? 0} levels`}`;
}

/** How long the last level took, or when it came when that's not known. Earlier levels are in its tooltip. */
function lastLevel(c: CharacterStats): HTMLElement {
  const last = c.levelUps[0];
  const tip = c.levelUps
    .slice(0, 8)
    .map((l) => `Level ${l.level} at ${formatTimeOfDay(l.time)} ${dayWord(l.time)}${l.tookMs ? `, took ${formatApprox(l.tookMs)}` : ''}`)
    .join('\n');
  return last?.tookMs
    ? stat(`Level ${last.level} took`, formatApprox(last.tookMs), tip)
    : stat('Level reached', formatTimeOfDay(c.reachedAt), tip || dayWord(c.reachedAt));
}

// ---------------------------------------------------------------- maps

function renderMaps(snap: SessionSnapshot): void {
  const box = $('maps');
  const s = snap.session;
  if (!s || !s.maps.length) {
    box.replaceChildren(el('p', 'empty', s ? 'No maps yet.' : ''));
    return;
  }
  const extra = live();
  const table = el('table', 'maps-table');
  const head = el('tr');
  head.append(el('th', undefined, 'Map'), el('th', 'num', 'Level'), el('th', 'num', 'Time'), el('th', 'num', 'Deaths'));
  const thead = el('thead');
  thead.append(head);
  const tbody = el('tbody');
  for (const m of s.maps.slice(0, 12)) {
    const tr = el('tr', m.current ? 'current' : undefined);
    const name = el('td', 'map-name');
    const stone = artUrl(waystoneArt(m.areaLevel));
    if (stone) name.append(artImg(stone, 'waystone'));
    name.append(m.name);
    if (m.current) name.append(el('span', 'now-badge', 'now'));
    tr.append(
      name,
      el('td', 'num', String(m.areaLevel)),
      el('td', 'num', formatDuration(m.ms + (m.current ? extra : 0))),
      el('td', `num${m.deaths ? ' deaths' : ''}`, String(m.deaths)),
    );
    tbody.append(tr);
  }
  table.append(thead, tbody);
  box.replaceChildren(table);
}

// ---------------------------------------------------------------- map history

type WizardStep = 'drops' | 'record' | 'ready';
const WIZARD_STEPS: { id: WizardStep; name: string; title: string }[] = [
  { id: 'drops', name: 'Drops', title: 'Which drops count?' },
  { id: 'record', name: 'Recording', title: 'Record your maps?' },
  { id: 'ready', name: 'Ready', title: 'Ready to go' },
];
/** The quick picks for the least value noted, in divine. */
const VALUE_PRESETS = [0.5, 1, 2, 5, 10];

/** The setup's step and answers while it shows; null shows the history. */
let wizard: { step: WizardStep; settings: MapsSettings; preview: MapsPreview | null; custom: boolean } | null = null;
/** The run whose drops are listed. */
/** The Map history's library and player (made once: its video plays on through updates), and the page's head above it. */
const library = new MapLibrary({ api, apply: (s) => apply(s), valueText: (v, m) => valueText(v, m.rates) });
const historyHead = el('div', 'maps-head');
let historyKey = '';
/** The Map history's Recording panel is open. */
let recordingOpen = false;
/** The Map history's Montage panel (open or not), and what it has picked. */
let montageOpen = false;
const montage = new MontagePanel({
  api,
  apply: (s) => apply(s),
  redraw: () => redrawMaps(),
  selectedRun: () => library.selectedRun,
  valueText: (v, m) => valueText(v, m.rates),
});
let previewTimer = 0;

const LINE_ICONS = {
  check: ['M4.5 10.5l3.5 3.5 7.5-8'],
  close: ['M5.5 5.5l9 9', 'M14.5 5.5l-9 9'],
  left: ['M12.5 4.5L7 10l5.5 5.5'],
  right: ['M7.5 4.5L13 10l-5.5 5.5'],
  notes: ['M5 3.5h10v13H5z', 'M7.5 7h5', 'M7.5 10h5', 'M7.5 13h3'],
  video: ['M3 5.5h10v9H3z', 'M13 9l4-2.5v7L13 11'],
  map: ['M3 5.5l4.5-2 5 2 4.5-2v11l-4.5 2-5-2-4.5 2z', 'M7.5 3.5v11', 'M12.5 5.5v11'],
  skull: ['M10 3a6 6 0 0 0-6 6c0 2.2 1 3.6 2.5 4.6V16h7v-2.4C15 12.6 16 11.2 16 9a6 6 0 0 0-6-6z', 'M7.7 9.5h.01', 'M12.3 9.5h.01', 'M9 16v-1.500', 'M11 16v-1.500'],
  sign: ['M10 3v14', 'M4.500 5h9l2.500 2-2.500 2h-9z', 'M7.500 17h5'],
  link: ['M8.500 11.500l3-3', 'M9.500 6.500l1.600-1.600a3 3 0 0 1 4.200 4.200L13.700 10.700', 'M10.500 13.500l-1.600 1.600a3 3 0 0 1-4.200-4.200L6.300 9.300'],
  person: ['M10 3.500a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', 'M4 16.500c.6-3 3-4.500 6-4.500s5.400 1.500 6 4.500'],
  file: ['M5.500 3h6l3 3v11h-9z', 'M11.500 3v3h3'],
  gear: ['M10 7.200a2.800 2.800 0 1 0 0 5.600 2.800 2.800 0 0 0 0-5.600z', 'M10 3v2.200M10 14.800V17M3 10h2.200M14.800 10H17M5.050 5.050l1.550 1.550M13.400 13.400l1.550 1.550M14.950 5.050L13.400 6.600M6.600 13.400l-1.550 1.550'],
  clock: ['M10 3.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z', 'M10 6.5V10l2.5 1.5'],
  gem: ['M6 4h8l3 4-7 8.5L3 8z', 'M3 8h14', 'M8 4L7 8l3 8.5', 'M12 4l1 4-3 8.5'],
  scissors: ['M6 6.5a2 2 0 1 0 0-.01', 'M6 15.5a2 2 0 1 0 0-.01', 'M7.6 7.5L16 14', 'M7.6 14.5L16 8'],
  warn: ['M10 3.5l7 12.5H3z', 'M10 8.5v3.5', 'M10 14h.01'],
  update: ['M10 3.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z', 'M10 13.5v-7', 'M7 9.5l3-3 3 3'],
  download: ['M10 3.5v9', 'M6.5 9l3.5 3.5 3.5-3.5', 'M4.5 16h11'],
};

function lineIcon(kind: keyof typeof LINE_ICONS, size = 16): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('ico');
  for (const d of LINE_ICONS[kind]) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function renderMapsPage(s: DashboardState): void {
  const m = s.maps;
  // While the setup shows, what's typed stays: the page only redraws on a new
  // step, a pick, or ffmpeg/folder news from main.
  const key = JSON.stringify(
    wizard ? ['wizard', wizard.step, m?.ffmpeg, m?.folder, s.logPath] : ['history', m, recordingOpen, s.logPath],
  );
  if (key === settingsKey) return;
  settingsKey = key;
  const view = $('settings-view');
  if (!m) {
    view.replaceChildren(el('p', 'empty', 'Loading...'));
    return;
  }
  view.classList.toggle('library', !wizard && m.setUp);
  if (wizard) view.replaceChildren(wizardCard(m, s));
  else if (!m.setUp) view.replaceChildren(mapsIntro());
  else {
    // The library stays on the page between updates, so its video plays on.
    if (!library.root.isConnected) {
      historyKey = '';
      view.replaceChildren(historyHead, library.root);
    }
    const head = JSON.stringify([
      m.enabled, m.status, m.settings, m.filter, m.watching, m.note, m.ffmpeg, m.folder, recordingOpen, montageOpen && montage.key(m),
    ]);
    if (head !== historyKey) {
      historyKey = head;
      historyHead.replaceChildren(...historyPage(m));
    }
    library.update(m);
  }
}

/** Draws the page again now, for a pick in the setup. */
function redrawMaps(): void {
  settingsKey = '';
  if (state) render();
}

function startWizard(m: MapsState): void {
  const settings = { ...m.settings, extraItems: [...m.settings.extraItems] };
  const preset = settings.minUnit === 'divine' && VALUE_PRESETS.includes(settings.minValue);
  wizard = { step: 'drops', settings, preview: null, custom: !preset };
  redrawMaps();
}

function mapsIntro(): HTMLElement {
  const card = el('section', 'maps-hero');
  const points = el('div', 'hero-points');
  const point = (kind: keyof typeof LINE_ICONS, title: string, sub: string) => {
    const p = el('div', 'hero-point');
    const text = el('div');
    text.append(el('strong', undefined, title), el('span', undefined, sub));
    p.append(lineIcon(kind, 22), text);
    return p;
  };
  points.append(
    point('clock', 'Every map', 'Time and deaths'),
    point('gem', 'Valuable drops', 'Priced as they drop'),
    point('scissors', 'Clips', 'Of any drop, to share'),
  );
  const start = makeButton('Set up', () => state?.maps && startWizard(state.maps), 'btn big primary');
  start.append(lineIcon('right'));
  card.append(...pageHeading('maps', 'Map history'), el('p', 'hero-sub', 'Off. Takes a minute to set up.'), points, start);
  return card;
}

function wizardCard(m: MapsState, s: DashboardState): HTMLElement {
  const w = wizard!;
  const at = WIZARD_STEPS.findIndex((x) => x.id === w.step);
  const step = WIZARD_STEPS[at]!;
  const go = (to: WizardStep) => {
    w.step = to;
    redrawMaps();
  };
  const close = () => {
    wizard = null;
    redrawMaps();
  };

  const stepper = el('ol', 'stepper');
  WIZARD_STEPS.forEach((x, i) => {
    const li = el('li', i < at ? 'done' : i === at ? 'current' : undefined);
    li.dataset.step = x.id;
    const dot = el('span', 'dot');
    if (i < at) dot.append(lineIcon('check', 14));
    else dot.textContent = String(i + 1);
    li.append(dot, el('span', undefined, x.name));
    stepper.append(li);
  });
  const shut = makeButton('', close, 'icon-btn wiz-close');
  shut.title = 'Close';
  shut.setAttribute('aria-label', 'Close');
  shut.append(lineIcon('close', 16));
  const top = el('div', 'wiz-top');
  top.append(stepper, shut);

  const body = el('div', 'wiz-body');
  if (w.step === 'drops') body.append(...dropsStep(w));
  else if (w.step === 'record') body.append(...recordStep(w, m));
  else body.append(...readyStep(w, m, s));

  const back = makeButton('Back', () => go(WIZARD_STEPS[at - 1]!.id), 'btn big ghost');
  back.prepend(lineIcon('left'));
  back.disabled = at === 0;
  const last = at === WIZARD_STEPS.length - 1;
  const next = makeButton(last ? 'Turn on' : 'Next', () => {
    if (!last) return go(WIZARD_STEPS[at + 1]!.id);
    const settings = w.settings;
    wizard = null;
    settingsKey = '';
    void api.mapsSetup(settings).then(apply);
  }, 'btn big primary');
  next.append(lineIcon(last ? 'check' : 'right'));
  const foot = el('div', 'wiz-foot');
  foot.append(back, el('span', 'grow'), next);

  const card = el('section', 'wiz');
  card.dataset.step = w.step;
  card.setAttribute('aria-label', 'Set up Map history');
  card.append(top, el('h1', 'wiz-title', step.title), body, foot);
  return card;
}

function dropsStep(w: NonNullable<typeof wizard>): HTMLElement[] {
  const chips = el('div', 'value-chips');
  chips.setAttribute('role', 'radiogroup');
  chips.setAttribute('aria-label', 'Worth at least');
  const isPreset = (v: number) => !w.custom && w.settings.minUnit === 'divine' && w.settings.minValue === v;
  for (const v of VALUE_PRESETS) {
    const chip = makeButton(`${v} div`, () => {
      w.settings.minValue = v;
      w.settings.minUnit = 'divine';
      w.custom = false;
      schedulePreview(0);
      redrawMaps();
    }, `value-chip${isPreset(v) ? ' on' : ''}`);
    chip.setAttribute('role', 'radio');
    chip.setAttribute('aria-checked', String(isPreset(v)));
    chips.append(chip);
  }
  const other = makeButton('Other', () => {
    w.custom = true;
    redrawMaps();
    document.querySelector<HTMLInputElement>('.custom-value .num-input')?.focus();
  }, `value-chip${w.custom ? ' on' : ''}`);
  other.setAttribute('role', 'radio');
  other.setAttribute('aria-checked', String(w.custom));
  chips.append(other);

  const parts: HTMLElement[] = [el('div', 'wiz-label', 'Worth at least'), chips];
  if (w.custom) {
    const min = el('input', 'num-input');
    min.type = 'number';
    min.min = '0';
    min.step = 'any';
    min.value = String(w.settings.minValue);
    min.setAttribute('aria-label', 'Least value');
    const unit = el('select', 'unit-select');
    unit.setAttribute('aria-label', 'Currency');
    for (const u of ['divine', 'exalted', 'chaos'] as const) {
      const o = el('option', undefined, u);
      o.value = u;
      unit.append(o);
    }
    unit.value = w.settings.minUnit;
    const update = () => {
      const value = Number(min.value);
      if (Number.isFinite(value) && value >= 0) w.settings.minValue = value;
      w.settings.minUnit = unit.value as MapsSettings['minUnit'];
      schedulePreview();
    };
    min.addEventListener('input', update);
    unit.addEventListener('change', update);
    const row = el('div', 'custom-value');
    row.append(min, unit);
    parts.push(row);
  }
  const preview = el('div', 'wiz-preview');
  preview.id = 'maps-preview';
  parts.push(preview);

  const extra = el('textarea', 'extra-items');
  extra.rows = 2;
  extra.placeholder = 'Other items, one name per line';
  extra.value = w.settings.extraItems.join('\n');
  extra.setAttribute('aria-label', 'Always note');
  extra.addEventListener('input', () => {
    w.settings.extraItems = extra.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    schedulePreview();
  });
  parts.push(el('div', 'wiz-label', 'Always note, whatever they are worth'), filterTierRow(w), extra);
  // Drawn once the page is in place.
  queueMicrotask(() => {
    paintPreview();
    if (!w.preview) schedulePreview(0);
  });
  return parts;
}

/** The loot filter's S tier, on or off. paintPreview fills in the filter once main has read it. */
function filterTierRow(w: NonNullable<typeof wizard>): HTMLElement {
  const row = el('div', `filter-tier${w.settings.filterTier ? '' : ' off'}`);
  row.id = 'maps-filter';
  const toggle = el('label', 'toggle');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = w.settings.filterTier;
  box.setAttribute('aria-label', "Your loot filter's S tier");
  box.addEventListener('change', () => {
    w.settings.filterTier = box.checked;
    row.classList.toggle('off', !box.checked);
    schedulePreview(0);
  });
  const text = el('span', 'filter-tier-text');
  text.append(el('strong', undefined, "Your loot filter's S tier"), el('span', 'filter-tier-sub', 'Reading your filter...'));
  toggle.append(box, el('span', 'track'), text);
  row.append(toggle, el('div', 'preview-tags filter-tier-tags'));
  return row;
}

function paintFilterTier(f: MapsPreview['filter']): void {
  const row = document.getElementById('maps-filter');
  const sub = row?.querySelector('.filter-tier-sub');
  const tags = row?.querySelector('.filter-tier-tags');
  if (!row || !sub || !tags) return;
  sub.classList.toggle('bad', !!f.problem);
  if (f.problem || !f.name) {
    sub.textContent = f.problem ?? 'No loot filter.';
    tags.replaceChildren();
    return;
  }
  sub.textContent = f.count
    ? `${f.count} ${f.count === 1 ? 'item' : 'items'} from ${f.name}. Follows the filter when you change it.`
    : `${f.name} has no S tier items to note.`;
  row.title = 'Rules that also ask for rarity, level or quality are left out: a ground label only shows the name.';
  const shown = f.sample.slice(0, 5).map((name) => el('span', 'tag', name));
  if (f.count > shown.length) shown.push(el('span', 'tag more', `+${f.count - shown.length} more`));
  tags.replaceChildren(...shown);
}

function choiceCard(kind: keyof typeof LINE_ICONS, title: string, sub: string, on: boolean, pick: () => void): HTMLButtonElement {
  const b = makeButton('', pick, `choice${on ? ' on' : ''}`);
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-checked', String(on));
  const text = el('span', 'choice-text');
  text.append(el('strong', undefined, title), el('span', undefined, sub));
  b.append(lineIcon(kind, 26), text);
  if (on) {
    const badge = el('span', 'choice-check');
    badge.append(lineIcon('check', 13));
    b.append(badge);
  }
  return b;
}

function recordStep(w: NonNullable<typeof wizard>, m: MapsState): HTMLElement[] {
  const set = (on: boolean) => {
    w.settings.record = on;
    redrawMaps();
  };
  const choices = el('div', 'choices');
  choices.setAttribute('role', 'radiogroup');
  choices.setAttribute('aria-label', 'Recording');
  choices.append(
    choiceCard('notes', 'Just notes', 'Time, deaths and drops', !w.settings.record, () => set(false)),
    choiceCard('video', 'Notes and video', 'Clip any drop later', w.settings.record, () => set(true)),
  );
  if (!w.settings.record) return [choices];

  const rows = el('div', 'wiz-rows');
  rows.append(
    recorderRow(m),
    ...recordingRows(w.settings, m, (patch, redraw) => {
      Object.assign(w.settings, patch);
      if (redraw) redrawMaps();
    }, 'input'),
  );
  return [choices, rows, el('p', 'wiz-note', 'Clips are only cut when you ask, and kept.')];
}

/**
 * The recording choices, for the setup and the Map history's Recording panel:
 * quality, frame rate, sound, folder, how long videos are kept, clip length.
 * `change` gets each pick; `redraw` when the rows must show it (a chip).
 */
function recordingRows(
  st: MapsSettings,
  m: MapsState,
  change: (patch: Partial<MapsSettings>, redraw: boolean) => void,
  numbersOn: 'input' | 'change',
): HTMLElement[] {
  const chipGroup = (label: string, chips: { text: string; sub?: string; on: boolean; pick: () => void }[]) => {
    const group = el('div', 'seg-chips');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', label);
    for (const c of chips) {
      const b = makeButton(c.text, c.pick, `seg-chip${c.on ? ' on' : ''}`);
      if (c.sub) b.append(el('span', 'seg-sub', c.sub));
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(c.on));
      group.append(b);
    }
    return group;
  };

  const preset = recordPreset(st.quality, st.maxMbps);
  const quality = chipGroup(
    'Quality',
    RECORD_PRESETS.map((p) => ({
      text: p.name,
      sub: `${formatAmount(gbPerHour(p.maxMbps, st.codec) ?? 0)} GB/h`,
      on: preset === p.id,
      pick: () => change({ quality: p.quality, maxMbps: p.maxMbps }, true),
    })),
  );
  quality.title = 'The most an hour of video takes. Busy maps reach it; quiet ones take less.';
  const qualityRow = wizRow('Quality', quality);
  if (!preset) {
    qualityRow.lastElementChild!.append(
      el('span', 'muted', `Your own: ${st.quality}, ${st.maxMbps ? `up to ${formatAmount(gbPerHour(st.maxMbps, st.codec) ?? 0)} GB/h` : 'no cap'}`),
    );
  }

  // Only where the graphics card can record AV1, or it's picked already (and the card is gone).
  const format =
    m.ffmpeg.av1 || st.codec === 'av1'
      ? wizRow(
          'Format',
          chipGroup('Format', [
            { text: 'H.264', sub: 'Plays anywhere', on: st.codec !== 'av1', pick: () => change({ codec: 'h264' }, true) },
            { text: 'AV1', sub: 'A quarter smaller', on: st.codec === 'av1', pick: () => change({ codec: 'av1' }, true) },
          ]),
          ...(st.codec === 'av1' ? [el('span', 'muted', 'Clips are still H.264')] : []),
        )
      : null;
  if (format) format.title = 'AV1 keeps the same picture in about a quarter less room. Clips you cut are made H.264, so they play anywhere.';

  const rates = [30, 60];
  if (!rates.includes(st.fps)) rates.push(st.fps);
  const fps = chipGroup(
    'Frame rate',
    rates.sort((a, b) => a - b).map((r) => ({ text: `${r} fps`, on: st.fps === r, pick: () => change({ fps: r }, true) })),
  );

  const sound = el('label', 'toggle');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = st.gameSound;
  box.setAttribute('aria-label', 'Game sound');
  box.addEventListener('change', () => change({ gameSound: box.checked }, false));
  sound.append(box, el('span', 'track'), el('span', 'toggle-text', 'Game only, no voice chat or music'));

  const keep = el('span', 'keep');
  keep.append(
    numberInput(st.keepDays, (v) => change({ keepDays: v }, false), 'Days to keep', numbersOn),
    ' days, up to ',
    numberInput(st.keepGb, (v) => change({ keepGb: v }, false), 'GB to keep', numbersOn),
    ' GB',
  );
  const clips = el('span', 'keep');
  clips.append(
    numberInput(st.clipSeconds, (v) => change({ clipSeconds: v }, false), 'Clip length in seconds', numbersOn),
    ' s long, from ',
    numberInput(st.clipLeadSeconds, (v) => change({ clipLeadSeconds: v }, false), 'Seconds before the moment', numbersOn),
    ' s before',
  );
  return [
    qualityRow,
    ...(format ? [format] : []),
    wizRow('Frame rate', fps),
    wizRow('Sound', sound),
    wizRow('Folder', el('span', 'muted path', m.folder), makeButton('Change...', () => void api.mapsFolder('choose').then(apply))),
    wizRow('Keep videos', keep),
    wizRow('Clips', clips),
  ];
}

function wizRow(name: string, ...value: (HTMLElement | string)[]): HTMLElement {
  const row = el('div', 'wiz-row');
  const v = el('div', 'wiz-row-value');
  v.append(...value);
  row.append(el('span', 'wiz-row-name', name), v);
  return row;
}

function recorderRow(m: MapsState): HTMLElement {
  const f = m.ffmpeg;
  if (f.checking) return wizRow('Recorder', el('span', 'muted', 'Checking...'));
  if (f.encoder) {
    const ok = el('span', 'ok-line');
    ok.append(lineIcon('check', 14), f.bundled ? `Ready, with your ${f.encoder}` : `ffmpeg ${f.version ?? ''}, with your ${f.encoder}`);
    if (f.bundled) return wizRow('Recorder', ok);
    return wizRow('Recorder', ok, makeButton('Change...', () => void api.mapsFfmpeg('choose').then(apply)));
  }
  const bad = el('span', 'bad-line');
  bad.append(lineIcon('warn', 14), f.problem ?? 'ffmpeg was not found.');
  return wizRow(
    'Recorder',
    bad,
    makeButton('Choose ffmpeg.exe...', () => void api.mapsFfmpeg('choose').then(apply)),
    makeButton('Look again', () => void api.mapsFfmpeg('find').then(apply)),
  );
}

function readyStep(w: NonNullable<typeof wizard>, m: MapsState, s: DashboardState): HTMLElement[] {
  const list = el('ul', 'ready-list');
  const item = (ok: boolean, text: string, ...extra: HTMLElement[]) => {
    const li = el('li', ok ? 'yes' : 'no');
    li.append(lineIcon(ok ? 'check' : 'warn', 16), el('span', undefined, text), ...extra);
    list.append(li);
  };
  const st = w.settings;
  const count = w.preview ? ` (${w.preview.count} items now)` : '';
  item(true, `Notes drops worth ${formatAmount(st.minValue)} ${UNIT_SHORT[st.minUnit]} or more${count}`);
  if (st.filterTier) {
    const f = w.preview?.filter;
    if (f?.problem || (f && !f.name)) item(false, `No S tier: ${f.problem ?? 'no loot filter'}`);
    else item(true, f ? `And the S tier of ${f.name} (${f.count} items), as you change it` : "And your loot filter's S tier");
  }
  if (st.extraItems.length) item(true, `And always: ${st.extraItems.join(', ')}`);
  if (!st.record) item(true, 'No recording');
  else if (m.ffmpeg.encoder) item(true, st.gameSound ? 'Records each map, with game sound' : 'Records each map, without sound');
  else item(false, "Can't record yet: ffmpeg is missing", makeButton('Fix', () => {
    w.step = 'record';
    redrawMaps();
  }, 'link'));
  if (s.logPath) item(true, 'Game log found');
  else item(false, 'Game log not found', makeButton('Choose...', chooseLog, 'link'));
  return [list, el('p', 'wiz-note', 'Only runs while you are in a map. Nothing leaves your PC.')];
}

/** A whole number box; `on` 'change' reports once typing is done (the box is drawn again after each save). */
function numberInput(value: number, onChange: (v: number) => void, label: string, on: 'input' | 'change' = 'input'): HTMLInputElement {
  const input = el('input', 'num-input');
  input.type = 'number';
  input.min = '0';
  input.value = String(value);
  input.setAttribute('aria-label', label);
  input.addEventListener(on, () => {
    const v = Number(input.value);
    if (Number.isFinite(v) && v >= 0) onChange(Math.round(v));
  });
  return input;
}

/** Asks main what the setup's settings would watch for, a moment after typing stops. */
function schedulePreview(delay = 400): void {
  window.clearTimeout(previewTimer);
  previewTimer = window.setTimeout(() => {
    const w = wizard;
    if (!w) return;
    const asked = JSON.stringify(w.settings);
    void api.mapsPreview(w.settings).then((preview) => {
      if (wizard !== w || JSON.stringify(w.settings) !== asked) return;
      w.preview = preview;
      paintPreview();
    });
  }, delay);
}

function paintPreview(): void {
  const box = document.getElementById('maps-preview');
  const p = wizard?.preview;
  if (!box) return;
  if (!p) {
    box.replaceChildren(el('span', 'muted', 'Checking prices...'));
    return;
  }
  const head = el('div', 'preview-head');
  head.append(el('span', 'preview-count', String(p.count)), el('span', 'muted', p.count === 1 ? 'item right now' : 'items right now'));
  const tags = el('div', 'preview-tags');
  for (const name of p.sample.slice(0, 6)) tags.append(el('span', 'tag', name));
  box.replaceChildren(head, ...(p.sample.length ? [tags] : []), ...(p.error ? [el('p', 'bad', p.error)] : []));
  paintFilterTier(p.filter);
}

/** A value in divine as the page shows it: "1.5 div", "40 ex". */
function valueText(divine: number, rates: MapsState['rates']): string {
  const price = rates ? priceIn(divine, 'auto', rates) : undefined;
  return price ? `${formatAmount(price.amount)} ${UNIT_SHORT[price.currency]}` : `${formatAmount(divine)} div`;
}

function historyPage(m: MapsState): HTMLElement[] {
  const head = el('div', 'view-head');
  const on = el('label', 'toggle maps-on');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = m.enabled;
  box.setAttribute('aria-label', 'Map history');
  box.addEventListener('change', () => void api.mapsEnable(box.checked).then(apply));
  on.append(box, el('span', 'track'), el('span', 'toggle-text', m.enabled ? 'On' : 'Off'));
  head.append(...pageHeading('maps', 'Map history'), on);
  const tools = el('span', 'view-tools');
  tools.append(
    recordingButton(),
    montageButton(m),
    makeButton('Set up', () => startWizard(m)),
    makeButton('Folder', () => void api.mapsFolder('open').then(apply)),
  );
  head.append(tools);
  const what = [`worth ${formatAmount(m.settings.minValue)} ${UNIT_SHORT[m.settings.minUnit]} or more`];
  if (m.filter?.name && !m.filter.problem) what.push(`the S tier of ${m.filter.name}`);
  if (m.settings.extraItems.length) what.push(`${m.settings.extraItems.length} named`);
  const list = what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what[what.length - 1]}` : what[0];
  const line = el('p', 'maps-line');
  const watching = el('span', 'maps-watching', `Watching for ${m.watching} items`);
  watching.title = `Drops ${list}`;
  line.append(el('span', 'maps-status', m.status), watching);
  const parts: HTMLElement[] = [head, line];
  if (m.filter?.problem) parts.push(el('p', 'bad', `Your filter's S tier isn't noted: ${m.filter.problem}`));
  if (recordingOpen) parts.push(recordingPanel(m));
  if (montageOpen) parts.push(montage.render(m));
  if (m.note) {
    const note = el('p', `maps-note ${m.note.ok ? 'ok' : 'bad'}`, m.note.text);
    const saved = m.note.clip;
    if (m.note.montage) {
      note.append(
        makeButton('Open', () => void api.mapsMontage({ act: 'open' }).then(apply), 'link'),
        makeButton('Show in folder', () => void api.mapsMontage({ act: 'folder' }).then(apply), 'link'),
      );
    } else if (saved) {
      // A clip just saved: open it, or find it in File Explorer to share it.
      const target = saved.target as number | `c${number}`;
      note.append(
        makeButton('Open', () => void api.mapsOpen(saved.runId, target, 'open').then(apply), 'link'),
        makeButton('Show in folder', () => void api.mapsOpen(saved.runId, target, 'folder').then(apply), 'link'),
      );
    }
    parts.push(note);
  }
  return parts;
}

function montageButton(m: MapsState): HTMLButtonElement {
  const b = makeButton(m.montage ? `Montage ${m.montage.done}/${m.montage.total}` : 'Montage', () => {
    montageOpen = !montageOpen;
    redrawMaps();
  }, `btn small${montageOpen ? ' on' : ''}`);
  b.title = 'A short snap of each drop, from one map or several, joined into one video to share';
  b.setAttribute('aria-expanded', String(montageOpen));
  return b;
}

function recordingButton(): HTMLButtonElement {
  const b = makeButton('Recording', () => {
    recordingOpen = !recordingOpen;
    redrawMaps();
  }, `btn small${recordingOpen ? ' on' : ''}`);
  b.setAttribute('aria-expanded', String(recordingOpen));
  return b;
}

/** Recording settings, saved as they're picked; they apply from the next map. */
function recordingPanel(m: MapsState): HTMLElement {
  const st = m.settings;
  const save = (patch: Partial<MapsSettings>) => void api.mapsRecording(patch).then(apply);
  const card = el('section', 'card recording-panel');
  card.setAttribute('aria-label', 'Recording settings');
  const head = el('div', 'card-head');
  const on = el('label', 'toggle');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = st.record;
  box.setAttribute('aria-label', 'Record each map');
  box.addEventListener('change', () => save({ record: box.checked }));
  on.append(box, el('span', 'track'), el('span', 'toggle-text', 'Record each map'));
  head.append(el('h2', undefined, 'Recording'), on);
  card.append(head);
  if (!st.record) {
    card.append(el('p', 'muted', 'Off: Map history keeps notes only (time, deaths and drops).'));
    return card;
  }
  const rows = el('div', 'wiz-rows');
  rows.append(recorderRow(m), ...recordingRows(st, m, (patch) => save(patch), 'change'));
  card.append(rows, el('p', 'wiz-note', 'Changes apply from the next map. Clips are only cut when you ask, and kept.'));
  return card;
}

// ---------------------------------------------------------------- settings pages

function renderSettings(view: ViewId): void {
  if (!state) return;
  const s = state;
  $('settings-view').classList.toggle('maps', view === 'maps');
  if (view === 'maps') {
    renderMapsPage(s);
    return;
  }
  const key = JSON.stringify([view, s.keybinds, s.capturing, s.keyNote, s.guideVisible, s.signedIn, s.logPath, s.settingsPath]);
  if (key === settingsKey) return;
  settingsKey = key;
  $('settings-view').replaceChildren(...(view === 'keybinds' ? keybindsPage(s) : generalPage(s)));
}

function keybindsPage(s: DashboardState): HTMLElement[] {
  const head = el('div', 'view-head');
  head.append(...pageHeading('keybinds', 'Keybinds'), el('span', 'note', 'Click a key, then press the new one.'));
  return [
    head,
    ...KEYBIND_GROUPS.map((g) => {
      const rows = s.keybinds.filter((k) => k.group === g.id).map((k) => keybindRow(k, s));
      if (g.id === 'more') return foldCard('binds', g.id, g.name, rows);
      const card = el('section', 'card binds');
      card.dataset.group = g.id;
      const cardHead = el('div', 'card-head');
      cardHead.append(el('h2', undefined, g.name));
      card.append(cardHead, ...rows);
      return card;
    }),
  ];
}

/** The settings pages' folded cards the player opened, so a redraw leaves them open. */
const openFolds = new Set<string>();

/** A card for what few players need, closed until its heading is pressed. */
function foldCard(cls: string, id: string, name: string, children: HTMLElement[]): HTMLElement {
  const card = el('details', `card fold ${cls}`);
  card.dataset.group = id;
  card.open = openFolds.has(id);
  card.append(el('summary', undefined, name), ...children);
  card.addEventListener('toggle', () => (card.open ? openFolds.add(id) : openFolds.delete(id)));
  return card;
}

/** The picture by a key: a tool's own, or the page it opens; none for the extra keys. */
function bindPicture(id: HotkeyId): HTMLElement {
  const tool = state && currentTools(state).find((t) => t.id === id);
  if (tool) return artImage(tool.art, 'bind-art');
  if (id === 'dashboard') return artImage('home', 'bind-art', true);
  if (id === 'currencyExchange' || id === 'filterDesigner' || id === 'moneyGuides') return artImage(id, 'bind-art', true);
  return el('span', 'bind-art');
}

function keybindRow(k: KeybindRow, s: DashboardState): HTMLElement {
  const row = el('div', 'bind');
  row.dataset.key = k.id;
  if (k.note) row.title = k.note;
  const name = el('span', 'bind-name');
  const text = el('span', 'bind-text');
  text.append(el('strong', undefined, k.name), el('span', 'bind-hint', k.hint));
  name.append(bindPicture(k.id), text);
  row.append(name);
  // The guide is the one overlay that stays up, so its row can show or hide it too.
  if (k.id === 'guideToggle') {
    const toggle = makeButton(s.guideVisible ? 'Hide' : 'Show', () => void api.toggleGuide().then(apply), 'chip');
    toggle.classList.add('guide-toggle');
    toggle.title = s.guideVisible ? 'The guide is on screen: hide it' : 'Show the guide by the minimap';
    name.append(toggle);
  }
  const capturing = s.capturing === k.id;
  const note = el('span', 'bind-note');
  if (capturing) note.append('Press the new key. Esc cancels.');
  else if (s.keyNote?.id === k.id) {
    note.textContent = s.keyNote.text;
    note.classList.add(s.keyNote.ok ? 'ok' : 'bad');
  } else if (k.taken) {
    note.textContent = 'Taken by another app';
    note.classList.add('bad');
  }
  const cap = el('button', `keycap big${k.accelerator ? '' : ' off'}${capturing ? ' capturing' : ''}${k.taken ? ' taken' : ''}`);
  cap.type = 'button';
  cap.textContent = capturing ? '...' : k.label || 'Off';
  cap.title = capturing ? 'Press a key, or Esc to cancel' : 'Change this key';
  cap.addEventListener('click', () => void api.captureKey(capturing ? null : k.id).then(apply));
  const tools = el('span', 'bind-tools');
  if (!k.isDefault) {
    const reset = iconButton('reset', k.defaultLabel ? `Back to ${k.defaultLabel}` : 'Back to off', () => void api.editKey(k.id, 'reset').then(apply));
    tools.append(reset);
  }
  if (k.accelerator) tools.append(iconButton('clear', 'Turn this key off', () => void api.editKey(k.id, 'clear').then(apply)));
  row.append(note, cap, tools);
  return row;
}

const TOOL_ICONS = {
  reset: ['M4.5 8a6 6 0 1 1 1 5.5', 'M4.5 3.5V8H9'],
  clear: ['M5.5 5.5l9 9', 'M14.5 5.5l-9 9'],
};

function iconButton(kind: keyof typeof TOOL_ICONS, title: string, onClick: () => void): HTMLButtonElement {
  const b = makeButton('', onClick, `icon-btn ${kind}`);
  b.title = title;
  b.setAttribute('aria-label', title);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of TOOL_ICONS[kind]) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  b.append(svg);
  return b;
}

function generalPage(s: DashboardState): HTMLElement[] {
  const head = el('div', 'view-head');
  head.append(...pageHeading('general', 'General'));
  const card = el('section', 'card general');
  card.append(
    setting('log', 'link', 'Path of Exile 2', s.logPath ? 'Connected' : 'Not found', s.logPath ? 'ok' : 'bad', s.logPath ?? "Client.txt, in the game's logs folder", [
      makeButton(s.logPath ? 'Change...' : 'Find it...', chooseLog),
    ]),
    setting('account', 'person', 'pathofexile.com', s.signedIn ? 'Signed in' : 'Not signed in', s.signedIn ? 'ok' : '', '', [
      makeButton(s.signedIn ? 'Sign out' : 'Sign in...', () => void api.account().then(apply)),
    ]),
    setting('tour', 'sign', 'Welcome tour', 'How everything works', '', '', [makeButton('Show', () => showHowTo())]),
  );
  const file = setting('file', 'file', 'Settings file', s.settingsPath, '', s.settingsPath, [
    makeButton('Open', () => void api.settingsFile('open').then(apply)),
    makeButton('Reload', () => void api.settingsFile('reload').then(apply)),
  ]);
  return [head, card, foldCard('general', 'advanced', 'Advanced', [file])];
}

function setting(
  id: string,
  icon: keyof typeof LINE_ICONS,
  name: string,
  value: string,
  tone: 'ok' | 'bad' | '',
  tip: string,
  actions: HTMLElement[],
): HTMLElement {
  const row = el('div', 'setting');
  row.dataset.setting = id;
  const val = el('span', `setting-value ${tone}`.trim(), value);
  if (tip) val.title = tip;
  const tools = el('span', 'setting-tools');
  tools.append(...actions);
  row.append(lineIcon(icon, 20), el('span', 'setting-name', name), val, tools);
  return row;
}

function chooseLog(): void {
  void api.chooseLog().then(apply);
}

// ---------------------------------------------------------------- update banner

/**
 * The strip along the bottom of the window while an app update downloads or
 * waits to install. It sits under the apps' pages too: the content area they
 * fill ends above it (reportArea hears the resize).
 */
function renderUpdate(banner: UpdateBanner | null): void {
  const key = JSON.stringify(banner);
  if (key === updateKey) return;
  updateKey = key;
  const bar = $('update-banner');
  bar.hidden = !banner;
  if (!banner) {
    bar.replaceChildren();
    return;
  }
  bar.classList.toggle('ready', banner.kind === 'ready');
  const icon = el('span', 'update-icon');
  icon.append(lineIcon(banner.kind === 'ready' ? 'update' : 'download', 18));
  const text = el('div', 'update-text');
  text.append(el('strong', 'update-title', banner.title), el('span', 'update-detail', banner.detail));
  const parts: HTMLElement[] = [icon, text];
  if (banner.kind === 'downloading') {
    const meter = el('span', 'update-meter');
    const fill = el('span', 'update-fill');
    fill.style.width = `${banner.percent ?? 0}%`;
    meter.append(fill);
    parts.push(meter);
  } else {
    const restart = makeButton('Restart and update', () => void api.appUpdate('restart').then(apply), 'btn small primary');
    restart.title = 'Closes the app, installs the update and starts it again';
    const later = makeButton('Later', () => void api.appUpdate('later').then(apply), 'btn small ghost');
    later.title = 'Hides this until the next update; this one still installs when you quit';
    parts.push(restart, later);
  }
  bar.replaceChildren(...parts);
}

// ---------------------------------------------------------------- page

function render(): void {
  if (!state) return;
  const snap = state.snapshot;
  $('version').textContent = `v${state.version}`;
  renderUpdate(state.update);
  const page = state.page;
  // An app's page or a settings page covers the session cards.
  const paged = page !== 'home';
  document.body.classList.toggle('paged', paged);
  $('page-name').textContent = paged ? (state.tiles.find((t) => t.id === page)?.name ?? 'Dashboard') : 'Dashboard';
  renderTiles(state.tiles, page);
  renderGamePill(snap);
  const view = isViewId(page) ? page : null;
  document.body.classList.toggle('settings', !!view);
  $('settings-view').hidden = !view;
  if (view !== 'maps') library.pause();
  if (view) renderSettings(view);
  // An app's page or a settings page covers the dashboard: nothing more to draw under it.
  if (paged) return;
  if (!welcomed) {
    welcomed = true;
    if (needsWelcome()) showHowTo();
  }
  renderTools(state);
  renderSession(snap);
  renderCharacterPicker(snap, state.picked);
  renderCharacter(snap);
  renderMaps(snap);
}

function apply(next: DashboardState): void {
  state = next;
  receivedAt = Date.now();
  render();
}

$<HTMLSelectElement>('character').addEventListener('change', (e) => {
  void api.setCharacter((e.target as HTMLSelectElement).value).then(apply);
});
// While a hotkey waits for its new key, every key press goes to main (and
// nowhere else: not to the page, nor the window's own keys like Ctrl+W).
window.addEventListener(
  'keydown',
  (e) => {
    if (!state?.capturing) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    void api.pressKey({ code: e.code, control: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey }).then(apply);
  },
  true,
);
window.addEventListener(
  'keyup',
  (e) => {
    if (state?.capturing) e.preventDefault();
  },
  true,
);
$('new-session').addEventListener('click', () => {
  void api.newSession(!state?.snapshot.session?.reset).then(apply);
});
api.onUpdate(apply);

/** Tells main where an app's page goes: the content area, beside the rail whatever its width. */
function reportArea(): void {
  const r = $('page-area').getBoundingClientRect();
  api.setArea({ x: r.left, y: r.top, width: r.width, height: r.height });
}
new ResizeObserver(() => reportArea()).observe($('page-area'));

// ---------------------------------------------------------------- rail

/**
 * The rail stays as the player left it: full names, or collapsed to
 * icons with its button. Opening a page never collapses it. Kept in this
 * page's storage, so it holds between runs.
 */
const RAIL_KEY = 'dashboard.railCollapsed';
/** The session card's More, open or not, kept the same way. */
const MORE_KEY = 'dashboard.sessionMore';

function railCollapsed(): boolean {
  try {
    return localStorage.getItem(RAIL_KEY) === '1';
  } catch {
    return false;
  }
}

function setRail(collapsed: boolean): void {
  document.body.classList.toggle('collapsed', collapsed);
  const toggle = $<HTMLButtonElement>('rail-toggle');
  toggle.setAttribute('aria-expanded', String(!collapsed));
  toggle.setAttribute('aria-label', collapsed ? 'Expand the menu' : 'Collapse the menu');
  toggle.title = collapsed ? 'Expand the menu: show full names' : 'Collapse the menu to icons';
  const chevron = el('span', 'rail-chevron');
  chevron.setAttribute('aria-hidden', 'true');
  toggle.replaceChildren(chevron, el('span', 'rail-toggle-text', collapsed ? 'Expand' : 'Collapse'));
  try {
    localStorage.setItem(RAIL_KEY, collapsed ? '1' : '0');
  } catch {
    // No storage: it still works for this run.
  }
  reportArea();
}

$('rail-toggle').addEventListener('click', () => setRail(!document.body.classList.contains('collapsed')));
setRail(railCollapsed());

const more = $<HTMLDetailsElement>('session-more');
try {
  more.open = localStorage.getItem(MORE_KEY) === '1';
} catch {
  // No storage: closed.
}
more.addEventListener('toggle', () => {
  try {
    localStorage.setItem(MORE_KEY, more.open ? '1' : '0');
  } catch {
    // No storage: it still works for this run.
  }
});
window.setInterval(() => {
  if (state?.snapshot.running && state.page === 'home') render();
}, 1000);

void api.load().then(apply);
