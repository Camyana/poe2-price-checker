/**
 * The dashboard window: feature tiles on the left, this play session's
 * stats on the right. Talks to main through window.dashboard
 * (src/shared/dashboard-ipc.ts). Main sends fresh state every few seconds
 * and on new log lines; the clocks tick here in between.
 */
import { classArt, classArtCss } from '../../core/class-art';
import { FEATURE_GROUPS, waystoneArt, type FeatureId, type FeatureTile } from '../../core/dashboard';
import { formatApprox, formatClock, formatDuration, formatTimeOfDay, formatXp } from '../../core/session/format';
import { xpToNext } from '../../core/session/xp';
import type { CharacterStats, SessionSnapshot, SessionStats, ZoneKind } from '../../core/session';
import type { DashboardBridge, DashboardState } from '../../shared/dashboard-ipc';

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
/** A "use it in game" tile that was clicked shows how for a few seconds. */
let hintTile: FeatureId | null = null;
let hintTimer = 0;
/** Art URLs that didn't load (offline, or the trade site moved them): their places keep the drawn icons. */
const failedArt = new Set<string>();

// ---------------------------------------------------------------- helpers

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function stat(label: string, value: string, sub?: string): HTMLElement {
  const box = el('div', 'stat');
  box.append(el('span', 'stat-label', label), el('span', 'stat-value', value));
  if (sub) box.append(el('span', 'stat-sub', sub));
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

/** Line icons for the tiles, 20 x 20, drawn with the tile's text colour. */
const ICONS: Record<FeatureId | 'home', string[]> = {
  home: ['M3.5 3.5h5.5v6h-5.5z', 'M11 3.5h5.5v3.5H11z', 'M11 9h5.5v7.5H11z', 'M3.5 11.5h5.5v5H3.5z'],
  priceCheck: ['M8.5 3.5a5 5 0 1 0 0 10 5 5 0 0 0 0-10z', 'M12.2 12.2l4.6 4.6'],
  currencyExchange: ['M4 7h11.5', 'M12.5 4l3 3-3 3', 'M16 13H4.5', 'M7.5 10l-3 3 3 3'],
  filterDesigner: ['M3 4h14l-5.5 6.5v5l-3 1.5v-6.5z'],
  moneyGuides: [
    'M4 6c0-1.4 2.7-2.5 6-2.5s6 1.1 6 2.5-2.7 2.5-6 2.5S4 7.4 4 6z',
    'M4 6v4c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V6',
    'M4 10v4c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-4',
  ],
  sales: ['M3.5 3.5h6.5l6.5 6.5-6.5 6.5-6.5-6.5z', 'M7 7.2h.01'],
  guide: ['M3 5.2l4.5-1.9 5 1.9L17 3.3v11.5l-4.5 1.9-5-1.9L3 16.7z', 'M7.5 3.3v11.5', 'M12.5 5.2v11.5'],
  screenCheck: ['M3 7V3h4', 'M13 3h4v4', 'M17 13v4h-4', 'M7 17H3v-4', 'M6.5 10h7'],
  appearance: [
    'M10 3a7 7 0 1 0 0 14c1.2 0 1.6-.9 1.2-1.7-.5-1 .2-2.1 1.3-2.1H15a2 2 0 0 0 2-2A7 7 0 0 0 10 3z',
    'M6.5 9.5h.01',
    'M9 6.5h.01',
    'M12.5 7h.01',
  ],
};

function icon(id: FeatureId | 'home'): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ICONS[id]) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

/** The trade site's art for a Currency Exchange id ("divine"), unless it failed to load. */
function artUrl(id: string): string | undefined {
  const url = state?.art[id];
  return url && !failedArt.has(url) ? url : undefined;
}

/** An item picture; if it fails to load, `fallback` takes its place (or it just goes). */
function artImg(url: string, cls: string, fallback?: () => Element): HTMLImageElement {
  const img = el('img', cls);
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  img.addEventListener('error', () => {
    failedArt.add(url);
    if (fallback) img.replaceWith(fallback());
    else img.remove();
  });
  img.src = url;
  return img;
}

/** What a "works over the game" tile says when it's clicked. */
const HOW_TO: Partial<Record<FeatureId, (key: string) => string>> = {
  priceCheck: (key) => `Works over the game: hover an item and press ${key}.`,
  screenCheck: (key) => `Works over the game: open a reward list or a reveal screen and press ${key}.`,
};

// ---------------------------------------------------------------- feature tiles

function renderTiles(tiles: FeatureTile[], page: string): void {
  const key = JSON.stringify([tiles, tiles.map((t) => artUrl(t.art)), page]) + hintTile;
  if (key === tilesKey) return;
  tilesKey = key;
  const box = $('tiles');
  box.replaceChildren(
    homeButton(page === 'home'),
    ...FEATURE_GROUPS.map((g) => {
      const section = el('section', 'tile-group');
      section.dataset.group = g.id;
      const head = el('div', 'tile-group-head');
      head.append(el('h2', undefined, g.name), el('span', 'tile-group-note', g.note));
      const list = el('div', 'tiles');
      list.append(...tiles.filter((t) => t.group === g.id).map((t) => tileButton(t, t.id === page)));
      section.append(head, list);
      return section;
    }),
  );
}

/** The way back to the session stats while an app's page shows. */
function homeButton(active: boolean): HTMLButtonElement {
  const tile = el('button', `tile home${active ? ' active' : ''}`);
  tile.type = 'button';
  tile.dataset.feature = 'home';
  tile.title = 'Dashboard: this session, your character and maps';
  const iconBox = el('span', 'tile-icon');
  iconBox.append(icon('home'));
  const text = el('span', 'tile-text');
  const head = el('span', 'tile-head');
  head.append(el('span', 'tile-name', 'Dashboard'));
  text.append(head, el('span', 'tile-blurb', 'Session, character and maps.'));
  tile.append(iconBox, text);
  if (active) tile.setAttribute('aria-current', 'page');
  tile.addEventListener('click', () => void api.home().then(apply));
  return tile;
}

function tileButton(t: FeatureTile, active: boolean): HTMLButtonElement {
  const tile = el('button', `tile${t.kind === 'key' ? ' key' : ''}${t.unavailable ? ' unavailable' : ''}${active ? ' active' : ''}`);
  tile.type = 'button';
  tile.dataset.feature = t.id;
  if (active) tile.setAttribute('aria-current', 'page');
  const art = artUrl(t.art);
  const painting = t.art.startsWith('atlas:');
  const iconBox = el('span', `tile-icon${art ? ' art' : ''}${art && painting ? ' painting' : ''}`);
  iconBox.append(
    art
      ? artImg(art, 'tile-art', () => {
          iconBox.classList.remove('art', 'painting');
          return icon(t.id);
        })
      : icon(t.id),
  );
  const text = el('span', 'tile-text');
  const hint = hintTile === t.id;
  const head = el('span', 'tile-head');
  head.append(el('span', 'tile-name', t.name));
  if (t.key) head.append(el('span', 'keycap', t.key));
  const on = t.state === 'On screen';
  text.append(
    head,
    el(
      'span',
      `tile-blurb${hint ? ' hint' : on ? ' on' : ''}`,
      hint
        ? t.key
          ? (HOW_TO[t.id]?.(t.key) ?? `Works over the game: press ${t.key}.`)
          : 'Works over the game. Set its key in the settings file.'
        : t.unavailable
          ? 'Not in this version yet.'
          : on
            ? 'On screen now. Click to hide it.'
            : t.blurb,
    ),
  );
  tile.append(iconBox, text);
  tile.title = `${t.name}: ${t.blurb}`;
  if (t.unavailable) tile.setAttribute('aria-disabled', 'true');
  tile.addEventListener('click', () => void onTile(t));
  return tile;
}

async function onTile(t: FeatureTile): Promise<void> {
  if (t.unavailable) return;
  if (t.kind === 'key') {
    // The rail is narrow while an app shows: go back to the dashboard to say how it works.
    if (state && state.page !== 'home') apply(await api.home());
    hintTile = t.id;
    window.clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => {
      hintTile = null;
      if (state) renderTiles(state.tiles, state.page);
    }, 5000);
    if (state) renderTiles(state.tiles, state.page);
    return;
  }
  apply(await api.launch(t.id));
}

// ---------------------------------------------------------------- session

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
  const extra = live();
  const button = $<HTMLButtonElement>('new-session');
  const note = $('session-note');
  const clock = $('clock');
  const label = $('clock-label');
  $('session-title').textContent = snap.running || !s ? 'This session' : 'Last session';
  if (!s) {
    button.hidden = true;
    note.textContent = '';
    clock.textContent = '0:00';
    clock.className = 'clock off';
    label.textContent = state?.loading ? 'Reading the game\'s log...' : 'No play sessions in the game\'s log yet.';
    $('zone').replaceChildren();
    $('stats').replaceChildren();
    $('zone-bar').replaceChildren();
    $('zone-legend').replaceChildren();
    $('today').replaceChildren();
    return;
  }
  button.hidden = !snap.running;
  button.textContent = s.reset ? 'Count from launch' : 'New session';
  button.title = s.reset
    ? `Count from when the game started (${formatTimeOfDay(s.gameStart)}) again.`
    : 'Restart the counters from now, without restarting the game.';
  note.textContent = s.reset ? `Counting since ${formatTimeOfDay(s.start)} (game started ${formatTimeOfDay(s.gameStart)})` : '';

  clock.textContent = formatClock(s.durationMs + extra);
  clock.className = snap.running ? 'clock' : 'clock off';
  const since = `${s.partial ? 'at least since' : 'since'} ${formatTimeOfDay(s.start)}`;
  label.textContent = snap.running ? `Playing ${since}` : `${formatTimeOfDay(s.start)} to ${formatTimeOfDay(s.end)}, ${dayWord(s.end)}`;

  renderZone(snap, s, extra);

  const ticking = snap.running && !s.afkNow && !!s.zone ? extra : 0;
  const maps = s.maps.length;
  $('stats').replaceChildren(
    stat('Active play', formatDuration(s.activeMs + ticking), 'in zones, not AFK'),
    stat('AFK', formatDuration(s.afkMs + (s.afkNow ? extra : 0))),
    stat('Maps', String(maps), s.mapsPerHour ? `${s.mapsPerHour.toFixed(1)} an hour` : maps ? 'this session' : 'none yet'),
    stat('Average map', s.avgMapMs ? formatDuration(s.avgMapMs) : '-', s.avgMapMs ? 'finished maps' : undefined),
    stat('Deaths', String(s.deaths)),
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
    'Today: ',
    el('b', undefined, formatDuration(t.playedMs + extra)),
    ' played, ',
    el('b', undefined, String(t.maps)),
    t.maps === 1 ? ' map, ' : ' maps, ',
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
  const meta = el('div', 'zone-meta', `${KIND_NAMES[z.kind]}, area level ${z.areaLevel}, here for ${formatDuration(snap.now - z.since + extra)}`);
  const name = el('div', 'zone-name', z.name);
  const stone = z.kind === 'map' ? artUrl(waystoneArt(z.areaLevel)) : undefined;
  if (stone) name.prepend(artImg(stone, 'waystone'));
  if (z.xpPercent !== undefined) {
    meta.append('. ');
    meta.append(el('span', z.xpPercent >= 100 ? 'ok' : 'warn', z.xpPercent >= 100 ? 'Full experience here' : `About ${z.xpPercent}% experience here`));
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
  const key = wanted ? `${wanted.url}#${wanted.col},${wanted.row}` : '';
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
    body.replaceChildren(
      el(
        'p',
        'empty',
        state?.loading
          ? 'Reading the game\'s log...'
          : 'No level-ups in the game\'s log yet. Your character shows here after its next level-up.',
      ),
    );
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
        'The game\'s log doesn\'t say which character you play, and there\'s no level-up yet this session, so this is a guess from the zones you played. Pick your character above if it\'s wrong.',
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
    const track = el('div', 'progress-track');
    const fill = el('div', 'progress-fill estimate');
    fill.style.width = `${Math.round(progress * 1000) / 10}%`;
    track.append(fill);
    const meta = el('div', 'progress-meta');
    meta.append(
      el('span', undefined, `About ${Math.round(progress * 100)}% to level ${c.level + 1} (estimate)`),
      el('span', undefined, nextMs >= 60_000 ? `Next level in about ${formatApprox(nextMs)} of play` : 'Next level any moment'),
    );
    bar.append(track, meta);
    parts.push(bar);
    const stats = el('div', 'char-stats');
    stats.append(
      stat('XP per hour', formatXp(c.xpPerHour), `over the last ${c.rateLevels === 1 ? 'level' : `${c.rateLevels} levels`}`),
      stat('XP this session', c.sessionXp !== undefined ? `~${formatXp(c.sessionXp + gainedNow)}` : '-', 'estimated'),
      stat('Level reached', formatTimeOfDay(c.reachedAt), dayWord(c.reachedAt)),
    );
    parts.push(stats);
  } else if (c.xpPerHour && c.stale && c.sinceLevelMs !== undefined && c.levelMs !== undefined) {
    parts.push(
      el(
        'p',
        'empty',
        `${formatApprox(c.sinceLevelMs)} of play since level ${c.level}, and a level has been taking about ${formatApprox(c.levelMs)}, ` +
          'so some of that play was likely on another character. The estimate comes back at the next level-up.',
      ),
    );
    const stats = el('div', 'char-stats');
    stats.append(
      stat('XP per hour', formatXp(c.xpPerHour), `over the last ${c.rateLevels === 1 ? 'level' : `${c.rateLevels} levels`}`),
      stat('Time per level', formatApprox(c.levelMs), 'at that rate'),
      stat('Level reached', formatTimeOfDay(c.reachedAt), dayWord(c.reachedAt)),
    );
    parts.push(stats);
  } else {
    parts.push(
      el(
        'p',
        'empty',
        `Experience per hour shows once the log has two level-ups in a row for ${c.name}, after your next level-up at the latest.`,
      ),
    );
  }

  if (c.levelUps.length) {
    const list = el('div', 'levelups');
    for (const l of c.levelUps.slice(0, 8)) {
      const chip = el('span', 'levelup');
      chip.append(el('b', undefined, `Level ${l.level}`), ` at ${formatTimeOfDay(l.time)}`);
      if (l.tookMs) chip.append(`, took ${formatApprox(l.tookMs)}`);
      list.append(chip);
    }
    parts.push(list);
  }
  body.replaceChildren(...parts);
}

// ---------------------------------------------------------------- maps

function renderMaps(snap: SessionSnapshot): void {
  const box = $('maps');
  const s = snap.session;
  const note = $('maps-note');
  if (!s || !s.maps.length) {
    note.textContent = '';
    box.replaceChildren(el('p', 'empty', s ? 'No maps yet this session.' : ''));
    return;
  }
  const extra = live();
  note.textContent = `${s.maps.length} ${s.maps.length === 1 ? 'map' : 'maps'}`;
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

// ---------------------------------------------------------------- page

function render(): void {
  if (!state) return;
  const snap = state.snapshot;
  $('version').textContent = `v${state.version}`;
  const page = state.page;
  const narrow = page !== 'home';
  if (document.body.classList.contains('narrow') !== narrow) {
    document.body.classList.toggle('narrow', narrow);
    reportArea();
  }
  $('page-name').textContent = narrow ? (state.tiles.find((t) => t.id === page)?.name ?? 'Dashboard') : 'Dashboard';
  renderTiles(state.tiles, page);
  renderGamePill(snap);
  // An app's page covers the dashboard: nothing more to draw under it.
  if (narrow) return;
  renderSession(snap);
  renderCharacterPicker(snap, state.picked);
  renderCharacter(snap);
  renderMaps(snap);
  $('log-path').textContent = state.logPath ? `Reading ${state.logPath}` : 'The game\'s Client.txt was not found.';
  $('choose-log').textContent = state.logPath ? 'Change...' : 'Choose Client.txt...';
}

function apply(next: DashboardState): void {
  state = next;
  receivedAt = Date.now();
  render();
}

$<HTMLSelectElement>('character').addEventListener('change', (e) => {
  void api.setCharacter((e.target as HTMLSelectElement).value).then(apply);
});
$('new-session').addEventListener('click', () => {
  void api.newSession(!state?.snapshot.session?.reset).then(apply);
});
$('choose-log').addEventListener('click', () => {
  void api.chooseLog().then(apply);
});
api.onUpdate(apply);

/** Tells main where an app's page goes: the content area, measured with the narrow rail. */
function reportArea(): void {
  const r = $('page-area').getBoundingClientRect();
  api.setArea({ x: r.left, y: r.top, width: r.width, height: r.height, narrow: document.body.classList.contains('narrow') });
}
new ResizeObserver(() => reportArea()).observe($('page-area'));
window.setInterval(() => {
  if (state?.snapshot.running) render();
}, 1000);

void api.load().then(apply);
