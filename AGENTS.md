# AGENTS.md

Guide for AI coding agents (Claude Code, Codex, Cursor, Copilot, Gemini and
others) working on this repository. It is just as useful to a person: it says
how the code is laid out, how to build, test and run it, and where each
feature lives. `README.md` is the user guide (every feature, setting and
hotkey); this file is the map for changing the code.

If your agent does not read `AGENTS.md` by itself, tell it to read this file
first. `CLAUDE.md` imports it for Claude Code.

## What this is

PoE2 Price Checker is a Windows tray app for Path of Exile 2, built with
Electron and TypeScript. Hover an item in game, press a hotkey, and a
transparent always-on-top overlay shows prices from the official trade site.
It also has a loot filter designer, a campaign guide overlay, a mod tier
checker, an OCR screen check, money making guides and a tracker for your own
trade listings.

No UI framework: renderers are plain TypeScript and CSS, bundled with esbuild.
The only runtime dependencies are `electron-updater` and `uiohook-napi` (sends
Ctrl+C to the game).

## Commands

Windows 10/11 and Node.js 20 or newer. Run everything from the repo root.

| Command | What it does |
| --- | --- |
| `npm install` | Installs dependencies. If Electron then fails to start, `npm rebuild electron uiohook-napi`. |
| `npm start` | Builds to `dist/` and starts the app (tray icon). Main-process logs print to this terminal. |
| `npm run dev` | Same, and opens the price overlay's dev tools. |
| `npm run designer` / `guides` / `sales` / `exchange` | Same, with the loot filter designer, money guides, My sales or currency exchange window open. |
| `npm run typecheck` | `tsc --noEmit` over `src`, `test` and `scripts`. The build does not type check. |
| `npm test` | Vitest unit tests in `test/` (about 480 tests, under 10 seconds, offline). |
| `npm run test:e2e` | Builds, then Playwright starts the real Electron app against a mock trade server (`e2e/`). |
| `npm run build` | esbuild bundles to `dist/` (`scripts/build.mjs`). |
| `npm run dist:win` | Builds an NSIS installer in `release/`. Read "Your own builds" below first. |

Before you call a change done, run `npm run typecheck` and `npm test`. Both
must pass; there is no linter or formatter, so match the style around you.

### Running and testing it safely

- **Only one copy can run.** The app holds a single-instance lock and keeps
  its settings in `%APPDATA%\poe2-price-checker\`, shared by an installed copy
  and one run from source. If the installed app is running (it lives in the
  tray), `npm start` quits silently. Quit the other copy from its tray menu
  first.
- **e2e tests open real windows.** Each spec starts the app with always-on-top
  overlays and a throwaway settings folder. Don't run `npm run test:e2e` while
  the player is in game; ask first. They need no network: the trade API and
  poe.ninja are mocked (`e2e/mock-trade-server.ts`, `e2e/mock-ninja.ts`).
- **The trade site's rate limits are per IP**, shared with any copy of the app
  running on the same PC, and going over them locks you out for minutes. Test
  against fixtures and the mock server. If you must hit the live API, keep it
  to a handful of requests.
- **Seeing a change**: quit the app (tray > Quit) and run `npm start` again;
  it rebuilds first. Tray > **Advanced settings** > **Reload settings
  file** re-reads `config.json` without a restart. For dev tools, start it
  with `npm run dev`: the tray menu then has a **Developer tools** submenu
  for each window (players never see it).

## Architecture

```
src/
  core/       Pure TypeScript. Never imports Electron. Everything testable lives here.
  main/       Electron main process: windows, hotkeys, tray, clipboard, files, OCR, updates.
  preload/    One small contextBridge script per window. No logic.
  shared/     IPC channel names and payload types: the contract between main, preload and renderer.
  renderer/   One folder per window: index.html, a .ts entry and .css. Runs sandboxed, no Node.
test/         Vitest unit tests, fixtures in test/fixtures/ (item text, filters, trade responses).
e2e/          Playwright tests that drive the built app, plus mock servers.
scripts/      Build, dev launcher, data generators, installer and release helpers (.mjs).
assets/       Icon, and PowerShell helpers: ocr.ps1 (Windows OCR), foreground.ps1 (focused window),
              focus-game.ps1 (brings the game to the front).
build/        installer.nsh (NSIS additions for the voice pack page).
```

The layers only depend downwards: `renderer` -> `shared` (types) and pure
`core` helpers; `main` -> `core` and `shared`; `core` -> nothing in this repo
but itself. Keep game and trade logic in `core` so it can be unit tested, and
keep `main` to wiring and OS work.

**Entry point.** `src/main/index.ts` creates every window and service, wires
the hotkeys (`applyConfig`), builds the tray menu, registers the overlay's IPC
handlers, and exposes test hooks on `globalThis.__poe2pc` when
`POE2PC_E2E=1`. Start reading there.

**Build.** `scripts/build.mjs` bundles `src/main/index.ts` (CommonJS, Node),
each `src/preload/*.ts` (CommonJS) and each renderer entry (IIFE, browser),
then copies each window's `index.html` and CSS into `dist/`. A new window
needs new entries there.

### The price check, end to end

```
hotkey (main/index.ts) -> PriceCheckService (main/price-check-service.ts)
  -> captureItemText (main/item-capture.ts): Ctrl+C or Ctrl+Alt+C to the game, read the clipboard
  -> parseItem (core/item/parser.ts): text -> ParsedItem
  -> PriceChecker.check (core/pricing/price-checker.ts): first PriceProvider that canHandle() wins
       ExchangeProvider (core/pricing/exchange-provider.ts): currency and other stackables;
         poe.ninja Currency Exchange price (core/pricing/currency-market.ts), else bulk trade offers
       SearchProvider (core/pricing/search-provider.ts): everything else, via a trade search;
         builds an editable SearchDraft, runs it, normalises and summarises the listings
  -> OverlayWindow.show (main/overlay-window.ts) -> renderer/overlay.ts draws the result
  -> the user edits filters in the overlay -> IPC.rerun -> provider.run(draft) again
```

Every trade request goes through `TradeApi` (`core/trade/trade-api.ts`) and
one shared `RateLimiter` (`core/trade/rate-limiter.ts`), created once in
`main/index.ts` (`tradeLimiter`). Mod lines are matched to trade stat ids by
`StatIndex` (`core/trade/stat-index.ts`) using the site's own stat list.

## Where each feature lives

| Feature (default key) | Main process | Core logic | Window | Tests |
| --- | --- | --- | --- | --- |
| Price check overlay (Ctrl+E) | `price-check-service.ts`, `overlay-window.ts`, `overlay-bounds.ts`, `item-capture.ts`, `check-log.ts` | `item/`, `pricing/`, `trade/` | `renderer/index.html`, `overlay.ts`, `styles.css` | `test/parser`, `query-builder`, `mod-value`, `pseudo`, ... `e2e/overlay.spec.ts`, `unique-picker.spec.ts` |
| Weigh stats: which lines raise an item's price (overlay button) | `price-check-service.ts` (`weigh`) | `pricing/stat-weights.ts` | `overlay.ts` (`weighing`, `paintWeights`) | `test/stat-weights.test.ts`, `e2e/stat-weights.spec.ts` |
| Mod tier checker (F6) | `tier-checker.ts` | `mods/tier-check.ts`, `mods/mod-db.ts`, `mods/mod-data.json` | `renderer/tiers/` | `test/tiers.test.ts`, `e2e/tiers.spec.ts` |
| Screen check: reveal tiers and reward prices (Ctrl+Q, F7) | `reveal-overlay.ts`, `windows-ocr.ts` (+ `assets/ocr.ps1`) | `mods/reveal.ts`, `pricing/reward-rows.ts` (rows, exchange prices), `pricing/reward-trade.ts` (gem rows via trade search) | `renderer/reveal/` | `test/reveal`, `reward-rows`, `reward-trade`, `e2e/reveal.spec.ts`, `rewards.spec.ts` |
| Loot filter designer (Ctrl+F) | `filter-designer.ts`, `game-sounds.ts`, `designer-market.ts` | `filter/` (parse, tiers, styles, strictness, build, chase bases, voices) | `renderer/filter-designer/` | `test/filter`, `parent-tiers`, `build-strictness`, `chase-bases`, `currency-tiers`..., `e2e/filter-designer.spec.ts`, `simple-mode.spec.ts`... |
| Reload in game (designer button: types `/reloaditemfilter` in chat) | `game-chat.ts` (+ `assets/focus-game.ps1`), `game-keys.ts` | `game-chat.ts`, `game-keys.ts` (chat key, picked filter) | `renderer/filter-designer/` | `test/game-chat.test.ts`, `game-keys.test.ts` |
| Campaign guide (Ctrl+Shift+G) | `campaign-guide.ts`, `client-log.ts`, `log-tailer.ts` | `guide/campaign.ts` (route), `guide/engine.ts`, `guide/log-parser.ts` | `renderer/guide/` | `test/guide.test.ts`, `e2e/guide.spec.ts` |
| Money making guides (Ctrl+O) | `money-guides.ts` | `farming/` (`guides.ts` is the content) | `renderer/money-guides/` | `test/farming.test.ts` |
| Currency exchange lookup (F9) | `currency-exchange.ts` | `pricing/exchange-lookup.ts` (search, units, converter), `pricing/currency-market.ts` (`catalog`, `history`) | `renderer/currency-exchange/` (`chart.ts` draws the chart) | `test/exchange-lookup.test.ts`, `e2e/currency-exchange.spec.ts` |
| Dashboard: the main window, feature tiles and play session stats (F10, tray icon click); the apps open as pages in it | `dashboard.ts`, `hosted-page.ts`, `session-tracker.ts` (reads `Client.txt` via `log-tailer.ts`) | `dashboard.ts` (tiles), `session/` (log lines, sessions, experience table) | `renderer/dashboard/` | `test/session.test.ts`, `e2e/dashboard.spec.ts` |
| My sales (tray menu) | `sales-tracker.ts` | `sales/` | `renderer/sales/` | `test/sales.test.ts` |
| Settings | `config-store.ts` | `config.ts` | (none: `config.json`) | `mergeConfig` in `test/query-builder.test.ts`, `bounds.test.ts` |
| Tray menu, hotkey wiring, sign-in | `index.ts`, `hotkeys.ts`, `poe-account.ts` | `copy-keys.ts` | | `test/copy-keys.test.ts` |
| Overlays hide when the game is not in front | `overlay-gate.ts`, `foreground-watcher.ts` (+ `assets/foreground.ps1`) | `game-focus.ts` | | `test/game-focus.test.ts`, `e2e/overlay-focus.spec.ts` |
| Game key bindings (Alt pins tooltips?) | `game-keys.ts` | `game-keys.ts` | | `test/game-keys.test.ts` |
| Auto-update | `updater.ts` | `update-status.ts` | | `test/update-status.test.ts` |
| Overlay appearance: theme, font, text size, opacity (tray menu) | `appearance.ts` (`OverlayAppearance` styles the overlays, `AppearanceWindow`) | `appearance.ts` (themes, fonts, CSS variables), `hotkey-menu.ts` (tray Hotkeys list) | `renderer/appearance/` | `test/appearance.test.ts`, `e2e/appearance.spec.ts` |

Main-process paths are under `src/main/`, core paths under `src/core/`.

The screen check reads a reward list in two steps. `findRewardList` matches
OCR lines that name a Currency Exchange item, a pile of one ("Verisium
Pile") or, with the trade site's gem list (`BaseTypeIndex.gemFor`), a
Runeshape gem row ("Skill Level 20: Conductive Runes"). The whole screen is
read, so only the largest group of matches lined up on one edge and
following each other down the screen is the list; the other matches
(tooltips, chat, ground labels) come back in `dropped` with the reason, and
lines lined up with the list are rows too. A row's box covers only its count
and item name (OCR word boxes, `nameBox`), and the tags start at
`rewardColumnX`, the list's edge, not its widest row. `reveal-overlay.ts`
leaves out text inside the app's own windows over the game
(`splitLinesByRects`) before matching. `priceRewardRows` prices the exchange rows
at once and marks gem rows pending; `RewardTradePrices.priceGems` then runs
one trade search per gem (cached 30 minutes), waiting for rate limit room
so price checks never queue behind it, and `reveal-overlay.ts` redraws the
tags as each answer comes in.

In the filter designer, `designer.ts` is the Advanced editor and the shell
both modes share (state, undo, save, voices); `simple-view.ts` is Simple mode
and its setup wizard; `build-view.ts`, `chase-view.ts`, `currency-view.ts` and
`style-view.ts` are pages; `preview.ts` draws item labels and plays sounds.
Large renderer files are split into sections by `// ----` banner comments.

## How to make common changes

**Add a setting.** Add the field with a doc comment to `AppConfig` and a
default to `DEFAULT_CONFIG` in `src/core/config.ts`, read it with
`store.get()` in main (or from `ctx.config` in pricing), and add a row to the
Settings table in `README.md`. `mergeConfig` drops keys that are not in
`DEFAULT_CONFIG` and fixes wrong types. The app writes every key back to
`config.json`, so changing a default does not reach existing users; to move
them off an old default, add it to `RETIRED_DEFAULTS`.

**Add a hotkey.** Add it to `hotkeys` in `AppConfig`/`DEFAULT_CONFIG`, then
register it in `applyConfig` in `src/main/index.ts` with
`hotkeys.set('name', accelerator, handler)` (an empty accelerator turns it
off; `set` returns false when another app owns the key). Avoid plain letters
and Ctrl+Alt+letter: the game still reads letters as movement and skills.
F-keys are the safest.

**Add or change a price filter.** Add the field to `SearchDraft.misc` (or a
stat/property draft) in `src/core/pricing/types.ts`, fill it in
`SearchProvider.createDraft`, map it to the trade query in
`src/core/pricing/query-builder.ts` (the only place that knows the trade
site's filter names), and draw its row in `renderTooltip` in
`src/renderer/overlay.ts`. Cover the query in `test/query-builder.test.ts`.

**Add a price source.** Implement `PriceProvider` (`src/core/pricing/types.ts`)
and add it to the list in the `PriceChecker` constructor. Order decides
priority.

**Parse a new item line.** Change `parseItem` in `src/core/item/parser.ts` and
add the copied text as a fixture in `test/fixtures/items/` (hover the item in
game, Ctrl+C, paste into a `.txt`). Advanced copies (Ctrl+Alt+C) carry tier
names and roll ranges; parse both forms. They also tag some lines with a note
(" — Unscalable Value"), which `parseModLine` strips (`ADVANCED_NOTE`), and
mark lines under a `{ ... Modifier }` header as `labelled`, so a numberless
mod the trade site lacks is still shown as unsearchable.

**A mod line finds no trade stat.** `StatIndex.match`
(`src/core/trade/stat-index.ts`) tries the exact wording, then letters only,
then counts evened out (`countKey`: "an additional Arrow" against "#
additional Arrows", plurals dropped), then turned-around wordings
(`NEGATION_SWAPS`: reduced/increased, slower/faster, fewer/additional,
Lose/Gain) and site rewordings (`WORDINGS`), then "#% chance to ...", "#% of
..." and "Always ..." at 100%. Relic lines look in the site's `sanctum` stat
group first. Things the site does that are easy to miss:
- Some stats are listed several times with the same words under different
  ids, one per mod family ("#% more Spell Fire Damage" is one id on wands and
  another on staves). `match` returns the others in `alternatives`, the draft
  keeps them in `anyOf`, and `query-builder.ts` searches them as a `count`
  group of min 1, so either id matches.
- Tagged stats ("(Jewel)", "(Charm)", "(Flask)", "(Global)") are found by
  their untagged words too. "(Local)" is only taken for a local line
  (`local-stats.ts` decides which lines are local, by item class).
- Wordings with fixed numbers ("per 20 Dexterity", "Every 10 seconds") pick
  the stat whose written numbers match the item; only the `#` slots give the
  value.
- A stat can span up to four lines; `multiLineStat` in `search-provider.ts`
  tries the joined lines before each line on its own.

`npm run stat-sweep` runs every mod in Path of Building's PoE2 data through
the same matching and checks each against the trade id Path of Building gives
it (`tradeHashes`), against a fresh stat list. It prints the counts per
domain and every line that is matched wrongly or not at all. Offline:
`--stats test/fixtures/live-stats.json --pob <folder of PoB's src/Data
.lua files>`. Run it after a patch; `wrong` should stay at 0.

**Add an IPC call to a window.** Every window follows the same four-file
pattern. For window `x`:
1. `src/shared/x-ipc.ts`: add the channel name and the method on the bridge interface.
2. `src/preload/x.ts`: forward the method to `ipcRenderer.invoke` / `send` / `on`.
3. `src/main/x.ts`: handle it with `ipcMain.handle` / `ipcMain.on` (in the class constructor).
4. `src/renderer/x/x.ts`: call it on `window.x`.

Validate everything that comes from a renderer in main (see how
`IPC.openExternal` in `main/index.ts` only opens pathofexile.com URLs).

**Add a window.** Copy the smallest existing one: `main/money-guides.ts` for
an app, `main/tier-checker.ts` for an overlay. Apps are pages inside the main
(dashboard) window, not windows of their own: open one with
`openAppWindow(this.host, '<pageId>', options)` (`main/hosted-page.ts`), add
its id to `PageId` in `core/dashboard.ts`, and set its `host` to the dashboard
in `main/index.ts`. Add its `shared/`, `preload/` and `renderer/<name>/`
files, then its two esbuild entries and the `index.html`/CSS copies in
`scripts/build.mjs`. Create it in `start()` in `main/index.ts` and give it a
tray menu entry and a dashboard tile (`featureTiles` in `core/dashboard.ts`,
opened through `launchers` in `main/index.ts`). e2e tests find an app's page
with `appPage(app, '/<name>/')` (`e2e/app-page.ts`). Keep
`contextIsolation: true`, `sandbox: true` and `nodeIntegration: false`, and a
Content-Security-Policy meta tag in its `index.html` (list any image hosts
you load from there).

**Overlays** (always-on-top windows over the game) must:
- show and hide only through `overlayGate` (`src/main/overlay-gate.ts`):
  call `overlayGate.track(win)` once, then `overlayGate.show(win)` and
  `overlayGate.hide(win)`, never `win.show()` / `win.hide()` directly, so
  they step aside while another app is in front;
- never take focus, so the game keeps the keyboard: the gate shows them
  inactive, and click-through ones are created with `focusable: false`
  (`overlay-window.ts` lends the price overlay the keyboard only while a
  number field is in use);
- take Escape only while open (see `syncCloseKey` in `main/index.ts`);
- take colours and sizes from the CSS variables in `renderer/styles.css`:
  `var(--edge)`, `var(--accent)` and the like rather than a hex colour, and
  `calc(13px * var(--text-scale))` rather than `13px`, so the Appearance
  window's themes and text size reach them. Main adds the chosen theme to
  each overlay page as an `html:root` block (`OverlayAppearance` in
  `main/appearance.ts`); a new overlay page must match `isOverlayPage` in
  `core/appearance.ts`, and a new variable a theme sets must be declared in
  `styles.css` (`test/appearance.test.ts` checks that).

**Change the campaign route.** Edit `src/core/guide/campaign.ts`. Zone names
must match the game's spelling, because the guide follows `Client.txt`; give
each step the area `level` the log reports where you know it, and none where
it depends on play order (the middle of Act 2, the Act 4 islands). Keep one
step per zone: a zone visited twice says what to do later with an "After
...:" line, so coming back to it always finds it. Party members' level-ups
and world map pages also appear in the log, so never key progress on
character names. The "built-in campaign guide" tests in `test/guide.test.ts`
check the route, including a real 1.0 run replayed zone by zone.

**Refresh game data after a patch.** These JSON files are generated; don't
edit them by hand, re-run the script:

| File | Script | Source |
| --- | --- | --- |
| `src/core/mods/mod-data.json` | `npm run mod-data` | Path of Building PoE2 fork |
| `src/core/filter/gear-bases.json` | `node scripts/build-base-data.mjs` | Path of Building PoE2 fork |
| `src/core/farming/atlas-tree.json` | `node scripts/build-atlas-data.mjs` | RePoE PoE2 export |
| `src/core/pricing/exchange-items.json` | `node scripts/build-exchange-items.mjs` | RePoE PoE2 export |

## Things that are easy to get wrong

- `src/core` must not import `electron` or anything from `src/main`. The
  renderer may import pure `core` modules; esbuild bundles them in.
- Never call the trade site with plain `fetch`. Use the `TradeApi` from
  `createApi` / `service.context()` so the request shares the rate limiter;
  background work (the sale tracker) also steps aside while the player is
  price checking (`core/trade/activity.ts`).
- Trade site names change between patches. Filter keys live in
  `query-builder.ts`; stat ids come from the live stat list, not constants.
  Item classes vary too: a copy can say "Tower Shields", not "Shields".
- Only English game text is supported.
- Loot filter files must round-trip byte for byte. Edit them through the
  `FilterDocument` API in `src/core/filter/document.ts`, not with string
  replacement, and keep NeverSink's tags (`$type->... $tier->...`) intact.
- A filter rule can name an item without a BaseType line: NeverSink styles
  the Expedition Logbook by `Class == "Expedition Logbook"` alone. To ask
  which items a rule names, use `listedItems` (or `classItem`) from
  `src/core/filter/tiers.ts`, not `baseTypes`; new one-item classes go in
  its `ONE_ITEM_CLASSES`.
- Renderers have no Node access. Anything touching files, the network or the
  OS goes through IPC to main.
- Global hotkeys swallow the key before any window sees it (that's why Ctrl+O
  asks the overlay first in `applyConfig`).
- To type into the game's chat, use `sendChatCommand` (`src/main/game-chat.ts`):
  it focuses the game, then Enter, Ctrl+A, Ctrl+V, Enter. Never send letters
  one by one: if chat didn't open, the game reads them as skills and movement.
  e2e runs never send these keys (`filterReloads` test hook instead).
- Test hooks exist only with `POE2PC_E2E=1`; don't add test-only behaviour
  that runs without it.
- `app.isPackaged` is true for a copy run from source too: `npm start` and the
  Start menu shortcut run a renamed Electron ("PoE2 Price Checker.exe"), and
  Electron only checks the exe's name. To ask whether this is an installed
  build, use `isInstalledBuild` in `src/main/voices-dir.ts` (the app sits in
  its resources folder); the voice packs folder comes from `resolveVoicesDir`
  there and is logged at startup ("Voice packs: ...").
- When a price check finds nothing, `check-log.json` in the settings folder
  holds the copied item text and every trade request and answer of the last
  40 checks (`src/main/check-log.ts`). Read it before guessing.
- When screen check tags land in the wrong place, `screen-check-last.jpg`
  and `screen-check-last.json` in the settings folder hold the last check's
  screenshot and every OCR read, the rows kept and left out (with the
  reason), the tag column and what was shown (`saveCheck` in
  `src/main/reveal-overlay.ts`). Each check overwrites them.

## Environment variables

| Variable | Used by | Effect |
| --- | --- | --- |
| `POE2PC_E2E=1` | e2e tests | Test mode: test hooks on, overlays not focus-gated, no updates. |
| `POE2PC_USER_DATA` | tests, scratch installs | Settings folder to use instead of `%APPDATA%\poe2-price-checker`. |
| `POE2PC_TRADE_BASE_URL`, `POE2PC_NINJA_BASE_URL`, `POE2PC_HISTORY_BASE_URL` | e2e (only with `POE2PC_E2E=1`) | Mock trade site, poe.ninja and price history servers. |
| `POE2PC_FILTER_DIR` | tests | Folder with `.filter` files instead of `Documents\My Games\Path of Exile 2`. |
| `POE2PC_GAME_DIR` | tests | PoE2 install folder (alert sounds). |
| `POE2PC_CLIENT_LOG` | tests | `Client.txt` to follow. |
| `POE2PC_VOICES_DIR` | app, `scripts/voices.mjs` | Voice packs folder. |
| `POE2PC_VOICE_DIR` | `scripts/voice-pack.mjs` | Clip folder packed into the installer. |
| `POE2PC_DESIGNER_MODE`, `POE2PC_STARTER_URL` | e2e | Designer opens in `simple`/`advanced`; mock starter filter URL. |
| `POE2PC_NO_UPDATES=1` | installed builds | Turns auto-update off. |
| `POE2PC_UPDATE_TEST=1` | update testing | Installs a downloaded update at once. |

## Your own builds and forks

- A copy run from source (`npm start`) never updates itself.
- An installer you build with `npm run dist:win` checks for updates in the
  GitHub repo named in `package.json` `build.publish`. Left as it is, your
  installed copy will replace itself with the next official release and lose
  your changes. Point `build.publish` at your own fork, or set the
  environment variable `POE2PC_NO_UPDATES=1` for it. Change `build.appId` and
  `build.productName` too if it should install beside the official app
  rather than over it.
- `npm run release` publishes only to the repo in `build.publish`, and refuses
  when `git remote origin` is a different repo.
- Trade requests send the User-Agent `poe2-price-checker/<version>`, plus the
  `trade.contact` setting. GGG asks third-party tools to identify themselves,
  so a fork should set a contact or its own name (`createApi` in
  `src/main/index.ts`).
- Don't ship the game's sound files. The designer reads the alert sounds
  from the player's own install at run time (`src/main/game-sounds.ts`).
- Don't ship Fontin SmallCaps, the game's font: its licence forbids
  redistributing it. The price overlay uses it when the player has it
  installed (`local()` in `src/renderer/styles.css`) and otherwise the bundled
  Marcellus SC (`src/renderer/fonts/`, SIL Open Font License).

## Code style

- TypeScript `strict` with `noUncheckedIndexedAccess`: index results can be
  `undefined`; handle it rather than adding `!` by habit.
- Two-space indent, single quotes, semicolons, trailing commas; most lines
  stay under about 120 characters.
- Small modules with one job; pure functions in `core` with a unit test each.
- Comments say why, in plain English. Facts checked against the live game or
  trade site carry the date they were checked (`(Dec 14 2026: ...)`), because
  they can change with a patch. Keep that habit when you add one.
- User-visible changes get a line in `README.md`.
