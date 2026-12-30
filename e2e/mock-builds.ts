import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A stand-in for poe.ninja's builds page, as the Players like you tab reads it
 * (src/core/pob/players-page-script.ts says what the real one looks like): the
 * player count, then a list for each filter that draws only the rows in view.
 * A character's page has what src/main/ninja-page.ts goes by: the character
 * comes when the page loads, its Path of Building code when the copy button is
 * pressed (as poe.ninja did on 2026-12-30).
 */

/** One list: [name, share], most used first. */
export type MockList = { title: string; rows: [string, number][] };
/** The lists by dimension, and how many players they count. */
export type MockGroup = { players: number; lists: Record<string, MockList> };

export interface MockBuilds {
  url: string;
  /** Every address the page was opened at. */
  opened: string[];
  /** What the pages asked for by themselves. */
  asked: string[];
  close(): Promise<void>;
}

/** `answer` picks the group for an address; `characters` are the ones with a page, by name. */
export async function startBuilds(answer: (query: URLSearchParams) => MockGroup, characters: Record<string, { code: string; model: Record<string, unknown> }> = {}): Promise<MockBuilds> {
  const opened: string[] = [];
  const asked: string[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const api = /^\/api\/protected\/characters\/poe2\/builds\/\w+\/(character|pob-export)$/.exec(url.pathname)?.[1];
    const one = characters[api ? (url.searchParams.get('name') ?? '') : decodeURIComponent(url.pathname.split('/')[6] ?? '')];
    if (api && one) {
      asked.push(`${api} ${url.searchParams.get('name')}`);
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(api === 'character' ? { ...one.model, hasPathOfBuildingExport: true } : { export: one.code }));
      return;
    }
    if (one) {
      opened.push(`${url.pathname}${url.search}`);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(CHARACTER_PAGE);
      return;
    }
    if (!url.pathname.startsWith('/poe2/builds')) {
      res.writeHead(404).end();
      return;
    }
    opened.push(`${url.pathname}${url.search}`);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page(answer(url.searchParams)));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    opened,
    asked,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

const CHARACTER_PAGE = `<!doctype html><title>Builds - character</title>
<style>body { margin: 0; padding: 24px; background: #16181d; color: #dde; font: 14px sans-serif; } button { padding: 8px 14px; }</style>
<h1></h1><p>Export</p><button>Copy PoB code</button> <a href="pob2://poeninja/overview/code">Open in PoB</a>
<script>
  const [, , , , , account, name] = location.pathname.split('/').map(decodeURIComponent);
  document.querySelector('h1').textContent = name;
  const api = (what) => fetch('/api/protected/characters/poe2/builds/abc123/' + what + '?account=' + account + '&name=' + name).then((r) => r.json());
  api('character');
  const button = document.querySelector('button');
  button.addEventListener('click', () => {
    const text = api('pob-export').then((r) => new Blob([r.export], { type: 'text/plain' }));
    navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })]).then(() => (button.textContent = 'Copied'), (err) => (button.textContent = String(err)));
  });
</script>`;

function page(group: MockGroup): string {
  const data = JSON.stringify(group).replace(/</g, '\\u003c');
  return `<!doctype html><title>Builds</title>
<style>
  body { margin: 0; padding: 16px; background: #16181d; color: #dde; font: 14px sans-serif; }
  main { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
  h2 { font-size: 15px; }
  .filter-list { position: relative; height: 216px; overflow-y: auto; margin: 0; padding: 0; list-style: none; background: #20232a; }
  .filter-list div { position: relative; }
  .filter-list li { position: absolute; left: 0; right: 0; height: 36px; line-height: 36px; padding: 0 10px; display: flex; justify-content: space-between; box-sizing: border-box; }
</style>
<p id="found">Loading</p><main></main>
<script>
  const group = ${data};
  // The real page asks for its lists after it loads.
  setTimeout(() => {
    document.querySelector('#found').innerHTML = 'Found <b>' + group.players.toLocaleString('en-US') + '</b> characters.';
    for (const [dimension, list] of Object.entries(group.lists)) {
      const section = document.createElement('section');
      const h2 = document.createElement('h2');
      h2.textContent = list.title;
      const ul = document.createElement('ul');
      ul.className = 'filter-list';
      const inner = document.createElement('div');
      inner.style.height = list.rows.length * 36 + 'px';
      ul.append(inner);
      const draw = () => {
        const from = Math.max(0, Math.floor(ul.scrollTop / 36) - 2);
        inner.replaceChildren(...list.rows.slice(from, from + 10).map(([name, percent], i) => {
          const li = document.createElement('li');
          li.dataset.filterDimension = dimension;
          li.dataset.filterKey = name;
          li.dataset.reactWindowIndex = from + i;
          li.style.top = (from + i) * 36 + 'px';
          const share = document.createElement('span');
          share.className = 'filter-percentage';
          share.textContent = percent + '%';
          li.append(name, share);
          return li;
        }));
      };
      ul.addEventListener('scroll', draw);
      section.append(h2, ul);
      document.querySelector('main').append(section);
      draw();
    }
  }, 600);
</script>`;
}
