/**
 * The Atlas master card: the master's twelve passives laid out as the game's
 * master panel lays them out (four rows of three), the farm's picks lit with
 * the game's own lit art, so the player can copy the panel at a glance.
 * Hovering a passive shows its game text, and why the farm takes it.
 */
import { ATLAS_MASTERS, MASTER_POINTS, masterPassive, masterPassiveArt, type MasterPassive } from '../../core/farming/atlas-masters';
import type { MasterPlan } from '../../core/farming/types';

type Kid = Node | string | null | undefined | false;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  for (const k of kids) if (k !== null && k !== undefined && k !== false) n.append(k);
  return n;
}

function art(id: string, lit: boolean, cls: string): HTMLImageElement {
  const img = el('img', cls);
  img.src = masterPassiveArt(id, lit);
  img.alt = '';
  img.loading = 'lazy';
  img.addEventListener('error', () => img.classList.add('broken'), { once: true });
  return img;
}

// One tooltip for every card, on the body so no card clips it.
let tip: HTMLElement | undefined;

function showTip(at: HTMLElement, master: string, row: number, p: MasterPassive, why: string | undefined): void {
  tip ??= document.body.appendChild(el('div', 'master-tip'));
  tip.replaceChildren(
    el('div', 'master-tip-head', el('strong', '', p.name), el('span', '', `${master} · row ${row + 1}`)),
    el('div', 'master-tip-lines', ...p.lines.map((line) => el('div', '', line))),
    why === undefined
      ? el('div', 'master-tip-off', 'Not needed for this farm')
      : el('div', 'master-tip-why', el('b', '', 'Take this'), why ? ` ${why}` : ''),
  );
  tip.classList.add('show');
  const r = at.getBoundingClientRect();
  const t = tip.getBoundingClientRect();
  const gap = 10;
  let x = r.right + gap;
  if (x + t.width > innerWidth - 8) x = Math.max(8, r.left - gap - t.width);
  const y = Math.min(Math.max(8, r.top), innerHeight - t.height - 8);
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}

function hideTip(): void {
  tip?.classList.remove('show');
}

export function masterCard(plan: MasterPlan): HTMLElement {
  const master = ATLAS_MASTERS[plan.name];
  const why = new Map<string, string>();
  for (const pick of plan.passives) {
    const at = masterPassive(plan.name, pick.name);
    if (at) why.set(at.passive.id, pick.text);
  }

  const tiles = new Map<string, HTMLElement>();
  const grid = el('div', 'master-grid');
  master.rows.forEach((row, r) => {
    for (const p of row) {
      const taken = why.has(p.id);
      const tile = el('div', `master-tile${taken ? ' taken' : ''}`, art(p.id, taken, 'master-tile-art'));
      tile.tabIndex = 0;
      tile.setAttribute('aria-label', `${p.name}${taken ? ', taken' : ''}`);
      const show = () => showTip(tile, master.title, r, p, why.get(p.id));
      tile.addEventListener('mouseenter', show);
      tile.addEventListener('focus', show);
      tile.addEventListener('mouseleave', hideTip);
      tile.addEventListener('blur', hideTip);
      tiles.set(p.id, tile);
      grid.append(tile);
    }
  });

  const picks = el('ol', 'master-picks');
  for (const pick of plan.passives) {
    const at = masterPassive(plan.name, pick.name);
    const li = el(
      'li',
      '',
      at ? art(at.passive.id, true, 'master-pick-art') : el('span', 'master-pick-art'),
      el('div', 'master-pick-text', el('strong', '', at?.passive.name ?? pick.name), pick.text ? el('span', '', pick.text) : null),
    );
    const tile = at && tiles.get(at.passive.id);
    if (tile) {
      li.addEventListener('mouseenter', () => tile.classList.add('hot'));
      li.addEventListener('mouseleave', () => tile.classList.remove('hot'));
    }
    picks.append(li);
  }
  const free = MASTER_POINTS - why.size;
  if (free > 0) {
    picks.append(el('li', 'master-free', `${free} more point${free === 1 ? '' : 's'}: whatever suits your build`));
  }

  return el(
    'div',
    `card master m-${plan.name}`,
    el(
      'div',
      'master-top',
      el('span', 'card-kicker', 'Atlas master'),
      el('span', 'master-points', 'Points ', el('b', '', String(why.size)), ` / ${MASTER_POINTS}`),
    ),
    el('div', 'master-panel', el('div', 'master-title', master.title), grid),
    picks,
    el('p', 'master-foot', `Meet ${plan.name}: ${master.unlock.charAt(0).toLowerCase()}${master.unlock.slice(1)} Each row opens as you do the master's missions; picks can change any time.`),
  );
}
