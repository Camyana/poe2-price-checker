/**
 * Preload of the trade site itself, inside the Trade market page's
 * <webview> (sandboxed, context isolated). It touches nothing on the site
 * but this: "Compare with build" and "Pin" buttons beside each listing's own
 * buttons, which tell the page (ipcRenderer.sendToHost) which listing to
 * compare with the loaded Path of Building build, or to pin. It reads no page
 * data and exposes nothing to the site's scripts.
 *
 * The site's results (checked 2026-12-21): `.resultset .row[data-id]`, each
 * with `.right .details` holding its buttons ("Travel to Hideout" and the like).
 */
import { ipcRenderer } from 'electron';
import { COMPARE_MESSAGE, PIN_MESSAGE } from '../shared/trade-market-ipc';

const BUTTON_CLASS = 'poe2pc-compare';
const PIN_CLASS = 'poe2pc-pin';

function addButton(row: HTMLElement): void {
  const id = row.dataset.id;
  if (!id || row.querySelector(`.${BUTTON_CLASS}`)) return;
  const place = row.querySelector('.right .details') ?? row.querySelector('.right') ?? row;
  const button = document.createElement('button');
  button.type = 'button';
  // The site's own small button look, with a gold edge of the app's.
  button.className = `btn btn-xs btn-default ${BUTTON_CLASS}`;
  button.textContent = 'Compare with build';
  button.title = 'Compare this item with your Path of Building build (PoE2 Price Checker)';
  button.style.cssText = 'margin:2px 0 2px 4px;border-color:#a8782c;color:#f0c27a;';
  button.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    ipcRenderer.sendToHost(COMPARE_MESSAGE, id);
  });
  const pin = document.createElement('button');
  pin.type = 'button';
  pin.className = `btn btn-xs btn-default ${PIN_CLASS}`;
  pin.textContent = 'Pin';
  pin.title = 'Pin this listing to come back to it (PoE2 Price Checker: Pinned, beside History)';
  pin.style.cssText = 'margin:2px 0 2px 4px;border-color:#a8782c;color:#f0c27a;';
  pin.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    ipcRenderer.sendToHost(PIN_MESSAGE, id);
    pin.textContent = 'Pinned';
  });
  place.append(button, pin);
}

function scan(): void {
  document.querySelectorAll<HTMLElement>('.resultset .row[data-id]').forEach(addButton);
}

let queued = false;
function queueScan(): void {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    scan();
  });
}

window.addEventListener('DOMContentLoaded', () => {
  scan();
  new MutationObserver(queueScan).observe(document.body, { childList: true, subtree: true });
});
