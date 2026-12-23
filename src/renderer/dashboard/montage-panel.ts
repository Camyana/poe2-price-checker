/**
 * The Map history's Montage panel (Dec 21 2026, the player's ask): pick maps (one,
 * today's, the last week's, starred ones or any by hand), which drops, how
 * long each snap lasts, the size and whether each drop's name is written on
 * it, then make one video of a short snap of each drop
 * (core/maps/montage.ts; main cuts and joins them).
 */
import {
  dayStart,
  montageDrop,
  montageLength,
  montageMegabytes,
  montageRun,
  MONTAGE_SECONDS,
  MONTAGE_SIZES,
  montageSnaps,
  clipQualityPreset,
  type ClipQuality,
  type MapRunRecord,
} from '../../core/maps';
import { formatTimeOfDay } from '../../core/session/format';
import type { DashboardBridge, DashboardState, MapsState } from '../../shared/dashboard-ipc';
import { el, makeButton } from './dom';
import { dayLabel } from './map-library';

export interface MontageHost {
  api: DashboardBridge;
  apply(state: DashboardState): void;
  /** Draws the panel again after a pick. */
  redraw(): void;
  /** The map picked in the player, for "This map". */
  selectedRun(): string | null;
  /** A value in divine as the page shows it ("1.5 div", "40 ex"). */
  valueText(divine: number, m: MapsState): string;
}

/** Worth filters: every drop noted, or only the better ones (divine). */
const MIN_VALUES = [
  { value: 0, name: 'All noted' },
  { value: 1, name: '1 div or more' },
  { value: 5, name: '5 div or more' },
];

/** Maps whose video is there and that have drops: the ones a montage can show. */
export function montageMaps(m: MapsState): MapRunRecord[] {
  return m.runs.filter((r) => montageRun(r) && r.drops.length > 0);
}

export class MontagePanel {
  /** Maps picked; null until the panel first opens (then today's, or the newest). */
  private picked: Set<string> | null = null;
  private seconds: number | null = null;
  private quality: ClipQuality | null = null;
  private captions: boolean | null = null;
  private minValue = 0;

  constructor(private readonly host: MontageHost) {}

  /** What the panel shows depends on: redraw when it changes. */
  key(m: MapsState): string {
    return JSON.stringify([
      montageMaps(m).map((r) => `${r.id}:${r.drops.length}:${r.starred ? 1 : 0}`),
      m.montage,
      m.ffmpeg.encoder ?? null,
      this.host.selectedRun(),
      this.picked ? [...this.picked] : null,
      this.seconds,
      this.quality,
      this.captions,
      this.minValue,
    ]);
  }

  render(m: MapsState): HTMLElement {
    const maps = montageMaps(m);
    const st = m.settings;
    const seconds = this.seconds ?? st.montageSeconds;
    const quality = this.quality ?? st.montageQuality;
    const captions = this.captions ?? st.montageCaptions;
    if (!this.picked) {
      const today = maps.filter((r) => r.start >= dayStart(Date.now()));
      this.picked = new Set((today.length ? today : maps.slice(0, 1)).map((r) => r.id));
    }
    const picked = this.picked;
    for (const id of [...picked]) if (!maps.some((r) => r.id === id)) picked.delete(id);

    const card = el('section', 'card montage-panel');
    card.setAttribute('aria-label', 'Montage of drops');
    const head = el('div', 'card-head');
    head.append(el('h2', undefined, 'Montage of drops'), el('span', 'note', 'A short snap of each drop, joined into one video to share.'));
    card.append(head);
    if (!maps.length) {
      card.append(el('p', 'muted', 'No recorded map has drops yet. Maps show here once their video is ready.'));
      return card;
    }

    const rows = el('div', 'wiz-rows');
    rows.append(this.mapsRow(m, maps, picked));
    rows.append(
      row(
        'Drops',
        chips(
          'Drops',
          MIN_VALUES.map((v) => ({ text: v.name, on: this.minValue === v.value, pick: () => this.set(() => (this.minValue = v.value)) })),
        ),
      ),
      row(
        'Each drop',
        chips(
          'Seconds of each drop',
          MONTAGE_SECONDS.map((s) => ({ text: `${s} s`, on: seconds === s, pick: () => this.set(() => (this.seconds = s)) })),
        ),
      ),
      row(
        'Size',
        chips(
          'Size',
          MONTAGE_SIZES.map((q) => ({ text: q.name, sub: q.sub, on: quality === q.id, pick: () => this.set(() => (this.quality = q.id)) })),
        ),
      ),
    );
    const names = el('label', 'toggle');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = captions;
    box.addEventListener('change', () => this.set(() => (this.captions = box.checked)));
    names.append(box, el('span', 'track'), el('span', 'toggle-text', "Write each drop's name and worth on it"));
    rows.append(row('Names', names));
    card.append(rows);

    // What it comes to, and the button.
    const chosen = maps.filter((r) => picked.has(r.id));
    const snaps = montageSnaps(chosen, { seconds, minValue: this.minValue });
    const drops = snaps.reduce((n, s) => n + s.drops.length, 0);
    const length = montageLength(snaps);
    const mapCount = new Set(snaps.map((s) => s.runId)).size;
    const foot = el('div', 'montage-foot');
    if (m.montage) {
      const bar = el('div', 'montage-progress');
      const fill = el('span');
      fill.style.width = `${m.montage.total ? (m.montage.done / m.montage.total) * 100 : 0}%`;
      bar.append(fill);
      const text = el('span', 'montage-sum', `Cutting snap ${Math.min(m.montage.done + 1, m.montage.total)} of ${m.montage.total}...`);
      foot.append(text, bar, makeButton('Stop', () => void this.host.api.mapsMontage({ act: 'cancel' }).then((s) => this.host.apply(s))));
    } else {
      const cap = clipQualityPreset(quality).maxMbps ?? st.maxMbps;
      const sum = drops
        ? `${plural(drops, 'drop')} from ${plural(mapCount, 'map')} \u00b7 ${formatLength(length)}${cap ? ` \u00b7 up to ${montageMegabytes(cap, length)} MB` : ''}`
        : chosen.length
          ? 'None of the drops in those maps is on video at that worth.'
          : 'Pick a map or more.';
      const make = makeButton(
        'Make montage',
        () =>
          void this.host.api
            .mapsMontage({ make: { runIds: chosen.map((r) => r.id), seconds, quality, minValue: this.minValue, captions } })
            .then((s) => this.host.apply(s)),
        'btn small primary',
      );
      make.disabled = !drops || !m.ffmpeg.encoder;
      if (!m.ffmpeg.encoder) make.title = 'ffmpeg is needed: see Recording.';
      foot.append(el('span', `montage-sum${drops ? '' : ' muted'}`, sum), el('span', 'grow'), make);
    }
    card.append(foot);
    return card;
  }

  /** The maps to pick from, by day, with quick picks above. */
  private mapsRow(m: MapsState, maps: MapRunRecord[], picked: Set<string>): HTMLElement {
    const pickOnly = (runs: MapRunRecord[]) => this.set(() => (this.picked = new Set(runs.map((r) => r.id))));
    const today = maps.filter((r) => r.start >= dayStart(Date.now()));
    const week = maps.filter((r) => r.start >= dayStart(Date.now()) - 6 * 86_400_000);
    const starred = maps.filter((r) => r.starred);
    const selected = maps.find((r) => r.id === this.host.selectedRun());
    const quick = el('div', 'montage-quick');
    const add = (text: string, runs: MapRunRecord[], title: string, always = false) => {
      const b = makeButton(text, () => pickOnly(runs), 'chip');
      b.disabled = !always && !runs.length;
      b.title = title;
      quick.append(b);
    };
    if (selected) add(`This map: ${selected.name}`, [selected], 'Only the map picked in the player');
    add(`Today (${today.length})`, today, "Today's maps with drops");
    add(`Last 7 days (${week.length})`, week, 'The last week of maps with drops');
    add(`Starred (${starred.length})`, starred, 'Starred maps with drops');
    add('None', [], 'Pick maps one by one', true);

    const list = el('div', 'montage-maps');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', 'Maps');
    let day = '';
    for (const r of maps) {
      const d = dayLabel(r.start);
      if (d !== day) {
        day = d;
        list.append(el('div', 'montage-day', d));
      }
      const line = el('label', 'montage-map');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = picked.has(r.id);
      box.addEventListener('change', () =>
        this.set(() => {
          if (box.checked) picked.add(r.id);
          else picked.delete(r.id);
        }),
      );
      const shown = r.drops.filter((x) => montageDrop(x, this.minValue));
      const worth = shown.reduce((sum, x) => sum + (x.value ?? 0) * Math.max(1, x.count), 0);
      const sub = `${formatTimeOfDay(r.start)} \u00b7 ${plural(shown.length, 'drop')}${worth > 0 ? ` \u00b7 ${this.host.valueText(worth, m)}` : ''}`;
      line.append(box, el('span', 'montage-map-name', `${r.starred ? '\u2605 ' : ''}${r.name || r.areaId}`), el('span', 'muted', sub));
      list.append(line);
    }
    const value = el('div', 'montage-maps-value');
    value.append(quick, list);
    return row('Maps', value);
  }

  private set(change: () => void): void {
    change();
    this.host.redraw();
  }
}

function row(name: string, ...value: HTMLElement[]): HTMLElement {
  const r = el('div', 'wiz-row');
  const v = el('div', 'wiz-row-value');
  v.append(...value);
  r.append(el('span', 'wiz-row-name', name), v);
  return r;
}

function chips(label: string, list: { text: string; sub?: string; on: boolean; pick: () => void }[]): HTMLElement {
  const group = el('div', 'seg-chips');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', label);
  for (const c of list) {
    const b = makeButton(c.text, c.pick, `seg-chip${c.on ? ' on' : ''}`);
    if (c.sub) b.append(el('span', 'seg-sub', c.sub));
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(c.on));
    group.append(b);
  }
  return group;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** "48 s", "1 min 12 s". */
function formatLength(seconds: number): string {
  const s = Math.round(seconds);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
}
