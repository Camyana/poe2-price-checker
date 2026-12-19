# PoE2 Price Checker

A small, modular price-check overlay for Path of Exile 2. Hover an item in
game, press **Ctrl+E**, and an overlay shows the cheapest listings from the
official trade site, with filters you can tweak and re-run.

It is meant as a foundation to build on: each piece (hotkey, item capture,
parsing, pricing, UI) is its own module with a small interface.

## Requirements

- Windows 10/11
- Node.js 20 or newer
- PoE2 in **Windowed Fullscreen** (borderless) or windowed mode. An overlay
  cannot draw over exclusive fullscreen.

## Install

Download `PoE2-Price-Checker-Setup-<version>.exe` from the
[latest release](https://github.com/Camyana/poe2-price-checker/releases/latest)
and run it. The installer isn't code-signed, so Windows SmartScreen warns the
first time (**More info** > **Run anyway**).

**Updates install themselves.** The app checks for a new release shortly
after it starts and every few hours, downloads it in the background, and
installs it the next time you quit. When one is ready, a notification says
so: click it (or **Restart to update** in the tray menu) to update straight
away. The tray menu's **Check for updates** checks on demand.

## Run it from source

```powershell
git clone https://github.com/Camyana/poe2-price-checker.git
cd poe2-price-checker
npm install
npm start
```

A tray icon appears (click it for the dashboard). Hover an item in game and press **Ctrl+E**. (Settings saved
before 2026-12-15 keep their own key, Ctrl+D then: change `hotkeys.priceCheck`
to switch.) In game, Ctrl+E is also the second skill bar's E slot by default, so
leave that slot empty or pick another key.

- The overlay shows your item like the game's tooltip, with each mod's
  prefix or suffix tier (P1, S3...) at the left. A mod with two lines (a
  hybrid such as physical damage and accuracy, or a desecrated mod with two
  stats) is one affix: one tier, with a bracket joining its lines, and one
  switch: clicking any of its lines turns them all on or off (each keeps its
  own min and max). The item's prefixes and suffixes (P 3/3, S 2/3) show at the top right, each
  affix counted once. Every line is a filter:
  click it to search on it (it's highlighted while on) and set its min and
  max in the column outside the panel, beside the tooltip, which keeps the
  lines centred (a line's boxes are greyed out while it is off). Pick **Quick Price** (mins at your exact values) or
  **Broad** (mins 5% under), then **Search** (or Enter).
- The tooltip uses the game's own font, Fontin SmallCaps, when it's installed
  on your PC (free for personal use from
  [exljbris](https://www.exljbris.com/fontin.html); install
  `Fontin-SmallCaps.ttf` and restart the app). Otherwise it uses the bundled
  Marcellus SC (SIL Open Font License, `src/renderer/fonts/OFL.txt`).
- Lines without a number (Prospero's Coin suffixes like "Strikes deal Splash
  Damage", unique effects) are filters too. A line the trade site has no
  filter for is shown greyed out. Relic lines are searched as the site's
  Sanctum stats. A corrupted item is compared with other corrupted ones.
- **Weigh stats** finds which of your item's stats raise its price. It
  prices any copy with no stat filters (for a unique, any copy of it; for a
  rare or magic item, any rare or magic item of the base), shown as "Any
  copy: 5 ex · 42 listed", then each line alone at your value or better,
  and badges the line with how many times that price those items ask: gold
  **×1.5** and up drives the price, **×1.15** and up adds a little, grey
  barely moves it, **none listed** means nothing listed has a value that
  good. Weapon damage is weighed as **Total, Physical and Elemental DPS**,
  and defences as **Armour, Evasion, Energy Shield** totals, in place of
  the mods that raise them; on rares, resistances (and attributes) fed by
  two or more lines are weighed as their total. A line every listed copy
  shares with yours is not searched (**×1**). **Search with the _n_ that
  matter** then searches with just those lines on. Each line is one trade
  search (at most 10), so a five-line item takes about 15 seconds at the
  trade site's limits; searches repeated within a minute are answered from
  memory. It compares asks one line at a time, so two stats that only
  matter together show small each, and a rare's combination of mods is
  worth more than any one of them.
- **Estimated Value** is read off the listings found: the cheapest, the
  expected sale price (the middle of the 3 cheapest), a range, and a
  reliability score out of 100, from Very Low to Very High, which rises with
  how many match and how closely the cheapest agree (hover it for why). It is
  not a sales model, so it has no per-mod multipliers.
- Stackables (currency, runes, omens, fragments...) show their in-game
  **Currency Exchange** price from poe.ninja instead, with a 7-day chart.
  Under the price is how many make the next currency up: an Exalted Orb for
  items worth less than one ("3.3 for 1 ex"), else a Divine Orb ("31 for 1
  div" at 7.23 ex). Items worth a divine or more have no count.
- The overlay never takes the keyboard from the game, so Ctrl+click (sell,
  disenchant) works with it up. Clicking a number field lends it the
  keyboard until the cursor leaves the overlay.
- Hover a listing to see the item. A green ▲ or red ▼ beside a line means it
  is higher or lower than the same stat on your item (hover the arrow for
  yours); equal stats, and stats your item lacks, get no arrow.
- **Esc** or the × button closes it.
- Right-click the tray icon for the app's windows, a list of its hotkeys,
  **Overlay appearance...** (theme, font, text size, opacity), sign-in and
  quit.

`npm run dev` does the same but opens the overlay's dev tools, and adds a
**Developer tools** submenu to the tray menu for every window.

Task Manager lists it as **PoE2 Price Checker**, not Electron: the first
`npm start` makes a renamed copy of Electron with the app's icon in
`node_modules\.poe2pc-electron` (a few seconds; see `scripts/electron-dev.mjs`).

If you also have the installed app, quit it from its tray icon first: both
use the same settings folder and only one copy can run at a time.

### Change it with your own AI coding agent

The app is meant to be tweaked. Clone it as above, open the folder in your
coding agent (Claude Code, Codex, Cursor, Copilot, Gemini CLI...) and ask
for the change you want. [`AGENTS.md`](AGENTS.md) briefs the agent: how the
code is laid out, where each feature lives, how to build, run and test it,
and the mistakes to avoid. Most agents read it by themselves (Claude Code
through `CLAUDE.md`); if yours doesn't, tell it to read `AGENTS.md` first.
Each module says what it does in a comment at its top or on its main class.

Run your changes with `npm start`; a copy run from source never updates
itself. If you build your own installer, read "Your own builds and forks" in
`AGENTS.md` first, or the official updates will replace your changes.

### Start menu shortcut

```powershell
npm run install-shortcut
```

Adds **PoE2 Price Checker** to the Start menu (for your user only). It starts
the app without a console window and, like `npm start`, rebuilds first if the
source changed since the last build. If the build fails you get an error box.
If the app is already running, launching it again does nothing; it's in the
tray. Run the command again after moving the folder, and
`npm run uninstall-shortcut` removes it.

### Dashboard

Click the tray icon, press **F10** or pick **Dashboard** from the tray menu
(`npm run dashboard` starts the app with it open). On the left is every
feature in two groups. **Overlays** work over the game: price check and
screen check (click one to see its key) and the campaign guide (click to show
or hide it). **Apps** open inside the same window, so there is only ever one
window up: currency exchange, loot filter designer, money making guides, My
sales and overlay appearance. While one is open the list on the left shrinks
to its icons; **Dashboard** at the top goes back to your session. Their
hotkeys and tray items open them there too, and each keeps its place when you
switch between them. Each
tile shows game art that fits it (a Scroll of Wisdom for the price check, a
treasure chest for the loot filter designer, a map for the campaign guide), maps
show their waystone, and the character card shows your class or ascendancy's
painting from the passive tree. The app ships none of this art: item pictures
come from the trade site's item list, Atlas paintings from poe2db and class
paintings from Path of Building's tree data on GitHub, and the drawn icons
stand in while offline.

On the right is your play session, read from the game's `Client.txt` (the
same log the campaign guide follows):

- **This session**: time since you launched the game, the zone you are in,
  active play (time in zones, AFK left out), AFK time, maps run, average map
  time, deaths, and how the time split between maps, hideout, towns and the
  campaign, plus today's totals. **New session** restarts the counters without
  restarting the game; press it again to count from the launch. With the game
  closed it shows your last session.
- **Character**: your level, levels gained this session and each level-up
  with how long it took. The game writes no experience numbers to its log and
  the website has no PoE2 experience data, so experience per hour is measured
  between level-ups (at a level-up you have exactly the experience that level
  starts at), over the last three levels of active play. It shows once the log
  has two level-ups in a row for the character. From that rate the bar
  estimates how far into the level you are and when the next one comes. Party
  members' level-ups are in the log too: the dashboard follows the character
  that levelled most this session. The log doesn't name the character you
  log in with, so before your first level-up it guesses from the area levels
  you play and says so; pick another from the list. Time on another
  character between two level-ups counts towards that level, so when far
  more play has passed than a level takes, the estimate waits for the next
  level-up.
- **Maps this session**: each map with its area level, the time inside
  (portal trips out not counted) and deaths.

In campaign zones it also says how much experience your level gets there
(the campaign's level penalty). The dashboard reads the last 48 MB of the log
the first time it opens, several days of play, and follows it from then on.

### Loot filter designer

Press **Ctrl+F** (or pick it from the tray menu) to open the loot filter
designer. It loads the `.filter` files in `Documents\My Games\Path of Exile 2`,
lets you search any item to see its tier, drag items between tiers and restyle
a tier (colours, font size, beam, minimap icon, sounds). The first save keeps
the original as `<name>.filter.bak`. `npm run designer` starts the app with the
designer open.

**Reload in game** (top bar, both modes) saves the filter if it changed, brings
Path of Exile 2 to the front and types `/reloaditemfilter` in its chat for you:
Enter, Ctrl+A, Ctrl+V (the command goes through the clipboard, which gets its
old text back), Enter. Ctrl+A replaces anything the chat box already holds,
such as a whisper's `@name`, and letters are never typed one by one, so a chat
box that failed to open can't fire skills. It types nothing when the game's
chat key isn't Enter, and when the game won't come to the front; both times
the command is left on the clipboard to paste. It warns when the game is set
to use a different filter than the one open (`item_filter` in
`poe2_production_Config.ini`), since the reload loads the game's choice. With
the game closed there is nothing to do: it reads the filter when it starts.

**Simple mode** is what the designer opens in, for players who don't want to
learn filter syntax. The first time, a setup wizard walks through five steps:
pick a filter (or download NeverSink's into the game folder if there is none),
pick your class, pick bases to chase, pick how much loot to show, then save
and load it in game
(Options, Game, Item Filter, plus a **Reload in game** button). After
that a rail on the left has seven pages: **Home**, **Loot** (seven bars with
the part of the game each suits; hover one to see which tiers S to E it
starts hiding and a pile of typical campaign or map drops run through the
filter at that level, `src/core/filter/loot-preview.ts`), **Class** (class
tiles with the game's class portraits, loaded from the PoE2 wiki; gear under
"My gear"), **Chase** (chase bases, below), **Items** (search an item or a
unique, then click the look you want: S to E or Hide; uniques below),
**Prices** (one button re-tiers currency by poe.ninja prices, and the price
each tier S to D needs, in ex, chaos or div; E takes what is cheaper than D,
and a Hide tier hides what is cheaper than its price; shared with the
Currency tab, where Hide's price is E's minimum) and **Sounds**
(one alert sound per tier, spoken names on or off). **Advanced** at the top
right opens the full editor below on the same filter, and **Simple** goes
back; the app remembers which you used last. The pencil by the filter's name
(Home, and the wizard's last step) renames the file, which is the name the
game lists under Item Filter; its `.bak` and spoken-name settings go along,
and a name another filter has (in any case) or Windows can't use is refused
(`src/core/filter/file-names.ts`). Code:
`src/renderer/filter-designer/simple-view.ts`, `simple.css`, `icons.ts`.

**Advanced** uses the same look (`advanced.css`): the same top bar, where the
filter's name opens a menu of the filters in the game folder; sidebar rows
with icons; and an eye on each tier S to E that hides or shows the whole tier
in one undo step. Hiding sets the tier's rules that are on to Hide; showing
sets every rule that names an item back to Show. Empty switched-off tier rules
(NeverSink's placeholders with no BaseType) stay off, because switching one on
would catch every item. The **Whole tier** panel's Visibility works the same
way.

Some items have a class to themselves. NeverSink styles the Expedition Logbook
with `Class == "Expedition Logbook"` and no BaseType line (in the S tier look),
so the designer counts that rule as naming the logbook: it shows in its tier,
in search and in spoken names. Moving it to another tier switches that rule
off, since it holds nothing else, and moving it back switches it on again.
Tiers whose Class line would never let a logbook through, such as currency,
are not offered.

**Uniques in search.** Every unique the trade site lists can be searched by
name, base or both ("Headhunter", "heavy belt", "Headhunter Heavy Belt"), on
the **Items** page and in Advanced's search. A loot filter can't see a
unique's name, only that it is a unique and its base, so every unique on one
base drops with the same look: Headhunter, Waistgate and Zerphi's Genesis are
all a unique Heavy Belt. A unique shows the rule that catches a unique of its
base (in a map, the filter run top to bottom at the loot level it is at), the
other uniques on that base with their poe.ninja prices, and the base's unique
tiers to pick from; picking one moves the base, so it moves every unique on
it. A rule above the unique tiers that catches the base anyway (one naming
the base for every rarity) is named, and so is NeverSink's unknown-item
warning when no tier names the base. In Advanced a unique opens its base's
item view set to Unique, with the tier picker in the side panel. Code:
`src/core/filter/unique-search.ts`.

**Unique tiers.** Before anything is picked, the **Items** page lists every
unique under the rule it drops by, in filter order: Tier 1, Tier 2, the mixed
tiers and so on, with any rule above the tiers that catches a base first.
Each tier says how many uniques and bases it holds and its priciest unique;
open one to see its uniques, priciest first, and pick one to change its tier.
A unique's page links to the rest of its tier ("See all 35 uniques there").
In Advanced, each rule of the Uniques list has a folded "35 uniques drop
here" under its bases.

**Update uniques** (the **Prices** page) re-tiers unique bases by
poe.ninja's prices within NeverSink's value tiers: Tier 1, Tier 2, the two
mixed tiers, Tier 3 and Can be hidden. A base with a dear and a cheap unique
goes to a mixed tier, and a price from fewer than 5 listings lifts a base no
higher than Tier 2 unless a well-listed copy of the same unique (the plain
base of a Runemastered copy) is worth more. Neither ever moves a base down:
a base already in the tier its priciest unique is worth stays there, so
Mageblood's Utility Belt stays in Tier 1 although Ingenuity on it is cheap.
Code: `src/core/filter/unlisted-uniques.ts`.

**Spoken item names.** Clips in the same folder named after an item
(`Divine Orb.mp3`, apostrophes written as `_`: `Chayula_s Catalyst.mp3`) are
matched to their item. With **Speak item names** on (the default; the switch is
remembered per filter), saving writes one `[SAY]` rule per item: a copy of the
tier the item lands on, narrowed to that item, playing its clip instead of the
alert. Items on a silent or hidden tier stay silent. The rules are rebuilt on
every save, so they follow items you move; switching off and saving takes them
out. **Spoken names** in the sidebar lists every clip, the item and tier it
plays on, with a preview and a per-item switch. Clips starting with `_` are
reactions and are left alone.

**Voices.** Besides the clips in the filter folder ("Original"), the app ships
voice packs (Arena Announcer, Ship AI…). Simple mode's **Voice** page and the
setup wizard's Voice step show them as cards with two previews and how many
items each would name; Advanced has a voice menu next to **Speak item names**.
The wizard's pick is the default for every filter; the Voice page and the
Advanced menu set it for the open filter. Saving with a pack copies its clips
into `voices\<pack>\` in the filter folder (only missing or changed files,
never deleting) and the spoken rules play `voices/<pack>/<clip>`; reaction
sounds (`_Woah Jackpot.mp3`…) switch to the pack's own where it has them, and
back to the folder's own when spoken names are off. Packs are folders with a
`pack.json` (id, name, blurb, order, preview clips, and optionally `sample`, a
list of its clip files) and clips named like the filter folder's. They come from `POE2PC_VOICES_DIR`, else the installed app's
`resources\voices`, else `..\voice-packs\packs` when running from source;
`npm run voices` (part of `dist:win` and `dist:portable`) copies them into
`build\voices` for the installer. The path a filter line uses is built in one
place, `voiceClipPath` in `src/core/filter/voices.ts`.

**Sample or Full.** A pack with a `sample` list can speak just those clips
(**Sample**: the big drops, such as Divine Orb and Mirror of Kalandra) or every
clip it has (**Full**, the default). A two-part switch sits next to the preview
volume on the Voice page, under the cards in the wizard's Voice step, and next
to the voice menu in Advanced. Each half shows how many items it names in the
open filter. Like the voice, the wizard sets the default and the other two set
the open filter; the choice is kept in `tts-settings.json` (`scale`,
`scaleFor`). The switch shows only while names are on and the voice has a
sample: "Original" has none. Saving with Sample writes `[SAY]` rules and copies
clips only for the sample. Reaction sounds work at either setting, and
switching back to Full brings every rule back. While the switch shows in a
narrow window, Advanced's Undo, Redo, Save as… and Reload in game become icons.

**Voice volume.** While names are on, a blue **Voice volume (in game)** slider
sits under **Speak item names** on the Voice page, in the wizard's Voice step,
and at the top of Advanced's **Spoken names** page. It sets how loud spoken
names and reaction clips play in game: the volume number on their
`CustomAlertSound` lines, 0 to 300% (300 is the most the game takes; a custom
sound with no number plays at 100). Saving writes that number on every
`[SAY]` rule and every reaction line. Until the slider is moved, each name
plays at its tier's own alert volume, as before. Like the voice, the wizard
sets the default and the other two set the open filter (`voiceVolume`,
`voiceVolumeFor` in `tts-settings.json`). Voice previews in the designer play
at it too. The preview volume only changes what you hear in the app.

**Tiers that speak.** While names are on, each tier row on the Sounds page has a
**TTS** checkbox. It is the same setting as the S, A, B… chips on the Voice
page: a tier with it unticked keeps its alert sound.

**Preview volume.** One slider sets how loud the designer's previews play
(alert sounds, spoken names, voice packs), including one already playing: in
the top bar in both modes, and on the Voice and Sounds pages and the wizard's
Voice step, all in step. 0 to 100%, 80% at first, remembered
(`fd.previewVolume` in the designer's local storage). It multiplies a rule's
own alert volume and never changes the filter or the game. All playback goes
through `src/renderer/filter-designer/preview.ts`.

**Build & strictness** (top of the sidebar) does what FilterBlade's
"Auto-Adjust for build" and strictness pick do, on the filter you have open:

- **Strictness**: a slider from Soft to Uber Plus Strict. NeverSink writes on
  every rule the level that switches it off or hides it (`%D3`, `%H2`…), and
  all seven of his files differ only in those rules, so the slider moves each
  marked rule to where that level puts it and keeps every other edit. Hidden
  rules keep their sound, beam and icon as `#~` comment lines, so sliding back
  restores them. **Save as I slide** writes the file on every move; then
  **Reload in game** loads it there.
- **Class / Gear you use**: a class picks its starting gear (FilterBlade's
  presets); weapons, off-hands and armour types can also be picked one by one.
  In the campaign, NeverSink's levelling rules for gear you don't use are
  switched off; vendor rules (any rare or magic item, per act) can be kept or
  dropped. In maps, **Hide gear I don't use** switches on NeverSink's own
  hiding rules for the other weapon classes and armour types (items with
  sockets, quality or a high mod tier still show), for rares and, if asked,
  normal and magic bases.

The choice is written as a `# BUILD:` line in the filter's header, so undo,
redo and the slider keep it. Filters tailored on FilterBlade (no `# BUILD:`
line) are read from their rules. Code: `src/core/filter/strictness.ts`,
`src/core/filter/build.ts`, `src/renderer/filter-designer/build-view.ts`.

**Chase bases** (its own page in both modes, and a step of the setup
wizard): pick gear bases
you want to stand out, say Warmonger Bows. Find one by name or browse a kind
of base (highest level first). A whole group can be chased too: **All Rings**
next to the list, or search "rings" (a class like Rings or Bows, a whole armour
slot, or a slot and defence type such as Body Armours · Evasion, written as
`Class` plus NeverSink's `BaseArmour`/`BaseEvasion`/`BaseEnergyShield`
conditions). Each pick can be limited to some rarities and an item level
(65+ to 82+), so "all rings and amulets at item level 81+" is two picks.
Every pick is a rule at the very top of the
filter (`$type->chase`, uniques left out), so it wins over the filter's own
gear and hiding rules and shows at every strictness. Their look is a green
"Chase" style of their own, or a copy of your S, A or B tier. The base list
(`src/core/filter/gear-bases.json`, 1,477 bases) comes from Path of
Building's PoE2 data; rebuild it after a patch with
`node scripts/build-base-data.mjs`. Code: `src/core/filter/chase-bases.ts`,
`src/renderer/filter-designer/chase-view.ts`.

**Currency tab.** **Currency** in the sidebar lists every item sold on the
Currency Exchange (currency, fragments, abyss bones, uncut and lineage gems,
essences, soul cores, idols, runes, omens, expedition, delirium, breach,
verisium, forgemarks), by poe.ninja's categories, with its value in exalted
orbs and its tier in the open filter. Pick a letter (or **Hide**) to move an
item. **Auto-tier by value** sets the price each tier needs, as an amount and
a currency (exalted, chaos or divine, converted at poe.ninja's rates; S 1 div,
A 15 ex, B 4 ex, C 1 ex, D 0.25 ex and no E minimum by default; remembered),
and shows an arrow on every item that would change tier; **Apply** moves the
listed ones in one undo step. With an E minimum above 0, items cheaper than it
go to their list's Hide rule ("exhide"; a list without one puts them in its
lowest tier), and come back when their price rises.
Items only move between S and E inside their own tier list (currency stays in
Currency, omens in Omens), and no tier is switched on or off: a tier the
filter's strictness hides stays hidden, and a tier that is off between tiers
that are on is skipped (its items go to the next tier down that shows, so no
item sits in a tier whose price it doesn't reach). Uncut gems
(tiered by level), splinters and Verisium (by stack size) and supplies stay
as they are. The lock keeps an item where it is.

### Money making guides

Press **Ctrl+O** or pick **Money making guides** from the tray menu (`npm run
guides` starts the app with it open). While a price check is on screen, Ctrl+O
opens that check's trade search as before; press it with no check showing to
get the guides. It holds 14 farming strategies for PoE2 1.0, sorted into four
tiers (Starter, Budget mapper, Invested, Endgame chase) and rated 1 to 5 for
cost, difficulty and output. Each guide has step-by-step instructions, setups
by budget, the league tree nodes to take, what to sell, tips, pitfalls, what
changed in 1.0 and its sources.

Every item shows its art and today's Currency Exchange price (poe.ninja, with
the 7-day change). Click an item to open its bulk exchange offers on the trade
site; the **Trade searches** buttons open item searches (tablets with the right
mods, the unique tablets, Headhunter and Mageblood). Searches post through the
price checker's trade client, so they share its rate limiter, and open the
results in your browser. **Combine for profit** compares 300 splinters with
the Simulacrum or Breachstone they make.

The guides live in `src/core/farming/guides.ts` (checked 14 Dec 2026, three
days into 1.0). Where no 1.0 guide existed yet, setups and Atlas tree picks
come from 0.5.5 guides and say so. `test/farming.test.ts` checks every item,
base type and stat id against trade data saved that day
(`test/fixtures/farming-names.json`), and every Atlas pick against the trees.

Each guide with Atlas picks draws its tree: the real 1.0 main Atlas or
mechanic tree, the picks numbered in order and the cheapest route between
them lit, with each node's text on hover. The trees come from the game files
via the RePoE export (`node scripts/build-atlas-data.mjs` rebuilds
`src/core/farming/atlas-tree.json` after a patch); node art loads from
poe2db's CDN.

### Currency exchange

Press **F9** or pick **Currency exchange** from the tray menu (`npm run
exchange` starts the app with it open) to look up what any Currency Exchange
item is worth: currency, omens, fragments, essences, runes, soul cores, idols,
lineage gems and the rest of what poe.ninja lists. The search box has focus,
so just type: shorthand works (`div`, `ex`, `c`, `gcp`), as do the start of any
word (`alch`, `annul`, `light`), several words (`perf jew`) and initials
(`pjo`). The best match shows at once; arrow keys move through the list,
Escape clears the search and, with nothing to clear, minimises the window.

Each item shows its price in exalted, chaos or divine orbs (**Auto** shows
divine from 1 div up and exalted below; the orbs themselves show in another
orb, so the Divine Orb reads in exalts), its 7-day change and sparkline, how
much traded, how many one exalt or divine buys, and the ratio on its busiest
market. The chart shows 7 days (poe.ninja) or 24 hours (the game's own
hourly exchange history). **Convert** turns any amount of one item into
another (10 Chaos Orbs in Exalted Orbs, 3 Omens of Light in divines). **Open
on trade site** opens its bulk offers in your browser through the price
checker's trade client, and **Copy price** copies "Name: price" for chat.
Press the star to pin an item; **Pinned** lists them. The top bar shows the
league and today's divine, chaos and exalt rates. Prices come from poe.ninja
(refreshed about hourly) in the price checker's league.

### My sales

Pick **My sales** from the tray menu (`npm run sales` starts the app with it
open). The first time, type your trade account as the trade site shows it
(`Name#1234`); click the account at the top to change it later.

- **Items**: everything you have listed, as one table (the sidebar picks a
  stash tab; merchant tabs for instant buyout have a bag icon). Click a column
  heading to sort by it, again to flip it. Each row shows your price, the
  **cheapest** other listing like it and the **expected sale** price (the
  middle of the 3 cheapest; "?" with fewer than 3 listed), and a bar from the
  cheapest to the dearest with the expected price (white tick) and yours (dot).
  The **Gap** badge says whether you ask more (red ▲), less (blue ▼) or about
  the same (green ✓); **vs Cheapest | Expected** above the table picks which
  price it compares with. A faded badge means prices are far apart; no badge
  means too few others are listed to judge. Click a row for its slot in the
  tab, each other listing's price, the prices over time, mods, a re-check and
  the comparison search on the trade site.
- **Changes**: what happened since the app started watching: listed, gone
  (sold or taken down), back, repriced (▲ / ▼) and moved between tabs.
- The app looks at your listings every 30 minutes while it runs, and when you
  open the window. It uses the trade site's Seller Account search, so it sees
  what the trade site lists: online, offline and instant buyout.
- **Price checks** use the same search as Ctrl+E, leaving your own listing
  out (Ctrl+E does too once your account is set here: it's shown with a "You"
  tag but not counted). New items wait for the night (moon button, 01:00 to 07:00) so they
  don't eat the trade site's rate limit while you play; the app has to be
  running then. The lightning button checks every item not priced yet, now;
  the circle-arrows button checks every item again. Checks by day keep a third
  of each rate limit window free for your own Ctrl+E checks. A look for
  changes that would have to wait long for the rate limit says when it will
  try again instead.

Settings (`sales` in the settings file): `account`, `overnight`,
`nightStart`, `nightEnd` and `scanMinutes` (0 = only when you ask). The log is
kept in `sales.json` in the settings folder; gone items are kept 14 days.

### Campaign guide

A small overlay in the top-right corner shows the current act, the zone you
should be in, what to do there, and permanent rewards not to miss (spirit,
resistances, passive points, ascendancy trials). It follows the game's
`logs\Client.txt`: when you change zones, the guide moves on by itself.

- **Ctrl+Shift+G** shows or hides it. **Ctrl+Shift+Right / Left** steps forward
  or back by hand.
- It sits just left of the minimap and is click-through, so it never gets in
  the way of the game. To move it, click the small arrows button in its top
  right corner (or the tray's **Campaign guide > Move guide**), drag it by its
  header, then press **Lock in place**. **Put guide back beside the minimap**
  in the tray resets it.
- Each zone has one step, so entering a zone on the route shows that zone,
  whether it is ahead or one you come back to. Going back to town keeps the
  zone you came from on screen: its last line says what to do in town. The
  zone's level from the log has to fit the act, so endgame maps or another
  character can't pull it into the wrong act, and a clearly earlier zone (say
  level 13 while the guide is in Act 3) brings it back.
- Your place is saved between runs. The tray menu can jump to an act or
  restart from Act 1.
- The log is found in the usual Steam and standalone install folders. If it is
  somewhere else, use **Choose Client.txt...** or set `guide.clientLog`.
- The route lives in `src/core/guide/campaign.ts`. **Edit guide steps (JSON)**
  copies it to `campaign-guide.json` in the settings folder, which then
  replaces the built-in route; **Reload guide steps** picks up your edits.

The built-in route is the PoE2 1.0 campaign (11 Dec 2026): Acts 1-6, no
Interludes, with the zone order, objectives and rewards of PoE Overlay II's
recommended campaign guide (Dec 2026). Side bosses, chests and shrines are
listed under Optional with what they give, and a zone you pass through twice
says what to do on the later visit ("After The Red Vale: ..."). Act 2 and Act 4
list their recommended order on the town step; any order works.

### Mod tiers and abyss crafting

Hover an item in game and press **F6**. The app copies it with
Ctrl+Alt+C (the advanced copy, which names each affix and its tier) and shows a
panel beside the cursor:

- Every explicit mod with its tier (**T1** is best) out of the tiers that base
  can roll, the roll range of that tier, and how high your roll sits in it.
  **All N tiers** opens the full ladder; tiers your item level can't reach are
  dimmed, and tiers below mod level 40 (which an Ancient bone never rolls) are
  struck through.
- Desecrated mods are highlighted, with the abyss lord (Amanamu, Ulaman,
  Kurgal) for the lord-only ones.
- An **Abyss crafting** card: which bone fits (Jawbone, Rib, Collarbone,
  Cranium), whether the item can be desecrated and why not, open prefixes and
  suffixes, bone rules, and every abyss lord mod that can roll on this base,
  grouped by lord with the omen that forces it.

**Well of Souls reveal tiers.** When the reveal screen shows its three
options, press **F7**. The app reads the options off the screen with
Windows' built-in OCR (nothing to install) and puts a tier badge to the right
of each one: tier out of the base's tiers, prefix or suffix, mod level, where
the roll sits, and the lord for abyss lord mods. When a roll fits two tiers
(their ranges overlap) the badge says T8-9. Tier counts use the item you last
checked with F6 if the options fit it; otherwise the base type is
guessed from the options. The badges are click-through and go away on the
hotkey, Esc, or after a minute.

**Ctrl+Q screen check.** Press **Ctrl+Q** (or F7) on either screen:

- **Well of Souls reveal:** tier badges beside the three options, as above.
- **A reward list such as the Runes of Aldur page:** each row ("2x Exalted
  Orb", "Verisium Pile"...) gets its value beside it from the Currency
  Exchange prices (poe.ninja), in your `pricing.exchangeCurrency`. Stacks show
  the total and the price of one, and the most valuable row is outlined in
  gold. A pile ("Verisium Pile") shows the price of one, since the list
  doesn't say how many are in it. Rows with no price show "?".
- **The Runeshape Combinations list:** gem rows ("Skill Level 20: Conductive
  Runes", "Skill: Repulsion", "Support: Concussive Runes") aren't on the
  Currency Exchange, so each is priced with a trade search: that gem, at the
  row's level (any level when it gives none), not corrupted, instant buyout.
  The tag shows the middle of the 3 cheapest asks and how many are listed.
  Currency rows show at once and gem prices fill in top to bottom, a few
  seconds apart, because the trade site's search limit is shared with your
  price checks; a gem is searched once per half hour. If the limit is too
  full, the rows left say "Trade site busy".

The whole screen is read first to look for a reward list; if there isn't
one, the middle of the screen is read again for reveal options. When neither
is found, a short message says so.

Only the list itself is priced: the rows that line up on one edge and follow
each other down the screen. The same item name somewhere else (a tooltip,
chat, a label on the ground) is left out, and so is text inside the app's own
windows over the game, such as the price overlay. The tags line up in one
column at the list's edge. Each check leaves `screen-check-last.jpg` (the
screenshot) and `screen-check-last.json` (what was read, which rows were kept
or left out and why, where the tags went) in the settings folder, replaced by
the next check. They stay on your PC; if tags land in the wrong place, these
two files show why.

Mod data comes from [Path of Building's PoE2 fork](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2)
(MIT; item data (c) Grinding Gear Games) and is bundled as
`src/core/mods/mod-data.json`. After a game patch, run `npm run mod-data` to
rebuild it. The bone rules (Gnawed up to item level 64, Ancient mod level 40+)
are community-tested numbers from Early Access and may change in 1.0.

> If `npm install` warns that install scripts were skipped, your npm is
> blocking them by default. `package.json` already allows the ones this
> project needs (`allowScripts`); if Electron still fails to start, run
> `npm rebuild electron uiohook-napi`.

### Build an installer

```powershell
npm run dist:win
```

Makes `release\PoE2-Price-Checker-Setup-<version>.exe`, an installer to give
to other players. It installs for one user or everyone, adds Start menu and
desktop shortcuts, and registers an uninstaller.

**Spoken item names (voice pack).** The build packs every `.mp3`/`.wav` clip
in `Documents\My Games\Path of Exile 2` (or in the folder named by
`POE2PC_VOICE_DIR`) into the installer. A setup page, *Spoken item names*,
offers them as an option (off until ticked). It copies only the clips a
player doesn't have yet into their own Path of Exile 2 folder, where the loot
filter designer finds them, and the uninstaller asks before taking those
back. Silent installs: `/S /voicepack`; silent uninstalls keep the clips
unless given `/removevoicepack`. The code is in `build/installer.nsh` and
`scripts/voice-pack.mjs`; `npm run voice-pack` alone refreshes the clip list.

The installer isn't code-signed, so Windows SmartScreen warns the first time
it runs (**More info** > **Run anyway**). `npm run dist:portable` makes a
single portable exe instead, without the voice pack or auto-updates.

### Publish a release (auto-update)

```powershell
npm run release              # 0.1.0 -> 0.1.1
npm run release -- minor     # 0.1.0 -> 0.2.0
npm run release -- --current # publish package.json's version as it is
```

`scripts/release.mjs` needs a clean `main` branch. It bumps the version
(commit and tag `vX.Y.Z`), pushes them, then runs `npm run dist:win` with
`--publish always`, which uploads the installer, its `.blockmap` and
`latest.yml` to a GitHub release in the repo named in `package.json`
`build.publish`. Installed copies read `latest.yml` there
(`src/main/updater.ts`, electron-updater), so they pick the release up within
a few hours, downloading only the changed blocks. The token comes from the
GitHub CLI for the repo owner's account (`gh auth token --user <owner>`), or
from `GH_TOKEN` if set. Dev copies (`npm start`) never update themselves.
Releases leave out the clips in your game folder (the installer's **Spoken item
names** page) unless you add `--with-clips`.

## Settings

**Overlay appearance.** Tray menu > **Overlay appearance...** opens a window
with a preview where you pick how every overlay looks (price check, mod
tiers, screen check tags, campaign guide): a colour theme (Game tooltip,
Obsidian, Midnight, Ember, Verdant, Amethyst or High contrast), the item
text font (game-style small capitals, a book serif or a clean sans), text
size (80% to 140%), panel opacity and the price check's size. Changes show
on the open overlays at once and are saved.

Everything else is in `config.json` in `%APPDATA%\poe2-price-checker\`:
tray menu > **Advanced settings** > **Edit settings file** opens it; save it,
then choose **Reload settings file**.

**Signing in (optional).** Right-click the tray icon and choose **Sign in to pathofexile.com...**. GGG's own login page opens in an app window; sign in there as you would in a browser. The window closes by itself once you're in, and trade searches then go through that logged-in session, which can ease logged-out rate limits. The app never sees your password and doesn't store a token in config.json; the session lives in the app's own browser storage. Choose the same menu item again to sign out. `trade.poesessid` still works if you prefer to paste a cookie, but you don't need both.

| Key | Default | What it does |
| --- | --- | --- |
| `league` | `""` | League id, e.g. `"Standard"`. Empty picks the current softcore trade league. |
| `hotkeys.priceCheck` | `CommandOrControl+E` | Any [Electron accelerator](https://www.electronjs.org/docs/latest/api/accelerator). |
| `hotkeys.closeOverlay` | `Escape` | Only grabbed while the overlay is open. |
| `hotkeys.filterDesigner` | `CommandOrControl+F` | Opens the loot filter designer (press again to minimise it). Empty string turns it off. Plain Ctrl+F is only taken while the game or the app is in front, so Find still works in other apps, and the app's sales and money guides windows keep it for their own search box. A saved `CommandOrControl+Shift+F` (the old default) is read as Ctrl+F. |
| `trade.poesessid` | `""` | Optional `POESESSID` cookie from pathofexile.com, if searches need you logged in. Keep it private. |
| `trade.contact` | `""` | Email or URL appended to the User-Agent, as GGG asks of third-party tools. |
| `trade.listingStatus` | `securable` | Which listings to search: `securable` (instant buyout), `available` (instant buyout, or in person with the seller online), `online` (in person, seller online) or `any`. A saved `online` (the old default) is read as `securable`. |
| `pricing.statMinPercent` | `95` | Filter minimums start at this % of your item's values (5% under), so slightly weaker listings count. A saved `90` (the old default) is read as `95`. |
| `pricing.exactMins` | `false` | Minimums are your item's exact values instead. Set by the overlay's **Quick Price** (exact) / **Broad** (5% under) choice, and remembered. |
| `pricing.listingCount` | `10` | Listings to fetch (max 20). |
| `pricing.preferPseudo` | `true` | Search on pseudo totals (total life, total elemental resistance, total attributes...) and switch off the mod lines they cover. |
| `pricing.autoSelectMods` | `true` | Start only the valuable mod filters on. Each slot's chase stats start on at any tier: life and resistances on armour and jewellery, plus movement speed on boots, spirit on body armours and amulets, skill levels on amulets, gloves, foci and quivers, attack speed on gloves, block on shields. Other price-setting stats (weapon damage, crit, cast speed, attributes...) need a high tier for the item's base. Low rolls, filler (light radius, stun threshold, accuracy, mana...) and implicits start off. Each mod shows its tier as a badge; hover it for why. `false` = every mod line starts on. |
| `pricing.allowMissingFilters` | `1` | With 4+ stat filters on, how many a listing may miss. Only used with `autoSelectMods` off; the mods it picks must all match. Adjust per search with **Match _n_ of _m_** in the overlay. `0` = all must match. |
| `pricing.exchangeCurrency` | `exalted` | Currency that bulk items are priced in. |
| `overlay.position` | `inventory` | `inventory` docks the overlay to the left of the in-game inventory at full height; `cursor` floats it beside the mouse. |
| `overlay.width` / `height` | `500` / `760` | Size before scaling (height only used in `cursor` mode). The Min and Max column beside a trade search's tooltip is added to this width. |
| `overlay.scale` | `1` | Zoom for the whole overlay. Settings still on the old default, `0.85`, move to `1` (Dec 15 2026); pick another value, such as `0.9`, to keep it smaller. |
| `overlay.inventoryWidthRatio` | `0.6163` | Inventory panel width ÷ screen height. Nudge it if the overlay overlaps the panel or leaves a gap. |
| `appearance.theme` | `tooltip` | Colour theme for every overlay: `tooltip`, `obsidian`, `midnight`, `ember`, `verdant`, `amethyst` or `contrast`. Set it in **Overlay appearance...**. |
| `appearance.font` | `game` | Item text font: `game` (Fontin SmallCaps if installed, else Marcellus SC), `classic` (Constantia) or `clean` (Segoe UI). |
| `appearance.textScale` | `1` | Text size for every overlay, `0.8` to `1.4`. The price check keeps its width (use `overlay.scale` to zoom all of it). |
| `appearance.opacity` | `0.97` | How solid the overlay panels are, `0.6` to `1`. Screen check tags stay solid. |
| `hotkeys.guideToggle` | `CommandOrControl+Shift+G` | Shows or hides the campaign guide. |
| `hotkeys.guideNext` / `guidePrev` | `CommandOrControl+Shift+Right` / `Left` | Steps the guide by hand. |
| `hotkeys.tierCheck` | `F6` | Mod tier checker (copies with Ctrl+Alt+C). Avoid letter keys: the game reads them as movement or skills even with Ctrl/Alt held. Empty string turns it off. |
| `hotkeys.revealCheck` | `F7` | Tier badges on the Well of Souls reveal screen (screen OCR). Empty string turns it off. |
| `hotkeys.screenCheck` | `CommandOrControl+Q` | Screen check: reveal tiers or reward list prices, whichever is on screen. |
| `hotkeys.moneyGuides` | `CommandOrControl+O` | Opens the money making guides (press again to minimise). While a price check is on screen, Ctrl+O still opens its trade search. Empty string turns it off. |
| `hotkeys.currencyExchange` | `F9` | Opens the currency exchange lookup (press again to minimise). Empty string turns it off. |
| `hotkeys.dashboard` | `F10` | Opens the dashboard (press again to minimise). Clicking the tray icon opens it too. Empty string turns the key off. |
| `guide.showOnStart` | `true` | Remembers whether the guide was open last time. |
| `guide.clientLog` | `""` | Full path to `Client.txt`. Empty looks in the usual install folders. |
| `guide.x` / `y` | `-1` / `-1` | Guide position; `-1` is just left of the minimap. Set by moving it. |
| `guide.width` | `340` | Guide width in pixels; the height fits the content. |
| `guide.opacity` | `0.95` | 0.3 to 1. |

## How it works

```
 hotkey ──► capture ──► parse ──► price ──► overlay
 (Ctrl+E)   (Ctrl+C)    (text →   (trade    (renderer,
                         item)     API)      edits → re-run)
```

1. **Hotkey** (`src/main/hotkeys.ts`) registers a global shortcut.
2. **Capture** (`src/main/item-capture.ts`) sends Ctrl+C to the game with
   `uiohook-napi`, waits for item text on the clipboard, and restores what was
   there before.
3. **Parse** (`src/core/item/parser.ts`) turns the text into a `ParsedItem`:
   rarity, base type, item level, mods with their source (implicit, rune...).
   Both normal (Ctrl+C) and advanced (Ctrl+Alt+C) text are understood.
4. **Price** (`src/core/pricing/`) picks the first `PriceProvider` that can
   handle the item:
   - `ExchangeProvider`: stackables (currency, runes, omens...) via the bulk
     exchange, priced per item.
   - `SearchProvider`: everything else via a normal trade search. Mods are
     mapped to trade stat ids using the site's own stat list. Pseudo totals
     (`src/core/pricing/pseudo.ts`) are added first and preferred, so a
     search for "82 life, 67% elemental res" also finds items that roll those
     totals from different mods. `src/core/pricing/mod-value.ts` decides
     which filters start on: each mod's tier comes from the bundled mod table
     (the tier checker's data) and is scored against the best tier that base
     can roll, so filler and low rolls don't narrow the search. Uniques
     (`src/core/pricing/unique-rolls.ts`) start the mods that roll on (each
     shows how far up its range it rolled, e.g. **74%**), plus the defence a
     rolled mod raises; fixed lines and drawbacks start off. The roll ranges
     come from the advanced copy (Ctrl+Alt+C). The price check only sends it
     when the game's **Pin popups** key isn't Alt (read from
     `poe2_production_Config.ini`, `src/core/game-keys.ts`), because its Alt
     would leave the item's tooltip pinned. With the plain copy, every
     numbered mod on a unique starts on. **Weigh stats**
     (`src/core/pricing/stat-weights.ts`) runs one search for any copy and
     one per weighed line (`weighableLines`: DPS and defence totals, key
     pseudo totals on rares, then mod lines), through the same provider and
     rate limiter.
     `src/core/pricing/any-element.ts` adds one pseudo the trade site lacks:
     "Adds # to # damage to Attacks" in any element at the item's tier, sent
     as a `count` group over the physical, fire, cold and lightning stats,
     each with the bottom of that tier as its minimum. In **Match _n_ of _m_**
     it counts as its own Min; below "all", every filter goes into one count
     group, so each damage roll a listing has counts once.
   Each provider builds an editable **draft** query, runs it, and returns a
   `PriceResult`.
5. **Overlay** (`src/main/overlay-window.ts` + `src/renderer/`) shows the
   result beside the cursor without stealing focus. Edited drafts are sent
   back and re-run by the same provider.

### Rate limits

All trade requests go through `RateLimiter` (`src/core/trade/rate-limiter.ts`).
It reads the `X-Rate-Limit-*` headers on every response, tracks hits per
server policy, keeps one hit of headroom, waits when a window is full, and
backs off for the full penalty or `Retry-After` on a 429. Requests of the same
kind run one at a time.

## Project layout

```
src/
  core/            Pure TypeScript, no Electron. Unit tested.
    config.ts        Settings shape, defaults, merging
    item/            Item text parser and types
    trade/           Trade API client, rate limiter, stat/base lookups
    pricing/         Providers, query builder, summaries, PriceChecker
    guide/           Campaign route data, Client.txt line parser, step engine
    session/         Dashboard session stats from Client.txt, experience table
    mods/            Mod table (generated), tier matching, abyss + reveal matching
    farming/         Money making guides, their trade queries and item pricing
    filter/          Loot filter parsing, editing, tiers, strictness, styles, voices
    sales/           My sales: listing scans, the change log, valuations
  main/            Electron main process: wiring, hotkeys, capture, tray, every window
  preload/         One safe bridge per window (window.overlay, window.filterDesigner...)
  renderer/        One folder per window: HTML, plain TypeScript and CSS
  shared/          IPC channel names and payload types, one file per window
test/              Vitest tests and fixtures (item text, filters, trade responses)
e2e/               Playwright tests of the built app, with a mock trade server
scripts/           Build, dev launcher, game data generators, installer and release
```

[`AGENTS.md`](AGENTS.md) has the full map: where each feature lives and how
to add a setting, hotkey, filter or window.

`src/core` never imports Electron, so you can reuse it in a CLI, a web app,
or tests.

## Extending it

- **New price source** (poe.ninja, a local cache...): implement
  `PriceProvider` in `src/core/pricing/` and add it to the list in
  `PriceChecker`'s constructor. Order decides priority.
- **New filter** (sockets, armour, DPS...): add a field to `SearchDraft.misc`,
  fill it in `SearchProvider.createDraft`, map it in `buildSearchQuery`, and
  add a row in `renderFilters` (`src/renderer/overlay.ts`).
- **New hotkey action** (e.g. open the wiki): register it in
  `applyConfig` in `src/main/index.ts` with `hotkeys.set(...)`.
- **Item details**: add the line to `parseItem` and a test with a fixture in
  `test/fixtures/items/`. To capture real text, hover an item, press Ctrl+C
  in game, and paste it into a new `.txt` fixture.

## Development

```powershell
npm test           # unit tests (parser, rate limiter, stat matching, queries)
npm run test:e2e   # Playwright: launches the real Electron app, see below
npm run typecheck  # tsc --noEmit
npm run build      # bundle to dist/ with esbuild
```

### End-to-end tests (Playwright)

`e2e/` uses Playwright's Electron support to start the real app, trigger a
price check with fixture item text, and assert on the overlay. The trade API
is replaced by a local mock server (`e2e/mock-trade-server.ts`), so the tests
run offline and never spend your real rate limit. Each run saves screenshots
of the overlay to `e2e/screenshots/`, and failures keep a trace you can open
with `npx playwright show-trace <path>`.

The app only enables its test hooks when `POE2PC_E2E=1` is set, which the
Playwright tests do for you. To cover a new item type, add a fixture to
`test/fixtures/items/`, a route to the mock server if it needs one, and a
test in `e2e/overlay.spec.ts`.

## Known limits (v0.1)

- The trade API endpoints and filter names are those the trade2 site uses
  today. If a search returns an "unknown filter" error after a game patch,
  `src/core/pricing/query-builder.ts` is the one place to adjust.
- A "reduced" mod (e.g. reduced mana cost) is searched as negative
  "increased", so its filter shows a negative **max**.
- The trade site lists one wording of each stat and the game writes the one
  that fits the number, so "Bow Attacks fire an additional Arrow" is searched
  as "# additional Arrows" at 1, "Loads 2 additional bolts" as "an additional
  bolt" at 2, and a line with its chance left out ("Intimidate enemies in your
  Presence on kill") as that chance at 100%.
- The hotkey works in every app while the tool runs. Change it in settings if
  it clashes.
- Only English game text is supported.

This is an independent fan project and is not affiliated with or endorsed by
Grinding Gear Games.
