# AGENTS.md

Guide for AI coding agents (Claude Code, Codex, Cursor, Copilot, Gemini and
others) working on this repository. It is just as useful to a person: it says
how the code is laid out, how to build, test and run it, and where each
feature lives. `README.md` is the user guide (every feature, setting and
hotkey); this file is the map for changing the code.

If your agent does not read `AGENTS.md` by itself, tell it to read this file
first. `CLAUDE.md` imports it for Claude Code.

## What this is

PoE2 Buddy is a Windows tray app for Path of Exile 2, built with
Electron and TypeScript. Hover an item in game, press a hotkey, and a
transparent always-on-top overlay shows prices from the official trade site.
It also has a loot filter designer, a campaign guide overlay, a mod tier
checker, an OCR screen check, money making guides and a tracker for your own
trade listings.

No UI framework: renderers are plain TypeScript and CSS, bundled with esbuild.
The only runtime dependencies are `electron-updater` and `uiohook-napi` (sends
Ctrl+C to the game, and hears the mouse while screen check tags are up).

## Commands

Windows 10/11 and Node.js 20 or newer. Run everything from the repo root.

| Command | What it does |
| --- | --- |
| `npm install` | Installs dependencies. If Electron then fails to start, `npm rebuild electron uiohook-napi`. |
| `npm start` | Builds to `dist/` and starts the app (tray icon). Main-process logs print to this terminal. |
| `npm run dev` | Same, and opens the price overlay's dev tools. |
| `npm run designer` / `guides` / `sales` / `exchange` / `bases` | Same, with the loot filter designer, money guides, My sales, currency exchange or Valuable bases window open. |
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
assets/       The logo (icon.ico: exe and installer, icon*.png: tray, 16 px at each display scale), and PowerShell helpers: ocr.ps1 (Windows OCR), foreground.ps1 (focused window),
              focus-game.ps1 (brings the game to the front),
              game-audio.ps1 (records only the game's sound, for Map history).
build/        installer.nsh (NSIS additions for the voice pack page); ffmpeg/ (not in git: the ffmpeg
              Map history records with, filled by scripts/ffmpeg.mjs and packed into the installer); pob/ (not in git: the parts of
              Path of Building its calculations need, filled by scripts/pob.mjs, packed likewise).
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
| Closest listings when a check matches nothing (Broad mins, then one filter fewer) | `price-check-service.ts` (`check(item, { findClosest: true })`) | `pricing/closest.ts`, `search-provider.ts` (`run`) | `overlay.ts` (warnings, profile radio, Match box) | `test/closest.test.ts`, `e2e/closest.spec.ts` |
| Timeless jewels (Heroic Tragedy, Undying Hate): searched by their exact number under any name, or the cheapest of any number as a floor price | `price-check-service.ts` | `pricing/timeless.ts` (`searchSeed`, `StatFilterDraft.seed`), `bounds.ts` (`filterBounds`: every place that sets a filter's min goes through it), `closest.ts` (the floor step, `PriceResult.floor`), `last-prices.ts` (a last price per number) | `overlay.ts` (`renderEstimate`) | `test/timeless.test.ts` |
| Base Type line: search the item's own base, or switched off every base of its kind (trade category) | `price-check-service.ts` | `pricing/base-type.ts` (item class to category), `search-provider.ts` (`createDraft`), `query-builder.ts` | `overlay.ts` (`baseTypeLine`) | `test/base-type.test.ts`, `e2e/overlay.spec.ts` |
| Weigh stats: which lines raise an item's price (overlay button) | `price-check-service.ts` (`weigh`) | `pricing/stat-weights.ts` | `overlay.ts` (`weighing`, `paintWeights`) | `test/stat-weights.test.ts`, `e2e/stat-weights.spec.ts` |
| Waystones: searched by tier, pack size, rarity and the other totals (map_filters), mods off | `price-check-service.ts` (`summarizeItem`) | `pricing/waystone.ts`, `search-provider.ts` (`createDraft`), `query-builder.ts` | `overlay.ts` (`propertyLine`, `miscLine`) | `test/waystone.test.ts` |
| A unique's last check, greyed out while it is checked again (or under the error card) | `price-check-service.ts`, `last-prices-file.ts` | `pricing/last-prices.ts` | `overlay.ts` (`staleSection`) | `test/last-prices.test.ts`, `e2e/overlay.spec.ts` |
| Market listings beside the price check (its Listings button) | `listings-panel.ts`, `overlay-bounds.ts` | `pricing/search-provider.ts` (`more`) | `renderer/listings/`, `listing-view.ts` (shared with the overlay) | `test/more-listings.test.ts`, `overlay-bounds.test.ts`, `e2e/listings.spec.ts` |
| Mod tier checker (F6) | `tier-checker.ts` | `mods/tier-check.ts`, `mods/mod-db.ts`, `mods/mod-data.json` | `renderer/tiers/` | `test/tiers.test.ts`, `e2e/tiers.spec.ts` |
| Crafting simulator (Ctrl+T), two screens, each in a Simple view (the default: Try it, Plan it) and an Advanced one. Craft: currencies used on a copy of the hovered item, the chance of every mod, undo and cost. Find a path: the cheapest way to an item, simulated and followed step by step | `craft-overlay.ts` (window, item copy, prices) | `crafting/` (`import.ts` item text to CraftItem, `actions.ts` every currency and omen, `hand.ts` modifiers set by hand, `roll.ts` what can roll, `odds.ts` the chance of each, `compare.ts` every way to get one modifier side by side, `session.ts` undo and spending, `view.ts` the list, `runes.ts` the runes that change what can be crafted, and sockets, `plan*.ts` the cheapest way to a set of stats, `art.ts` the currencies' pictures, `stat-look.ts` every modifier's picture and short name, `simple.ts` what an orb does in two words and how good a modifier is, `craft-data.json`) | `renderer/crafting/` (`crafting.ts` the frame and the switches, `simple-craft.ts` and `simple-plan.ts` the Simple view, `pictures.ts` its pictures, `craft-view.ts` Craft, `compare-view.ts` its Best odds, `plan-view.ts` and `follow-view.ts` Find a path, `shared.ts` what both draw) | `test/crafting.test.ts`, `test/craft-odds.test.ts`, `test/craft-plan.test.ts`, `test/craft-simple.test.ts`, `e2e/crafting.spec.ts` |
| Screen check: reveal tiers, reward prices and Island Rumours (Ctrl+Q, F7) | `reveal-overlay.ts`, `windows-ocr.ts` (+ `assets/ocr.ps1`), `global-mouse.ts` (wheel over a list) | `mods/reveal.ts`, `pricing/reward-rows.ts` (rows, exchange prices), `pricing/reward-trade.ts` (gem rows via trade search), `expedition/rumours.ts` (the rumour list and matching), `panel-watch.ts` (hides reward prices when the list closes), `scroll-watch.ts` (reads it again when scrolled) | `renderer/reveal/` | `test/reveal`, `reward-rows`, `reward-trade`, `rumours`, `panel-watch`, `scroll-watch`, `e2e/reveal.spec.ts`, `rewards.spec.ts`, `rumours.spec.ts` |
| Map biomes: Ctrl+Q over a map on the Atlas shows its biomes and what the player's Atlas passives do there, with a picker for those passives | `reveal-overlay.ts` (`showMap`), `biome-panel.ts` | `atlas/map-tooltip.ts` (finds the tooltip in the OCR, places the panel), `atlas/map-biomes.ts` (which passives go with which biome, second biomes, the saved picks) | `renderer/biomes/` | `test/map-biomes.test.ts`, `e2e/biomes.spec.ts` |
| Temple planner: Ctrl+Q over the Temple Console marks the best squares for the dealt cards and medallions on the game's board, towards the biggest snake, or the shortest way to the Architect or Atziri; once the Architect is killed, which Restricted Rooms to take and where; the full plan is a tab away | `reveal-overlay.ts` (`showTemple`), `temple-panel.ts` (window, looks again when a card or medallion is used) | `temple/` (`screen.ts` reads the board, cards and medallions off the screenshot, `rooms.ts` rooms and what opens into what, `board.ts` tiers, power and what a close takes, `placing.ts` where the game lets a card be put down, `snake.ts` the planner, `chase.ts` the way to the Architect or Atziri, `rewards.ts` the Restricted Rooms, `medallions.ts` what each medallion does and where it goes) | `renderer/temple/` (`plan-worker.ts` runs the planner) | `test/temple.test.ts`, `test/temple-consoles.ts`, `e2e/temple.spec.ts` |
| Loot filter designer (Ctrl+F) | `filter-designer.ts`, `filter-share.ts`, `style-folder.ts`, `game-sounds.ts`, `designer-market.ts` | `filter/` (parse, tiers, styles, strictness, build, chase bases, gambles, rarity borders, gear tiers, voices, drop sounds, share codes, the player's own styles) | `renderer/filter-designer/` | `test/filter`, `parent-tiers`, `build-strictness`, `chase-bases`, `gambles`, `currency-tiers`, `unique-search`, `item-sounds`, `share-code`..., `e2e/filter-designer.spec.ts`, `simple-mode.spec.ts`, `share-code.spec.ts`, `custom-styles.spec.ts`... |
| Automatic price updates ("Update every x hours" in the designer): re-tiers a filter's currency, uniques and gamble bases by price and saves it, designer open or not | `price-updates.ts` (when, the file), `price-update-host.ts` (one update, in a utility process), `filter-designer.ts` (`priceUpdates`: prices, clips, saving) | `filter/price-updates.ts` (what is due, `retierByPrice`, `runPriceUpdate`), `filter/filter-voice.ts` (`savedFilter`: the text Save writes) | `renderer/filter-designer/` (`auto-update-view.ts` the switch, `onPriceUpdate` in `designer.ts`) | `test/price-updates.test.ts`, `e2e/price-updates.spec.ts` |
| Reload in game (designer button: types `/reloaditemfilter` in chat) | `game-chat.ts` (+ `assets/focus-game.ps1`), `game-keys.ts` | `game-chat.ts`, `game-keys.ts` (chat key, picked filter) | `renderer/filter-designer/` | `test/game-chat.test.ts`, `game-keys.test.ts` |
| Campaign guide (Ctrl+Shift+G) | `campaign-guide.ts`, `client-log.ts`, `log-tailer.ts` | `guide/campaign.ts` (route), `guide/engine.ts`, `guide/log-parser.ts` | `renderer/guide/` | `test/guide.test.ts`, `e2e/guide.spec.ts` |
| Money making guides (Ctrl+O): a farming tier list, each farm with versions, set-up (waystone, tablets, Atlas master), a step-through Atlas tree, live loot prices, videos; trade searches open in the browser or the Trade market page | `money-guides.ts` (`GuideHandoff`: Trade market and Currency exchange pages) | `farming/` (`guides.ts` is the content, `art.ts` tablet and waystone art, `atlas.ts` trees and routing with each pick's step, `atlas-choices.ts` each choice node's options in the game's order, so the tree shows the option number the game shows, `atlas-masters.ts` each Atlas master's 12 passives in the game panel's layout, `tablet-search.ts` stash searches for the tablets, each mod by a piece of text no other tablet mod has) | `renderer/money-guides/` (`atlas-view.ts` the interactive tree, `master-view.ts` the master panel) | `test/farming.test.ts` |
| Trade market (WIP): the trade site in a `<webview>` signed in with the app's session, search history, saved searches (Check for new listings), pins, a PoB build's equipment screen, Compare a listing with the item it replaces; searches and pins other programs drop in the inbox folder (docs/inbox.md) | `trade-market.ts` (page, store, IPC), `trade-capture.ts` (the view's own API calls over the DevTools protocol, read only), `pob-sources.ts` (poe.ninja, pobb.in, codes, PoB's Builds folder), `ninja-page.ts` (poe.ninja in a window over the app, where the player copies their build), `inbox-folder.ts` (watches `inbox`, writes each drop's result) | `trade-market/` (`records.ts` history and `?q=` addresses, `describe.ts` search names, `listing-text.ts` listing to game text, `pins.ts`, `inbox.ts` reads a drop), `pob/` (`xml.ts`, `item.ts` PoB item text to game text, `build.ts`, `compare.ts` slots, diff, build totals) | `renderer/trade-market/` (`doll.ts` equipment screen and item tooltips, `compare-view.ts`), `preload/trade-guest.ts` (the Compare and Pin buttons on the site) | `test/trade-market.test.ts`, `test/trade-inbox.test.ts`, `test/pob.test.ts`, `e2e/trade-market.spec.ts` |
| Path of Building (WIP, `--pob`): opens in Simple (My build, Skills, Passives, Try an item, Upgrades: the character at a glance, what to fix first, one "better or worse" answer, item stats as Low/Okay/Good/Best), with everything behind the Advanced switch (`trade-market/mode.ts`; `isSimple()` decides what each tab draws, `POE2PC_POB_MODE` sets it for tests). Keep Simple to pictures and few words, and put new tools in Advanced. Advanced: the loaded build laid out like PoB, as pictures: side panel of PoB's saved totals, Items (equipment screen, find one like it, change or make what goes in a slot), Create item (any gear, flask or charm from a base or a unique, or one worn, kept or copied: stats by tier with rolls, runes, quality, catalysts, corruption, anointments; PoB's card and numbers after each change; put on the build, kept in My items, copied for PoB), Skills (every skill with its gems, changed in place: swap, add, level/quality/corruption, off, out; supports ranked by the DPS each gives; what the changes do against the build as imported), Passive tree (PoB's tree on a canvas, the build's passives lit, weapon set ones in their colour, PoB's own icons, the ascendancy in the middle; editable: click to take or drop with PoB's own path and weapon set rules, Undo, what changes in PoB's offence/defence/other numbers; a jewel stash to try jewels in any socket, and a jewel maker for rare, magic, Time-Lost and unique jewels with PoB's data), Compare an item (illustrated steps, paste box, Ctrl+V anywhere, pins), Players like you (what players of the same class and skill use on poe.ninja's builds page, which the player opens in a `<webview>` and the app reads, each thing the build lacks tried on it by PoB; the best stats for each slot), Import build. Shares the build, PoB engine and Compare with the Trade market | `trade-market.ts` (`openPob`, both pages get the same state; tree edits, jewel stash, jewel maker data; My items, an item checked and compared; the changed build: `loaded.own.xml` is the build as imported, `loaded.xml` the one with `loaded.edits` (gems, items) in it that everything reads, `changeBuild` is the one way to change it), `pob-engine/setup.ts` and `copies.ts` (which copy of PoB runs: the shipped `resources/pob`, a newer download that passed `check.ts`, else an installed PoB; `core/pob/pob-files.ts` says which of PoB's files are needed, `pob-fetch.ts` gets them, `scripts/pob.mjs` for the installer), `item-maker.ts` (the item creator's data, alloys from the crafting data, PoB's numbers on the card), `players-like-you.ts` (the builds page's view and reader, what's kept of it in `players-like-you.json`, the queue of tries, prices, the trade search for a slot's best stats), `pob-engine/tree-data.ts` (tree.json from PoB's folder or its GitHub, icon sheets packed into one PNG), `src/pob-engine/bridge.lua` (`passives`: edits and hints worked out by PoB's PassiveSpec; `jewelData`, `jewelCheck`; `snapshot`/`versus`: one build's numbers against another's), `src/pob-engine/item-maker.lua` (`itemData`: bases, modifiers, runes, uniques; `itemCheck`: an item as PoB reads it; `itemKnown`: lines PoB works out), `src/pob-engine/gems.lua` (gem list, gem changes with PoB's rules, what fits, DPS with each, PoB's gem tooltip), `src/pob-engine/players.lua` (`playersPlan`: what a skill is measured by, what's worn and what each name is; `playersTry`: one unique, support or anointment in its best place, on a boss and in a map, and with conditions it waits for; `playersSlots`, `playersSlot`: the best modifiers for a slot against the worn item) | `pob/stats.ts` (side panel groups), `pob/vitals.ts`, `health.ts`, `verdict.ts` and `stat-kinds.ts` (Simple's few numbers, "Fix first", "Better for you", stat kinds and strengths), `pob/tree.ts` (tree layout as PoB's PassiveTree.lua, the build's passives, edit helpers; read by `build.ts` `readPassives`), `pob/jewel-maker.ts` (unique variants/versions/groups/alt variants as PoB's Item.lua, PoB's generated uniques too, rolls, item text), `core/pob/jewel-art.ts` (the game's jewel art hotlinked from poe2db, by base and unique), `pob/item-maker.ts` (what rolls on what, limits, runes, uniques' choices, item text written and read back; `untaggedText` for builds whose items have no `{tags:}`), `core/pob/item-art.ts` + `item-art.json` (bases', runes' and uniques' pictures, as jewel-art), `pob/item-sockets.ts` (an item's sockets and the runes in them, drawn by `doll.ts`), `pob/compare.ts` `handsHold` (what fits in the off hand), `core/pob/build-edits.ts` (gem and item changes put in the build's XML), `core/pob/gems.ts` (which skill is which after a change, what changed in words, the gem list), `core/pob/tree-search.ts` (the tree's search: words in name, stats, options, kind, ascendancy; same-reading passives grouped), `core/pob/players.ts` (Players like you: the builds page's addresses, the lists read, what to try, wording), `core/pob/players-page-script.ts` (what runs in the builds page to read its lists) | `renderer/pob/` (`pob.ts`, `overview.ts` and `simple.css` for Simple, `item-editor-simple.ts`, `gems.ts` the Skills tab, `changes.ts` what the changes do, `item-maker.ts` the Create item tab, `item-editor.ts` its editor, `item-picture.ts`, `tree-view.ts`, `jewel-maker.ts`, `players.ts` the Players like you tab, `jewel-art.ts` jewel pictures, drawn gems when the art can't load, `pob.css`; uses `market.css`), `renderer/trade-market/` (`compare-host.ts` Compare panel for either page, `verdict-view.ts`, `icons.ts`, `mode.ts`, `build-wizard.ts`, `ui.ts`) | `test/pob-stats.test.ts`, `test/pob-simple.test.ts`, `e2e/pob-simple.spec.ts`, `test/pob-tree.test.ts`, `test/pob-copies.test.ts`, `test/jewel-maker.test.ts`, `test/item-maker.test.ts`, `test/item-sockets.test.ts`, `test/build-edits.test.ts`, `test/pob-gems.test.ts`, `test/players.test.ts`, `e2e/players.spec.ts` (with `e2e/mock-builds.ts`, a stand-in for the builds page), `e2e/pob-copies.spec.ts`, `e2e/trade-market.spec.ts` ("the Path of Building page", its passive tree and its edits, its gems; "the item creator") |
| Currency exchange lookup (F9) | `currency-exchange.ts` | `pricing/exchange-lookup.ts` (search, units, converter), `pricing/currency-market.ts` (`catalog`, `history`) | `renderer/currency-exchange/` (`chart.ts` draws the chart) | `test/exchange-lookup.test.ts`, `e2e/currency-exchange.spec.ts` |
| Valuable bases: what the white bases the loot filter highlights (Exceptional and plain) sell for | `base-values.ts` (`valuable-bases.json`: prices by league), `filter-tier.ts` (`readBases`) | `pricing/base-values.ts` (what is due when), `pricing/base-value-lists.ts` (bases from the filter, or NeverSink's), `pricing/base-value-scan.ts` (searches, the price of a base, the slow background run) | `renderer/base-values/` | `test/base-values.test.ts`, `e2e/base-values.spec.ts` |
| Dashboard: the main window, feature tiles, picture cards for the in-game tools with a how-to and first-run welcome, and play session stats (F10, tray icon click); the apps open as pages in it, and its own Keybinds and General settings pages | `dashboard.ts` (`SettingsHooks`, key capture), `hosted-page.ts`, `session-tracker.ts` (reads `Client.txt` via `log-tailer.ts`) | `dashboard.ts` (tiles, `ViewId`), `in-game-tools.ts` (the cards and how-to pages), `keybinds.ts` (rows, key press to accelerator, which keys are allowed), `session/` (log lines, sessions, experience table) | `renderer/dashboard/` (`how-to.ts`) | `test/session.test.ts`, `test/keybinds.test.ts`, `test/in-game-tools.test.ts`, `e2e/dashboard.spec.ts` |
| My sales (tray menu), with its price check settings (automatic or not, hours, again, tabs) | `sales-tracker.ts` | `sales/` (`ledger.ts` listings and changes, `schedule.ts` the settings and what is checked when) | `renderer/sales/` | `test/sales.test.ts`, `e2e/sales.spec.ts` |
| Map history: each map's time, deaths and valuable drops (screen OCR while in a map), optional recording of each map, clips of a drop and montages of many drops (Dashboard, tray menu; off until set up) | `map-tracker.ts` (runs, watch list, history file), `filter-tier.ts` (the S tier of the filter picked in game, read again when saved), `drop-reader.ts` (screen OCR; `assets/ocr.ps1` takes the screenshot itself with a `screen:` request, because Electron's `desktopCapturer` holds up the main process for most of a second), `map-recorder.ts` (ffmpeg parts, join, clips, montages, thumbnails), `map-media.ts` (the `poe2pc-media://` scheme the player reads videos and thumbnails from, with byte ranges for seeking), `ffmpeg.ts` (the app's own ffmpeg first, else find one; check it) (+ `assets/game-audio.ps1`: the game's own sound by process loopback, captured on one thread and written on another so a slow reader never loses sound; `scripts/ffmpeg.mjs` fills `build/ffmpeg`, which the installer ships) | `maps/` (`map-runs.ts` runs from `Client.txt`, `drop-matcher.ts` OCR lines to drops, `history.ts` watch list and sums, `filter/parent-tiers.ts` `plainTierItems` the S tier's names, `ritual.ts` items bought in a Ritual's Favours window, from the tribute count and the prices hovered, `footage.ts` ffmpeg arguments (H.264 or AV1), recording presets, clip ranges, retention, `montage.ts` a montage's snaps (one around each drop, near ones joined) and their ffmpeg arguments, `player.ts` the timeline's events, media addresses, byte ranges) | `renderer/dashboard/` (`renderMapsPage`: setup steps and the head of the page; `map-library.ts` the map list, player, timeline and highlights; `montage-panel.ts` the Montage panel; `dom.ts` small DOM helpers both use) | `test/maps.test.ts`, `test/montage.test.ts`, `e2e/maps.spec.ts` |
| Settings | `config-store.ts` | `config.ts` | (none: `config.json`) | `mergeConfig` in `test/query-builder.test.ts`, `bounds.test.ts` |
| Tray menu, hotkey wiring, sign-in | `index.ts`, `hotkeys.ts`, `poe-account.ts` | `copy-keys.ts` | | `test/copy-keys.test.ts` |
| Overlays hide when the game is not in front | `overlay-gate.ts`, `foreground-watcher.ts` (+ `assets/foreground.ps1`) | `game-focus.ts` | | `test/game-focus.test.ts`, `e2e/overlay-focus.spec.ts` |
| Game key bindings (Alt pins tooltips?) | `game-keys.ts` | `game-keys.ts` | | `test/game-keys.test.ts` |
| Auto-update, and the dashboard's banner while one downloads or waits to install | `updater.ts`, `dashboard.ts` (`appUpdate`) | `update-status.ts` (`updateBanner`) | `renderer/dashboard/` (`renderUpdate`) | `test/update-status.test.ts`, `e2e/dashboard.spec.ts` |
| Overlay appearance: theme, font, text size, opacity (tray menu) | `appearance.ts` (`OverlayAppearance` styles the overlays, `AppearanceWindow`) | `appearance.ts` (themes, fonts, CSS variables), `hotkey-menu.ts` (tray Hotkeys list) | `renderer/appearance/` | `test/appearance.test.ts`, `e2e/appearance.spec.ts` |
| The player's own overlay themes: JSON files in `styles/overlay/` in the data folder, from the page's editor or any AI agent | `overlay-themes.ts`, `style-folder.ts` (watches a folder of styles, writes its `AGENTS.md` and `_check.json`; the loot filter styles use it too) | `custom-themes.ts` (every colour a theme can set, file to theme, shades, contrast, the guide), `style-file.ts` (what all style files share) | `renderer/appearance/` | `test/custom-themes.test.ts`, `e2e/custom-themes.spec.ts` |

Main-process paths are under `src/main/`, core paths under `src/core/`.

The screen check reads a reward list in two steps. `findRewardList` matches
OCR lines that name a Currency Exchange item, a pile of one ("Verisium
Pile") or, with the trade site's gem list (`BaseTypeIndex.gemFor`), a
Runeshape gem row ("Skill Level 20: Conductive Runes"). The whole screen is
read, so only the largest group of matches lined up on one edge and
following each other down the screen is the list; the other matches
(tooltips, chat, ground labels) come back in `dropped` with the reason, and
lines lined up with the list are rows too. A one-row list has nothing to line
up with, so `loneRow` takes a lone match under a list heading (`LIST_HEADING`,
loose because the title font OCRs badly), or the only match that gives a
count ("1x ...") or a gem; a bare item name alone is never a list. Before
matching, `splitAtGaps` parts an OCR line at a word gap wider than about a
word height, so a scrap read past the row (a number, the panel's frame where
a closer read's crop ends) gets its own line instead of widening the row. A row's box covers only its count
and item name (OCR word boxes, `nameBox`), and the tags start at
`rewardColumnX`, the list's edge, not its widest row. `reveal-overlay.ts`
leaves out text inside the app's own windows over the game
(`splitLinesByRects`) before matching. Which windows count is
`windowOverGame`: the always-on-top overlays, and another window only while
it's in front, never while the game is (Electron can call a window focused
that Windows kept behind the game). `priceRewardRows` prices the exchange rows
at once and marks gem rows pending; `RewardTradePrices.priceGems` then runs
one trade search per gem (cached 30 minutes), waiting for rate limit room
so price checks never queue behind it, and `reveal-overlay.ts` redraws the
tags as each answer comes in. Reward prices hide by themselves once the list
closes in game (`watchList`): the OCR helper's `sample:` command
(`assets/ocr.ps1`, a GDI screenshot shrunk to a grid of mean colours, a few
ms, no OCR) looks at the list's rows up to the tag column, so the tags are
never in the picture, every 0.4 s, and `watchPanel` (`core/panel-watch.ts`)
compares each look with the first. When 65% of the cells have changed on two
looks running, the list is gone; a tooltip or a scroll changes far less
(`test/panel-watch.test.ts` checks this on real pixels). Looks are skipped
while another app is in front or one of the app's own windows is over the
list. e2e runs have no helper: `fakeListScreen` stands in for the screen.
A scrolled list is read again (`watchScroll`, `reread`): `GlobalMouse`
(`main/global-mouse.ts`) runs uiohook's mouse hook only while something
listens, and `ScrollWatch` (`core/scroll-watch.ts`) takes a wheel turn over
the list (`scrollZone`: the rows, the runes left of them, the scrollbar) or a
drag of a row or more that starts on it, then waits until it has been still
for 450 ms. The tags are hidden first so they aren't in the screenshot; a
re-read only looks for a reward list and shows nothing (no message) when
there isn't one. A scroll during a re-read reads it once more after. e2e
scrolls with `scrollWheel`.

Before the reward list, the full read is checked for an Uncharted Waters
panel (`findRumourPanel` in `core/expedition/rumours.ts`): the lines under
its "ISLAND RUMOURS" heading, down to "REQUIRES:". The heading and the rest
of the panel are in a plain font and read cleanly; the rumours themselves are
handwritten and come back garbled ("OriQiw of fall..." for "Origin of the
fall..."), so `matchRumour` takes the closest of `RUMOURS` by edit distance
over its length, only when it is clearly closer than the next, then falls
back to the last word, which survives best. A closer 2x read was worse, so
there is none. The panel is a hover tooltip: the tags hide once the pointer
moves off the node (`watchPointer`). `RUMOURS` (islands, rewards, tiers) is
hand-written content dated in its comment; update it when a patch changes
the rumours.

A map's tooltip is looked for next (`findMapTooltip` in
`core/atlas/map-tooltip.ts`): the "Biome:" line, with the name over it. If
neither a reward list nor reveal options are found either, the area around
the pointer is read once more at 2x for it. It opens the biome panel
(`main/biome-panel.ts`), a window of its own because the tags' window is
click-through: `focusable: false` like the price overlay, so its buttons work
while the game keeps the keyboard. The game's tooltip closes when the pointer
leaves the map, so the panel stays while the pointer is on it or between the
two (`nearPanel`), and its picker until it is closed. No API gives a player's
Atlas passives, so the player marks them; `config.atlas.passives` keeps them
as "Node: Option", the way the money guides name picks. `PASSIVES` in
`core/atlas/map-biomes.ts` says which passives depend on which biome; their
text, options and art come from the money guides' `atlas-tree.json` and
`atlas-choices.ts`. After a patch check that list too
(`test/map-biomes.test.ts` fails when one is gone from the tree).

The Temple Console is looked for before any OCR: its board is all pictures, so
`core/temple/screen.ts` matches the game's room icons (`room-icons.json`,
26 x 26 brightness made from poe2db's copies, the medallions' art too) against
the middle of each square.
Every place follows the display's height; a board too empty to be sure
of is opened when the full read finds the console's title. `rooms.ts` and
`board.ts` hold the temple's rules, checked against the real temple in
`test/fixtures/temple/board.png`: every tier and doorway on it comes out as the
game drew it. A doorway isn't enough to put a card down: `placing.ts` has the
game's rules for that (a Generator only goes on an open side of a Path), checked
against the squares six real consoles light up (`test/temple-consoles.ts` and
`hand.png`). When a player says a mark can't be placed, add their console there
with the squares it lit. After a patch check those three, and the icons when
rooms are added. `snake.ts` says why a snake and how it is searched for.
The Architect's console (`test/fixtures/temple/rewards.png`) offers Restricted
Rooms instead, for squares the game picks: `litSquares` finds them by their
green glow, and `rewards.ts` tries every way to fill them. Its `WORTH` is our
own order of what the rooms are worth, not the game's. The cards and
medallions were measured on a real console with five and four of them
(`hand.png`); a tray with other numbers of medallions hasn't been seen. The
planner's window covers the display and is click-through except over its panel
(the page tells main where that is, and main checks the pointer against it).
Following the player must stay next to free, as it runs while they play: an
earlier version that sampled the cards all the time and took whole screenshots
stuttered badly. So it looks only once the mouse has been let go, at thumbnails
first (`edited` in `core/panel-watch.ts`), and reads just the cards and the
board when a card or medallion is gone (`rereadBoard`). Only while no card is to
be seen, or one is covered, does it glance at them without a click: the console
deals its cards a moment after it opens. Don't use
`setIgnoreMouseEvents`' `forward` on it: that puts a mouse hook on the main
thread, so any work there holds up the pointer in the game. `app.log` says what
was read when it opened, how long each later read took, and how many looks there were once it closes. While the player follows the plan it is kept
(`followPlan`), so no mark moves to another square. Keep its marks off the
middle of the cards and medallions: they are read with the plan still up. e2e
hooks: `templeShot` (a PNG in place of the screen), `templeScreen` (what it
sees from then on) and `templeState`; `test/temple-shot.ts` makes the pictures.

The crafting simulator runs in its page: main only sends the item's text and
the prices, and `core/crafting` does the rest. A currency that adds random
mods describes the ways it can go as `Scenario`s (a Chaos Orb has one for
each mod it may remove); using it picks one and rolls, and the list's chances
are the average over the same scenarios (`odds.ts`), so the two can't disagree.
A scenario that doesn't add by weight says what it draws from in `draws`, and
one that leaves a hidden desecrated modifier is worked out as the Well of
Souls' three choices. How often those are the Well's own modifiers isn't known,
so a bone's chance is a range over three readings (`OWN_SHARES`). Best odds
(`compare.ts`) tries every currency with every useful omen this way, so a new
one shows up in it by itself once it has scenarios. To add a currency, add a
`CraftAction` in `actions.ts` with its in-game name as the id, which is also how its price and art are found. `CraftSession` keeps every
step with what it changed (`changesBetween`), so the history can go back and
forth; `edit` takes the changes the player makes by hand (`hand.ts`), which cost
nothing and skip the currencies' rules, but not the item's own limits. The runes of a hidden desecrated mod are our own drawings
(`renderer/crafting/glyphs.ts`), not the game's font. The game's files hold no
spawn weights (0 or 1 only, checked Dec 22 2026); ours are poe2db's
estimates, and the third number of a pool entry marks a stand-in. Rules the
game doesn't tell are marked "Assumed" in `actions.ts`.

Its Simple view draws the same craft and the same plan as the Advanced one:
`showSimple` in `craft-view.ts` and `PathScreen.simple` hand the drawing over,
and nothing in it works anything out by itself. A new orb needs its two words in
`VERBS` and a place in `ORB_ROWS` (`simple.ts`), a new kind of modifier a picture
and a name in `stat-look.ts`; `test/craft-simple.test.ts` says so when they're
missing.

What rolls on an item depends on the runes in it: ask `CraftPools.of(item)`, not
`pool(name)`. Their modifiers carry `rune`, and `essences` that add one of a few
at random are in `oneOf` too (`essenceMods` lists every one).

Its cheapest path (`renderer/crafting/plan-view.ts`) is searched in a worker
(`plan-worker.ts`). `plan-model.ts` boils an item down to what matters for the
stats wanted: each modifier is one of them, in the way of one, or something
else. `plan-start.ts` has what a path starts from, white or blue.
`plan-moves.ts` turns the currencies into moves between such items with
their chances, `plan.ts` finds the cheapest move for every item, starting over
on a new base included (a search past `PLENTY` items stops at the dearest
currencies, and the page says so), and `plan-run.ts` plays the route in the simulator
itself (the real `actions.ts`), for how far the cost swings. `plan-moves.ts`
restates the rules of `actions.ts`, so a change to a currency goes in both;
`test/craft-plan.test.ts` holds the two together by comparing the route's cost
with what playing it costs.

In the filter designer, `designer.ts` is the Advanced editor and the shell
both modes share (state, undo, save, voices); `simple-view.ts` is Simple mode
and its setup wizard; `build-view.ts`, `chase-view.ts`, `gamble-view.ts`,
`currency-view.ts` and `style-view.ts` are pages; `gear-tier-view.ts` is the Chase page's Tiered gear card; `sound-view.ts` is the sound picker both modes use;
`preview.ts` draws item labels and plays sounds.
Large renderer files are split into sections by `// ----` banner comments.

The Style page is `style-view.ts`, with the style editor in `style-editor.ts`,
"Make with AI" in `style-ai.ts` and what they share in `style-common.ts`. A
style gives each of NeverSink's looks ("slots", `themes.ts`) its own colours,
and a rule's slot is found by its colours, so no two slots of a style may look
the same (`distinctLooks` sees to it for a player's style). Those are JSON files
(`custom-styles.ts`), which a filter in one carries as `# @look` lines under
`# STYLE:`; `detectTheme` reads those, never the file. A new slot needs an entry
in `LOOK_INFO`, which is also what the guide for the player's AI is written from.

`[SAY]` rules (spoken names, `tts.ts`) and `[SOUND]` rules (a sound for one
item, `item-sounds.ts`) are written on every save and taken off on open
(`withoutGenerated`), so nothing that reads the open filter sees them. What
the player picked is kept apart from them: spoken names in the designer's
settings, item sounds as `# @sound` comments in the filter.

The text a filter is saved as comes from `savedFilter` (`filter-voice.ts`),
for the designer's Save and the automatic price updates alike; those write
files with no page open, so anything new that Save adds to the text belongs
there, not in `designer.ts`. The same goes for the repairs on open
(`loadDocument`): `retierByPrice` does them too. The updates go by the tier
prices and locks the page keeps in its localStorage, which it sends to main
whenever they change (`tierPicks`). A tier the player picks by hand has to be
locked while the updates are on (`lockPick`), or the next one undoes it.

Rarity borders (`rarity-borders.ts`) work the same way: a `# @border rarity`
comment in a rule, and `[BORDER]` copies of it, one per rarity, in the saved
text only. They are written before the `[SAY]` and `[SOUND]` rules, which then
copy them too. Draw a rule's label with `ruleLabel` (`preview.ts`) so it shows
them.

Anything that changes a rule's sound calls `rememberSound` first (or goes
through `setRuleSound`, `rule-sounds.ts`): it writes the rule's own sound down
as `# @sound was` comments, which is what "Default" puts back.

Uniques come from the trade site's `/data/items` and poe.ninja's prices
(`UniqueData`, loaded by `loadUniques` in `designer.ts`). A filter tiers
uniques by base type, never by name, so `unlisted-uniques.ts` places and
re-tiers bases (`moveUniqueBase` for one) and `unique-search.ts` finds a
unique by name or base and runs a unique drop of its base through the filter
(`placeDrop` in `loot-preview.ts`) to say which rule catches it.
`uniquesByRule` does that for every base at once (the unique tier lists);
it takes tens of ms, so `uniqueGroups` in `designer.ts` keeps the answer until
`placementKey` (rules on or off, shown or hidden, their conditions) changes.
The Items page never moves a base between those tiers: its picker is the same
for every item (`item-tiers.ts`, S to E, Hide, Default), and a pick is an
override (`overrides.ts`), with "Rarity Unique" when it is for a unique.

## How to make common changes

**Add a setting.** Add the field with a doc comment to `AppConfig` and a
default to `DEFAULT_CONFIG` in `src/core/config.ts`, read it with
`store.get()` in main (or from `ctx.config` in pricing), and add a row to the
Settings table in `README.md`. `mergeConfig` drops keys that are not in
`DEFAULT_CONFIG` and fixes wrong types. The app writes every key back to
`config.json`, so changing a default does not reach existing users; to move
them off an old default, add it to `RETIRED_DEFAULTS`.

**Add a hotkey.** Add it to `hotkeys` in `AppConfig`/`DEFAULT_CONFIG` and a
row to `KEYBINDS` in `src/core/keybinds.ts` (the dashboard's Keybinds page;
`test/keybinds.test.ts` checks every hotkey has one), then
register it in `applyHotkeys` in `src/main/index.ts` with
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
Edge cases already handled, each with a test in `test/edge-cases.test.ts`:
whole-number mins round up (`statBounds`), two filters on one stat id are
searched as their sum (`mergeSameStat`), the item level filter stops at the
base's best mod level (`item-level.ts`), trial items search area level
(`trials.ts`), and corrupted / mirrored / sanctified states
(`addLockedStates` in `search-provider.ts`, one overlay line,
`lockedStateLine`).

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
- A price check searches fractured and desecrated lines by the explicit stat
  with the same hash (`matchMod` in `search-provider.ts`, `explicitId`). The
  site's explicit filter finds a stat on fractured and desecrated lines too
  and adds them up; its fractured and desecrated filters find only their own
  kind (Dec 24 2026). `StatIndex.match` itself still answers in the line's
  own group, which is what the stat sweep checks.
- Heart of the Well's mods are desecrated: trade listings carry them as
  `desecrated.stat_N`, and unrevealed ones only as `veiledMods`.
  `heart-of-the-well.ts` knows its whole pool (`heart-mods.json`) and gives
  each line its pool stat, so a line `StatIndex` reads another way still
  searches the right one. Which of its mods start on is a price table there
  (`WORTH`), checked against live listings; update it when the market moves.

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
opened through `launchers` in `main/index.ts`) with its icon,
`renderer/dashboard/icons/<featureId>.png` (56 x 56, transparent, readable at
24 px on near black; a test wants one per tile), which its page's heading
shows too (`.brand-mark`). e2e tests find an app's page
with `appPage(app, '/<name>/')` (`e2e/app-page.ts`). Keep
`contextIsolation: true`, `sandbox: true` and `nodeIntegration: false`, and a
Content-Security-Policy meta tag in its `index.html` (list any image hosts
you load from there).

**Simple and Advanced.** Write for a new player first: a picture, a few plain
words, one thing to press. Tools only a practised player wants go behind the
page's **Simple | Advanced** switch at the top right,
`viewSwitch('<page>', box, onChange)` (`renderer/view-mode.ts`, its look in
`renderer/view-switch.css`): `body` gets the class `simple` or `advanced`,
Simple is the default and the page remembers the player's pick. The price
check, currency exchange, valuable bases, My sales and money guides use it;
the loot filter designer draws the same switch over its own mode (`fd.mode`).
Keep the switch in view at the smallest window (the page is then 816px wide).
Load such a page with
`pageQuery()` (`main/page-query.ts`) so an e2e run can choose the view: specs
see Advanced unless they set `POE2PC_VIEW=simple` (`e2e/simple-views.spec.ts`).
A page's address can therefore end in a query: match it with `includes`, not
`endsWith`. Painted pictures for empty pages, tiles and headings are in
`renderer/art/` (128 x 128, transparent). A tool that works over the game gets
a card on the dashboard and a page in its guide: `core/in-game-tools.ts`.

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
  `styles.css` (`test/appearance.test.ts` checks that). A new variable that is
  a colour also goes in `THEME_COLOR_GROUPS` (`core/custom-themes.ts`), so the
  player's own themes can set it. Never rename a key there: it is in their files;
- give a panel `background: var(--panel-art), var(--bg)`, not `var(--bg)`
  alone, so a theme with a picture (`art` in `core/appearance.ts`, files in
  `renderer/themes/`) reaches it. The pictures are seamless tiles, clear apart
  from their glow. Columns of numbers get `var(--number-shade)` over it, so a
  star never reads as a decimal point.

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
| `src/core/crafting/craft-data.json`, `currency-art.json` | `npm run craft-data` | CraftedExile (game mod table with poe2db's weights); RePoE's item table for the art file names |
| `src/core/filter/gear-bases.json` | `node scripts/build-base-data.mjs` | Path of Building PoE2 fork |
| `src/core/filter/gamble-data.json` | `node scripts/build-gamble-data.mjs` (new uniques only; `--all` reads all 500 pages again) | poe2db's unique list and pages, Path of Building, RePoE. Player counts of chance odds are by hand in `gambles.ts` |
| `src/core/farming/atlas-tree.json` | `node scripts/build-atlas-data.mjs` | RePoE PoE2 export |
| `src/core/pricing/exchange-items.json` | `node scripts/build-exchange-items.mjs` | RePoE PoE2 export |
| `src/core/pob/item-art.json` | `node scripts/build-item-art.mjs` | RePoE (`base_items.json`, `uniques.json`) |
| `src/core/pricing/heart-mods.json` | `node scripts/build-heart-mods.mjs` | Path of Building PoE2 fork (`ModVeiled.lua`) |

RePoE follows a patch within hours, Path of Building in a day or two and
CraftedExile when its author gets to it. The two mod tables take their numbers
from RePoE (`scripts/game-ranges.mjs`), so a first run on patch day already has
the new ranges of the mods they know; run them again once the slower two have
caught up, for new mods and weights. New bases come from RePoE's item table on
their own, and `scripts/game-additions.mjs` holds the crafting mods and odds
1.0.1 changed that CraftedExile didn't have yet: its entries do nothing once it
has, and can go then. The same script adds the runes' modifiers (with stand-in
weights) and puts two essences right the table has wrong. `src/core/farming/atlas-choices.ts` (the options of the
Atlas choice nodes) is written by hand. `test/tiers.test.ts` checks the
table's tiers against items copied from the game.

## Things that are easy to get wrong

- **poe.ninja's builds data is read, never asked for.** Only its economy lists
  are for apps to call; its rules (poe.ninja/docs/api) let an app read what's
  on a page its user opened, with no requests of its own, no refreshes and
  nothing of the user's session. The Players like you tab keeps to that: the
  player opens the page, and the reader only scrolls the lists on it.
  Bringing a character in does too (`ninja-page.ts`): its page opens in a
  window the player sees, and the build is what their press of the page's
  "Copy PoB code" brought. Since December 2026 the page has no code until
  then, so there's nothing to read from a hidden page anyway.
- The app was called PoE2 Price Checker up to 0.1.18. The name people see is
  PoE2 Buddy; the internal id stays `poe2-price-checker`: the package name
  (which names the settings folder and the updater's cache), `build.appId`
  (how an update finds the installed copy), the GitHub repo and the
  User-Agent. The voice pack's registry key (`build/installer.nsh`) and an
  existing map videos folder (`core/maps/folder.ts`) keep the old name too.
  Changing any of these loses players' settings, clips or updates.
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
  its `ONE_ITEM_CLASSES`. Such an item can still be tiered by price:
  `addBaseType` adds its class to a currency tier's `Class` line
  (`widenClass`) and `removeBaseType` takes it out again, so go through
  those two rather than editing BaseType values directly.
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
  Start menu shortcut run a renamed Electron ("PoE2 Buddy.exe"), and
  Electron only checks the exe's name. To ask whether this is an installed
  build, use `isInstalledBuild` in `src/main/voices-dir.ts` (the app sits in
  its resources folder); the voice packs folder comes from `resolveVoicesDir`
  there and is logged at startup ("Voice packs: ...").
- Windows starts that renamed Electron without the app's folder too: showing a
  notification makes Electron point the Start menu entry at the bare exe, and
  clicking an old notification runs it. `scripts/bare-start.mjs`, copied in as
  its `resources\app`, opens the app then instead of Electron's welcome screen
  (Dec 30 2026). Bump `BRAND_VERSION` in `scripts/electron-dev.mjs` when you
  change it.
- The main process log is `logs/app.log` in the settings folder too
  (`app.1.log` before it, 2 MB each; `src/main/logger.ts`), so a run can be
  read after the fact.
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
| `POE2PC_NINJA_BUILDS` | e2e (only with `POE2PC_E2E=1`) | Address to open instead of poe.ninja for the Players like you tab and for bringing a character in. |
| `POE2PC_FILTER_DIR` | tests | Folder with `.filter` files instead of `Documents\My Games\Path of Exile 2`. |
| `POE2PC_ITEM_FILTER` | e2e (only with `POE2PC_E2E=1`) | The loot filter Map history takes as picked in the game, instead of the game's own settings. |
| `POE2PC_GAME_DIR` | tests | PoE2 install folder (alert sounds). |
| `POE2PC_CLIENT_LOG` | tests | `Client.txt` to follow. |
| `POE2PC_VOICES_DIR` | app, `scripts/voices.mjs` | Voice packs folder. |
| `POE2PC_VOICE_DIR` | `scripts/voice-pack.mjs` | Clip folder packed into the installer. |
| `POE2PC_DESIGNER_MODE`, `POE2PC_STARTER_URL` | e2e | Designer opens in `simple`/`advanced`; mock starter filter URL. |
| `POE2PC_VIEW` | e2e (only with `POE2PC_E2E=1`) | `simple` or `advanced`: the view pages open in. `playwright.config.ts` sets `advanced`. |
| `POE2PC_WELCOME=1` | e2e (only with `POE2PC_E2E=1`) | The dashboard shows a new player's welcome. |
| `POE2PC_NO_UPDATES=1` | installed builds | Turns auto-update off, and Path of Building's. |
| `POE2PC_POB_DIR` | app, tests | Path of Building folder to run instead of the app's copies. |
| `POE2PC_POB_SHIPPED`, `POE2PC_POB_SOURCE` | tests | Folder to take as the shipped copy of Path of Building; address to use as PoB's GitHub (also `scripts/pob.mjs`). |
| `POE2PC_POB_LUA`, `POE2PC_POB_CPATH` | tests on Linux | A stock LuaJIT library and lua-utf8, with a PoB whose Lua it can read. |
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
  redistributing it. The pages use the player's own file from the data folder
  (`src/main/game-font.ts`) and otherwise the bundled Marcellus SC
  (`src/renderer/fonts/`, SIL Open Font License). Never tell a player to
  install Fontin in Windows, or do it for them: the game then draws every
  "ffi" blank. Any `@font-face` that can load it needs
  `font-feature-settings: 'liga' 0`, or the app does too.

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
