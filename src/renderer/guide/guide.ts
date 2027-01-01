/**
 * The campaign guide overlay: the act and zone, what to do there, rewards
 * not to miss and an Optional section; lines with detail open on hover.
 * src/main/campaign-guide.ts follows Client.txt and sends a GuideState over
 * `window.guide`; the route is src/core/guide/campaign.ts.
 */
import type { GuideLine } from '../../core/guide/engine';
import type { GuideBridge, GuideState } from '../../shared/guide-ipc';

declare global {
  interface Window {
    guide: GuideBridge;
  }
}

const api = window.guide;
const $ = (id: string) => document.getElementById(id)!;
const panel = $('panel');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

/** "Act 3: Utzaal" -> "III"; interludes and the endgame get a star. */
function actGlyph(name: string): string {
  const m = /^Act (\d+)/.exec(name);
  return m ? ROMAN[Number(m[1]) - 1] ?? m[1]! : '\u2726';
}

/** "Ctrl+Shift+Right" -> "Ctrl+Shift+\u2192", so both keys fit on one line. */
function arrows(key: string): string {
  return key.replace(/\bLeft$/, '\u2190').replace(/\bRight$/, '\u2192').replace(/\bUp$/, '\u2191').replace(/\bDown$/, '\u2193');
}

/** How long the mouse must rest on a line before its detail opens. */
const HOVER_DELAY_MS = 1000;
let hoverTimer: number | undefined;

/** Fits the window to the panel after the layout settles. */
function fit(): void {
  requestAnimationFrame(() => api.resize(Math.ceil(panel.getBoundingClientRect().height)));
}

function closeDetails(): void {
  window.clearTimeout(hoverTimer);
  const open = document.querySelectorAll('.has-info.open');
  open.forEach((li) => li.classList.remove('open'));
  if (open.length) fit();
}

/**
 * A line of the guide. One with detail opens it after the mouse rests on it
 * for a second and closes it when the mouse leaves. The window is
 * click-through but still sees the mouse move (forwarded events), so this
 * works without taking clicks from the game.
 */
function line(l: GuideLine, className: string): HTMLLIElement {
  const li = el('li', className, '');
  if (l.zone) li.append(el('span', 'side-zone', l.zone));
  li.append(el('span', 'text', l.text));
  if (!l.info) return li;
  li.classList.add('has-info');
  const info = el('div', 'info', '');
  info.append(...l.info.split('\n').map((part) => el('div', 'info-line', part)));
  li.append(info);
  li.addEventListener('mouseenter', () => {
    closeDetails();
    hoverTimer = window.setTimeout(() => {
      li.classList.add('open');
      fit();
    }, HOVER_DELAY_MS);
  });
  li.addEventListener('mouseleave', closeDetails);
  return li;
}

function render(state: GuideState): void {
  window.clearTimeout(hoverTimer);
  const { view } = state;
  locked = state.locked;
  document.body.classList.toggle('unlocked', !state.locked);
  $('move').title = state.locked ? 'Move the guide' : 'Lock in place';
  document.body.classList.toggle('off-route', !view.onRoute);

  $('act-icon').textContent = actGlyph(view.actName);
  $('zone').textContent = view.step.zone;
  $('act').textContent = `${view.actName} · lv ${view.actLevels}`;
  const level = [view.areaLevel ? `area ${view.areaLevel}` : '', view.character ? `you ${view.character.level}` : '']
    .filter(Boolean)
    .join(' · ');
  $('tags').replaceChildren(
    ...(view.step.optional ? [el('span', 'pill subtle', 'Optional')] : []),
    ...(level ? [el('span', 'pill subtle level', level)] : []),
    el('span', 'pill accent progress', `${view.stepNumber}/${view.stepCount}`),
  );

  const where = $('where');
  where.hidden = view.onRoute || !view.currentZone;
  where.textContent = view.currentZone ? `You are in ${view.currentZone}` : '';

  $('objectives').replaceChildren(
    ...(view.actNote && view.stepNumber === 1 ? [el('li', 'note', view.actNote)] : []),
    ...view.objectives.map((l) => line(l, l.text.startsWith('Optional') ? 'objective optional' : 'objective')),
  );

  const optional = $('optional');
  $('optional-list').replaceChildren(...view.optional.map((l) => line(l, 'objective optional')));
  optional.hidden = view.optional.length === 0;

  const rewards = $('rewards');
  rewards.replaceChildren(...(view.step.rewards ?? []).map((r) => el('span', 'pill reward', `\u2605 ${r}`)));
  rewards.hidden = !view.step.rewards?.length;

  const tip = $('tip');
  tip.hidden = !view.step.tip;
  tip.textContent = view.step.tip ?? '';

  const upcoming = $('upcoming');
  if (view.upcoming.length) {
    upcoming.replaceChildren(
      el('span', 'then', view.freeOrder ? 'Also' : 'Then'),
      ...view.upcoming.map((u) => el('span', `next-zone${u.town ? ' town' : ''}${u.optional ? ' optional' : ''}`, u.zone)),
    );
  } else {
    upcoming.replaceChildren(el('span', 'then', 'End of the guide'));
  }

  $('keys').textContent = `Back ${arrows(state.hotkeys.prev)}  ·  Next ${arrows(state.hotkeys.next)}`;
  $('lock').hidden = state.locked;
  const logLine = $('log');
  logLine.hidden = !!state.logPath;
  logLine.textContent = 'Can\'t follow you yet. Use the keys above, or set the game folder in the app under General.';

  fit();
}

$('prev').addEventListener('click', () => api.prev());
$('next').addEventListener('click', () => api.next());
$('lock').addEventListener('click', () => api.lock());

// The window ignores the mouse while locked, but still sees it move over
// this button (forwarded events), so it can take the click.
let locked = true;
const move = $('move');
move.addEventListener('mouseenter', () => api.hover(true));
move.addEventListener('mouseleave', () => api.hover(false));
move.addEventListener('click', () => (locked ? api.unlock() : api.lock()));
// Leaving the window can skip a line's mouseleave, so close details here too.
document.documentElement.addEventListener('mouseleave', closeDetails);
api.onState(render);
