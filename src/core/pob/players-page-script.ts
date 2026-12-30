/**
 * What runs inside poe.ninja's builds page to read the usage lists on it
 * (src/main/players-like-you.ts puts it there, in a world of its own). It only
 * looks at the page and scrolls its lists, which draw a few rows at a time:
 * it asks poe.ninja for nothing, and puts each list back where it was.
 *
 * The page as it was on 2026-12-30: "Found <b>420</b> characters.", then a
 * section for each filter, with an h2 and a .filter-list of rows
 * li[data-filter-dimension][data-filter-key][data-react-window-index], 36 px
 * each, the share in .filter-percentage (empty on a row picked or left out).
 */

/** Row height the page places rows by, in case it can't be read off a row. */
const ROW = 36;

/** What the page shows now: PageSurvey. */
export const SURVEY_SCRIPT = `(() => {
  const found = [...document.querySelectorAll('b')].find((b) => /Found\\s*$/.test(b.previousSibling?.textContent ?? '') && /character/.test(b.nextSibling?.textContent ?? ''));
  const lists = [...document.querySelectorAll('.filter-list')].map((list) => {
    const row = list.querySelector('li[data-filter-dimension]');
    return row && { dimension: row.dataset.filterDimension, title: list.closest('section')?.querySelector('h2')?.textContent?.trim() ?? '' };
  }).filter(Boolean);
  return { players: found ? Number(found.textContent.replace(/[^0-9]/g, '')) : null, lists };
})()`;

export interface PageSurvey {
  /** null until the page has its answer. */
  players: number | null;
  lists: { dimension: string; title: string }[];
}

/** Reads one list down to where names are used by fewer than `floor` percent: { rows, complete }. */
export function readListScript(dimension: string, floor: number): string {
  return `(async () => {
  const want = ${JSON.stringify(dimension)}.toLowerCase();
  const list = [...document.querySelectorAll('.filter-list')].find((l) => l.querySelector('li[data-filter-dimension]')?.dataset.filterDimension?.toLowerCase() === want);
  if (!list) return { rows: [], complete: false };
  const rows = new Map();
  let least = 100;
  const take = () => {
    for (const li of list.querySelectorAll('li[data-react-window-index]')) {
      const index = Number(li.dataset.reactWindowIndex);
      const text = li.querySelector('.filter-percentage')?.textContent ?? '';
      const percent = parseFloat(text.replace(/[^0-9.]/g, ''));
      rows.set(index, { name: li.dataset.filterKey, percent });
      if (Number.isFinite(percent)) least = Math.min(least, percent);
    }
  };
  /** Rows read with none missing, from the top. */
  const reach = () => { let n = 0; while (rows.has(n)) n++; return n; };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const before = list.scrollTop;
  const height = list.querySelector('li[data-react-window-index]')?.offsetHeight || ${ROW};
  /** How many rows there are; a list too short to scroll has them all drawn. */
  const count = () => (list.scrollHeight <= list.clientHeight + 1 ? rows.size : Math.round(list.scrollHeight / height));
  const until = Date.now() + 9000;
  let stuck = 0;
  take();
  while (Date.now() < until) {
    const n = reach();
    if (n >= count() || least < ${Number(floor)}) break;
    // A list can stop drawing for a moment: a slightly other place each time gets it going again.
    list.scrollTop = Math.max(0, n * height - (stuck % 3) * 17 - height);
    list.dispatchEvent(new Event('scroll'));
    await wait(stuck ? 120 : 40);
    take();
    stuck = reach() > n ? 0 : stuck + 1;
    if (stuck > 40) break;
  }
  const n = reach();
  const complete = n >= count() || least < ${Number(floor)};
  list.scrollTop = before;
  return { rows: [...rows.entries()].filter(([i, r]) => i < n && Number.isFinite(r.percent)).sort((a, b) => a[0] - b[0]).map(([, r]) => r), complete };
})()`;
}
