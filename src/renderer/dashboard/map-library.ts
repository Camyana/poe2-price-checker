/**
 * The Map history's library and player, after the player's own recorder
 * (poe2rec, Sep 2026): the maps by day with a thumbnail each on the left,
 * the picked map's video with its highlights on the timeline in the middle,
 * and the highlights themselves (drops, deaths, level-ups, coming back in,
 * clips) on the right.
 *
 * Its DOM is made once and updated as state comes in (every few seconds
 * while a map runs), so the video keeps playing through updates. Videos and
 * thumbnails load from the app's own scheme (mediaUrl, src/main/map-media.ts).
 *
 * A clip is picked on the timeline (Dec 20 2026, Cam's ask): Clip, or Make
 * clip beside a drop, puts a band on it with a handle at each end to drag (I
 * and O set them at the playhead), and a bar under it to play the pick, choose
 * its quality and save it.
 */
import {
  clipItem,
  clipMegabytes,
  CLIP_QUALITIES,
  clipRange,
  clockTime,
  footageLength,
  hasVideo,
  MAX_CLIP_SECONDS,
  mediaUrl,
  runEvents,
  runValue,
  type ClipQuality,
  type MapRunRecord,
  type RunEvent,
  type RunEventKind,
} from '../../core/maps';
import { formatDuration, formatTimeOfDay } from '../../core/session/format';
import type { DashboardBridge, DashboardState, MapsState } from '../../shared/dashboard-ipc';
import { el, makeButton } from './dom';

export interface LibraryHost {
  api: DashboardBridge;
  apply(state: DashboardState): void;
  /** A value in divine as the page shows it ("1.5 div", "40 ex"). */
  valueText(divine: number, m: MapsState): string;
}

type Filter = 'all' | 'starred' | 'drops' | 'deaths' | 'clips';
const FILTERS: { id: Filter; name: string }[] = [
  { id: 'all', name: 'All' },
  { id: 'starred', name: '\u2605 Starred' },
  { id: 'drops', name: '\u25c6 Drops' },
  { id: 'deaths', name: 'Deaths' },
  { id: 'clips', name: 'Clips' },
];

/** Each highlight's mark: the glyph in its circle and on the timeline (colours are in dashboard.css, .k-<kind>). */
const KINDS: Record<RunEventKind, { glyph: string; name: string }> = {
  drop: { glyph: '\u25c6', name: 'Drop' },
  death: { glyph: '\u2715', name: 'Death' },
  level: { glyph: '\u25b2', name: 'Level up' },
  return: { glyph: '\u21bb', name: 'Back in' },
  clip: { glyph: '\u2702', name: 'Clip' },
};
const SPEEDS = [1, 1.5, 2, 0.5];
/** A highlight plays from this many seconds before it, to see it happen. */
const LEAD_IN = 3;
const SKIP = 10;

const runClips = (r: MapRunRecord) => r.drops.filter((d) => d.clip).length + (r.clips?.length ?? 0);

export function dayLabel(time: number): string {
  const d = new Date(time);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  const days = (today.getTime() - d.getTime()) / 86_400_000;
  return d.toLocaleDateString(undefined, days < 6 ? { weekday: 'long' } : { weekday: 'short', day: 'numeric', month: 'long' });
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export class MapLibrary {
  readonly root = el('div', 'lib');
  private m: MapsState | null = null;
  private selected: string | null = null;

  /** The map picked in the player (the Montage panel's "This map"). */
  get selectedRun(): string | null {
    return this.selected;
  }
  private filter: Filter = 'all';
  private search = '';
  private listKey = '';
  private detailKey = '';
  private src = '';
  private events: RunEvent[] = [];
  private seeking = false;
  /** A clip being picked on the timeline: seconds into the picked map's video, and the drop it's of. */
  private pick: { runId: string; from: number; to: number; drop?: number; quality: ClipQuality } | null = null;
  private dragging: 'from' | 'to' | null = null;
  /** Playing the pick: pause here. */
  private previewEnd: number | null = null;
  private clipBtn: HTMLButtonElement | null = null;
  private readonly fitter: ResizeObserver;

  private readonly tiles = el('div', 'lib-tiles');
  private readonly filters = el('div', 'lib-filters');
  private readonly items = el('div', 'lib-items');
  private readonly head = el('div', 'lib-head');
  private readonly stage = el('div', 'lib-stage');
  private readonly video = el('video', 'lib-video');
  private readonly placeholder = el('div', 'lib-placeholder');
  private readonly bigPlay = el('span', 'lib-bigplay', '\u25b6');
  private readonly track = el('div', 'tl-track');
  private readonly fill = el('div', 'tl-fill');
  private readonly marks = el('div', 'tl-marks');
  private readonly tip = el('div', 'tl-tip');
  private readonly range = el('div', 'tl-range');
  private readonly fromHandle = el('span', 'tl-handle');
  private readonly toHandle = el('span', 'tl-handle');
  private readonly pickBar = el('div', 'lib-pick');
  private readonly pickText = el('span', 'lib-pick-text');
  private readonly pickQualities = el('span', 'seg-chips');
  private readonly pickSize = el('span', 'lib-pick-size');
  private readonly pickSave: HTMLButtonElement;
  private readonly timeText = el('span', 'lib-time', '0:00 / 0:00');
  private readonly playBtn: HTMLButtonElement;
  private readonly speedBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly volume = el('input', 'lib-volume');
  private readonly evCount = el('span', 'lib-count', '0');
  private readonly evList = el('div', 'ev-list');

  constructor(private readonly host: LibraryHost) {
    // ---- the list
    const list = el('section', 'card lib-list');
    list.setAttribute('aria-label', 'Maps');
    const search = el('input', 'lib-search');
    search.type = 'search';
    search.placeholder = 'Search maps, drops, characters';
    search.setAttribute('aria-label', 'Search maps');
    search.addEventListener('input', () => {
      this.search = search.value.trim().toLowerCase();
      this.paintList(true);
    });
    this.filters.setAttribute('role', 'radiogroup');
    this.filters.setAttribute('aria-label', 'Show');
    this.items.setAttribute('role', 'listbox');
    this.items.setAttribute('aria-label', 'Maps');
    list.append(this.tiles, search, this.filters, this.items);

    // ---- the player
    const player = el('section', 'card lib-player');
    player.setAttribute('aria-label', 'Player');
    this.video.preload = 'metadata';
    this.video.playsInline = true;
    this.video.addEventListener('click', () => this.toggle());
    this.video.addEventListener('dblclick', () => this.setFocus(!this.root.classList.contains('focus')));
    // The focus view fits the page to the window: refit as it, the page's head or the clip bar change size.
    this.fitter = new ResizeObserver(() => this.fitFocus());
    for (const e of ['play', 'pause', 'ended']) this.video.addEventListener(e, () => this.paintPlaying());
    this.video.addEventListener('pause', () => (this.previewEnd = null));
    this.video.addEventListener('timeupdate', () => {
      if (this.previewEnd !== null && this.video.currentTime >= this.previewEnd) this.video.pause();
      this.paintTime();
    });
    this.video.addEventListener('loadedmetadata', () => {
      this.paintMarks();
      this.paintTime();
      this.paintPick();
    });
    this.video.addEventListener('volumechange', () => this.paintVolume());
    this.video.addEventListener('error', () => {
      if (!this.src) return;
      this.showPlaceholder("This video couldn't be played.", 'The file may have been moved or is still being written.');
    });
    this.bigPlay.setAttribute('aria-hidden', 'true');
    this.bigPlay.addEventListener('click', () => this.toggle());
    this.stage.append(this.video, this.bigPlay, this.placeholder);

    const timeline = el('div', 'lib-timeline');
    this.range.append(this.fromHandle, this.toHandle);
    this.range.hidden = true;
    for (const [handle, which] of [[this.fromHandle, 'from'], [this.toHandle, 'to']] as const) {
      handle.setAttribute('role', 'slider');
      handle.setAttribute('aria-label', which === 'from' ? 'Clip start' : 'Clip end');
      handle.addEventListener('pointerdown', (e) => {
        if (!this.pick) return;
        e.stopPropagation();
        this.dragging = which;
        this.track.setPointerCapture(e.pointerId);
      });
    }
    this.track.append(this.fill, this.range, this.marks, this.tip);
    this.track.setAttribute('role', 'slider');
    this.track.setAttribute('aria-label', 'Seek');
    this.track.tabIndex = -1;
    this.track.addEventListener('pointerdown', (e) => {
      if (!this.playable()) return;
      this.seeking = true;
      this.track.setPointerCapture(e.pointerId);
      this.seekTo(this.fraction(e) * this.duration());
    });
    this.track.addEventListener('pointermove', (e) => {
      const f = this.fraction(e);
      this.tip.style.left = `${f * 100}%`;
      if (!(e.target as HTMLElement).classList.contains('tl-mark')) this.tip.textContent = clockTime(f * this.duration());
      this.track.classList.add('hover');
      if (this.dragging) {
        // The frame at the handle shows while it's dragged.
        this.dragTo(this.dragging, f * this.duration());
        this.seekTo(this.dragging === 'from' ? this.pick!.from : this.pick!.to);
      } else if (this.seeking) this.seekTo(f * this.duration());
    });
    this.track.addEventListener('pointerup', () => {
      this.seeking = false;
      this.dragging = null;
    });
    this.track.addEventListener('pointerleave', () => this.track.classList.remove('hover'));
    timeline.append(this.track);

    const controls = el('div', 'lib-controls');
    const back = makeButton('\u21ba 10', () => this.skip(-SKIP), 'lib-btn');
    back.title = `Back ${SKIP} s (\u2190: 5 s)`;
    this.playBtn = makeButton('\u25b6', () => this.toggle(), 'lib-play');
    this.playBtn.setAttribute('aria-label', 'Play');
    const fwd = makeButton('10 \u21bb', () => this.skip(SKIP), 'lib-btn');
    fwd.title = `Forward ${SKIP} s (\u2192: 5 s)`;
    this.speedBtn = makeButton('1\u00d7', () => {
      const next = SPEEDS[(SPEEDS.indexOf(this.video.playbackRate) + 1) % SPEEDS.length] ?? 1;
      this.video.playbackRate = next;
      this.speedBtn.textContent = `${next}\u00d7`;
    }, 'lib-btn');
    this.speedBtn.title = 'Speed';
    this.muteBtn = makeButton('\u{1f50a}', () => (this.video.muted = !this.video.muted), 'lib-btn');
    this.muteBtn.setAttribute('aria-label', 'Mute');
    this.volume.type = 'range';
    this.volume.min = '0';
    this.volume.max = '1';
    this.volume.step = '0.05';
    this.volume.value = '0.8';
    this.volume.setAttribute('aria-label', 'Volume');
    this.video.volume = 0.8;
    this.volume.addEventListener('input', () => {
      this.video.volume = Number(this.volume.value);
      this.video.muted = false;
    });
    const focus = makeButton('\u26f6', () => this.setFocus(!this.root.classList.contains('focus')), 'lib-btn');
    focus.title = 'Focus view (F)';
    focus.setAttribute('aria-label', 'Focus view');
    controls.append(this.timeText, el('span', 'grow'), back, this.playBtn, fwd, el('span', 'grow'), this.speedBtn, this.muteBtn, this.volume, focus);

    // The clip being picked: its span, quality and size, and what to do with it.
    this.pickBar.hidden = true;
    this.pickBar.setAttribute('aria-label', 'Clip');
    const playPick = makeButton('\u25b6 Play it', () => this.playPick(), 'btn small');
    playPick.title = 'Plays the clip as picked';
    this.pickSave = makeButton('Save clip', () => this.savePick(), 'btn small primary');
    const cancel = makeButton('Cancel', () => this.endPick(), 'btn small');
    cancel.title = 'Esc';
    const top = el('div', 'lib-pick-row');
    top.append(el('span', 'lib-pick-icon', '\u2702'), this.pickText, el('span', 'grow'), playPick, this.pickSave, cancel);
    const bottom = el('div', 'lib-pick-row');
    bottom.append(this.pickQualities, this.pickSize, el('span', 'grow'), el('span', 'lib-pick-hint', 'Drag the ends on the timeline. I and O set them at the playhead.'));
    this.pickBar.append(top, bottom);
    player.append(this.head, this.stage, timeline, this.pickBar, controls);

    // ---- the highlights
    const side = el('section', 'card lib-events');
    side.setAttribute('aria-label', 'Highlights');
    const sideHead = el('div', 'card-head');
    sideHead.append(el('h2', undefined, 'Highlights'), this.evCount);
    const legend = el('div', 'ev-legend');
    for (const [kind, k] of Object.entries(KINDS)) {
      const item = el('span', `ev-key k-${kind}`);
      item.append(el('span', 'ev-dot', k.glyph), k.name);
      legend.append(item);
    }
    side.append(sideHead, this.evList, legend);

    this.root.append(list, player, side);
    this.paintPlaying();
    this.paintVolume();
    document.addEventListener('keydown', (e) => this.key(e));
  }

  /** Takes in new state: redraws what changed, and leaves the video alone. */
  update(m: MapsState): void {
    this.m = m;
    if (!this.selected || !m.runs.some((r) => r.id === this.selected)) {
      // The newest map with a video to watch, else the newest.
      this.selected = (m.runs.find((r) => hasVideo(r)) ?? m.runs[0])?.id ?? null;
    }
    this.paintTiles(m);
    this.paintList(false);
    this.paintDetail();
  }

  /** The page is hidden or left. */
  pause(): void {
    this.video.pause();
  }

  // ---------------------------------------------------------------- list

  private paintTiles(m: MapsState): void {
    const tile = (label: string, value: string, sub: string, tip?: string) => {
      const t = el('div', 'lib-tile');
      t.append(el('span', 'lib-tile-label', label), el('span', 'lib-tile-value', value), el('span', 'lib-tile-sub', sub));
      if (tip) t.title = tip;
      return t;
    };
    const { today, week, all } = m.totals;
    const value = (v: number) => this.host.valueText(v, m);
    this.tiles.replaceChildren(
      tile('Today', plural(today.maps, 'map'), formatDuration(today.ms), `${plural(today.drops, 'drop')} noted`),
      tile('Value today', today.value ? value(today.value) : '-', today.perHour !== undefined ? `${value(today.perHour)} an hour` : '\u00a0'),
      tile('7 days', week.value ? value(week.value) : '-', plural(week.maps, 'map'), `All: ${plural(all.maps, 'map')}, ${value(all.value)}`),
    );
  }

  private visibleRuns(m: MapsState): MapRunRecord[] {
    return m.runs.filter((r) => {
      if (this.filter === 'starred' && !r.starred) return false;
      if (this.filter === 'drops' && !r.drops.length) return false;
      if (this.filter === 'deaths' && !r.deaths) return false;
      if (this.filter === 'clips' && !runClips(r)) return false;
      if (!this.search) return true;
      const text = [r.name, r.areaId, r.character ?? '', ...r.drops.map((d) => d.name)].join('\n').toLowerCase();
      return text.includes(this.search);
    });
  }

  private paintList(force: boolean): void {
    const m = this.m;
    if (!m) return;
    const runs = this.visibleRuns(m);
    const key = JSON.stringify([
      this.filter,
      this.search,
      this.selected,
      m.clipping,
      runs.map((r) => [r.id, r.name, r.open ? Math.floor(r.ms / 60_000) : r.ms, r.deaths, r.drops.length, runValue(r), r.starred, runClips(r), r.footage?.video, r.footage?.deleted, r.open]),
    ]);
    if (!force && key === this.listKey) return;
    this.listKey = key;

    this.filters.replaceChildren(
      ...FILTERS.map((f) => {
        const b = makeButton(f.name, () => {
          this.filter = f.id;
          this.paintList(true);
        }, `lib-filter${this.filter === f.id ? ' on' : ''}`);
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(this.filter === f.id));
        return b;
      }),
    );

    if (!m.runs.length) {
      this.items.replaceChildren(el('p', 'lib-empty', m.enabled ? 'No maps yet. They show here as you run them.' : 'No maps yet.'));
      return;
    }
    if (!runs.length) {
      this.items.replaceChildren(el('p', 'lib-empty', 'No maps match.'));
      return;
    }
    const nodes: HTMLElement[] = [];
    let day = '';
    for (const run of runs) {
      const d = dayLabel(run.start);
      if (d !== day) {
        day = d;
        nodes.push(el('div', 'lib-day', d));
      }
      nodes.push(this.item(run, m));
    }
    this.items.replaceChildren(...nodes);
  }

  private item(run: MapRunRecord, m: MapsState): HTMLElement {
    const b = el('button', `lib-item${run.id === this.selected ? ' on' : ''}${run.open ? ' now' : ''}`);
    b.type = 'button';
    b.dataset.run = run.id;
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(run.id === this.selected));
    b.addEventListener('click', () => this.select(run.id));

    const thumb = el('span', 'lib-thumb');
    if (hasVideo(run)) {
      const img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = mediaUrl('thumb', run.id, undefined, run.footage?.video);
      img.addEventListener('error', () => img.remove());
      thumb.append(img);
    } else if (run.open && run.footage) {
      thumb.append(el('span', 'lib-rec', '\u25cf REC'));
    } else {
      thumb.append(el('span', 'lib-novideo', run.footage?.deleted ? 'Video deleted' : run.footage ? 'No video' : 'Notes only'));
    }
    thumb.append(el('span', 'lib-dur', clockTime(run.ms / 1000)));

    const text = el('span', 'lib-item-text');
    const title = el('span', 'lib-item-title', run.name || run.areaId);
    if (run.starred) title.append(el('span', 'lib-star', '\u2605'));
    const sub = el('span', 'lib-item-sub', [formatTimeOfDay(run.start), `L${run.areaLevel}`, run.character].filter(Boolean).join(' \u00b7 '));
    const badges = el('span', 'lib-badges');
    if (run.open) badges.append(el('span', 'badge now', 'now'));
    badges.append(run.deaths ? el('span', 'badge bad', plural(run.deaths, 'death')) : el('span', 'badge good', 'Clean'));
    if (run.drops.length) {
      const value = runValue(run);
      badges.append(el('span', 'badge drop', `\u25c6 ${run.drops.length}${value ? ` \u00b7 ${this.host.valueText(value, m)}` : ''}`));
    }
    const clips = runClips(run);
    if (clips) badges.append(el('span', 'badge', `\u2702 ${clips}`));
    text.append(title, sub, badges);
    b.append(thumb, text);
    return b;
  }

  private select(id: string): void {
    if (this.selected === id) return;
    this.selected = id;
    for (const node of this.items.querySelectorAll<HTMLElement>('.lib-item')) {
      const on = node.dataset.run === id;
      node.classList.toggle('on', on);
      node.setAttribute('aria-selected', String(on));
    }
    this.paintDetail();
  }

  // ---------------------------------------------------------------- the picked map

  private run(): MapRunRecord | undefined {
    return this.m?.runs.find((r) => r.id === this.selected);
  }

  private paintDetail(): void {
    const m = this.m;
    const run = this.run();
    const key = JSON.stringify([run, m?.clipping, m?.rates, run?.open ? Math.floor(run.ms / 60_000) : 0]);
    if (key === this.detailKey) return;
    this.detailKey = key;
    if (this.pick && (this.pick.runId !== run?.id || !hasVideo(run))) this.pick = null;
    if (!m || !run) {
      this.head.replaceChildren(el('h2', 'lib-title', 'Pick a map to watch it'));
      this.setSource('');
      this.showPlaceholder('Pick a map to watch it', 'Every map you run while recording is on shows here.');
      this.events = [];
      this.paintEvents(undefined, m);
      this.paintMarks();
      return;
    }
    this.paintHead(run, m);
    if (hasVideo(run)) {
      this.setSource(mediaUrl('video', run.id, undefined, run.footage?.video), mediaUrl('thumb', run.id, undefined, run.footage?.video));
      this.placeholder.hidden = true;
      this.stage.classList.remove('empty');
    } else {
      this.setSource('');
      const f = run.footage;
      if (run.open) {
        this.showPlaceholder(
          f ? '\u25cf Recording this map' : 'Running this map',
          f ? 'Its video is ready to watch once the map ends: when you start the next one, or with End map. Drops show on the right as they are noted.' : 'It is not being recorded.',
        );
      } else if (f?.deleted) this.showPlaceholder('Its video was deleted', 'To make room, or by you. Its drops and clips are kept.');
      else if (f) this.showPlaceholder("Its video isn't ready", 'It is being put together, or that failed: its parts are in its folder.');
      else this.showPlaceholder('Not recorded', 'Turn on Record each map under Recording to watch your maps here.');
    }
    this.events = runEvents(run);
    this.paintEvents(run, m);
    this.paintMarks();
    this.paintTime();
    this.paintPick();
  }

  private paintHead(run: MapRunRecord, m: MapsState): void {
    const title = el('h2', 'lib-title', run.name || run.areaId);
    const chips = el('div', 'lib-chips');
    const value = runValue(run);
    const chip = (text: string, cls = '') => chips.append(el('span', `lib-chip ${cls}`.trim(), text));
    chip(`${dayLabel(run.start)} \u00b7 ${formatTimeOfDay(run.start)}`);
    chip(`Level ${run.areaLevel}`);
    if (run.character) chip(run.character);
    chip(formatDuration(run.ms));
    chip(run.deaths ? plural(run.deaths, 'death') : 'Clean', run.deaths ? 'bad' : 'good');
    if (value) chip(`\u25c6 ${this.host.valueText(value, m)}`, 'drop');

    const api = this.host.api;
    const apply = (p: Promise<DashboardState>) => void p.then((s) => this.host.apply(s));
    const actions = el('div', 'lib-actions');
    const star = makeButton(run.starred ? '\u2605 Starred' : '\u2606 Star', () => apply(api.mapsStar(run.id, !run.starred)), `btn small${run.starred ? ' on' : ''}`);
    const playable = hasVideo(run);
    const cutting = !!m.clipping?.startsWith(`${run.id}@`);
    const clip = makeButton(cutting ? 'Cutting the clip...' : '\u2702 Clip', () => {
      if (this.pick) this.endPick();
      else this.startPick(this.video.currentTime || 0);
    });
    clip.disabled = !playable || !!m.clipping;
    clip.title = 'Pick a clip on the timeline, around where the video is (I and O set its ends at the playhead)';
    this.clipBtn = clip;
    const folder = makeButton('Show in folder', () => apply(api.mapsOpen(run.id, 'video', 'folder')));
    folder.disabled = !run.footage || !!run.footage.deleted;
    const del = makeButton('Delete video', () => apply(api.mapsDeleteVideo(run.id)), 'btn small danger');
    del.disabled = !playable;
    del.title = 'Moves the video to the Recycle Bin (you are asked first). The map, its drops and clips stay.';
    if (run.open) {
      // The map being run: no video to clip or delete yet, but it can be ended now.
      const end = makeButton('\u25a0 End map', () => apply(api.mapsEnd(run.id)));
      end.title = 'Ends this map now, rather than when you start the next one: its recording stops and its video is ready to watch. Going back into it won\'t start it again.';
      actions.append(star, end, folder);
    } else actions.append(star, clip, folder, del);

    // In the focus view the lists are hidden: this brings them back (Dec 20 2026, Cam couldn't find the way).
    const back = makeButton('\u2039 Map list', () => this.setFocus(false), 'btn small lib-back');
    back.title = 'Shows the map list and highlights again (F or Esc)';
    const top = el('div', 'lib-head-top');
    top.append(back, title, actions);
    this.head.replaceChildren(top, chips);
  }

  /** Loads a video (its thumbnail shows until it plays), or none. */
  private setSource(url: string, poster = ''): void {
    if (url === this.src) return;
    this.src = url;
    this.video.pause();
    if (poster) this.video.poster = poster;
    else this.video.removeAttribute('poster');
    if (url) this.video.src = url;
    else this.video.removeAttribute('src');
    this.video.load();
    this.video.playbackRate = 1;
    this.speedBtn.textContent = '1\u00d7';
    this.paintPlaying();
  }

  private showPlaceholder(title: string, sub: string): void {
    this.placeholder.replaceChildren(el('strong', undefined, title), el('span', undefined, sub));
    this.placeholder.hidden = false;
    this.stage.classList.add('empty');
  }

  // ---------------------------------------------------------------- highlights

  private paintEvents(run: MapRunRecord | undefined, m: MapsState | null): void {
    this.evCount.textContent = String(this.events.length);
    if (!run || !m) {
      this.evList.replaceChildren();
      return;
    }
    if (!this.events.length) {
      this.evList.replaceChildren(el('p', 'lib-empty', run.open ? 'Nothing noted yet.' : 'A quiet map: nothing noted.'));
      return;
    }
    const api = this.host.api;
    const apply = (p: Promise<DashboardState>) => void p.then((s) => this.host.apply(s));
    const playable = hasVideo(run);
    this.evList.replaceChildren(
      ...this.events.map((e) => {
        const row = el('div', `ev-row k-${e.kind}${playable ? ' seekable' : ''}`);
        row.dataset.kind = e.kind;
        const main = el('button', 'ev-main');
        main.type = 'button';
        main.disabled = !playable;
        main.title = playable ? `Play from ${clockTime(Math.max(0, e.at - LEAD_IN))}` : '';
        main.addEventListener('click', () => {
          this.seekTo(Math.max(0, e.at - LEAD_IN));
          void this.video.play().catch(() => undefined);
        });
        const text = el('span', 'ev-text');
        text.append(el('span', 'ev-title', e.title));
        if (e.value) text.append(el('span', 'ev-value', this.host.valueText(e.value, m)));
        main.append(el('span', 'ev-dot', KINDS[e.kind].glyph), text, el('span', 'ev-time', clockTime(e.at)));
        row.append(main);

        const tools = el('span', 'ev-tools');
        const folder = (target: number | `c${number}`) => {
          const b = makeButton('Folder', () => apply(api.mapsOpen(run.id, target, 'folder')), 'link');
          b.title = 'Shows the clip in File Explorer, to share it';
          return b;
        };
        if (e.kind === 'drop' && e.index !== undefined) {
          const index = e.index;
          if (m.clipping === `${run.id}#${index}`) tools.append(el('span', 'muted', 'Cutting...'));
          else if (e.clip) tools.append(makeButton('Open clip', () => apply(api.mapsOpen(run.id, index, 'open')), 'link'), folder(index));
          else if (run.footage && !run.footage.deleted) {
            // A finished map's clip is picked on the timeline; a running map's is cut at once.
            const b = makeButton('Make clip', () => (playable ? this.startPick(e.at, index) : apply(api.mapsClip(run.id, index))), 'link');
            b.disabled = !!m.clipping;
            b.title = playable
              ? 'Pick the clip on the timeline, around the drop'
              : `From ${m.settings.clipLeadSeconds} s before the drop, ${m.settings.clipSeconds} s long`;
            tools.append(b);
          }
        } else if (e.kind === 'clip' && e.index !== undefined) {
          const item = clipItem('clip', e.index) as `c${number}`;
          tools.append(makeButton('Open', () => apply(api.mapsOpen(run.id, item, 'open')), 'link'), folder(item));
        }
        if (tools.childNodes.length) row.append(tools);
        return row;
      }),
    );
  }

  // ---------------------------------------------------------------- picking a clip

  /** A finished map's video is up, and no clip is being cut. */
  private canPick(): boolean {
    const run = this.run();
    return !!run && hasVideo(run) && this.playable() && !this.m?.clipping && this.duration() > 1;
  }

  /**
   * Starts picking a clip around the moment `at` (seconds into the video): the
   * settings' length, from their lead before it. `drop`: the clip is that
   * drop's. Goes to its start, unless `seek` is false.
   */
  private startPick(at: number, drop?: number, seek = true): void {
    const run = this.run();
    const m = this.m;
    if (!run || !m || !this.canPick()) return;
    const total = this.duration();
    const r = clipRange(at * 1000, m.settings.clipLeadSeconds * 1000, m.settings.clipSeconds * 1000, total * 1000);
    this.pick = {
      runId: run.id,
      from: r.from,
      to: Math.min(total, r.from + r.seconds),
      ...(drop !== undefined ? { drop } : {}),
      quality: this.pick?.quality ?? m.settings.clipQuality,
    };
    if (seek) this.seekTo(r.from);
    this.paintPick();
  }

  private endPick(): void {
    this.pick = null;
    this.dragging = null;
    if (this.previewEnd !== null) this.video.pause();
    this.paintPick();
  }

  /** A handle dragged to `t`: it stops a second short of the other end, and the clip at MAX_CLIP_SECONDS. */
  private dragTo(which: 'from' | 'to', t: number): void {
    const p = this.pick;
    if (!p) return;
    if (which === 'from') p.from = Math.min(Math.max(0, t, p.to - MAX_CLIP_SECONDS), p.to - 1);
    else p.to = Math.max(Math.min(this.duration(), t, p.from + MAX_CLIP_SECONDS), p.from + 1);
    this.paintPick();
  }

  /** An end set at `t` by key: past the other end, that end moves too, keeping the clip's length. */
  private setBound(which: 'from' | 'to', t: number): void {
    const p = this.pick;
    if (!p) return;
    const total = this.duration();
    const length = p.to - p.from;
    if (which === 'from') {
      p.from = Math.min(Math.max(0, t), total - 1);
      if (p.to <= p.from) p.to = Math.min(total, p.from + length);
      p.to = Math.min(p.to, p.from + MAX_CLIP_SECONDS);
    } else {
      p.to = Math.max(Math.min(total, t), 1);
      if (p.from >= p.to) p.from = Math.max(0, p.to - length);
      p.from = Math.max(p.from, p.to - MAX_CLIP_SECONDS);
    }
    this.paintPick();
  }

  private playPick(): void {
    const p = this.pick;
    if (!p) return;
    this.seekTo(p.from);
    void this.video.play().then(() => (this.previewEnd = p.to)).catch(() => undefined);
  }

  private savePick(): void {
    const p = this.pick;
    const m = this.m;
    if (!p || !m || m.clipping) return;
    const pick = { from: p.from, to: p.to, quality: p.quality };
    const api = this.host.api;
    const sent = p.drop !== undefined ? api.mapsClip(p.runId, p.drop, pick) : api.mapsClipAt(p.runId, pick);
    this.endPick();
    void sent.then((s) => this.host.apply(s));
  }

  /** The band on the timeline and the bar under it. */
  private paintPick(): void {
    const p = this.pick;
    const total = this.duration();
    const run = this.run();
    this.clipBtn?.classList.toggle('on', !!p);
    if (!p || !run || total <= 0) {
      this.range.hidden = true;
      this.pickBar.hidden = true;
      this.track.classList.remove('picking');
      return;
    }
    this.range.hidden = false;
    this.pickBar.hidden = false;
    this.track.classList.add('picking');
    this.range.style.left = `${(p.from / total) * 100}%`;
    this.range.style.width = `${((p.to - p.from) / total) * 100}%`;
    this.fromHandle.setAttribute('aria-valuetext', clockTime(p.from));
    this.toHandle.setAttribute('aria-valuetext', clockTime(p.to));
    const seconds = p.to - p.from;
    const drop = p.drop !== undefined ? run.drops[p.drop]?.name : undefined;
    this.pickText.textContent = `${drop ? `${drop}: ` : ''}${clockTime(p.from)} to ${clockTime(p.to)} \u00b7 ${
      seconds < 60 ? `${Math.round(seconds)} s` : clockTime(seconds)
    }`;
    this.pickQualities.replaceChildren(
      ...CLIP_QUALITIES.map((q) => {
        const b = makeButton(q.name, () => {
          p.quality = q.id;
          this.paintPick();
        }, `seg-chip${q.id === p.quality ? ' on' : ''}`);
        b.append(el('span', 'seg-sub', q.sub));
        b.setAttribute('aria-pressed', String(q.id === p.quality));
        return b;
      }),
    );
    const size = clipMegabytes(p.quality, seconds, run.footage?.bytes, total);
    this.pickSize.textContent = size ? `${size.atMost ? 'Up to' : 'About'} ${size.mb} MB` : '';
    this.pickSave.disabled = !!this.m?.clipping;
  }

  // ---------------------------------------------------------------- the timeline

  private duration(): number {
    const d = this.video.duration;
    if (Number.isFinite(d) && d > 0) return d;
    const run = this.run();
    const parts = run?.footage?.parts;
    return (parts?.length ? footageLength(parts) : (run?.ms ?? 0)) / 1000;
  }

  private paintMarks(): void {
    const total = this.duration();
    const run = this.run();
    this.marks.replaceChildren(
      ...(total > 0 && run && hasVideo(run) ? this.events : []).map((e) => {
        const mark = el('span', `tl-mark k-${e.kind}`);
        mark.style.left = `${Math.min(100, (e.at / total) * 100)}%`;
        const label = `${clockTime(e.at)}  ${e.title}`;
        mark.setAttribute('aria-label', label);
        mark.addEventListener('pointerenter', () => (this.tip.textContent = label));
        mark.addEventListener('pointerdown', (ev) => {
          ev.stopPropagation();
          this.seekTo(Math.max(0, e.at - LEAD_IN));
        });
        return mark;
      }),
    );
  }

  private fraction(e: PointerEvent): number {
    const r = this.track.getBoundingClientRect();
    return r.width ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : 0;
  }

  private playable(): boolean {
    return !!this.src;
  }

  private seekTo(seconds: number): void {
    if (!this.playable()) return;
    this.video.currentTime = Math.min(Math.max(0, seconds), this.duration() || seconds);
    this.paintTime();
  }

  private skip(by: number): void {
    this.seekTo(this.video.currentTime + by);
  }

  private toggle(): void {
    if (!this.playable()) return;
    if (this.video.paused) void this.video.play().catch(() => undefined);
    else this.video.pause();
  }

  private paintTime(): void {
    const total = this.duration();
    const now = this.src ? this.video.currentTime : 0;
    this.timeText.textContent = `${clockTime(now)} / ${clockTime(total)}`;
    this.fill.style.width = `${total > 0 ? Math.min(100, (now / total) * 100) : 0}%`;
    this.track.setAttribute('aria-valuetext', clockTime(now));
  }

  private paintPlaying(): void {
    const playing = !this.video.paused && !this.video.ended;
    this.playBtn.textContent = playing ? '\u275a\u275a' : '\u25b6';
    this.playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    this.playBtn.disabled = !this.playable();
    this.stage.classList.toggle('playing', playing);
  }

  private paintVolume(): void {
    const quiet = this.video.muted || this.video.volume === 0;
    this.muteBtn.textContent = quiet ? '\u{1f507}' : '\u{1f50a}';
    this.muteBtn.setAttribute('aria-label', quiet ? 'Sound on' : 'Mute');
  }

  /**
   * The focus view: just the player, sized so the whole page (its head, the
   * player's title, timeline, clip bar and controls) fits the window, so the
   * controls and the way back never end up below the fold.
   */
  private setFocus(on: boolean): void {
    this.root.classList.toggle('focus', on);
    const page = this.root.parentElement;
    const scroller = this.root.closest<HTMLElement>('.main');
    if (on && page && scroller) {
      this.fitter.observe(page);
      this.fitter.observe(scroller);
      this.fitFocus();
      scroller.scrollTop = 0;
    } else {
      this.fitter.disconnect();
      this.root.style.removeProperty('--focus-stage');
    }
  }

  /** The video's height in the focus view: what the window has left after everything else on the page. */
  private fitFocus(): void {
    const page = this.root.parentElement;
    const scroller = this.root.closest<HTMLElement>('.main');
    if (!page || !scroller || !this.root.classList.contains('focus')) return;
    const style = getComputedStyle(scroller);
    const room = scroller.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const rest = page.offsetHeight - this.stage.offsetHeight;
    const height = `${Math.max(200, Math.floor(room - rest - 2))}px`;
    if (this.root.style.getPropertyValue('--focus-stage') !== height) this.root.style.setProperty('--focus-stage', height);
  }

  /** Space plays or pauses, the arrows skip 5 s, F is the focus view, I and O set a clip's ends, Esc leaves either. */
  private key(e: KeyboardEvent): void {
    if (!this.root.isConnected || this.root.offsetParent === null || e.ctrlKey || e.altKey || e.metaKey) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable]')) return;
    if (e.key === 'Escape' && this.pick) this.endPick();
    else if (e.key === 'Escape' && this.root.classList.contains('focus')) this.setFocus(false);
    else if ((e.key === 'i' || e.key === 'I' || e.key === 'o' || e.key === 'O') && this.canPick()) {
      if (!this.pick) this.startPick(this.video.currentTime, undefined, false);
      this.setBound(e.key.toLowerCase() === 'i' ? 'from' : 'to', this.video.currentTime);
    } else if (e.key === 'f' || e.key === 'F') this.setFocus(!this.root.classList.contains('focus'));
    else if (e.key === ' ' && this.playable()) this.toggle();
    else if (e.key === 'ArrowLeft' && this.playable()) this.skip(-5);
    else if (e.key === 'ArrowRight' && this.playable()) this.skip(5);
    else return;
    e.preventDefault();
  }
}
