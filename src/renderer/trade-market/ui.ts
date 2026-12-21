/**
 * Small pieces the Trade market and Path of Building pages share: an element
 * by id, a button, "5m ago", and the toast at the bottom of the page.
 */
import { el } from './doll';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Path of Building (PoE2)'s releases page, for "Get Path of Building". */
export const POB_DOWNLOAD = 'https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/latest';

let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** A short message at the bottom of the page (the page's #toast). */
export function toast(text: string): void {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 4200);
}

export function ago(at: number): string {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export function button(text: string, cls: string, onClick: () => void, title?: string): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  if (title) b.title = title;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}
