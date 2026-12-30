/**
 * "Update every 6 hours": the switch on the Prices page and the Currency tab
 * that keeps the open filter's tiers matching the prices, with or without the
 * designer open. The updates run in the main process (main/price-updates.ts).
 */
import { MAX_UPDATE_HOURS, MIN_UPDATE_HOURS, nextUpdateAt, retierText, updateHours, type PriceUpdateRun } from '../../core/filter';
import { h } from './preview';

/** The open filter's automatic price updates. */
export interface AutoUpdateHost {
  on(): boolean;
  hours(): number;
  /** How its last update went; undefined before the first. */
  last(): PriceUpdateRun | undefined;
  running(): boolean;
  /** Switching on updates the filter at once. */
  setOn(on: boolean): Promise<void>;
  setHours(hours: number): Promise<void>;
}

/** "14:30", with the day when that isn't today. */
function clock(at: number): string {
  const when = new Date(at);
  const time = when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return when.toDateString() === new Date().toDateString() ? time : `${when.toLocaleDateString([], { weekday: 'short' })} ${time}`;
}

/** What the updates did last and when the next is, and whether that is a problem. */
function statusText(host: AutoUpdateHost): [string, boolean] {
  if (!host.on()) return ['Re-tiers currency and uniques by price and saves this filter while the app runs.', false];
  if (host.running()) return ['Updating…', false];
  const run = host.last();
  if (!run) return ['The first update is about to run.', false];
  const next = clock(nextUpdateAt(run, host.hours()));
  if (run.failedAt !== undefined) return [`Not updated: ${run.problem}. Trying again at ${next}.`, true];
  return [`${clock(run.at!)}: ${retierText(run) ?? 'nothing to change'}. Next at ${next}.`, false];
}

export function autoUpdateRow(host: AutoUpdateHost, big = false): HTMLElement {
  const on = h('input', { type: 'checkbox', id: 'auto-update-on', checked: host.on(), 'aria-label': 'Update prices automatically' }) as HTMLInputElement;
  on.addEventListener('change', () => void host.setOn(on.checked));
  const hours = h('input', {
    type: 'number',
    id: 'auto-update-hours',
    min: String(MIN_UPDATE_HOURS),
    max: String(MAX_UPDATE_HOURS),
    step: '1',
    value: String(host.hours()),
    'aria-label': 'Hours between updates',
  }) as HTMLInputElement;
  hours.addEventListener('change', () => {
    const value = hours.value.trim() === '' ? undefined : updateHours(Number(hours.value));
    if (value === undefined) hours.value = String(host.hours());
    else void host.setHours(value);
  });
  const [text, warn] = statusText(host);
  return h(
    'div',
    { class: `auto-update${big ? ' big' : ''}`, id: 'auto-update' },
    h('label', { class: `switch${big ? ' big' : ''}` }, on, h('span', { class: 'slider' })),
    h(
      'div',
      { class: 'auto-update-text' },
      h('div', { class: 'auto-update-title' }, h('label', { for: 'auto-update-on' }, 'Update every'), hours, host.hours() === 1 ? 'hour' : 'hours'),
      h('div', { class: `auto-update-status${warn ? ' warn' : ''}`, id: 'auto-update-status' }, text),
    ),
  );
}
