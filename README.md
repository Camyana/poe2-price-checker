# PoE2 Buddy

*Called PoE2 Price Checker up to v0.1.18. An installed copy keeps its settings
and updates itself to the new name.*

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

Download `PoE2-Buddy-Setup-<version>.exe` from the
[latest release](https://github.com/Camyana/poe2-price-checker/releases/latest)
and run it. The installer isn't code-signed, so Windows SmartScreen warns the
first time (**More info** > **Run anyway**).

**Updates install themselves.** The app checks for a new release shortly
after it starts and every few hours, downloads it in the background, and
installs it the next time you quit. When one is ready, a notification says
so: click it (or **Restart to update** in the tray menu) to update straight
away. The main window also shows a banner along its bottom while an update
downloads, and once it's ready, with **Restart and update** (**Later** hides
it until the next update). The tray menu's **Check for updates** checks on
demand.

## Run it from source

```powershell
git clone https://github.com/Camyana/poe2-price-checker.git
cd poe2-price-checker
npm install
npm start
```

A tray icon appears (click it for the dashboard). Hover an item in game and press **Ctrl+E**. (Settings saved
before 2026-12-15 keep their own key, Ctrl+D then: change it on the
dashboard's **Keybinds** page.) In game, Ctrl+E is also the second skill bar's E slot by default, so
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
- **Item Rarity** is a filter too: on, only items of your item's rarity are
  searched; off, any rarity but unique. It starts on for normal and magic
  items, so a plain base is compared with plain bases rather than cheap
  magic or rare copies of it, and off for rares. A unique's rarity line is
  just text: it is searched by its name.
- **Base Type** (normal, magic and rare gear): on, only your item's base is
  searched; switch it off and it reads "Any Body Armour" (or Any Ring, Any
  Bow...) and searches every base of that kind, by the trade site's item
  category, with the rest of your filters. The same stats can sell for very
  different prices on different bases (2026-12-20: a rare Wyrmscale Coat's
  look-alikes asked 2-4 div, Slipstrike Vests with the same evasion and
  resistances 1-2 div), so try it both ways. It starts on. Uniques have no
  such line: their name pins them (`src/core/pricing/base-type.ts`).
- The tooltip uses the game's own font, Fontin SmallCaps, if you give the app
  a copy: download it from [exljbris](https://www.exljbris.com/fontin.html)
  (free for personal use), put `Fontin-SmallCaps.ttf` in
  `%APPDATA%\poe2-price-checker\fonts` and restart the app. Otherwise it uses
  the bundled Marcellus SC (SIL Open Font License,
  `src/renderer/fonts/OFL.txt`). Don't install Fontin SmallCaps in Windows:
  the game then uses that copy in place of its own, and its "ffi" is blank, so
  Suffix reads "Su x" in game. If you did, uninstall it in Windows Settings >
  Personalisation > Fonts and restart the game.
- Lines without a number (Prospero's Coin suffixes like "Strikes deal Splash
  Damage", unique effects) are filters too, and one that differs between
  copies of a unique (a Controlled Metamorphosis's ring size) starts on. A
  line the trade site has no filter for is shown greyed out. Relic lines are
  searched as the site's Sanctum stats. A corrupted item is compared with other corrupted ones
  (twice corrupted with twice corrupted), a mirrored or sanctified one with
  its own kind, and gear that can still be crafted on leaves all of those
  out (**Not corrupted, mirrored or sanctified**).
- When nothing listed matches (or only your own listing does), the check
  shows the closest copies instead, and says how it found them: first with
  **Broad** mins if you were on **Quick Price**, then with one filter fewer
  (**Match 3 of 4**). The radio and the Match box show what was searched, so
  **Search** again keeps it. A Vigilant View with four high rolls found
  nothing on 2026-12-19 because no copy beat it in all four; within 5% of
  each roll, 11 were listed. Switching a stat on or off puts Match back to
  all of them, so adding a stat never widens the search. Only the check
  itself looks for the closest copies: a search you edit, or
  **Weigh stats**, shows "No listings matched" as before.
- Mins keep whole numbers whole: 5% under +3 skill levels still asks for +3,
  not +2. The same stat on two affixes (a hybrid and a pure "increased
  Physical Damage") is searched as their sum, as the trade site keeps one
  number for it.
- Fractured and desecrated mods are searched and shown like any other: a mod
  finds every copy that has it, whichever way it got there. An amulet with
  one of each found nothing on 2026-12-24 while it asked for the same two
  mods fractured and desecrated on the listing too.
- Mods that catalyst quality raises are searched at what the item gives, as
  the trade site lists them: a +3 Melee Skills roll with 34% attack quality
  shows as **+4**, tagged **34% increased** (hover the tag for the roll).
- Item level is searched up to the best mod level of the base (82, 81 for
  wands and staves): an item level 86 base is compared with 82 and up.
  **Unidentified (Tier 4)** items are compared with that tier and up, and
  unidentified rares and uniques with quality are found by their plain base.
  Items with unrevealed desecrated mods offer **Unrevealed Modifiers** (off)
  and turn item level on. Rares and magic items offer **Open Prefixes** and
  **Open Suffixes** (off) for crafting bases.
- Gear with rune sockets offers **Sockets** (that many and up). It starts
  off, as an Artificer's Orb adds sockets, and on when the item is corrupted,
  mirrored or sanctified, or has more than its kind takes (two for body
  armours and two-handed weapons, one for other gear).
- Skill gems search their **Gem Sockets** from 3 up, tablets their **Uses
  Remaining**, flasks and charms their quality past 20%, and Djinn Barya and
  Inscribed Ultimatums their **Area Level**: the levels that award as many
  ascendancy points, up to yours (not their item level).
- **Heart of the Well** (the unique Diamond) knows all 73 mods it can roll
  and searches them as the trade site's desecrated stats. Only the lines
  that set its price start on: Gain % of Damage as Extra Fire, Cold,
  Lightning or Chaos Damage, or, on a copy without one, +1% to Maximum
  Resistance. The rest start off, because copies with only those lines ask
  the same 5 to 15 chaos whatever they roll. Each line shows how far up its
  range it rolled. A copy with mods still unrevealed is compared with copies
  with as many unrevealed (**Unrevealed Modifiers**), since buyers pay for
  the gamble.
- **Timeless jewels** (Heroic Tragedy, Undying Hate) are searched by their
  exact number, because the number decides which notables the passives around
  the jewel become: 4322 is a different jewel, not a better 4321. Every name
  is searched (Vorana, Medved, Olroth), as the name only matters for a
  Keystone in the radius; switch on **Only Vorana** (the line under the
  number) to keep to yours. When nobody else has your number listed, you get
  the cheapest copies with any number instead, headed **Floor Price** so it
  isn't mistaken for the price of yours.
- **Waystones** are priced by what running them gives, not by their mods.
  The search takes the waystone's **Item Rarity**, **Pack Size**, **Monster
  Rarity**, **Monster Effectiveness** and **Waystone Drop Chance**, each
  with its own min and max (all on, mins 5% under yours), plus **Revives
  Available** (off). **Waystone Tier** searches your tier only; clear its
  Max to take in higher tiers too. **Modifiers** is how many mods it has (a
  mod with two lines counts once), off until you switch it on. Its mod lines
  are shown and can be switched on, but start off: they're the dangers that
  pay for the totals. A corrupted waystone is compared with corrupted ones,
  a clean one with clean ones. **Weigh stats** weighs the five totals.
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
  worth more than any one of them. A Timeless jewel's number isn't weighed.
- **Estimated Value** is read off the listings found: the cheapest, the
  expected sale price (the middle of the 3 cheapest, each seller counted
  once at their cheapest), a range, and a
  reliability score out of 100, from Very Low to Very High, which rises with
  how many match and how closely the cheapest agree (hover it for why). It is
  not a sales model, so it has no per-mod multipliers.
- Checking a unique you've checked before shows that last check, greyed
  out, under the spinner until the trade site answers ("Last check · 2h
  ago"), so a slow trade site still gives you an idea of the price. If the
  check fails, it stays under the error card. "Another copy" means the last
  check was of a different copy, whose lines show that copy's rolls. The
  last check of each unique (up to 200, for two weeks, per league) is kept
  in `last-prices.json` in the settings folder.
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
- **Listings**, at the top left, opens the market listings beside the
  overlay: every item the search found as a full tooltip, with its art, mod
  tiers, price, gold fee and seller, and the same highlights and arrows.
  Scrolling down fetches more, ten at a time, up to the first 100 the trade
  site gives. On each item, the left button copies it (for Path of Building)
  and the right one opens that seller's listing on the trade site. The panel
  follows your searches and closes with the overlay.
- **Esc** or the × button closes it.
- Right-click the tray icon for the app's windows, a list of its hotkeys,
  **Overlay appearance...** (theme, font, text size, opacity), sign-in and
  quit.

`npm run dev` does the same but opens the overlay's dev tools, and adds a
**Developer tools** submenu to the tray menu for every window.

Task Manager lists it as **PoE2 Buddy**, not Electron: the first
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

Adds **PoE2 Buddy** to the Start menu (for your user only). It starts
the app without a console window and, like `npm start`, rebuilds first if the
source changed since the last build. If the build fails you get an error box.
If the app is already running, launching it again opens the dashboard. Run
the command again after moving the folder, and `npm run uninstall-shortcut`
removes it.

### Simple and Advanced

The price check, currency exchange, valuable bases, My sales, money making
guides and loot filter designer open in **Simple**: pictures first, few words,
and only what a new player needs. **Simple** and **Advanced** sit side by side
at the top right: Advanced brings every filter, table and tool. Each page
remembers what you picked last. In Simple:

- **Price check**: the price in large numbers and how sure it is, the stats it
  was matched on, and the cheapest few on sale. Click a stat to leave it out
  and press **Check again**.
- **Currency exchange**: picture tiles, the most traded first.
- **Valuable bases**: a card per base with its picture and price.
- **My sales**: a card per item: what you ask, what others ask, and **Too
  high**, **Good price** or **Could ask more**.
- **Money making guides**: a card per farm; pick what fits you, then follow the
  numbered steps. What to take on the Atlas is folded at the end.

The sections below describe the Advanced views.

### Dashboard

The dashboard opens every time the app starts, and comes back up if you start
the app again while it runs. After closing it, click the tray icon, press
**F10** or pick **Dashboard** from the tray menu. On the left are the
**Apps**, which open inside the same window so there is only ever one window
up (currency exchange, loot filter designer, money making guides, My
sales and Map history), and **Settings**: **Keybinds**, **Overlay appearance** and
**General** (see [Settings](#settings)). The price check, screen check, mod
tiers, crafting and campaign guide work over the game: **In game** on the
dashboard shows each as a picture with its key, and clicking one explains it.
The same pictures welcome you the first time (Dashboard > **General** >
**Welcome tour** shows them again). Hover a tile for what it does. **Collapse** at the foot of
the list shrinks it to each tile's icon and **Expand** brings the names
back; it stays the way you leave it, also after a restart, and opening a
page never changes it. **Dashboard** at the
top goes back to your session. The apps' hotkeys and tray items open them
there too, and each keeps its place when you switch between them. Maps show
their waystone, and the character card shows your class or ascendancy's
painting from the passive tree. The menu's icons are the app's own, painted
with ChatGPT; it ships none of the game's art: waystone
pictures come from the trade site's item list and class paintings from Path
of Building's tree data on GitHub.

On the right is your play session, read from the game's `Client.txt` (the
same log the campaign guide follows):

- **This session**: time since you launched the game, the zone you are in,
  active play (time in zones, AFK left out), AFK time, maps run, average map
  time, deaths, and how the time split between maps, hideout, towns and the
  campaign, plus today's totals. **New session** restarts the counters without
  restarting the game; press it again to count from the launch. With the game
  closed it shows your last session.
- **Character**: your level, levels gained this session and how long the
  last level took (hover it for the ones before). The game writes no experience numbers to its log and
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
that a rail on the left has ten pages (**Chase**, **Gamble**, **Prices** and
**Voice** sit behind **More**, and on Home): **Home**, **Loot** (seven bars with
the part of the game each suits; hover one to see which tiers S to E it
starts hiding and a pile of typical campaign or map drops run through the
filter at that level, `src/core/filter/loot-preview.ts`), **Class** (class
tiles with the game's class portraits, loaded from the PoE2 wiki; gear under
"My gear"), **Chase** (chase bases, below), **Gamble** (bases worth
an Orb of Chance, below), **Items** (search an item or a
unique, then click the look you want: S to E or Hide; uniques below),
**Prices** (one button re-tiers currency by poe.ninja prices, and under
**Choose what counts as valuable** the price each tier S to D needs, in ex,
chaos or div; E takes what is cheaper than D,
and a Hide tier hides what is cheaper than its price; shared with the
Currency tab, where Hide's price is E's minimum. Each tier shows how its
currency drops: the label, beam, map icon and sound, named after the most
traded currency at that price, "as B" when the filter has that tier
switched off, and struck out when the strictness hides it) and **Sounds**
(a sound per tier, a sound for a single item, spoken names on or off; "Your own
sounds" below). **Advanced** at the top
right opens the full editor below on the same filter, and **Simple** goes
back; the app remembers which you used last. The pencil by the filter's name
(Home, and the wizard's last step) renames the file, which is the name the
game lists under Item Filter; its `.bak` and spoken-name settings go along,
and a name another filter has (in any case) or Windows can't use is refused
(`src/core/filter/file-names.ts`). Code:
`src/renderer/filter-designer/simple-view.ts`, `simple.css`, `icons.ts`.

**Share codes** send a filter to a friend as text. **Share** (Home, or
Advanced's filter menu) makes a code of the open filter, unsaved edits
included; the friend picks **Change**, then **Paste code** (or drops the text
file Discord makes of a long paste), sees what is in it, and gets it as a new
filter next to their own. The whole filter is in the code, so nothing is
uploaded and a code never expires. It is squeezed against NeverSink's filters:
one with only another class, style or strictness is a few hundred to 2,000
characters, a heavily edited one up to about 10,000. How the filter speaks
(voice, volume, tiers without names) goes along; sound files don't, so a rule
that plays one falls back to a game sound on the friend's PC. A code from
someone else can't point outside the filter folder or load other filter files.
Code: `src/core/filter/share-code.ts`, `src/main/filter-share.ts`,
`share-view.ts`.

**Styles** recolour every label in the filter at once (Simple mode's **Style**
page, and a step of the setup wizard): NeverSink's own look, Blossom, Verdant,
Frost and Obsidian. They work on NeverSink and FilterBlade filters, change
colours only, and switching back gives the first colours again.

**Your styles**, on the same page, are ones you make:

- **New style** shows every kind of drop in the colours you have now. Click one,
  pick its text, border and background, name the style and save it.
- **Make with AI** copies instructions for Claude, ChatGPT or any other AI: say
  what you want, paste them there, and paste its answer back. An AI that can
  work with files on your PC saves the style itself.
- Each style is a JSON file in `%APPDATA%\poe2-price-checker\styles\loot-filter`
  (**Open folder**). A new or changed file shows up at once, with anything wrong
  in it named on the page and in `_check.json` there; `AGENTS.md` in the folder is
  the guide to the format, for people and AIs. Copy a file to share a style.

After a change to a style your filter is in, click its card to bring the filter
along. A filter carries its style in `# @look` lines at the top, so it can still
be switched back when the file is gone, and a friend who gets the filter (as a
file or a share code) can **Keep** the style. Such a share code is a few
thousand characters longer. Code: `src/core/filter/themes.ts`,
`custom-styles.ts`, `style-view.ts`, `style-editor.ts`, `style-ai.ts`.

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
Logbooks are on the Currency Exchange, so **Prices** and the Currency tab tier
them by price with the currency: moving one into a currency tier also adds
`"Expedition Logbook"` to that tier's `Class == "Stackable Currency"` line
(which alone would never catch it), and takes it out again when it leaves.

**Uniques in search.** Every unique the trade site lists can be searched by
name, base or both ("Headhunter", "heavy belt", "Headhunter Heavy Belt"), on
the **Items** page and in Advanced's search. A loot filter can't see a
unique's name, only that it is a unique and its base, so every unique on one
base drops with the same look: Headhunter, Waistgate and Zerphi's Genesis are
all a unique Heavy Belt. A unique shows how a unique of its base drops (in a
map, the filter run top to bottom at the loot level it is at), the same tiers
to pick from as any item (see "Your overrides"), and the other uniques on that
base with their poe.ninja prices, which a pick changes with it. It says so
when NeverSink's unknown-item warning catches the base. In Advanced a unique opens its base's
item view set to Unique, with the tier picker in the side panel. Code:
`src/core/filter/unique-search.ts`.

**Unique tiers.** Before anything is picked, the **Items** page lists every
unique under the rule it drops by, in filter order: Tier 1, Tier 2, the mixed
tiers and so on, with any rule above the tiers that catches a base first.
Each tier says how many uniques and bases it holds and its priciest unique;
open one to see its uniques, priciest first, and pick one to change its tier.
A unique's page links to the rest of its default tier ("See all 35 uniques in
its default tier").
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

**Update every x hours** (the **Prices** page, and Advanced's Currency tab)
does it for you: while the app runs, the open filter's currency and uniques
are re-tiered by price, its gamble bases follow their price limit, and the file is saved, at once when you switch it on
and then every 1 to 168 hours (6 by default), with the designer open or
closed. Each filter has its own switch; the hours count for all of them. It
goes by your tier prices, and leaves locked items and your overrides alone. A
tier you pick by hand while it is on is locked, so the next update keeps it
(uniques have **Keep this tier when prices update** on their page). A filter
open in the designer follows along as one undo step, and edits you haven't
saved stay. The game reads a filter only when it starts or is told to, so
while it runs a quiet notification offers to reload it with a click; the app
never types into the game by itself. When prices don't load, the filter is
left as it is and it tries again 15 minutes later. Settings:
`filter-designer/price-updates.json` in the settings folder. Code:
`src/core/filter/price-updates.ts`, `src/main/price-updates.ts`.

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

**Your own sounds.** Any drop can play a sound file instead of one of the
game's 16 alerts. **Own sound** on a tier's row on the Sounds page sets it for
the whole tier; **Item sounds** below the tiers takes one item or unique, and
so does the Sound line on the Items page. Advanced has the same in the Whole
tier panel, on a rule ("Your own sound") and on an item. The picker lists every
`.mp3` and `.wav` already in the filter folder and up to four folders down
(loose files, other folders, clips named after items, voices), plays one when
it is clicked, and has a search, the game's alerts, Silent and the volume in
game. **Add sound files…**, or dropping files on it, copies them into `sounds\`
in the filter folder and never replaces one that is there.

- A tier's file is a `CustomAlertSoundOptional` line over each rule's own alert,
  which the game plays if the file goes missing. Rules the loot level hides or
  switches off get the sound too, for when they show.
- **Default** comes first in a tier's sound menu, and says what the filter plays
  there by itself ("Default (Sound 6)"). It takes back any change to the tier's
  sounds: a file, one of the game's alerts, Silent or a volume. It is in the
  picker and in Advanced too, and **All default** on the Sounds page does every
  tier. The first change to a rule's sound writes the rule's own sound lines down
  as `# @sound was` comments, so they come back byte for byte, after a save too.
  Sounds changed by versions before this one count as the default.
- A spoken name plays over its tier's sound, so when items in the tier say their
  name the picker asks: play the sound instead (picked at first; it switches
  **TTS** off for the tier until the tier is back on Default) or keep the names.
  If names are kept, the tier's row says who still speaks. The picker also has a
  button for the one item the row is styled after (**Only Divine Orb…**).
- An item's sound is a `# @sound` comment above the first rule. Each save writes
  a `[SOUND]` rule above every rule that shows the item: that rule, narrowed to
  the item, with its sound. So the item keeps its tier's look, the sound follows
  it to another tier, and a hidden item stays hidden and silent. It plays
  instead of the spoken name.
- A unique's sound is its base's: a filter can't tell uniques on one base apart.

Code: `rule-sounds.ts`, `item-sounds.ts` and `sound-files.ts` in
`src/core/filter/`, and `src/renderer/filter-designer/sound-view.ts`.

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

**Rarity borders** (the Chase page, in both modes): "Rarity border" under a
chase base's rarities gives its label a border in the colour of the item that
dropped: white for normal, blue for magic, yellow for rare. The "Tiered gear"
card below has the same box for each tier the game marks on unidentified gear
(Tier 5 the best), and so has a rule's own panel in Advanced. A filter can only
set a border's colour, not its width. A ticked rule carries a
`# @border rarity` comment; saving writes a `[BORDER]` copy of it above for
each rarity it lets through, and opening the filter takes those out again.
Code: `src/core/filter/rarity-borders.ts`.

**Tiered gear** (the Chase page, in both modes): a row for each tier the game
marks on unidentified gear, with a switch that hides that tier in maps and
**Magic** and **Rare** chips that hide just one of the two. The filter's own
rules ask for a tier "or better", so switching them off would only drop a
Tier 4 item into the Tier 3 rule; instead a tier that is off is a Hide rule
for exactly that tier (`$type->gear-tier-off`) above the first tiered gear
rule. It holds at every strictness, the other tiers and the campaign don't
change, and overrides, chase bases and exceptional bases still show. Code:
`src/core/filter/gear-tiers.ts`, `src/renderer/filter-designer/gear-tier-view.ts`.

**Gamble** (its own page in both modes): the plain bases worth an Orb of
Chance, most valuable first. Each row names the base and the priciest unique
the orb can make of it, what that sells for on poe.ninja, the chance per orb
and the odds from which it pays: the unique's price over the orb's, for a base
you picked up. Below it are the other uniques the orb can make instead, and
those it never makes because only one boss or mechanic drops them. GGG doesn't
publish the odds, so a chance is what players counted (Mageblood, Headhunter,
The Vertex and Cat O' Nine Tails so far, collected by timesaver.gg) and
"Unknown" for the rest; without a single hit it is the best the odds could
still be. **Show gamble bases in the filter** writes one rule
(`$type->chancing $tier->gamble`) with every base whose unique is worth at
least your price, in ex, chaos or div, above NeverSink's own chancing rules
and in their look; it shows at every strictness. A click on a row's **Shown**
or **Not shown** puts one base in or out whatever its price, and a price from
fewer than five sellers never counts. **Update** on the page, or **Update
every x hours**, brings the bases in line with today's prices. The price and
picks sit in the rule as `# @gamble` comments, so they travel with the filter.
Which unique comes from which base is in `src/core/filter/gamble-data.json`;
after a patch: `node scripts/build-gamble-data.mjs`. Code:
`src/core/filter/gambles.ts`, `src/renderer/filter-designer/gamble-view.ts`.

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
as they are. The lock keeps an item where it is. **Update every x hours** does
all this by itself (above).

**Your overrides.** Simple mode's Items page offers the same choice for every
item and unique: **S** to **E**, **Hide**, or **Default**, which is where the
filter itself has it ("B tier by default" under its name). Each letter shows
the look that tier has for that kind of item. A pick is kept as a rule of its
own at the very top of the filter, so no tier or strictness below can beat it;
the filter's own rules are left alone, so **Default** always takes the item
back. Uncut gems are listed there by level (Uncut Skill Gem, Level 18), so each
level can be shown, hidden or styled by itself. A unique is picked by its base
(a filter can't see its name), apart from the base's ordinary drops: hiding
Expedition Tablets leaves the unique one showing. Code:
`src/core/filter/item-tiers.ts`, `src/core/filter/overrides.ts`.

### Money making guides

Press **Ctrl+O**, pick **Money making guides** on the dashboard or from the
tray menu (`npm run guides` starts the app with it open). While a price check
is on screen, Ctrl+O opens that check's trade search as before; press it with
no check showing to get the guides.

It opens on a **farming tier list** for PoE2 1.0: the farms ranked S to C
(Grand Expedition, Abyss omens, boss rush, Ritual, Breach, Delirium, both
Trials, Atziri's Temple), each row with its four rating bars (profit,
investment, difficulty, management) and the priciest thing it drops at
today's price. **Best for you** chips (small budget, new to endgame, SSF,
juiced maps, party) light up the farms that suit you and open the right
version. Below: market tricks that aren't farms, and today's drop prices.

Each farm's page keeps the text short and puts the tools first:

- **Versions** as tabs (Abyss: maxroll's 200% Delirium cities, without
  Delirium, or budget Abyssal chests; Grand Expedition: chest runs, Fubgun's
  juiced chaining, or logbook farming), each with its own set-up and trees.
- **Set-up**: the waystone to roll, with stash search strings to copy
  (monster rarity 55%+), biomes; the tablets drawn like the items, must-have
  mods in green and nice-to-have in blue, each with **Find on trade** and a
  **Stash search** button that opens searches to copy (the tablet with every
  must-have, and with them plus any nice-to-have), pasted in the stash or map
  device search; what to
  bring; and the Atlas master's panel laid out as in game (four rows of
  three), the four passives to take lit, and how to meet the master. Hover a passive for its game text and why the farm takes it.
- **Atlas trees**: the real 1.0 trees as a levelling path. Step through the
  picks with the slider (or click one in the list) to see the tree and the
  points spent at that step; wheel to zoom, drag to pan, search a node by
  name or text, or show only the key picks. Hover a node for its text. A
  number on a node is the option to take there, numbered as the game numbers
  them (Balance of Power **3** is Ulaman). Hover a choice node to see its
  options with their text, numbered and laid out as in game, the one to take
  lit.
- **How to run it**, a few numbered steps, with buttons to the loot filter
  designer or a linked farm.
- **Loot**: the chase drop first, then what else sells, at today's Currency
  Exchange price with the 7-day change; click one for its offers, or the
  chart button for its history on the Currency exchange page. Trade searches
  for the farm's uniques and bases, and what to combine before selling.
- **Videos** from 1.0, opened on YouTube, and short **Tips** / **Watch out**.

**Searches open in** (top bar) picks where trade searches go: your browser,
or the app's own Trade market page. Searches post through the price checker's
trade client, so they share its rate limiter.

The guides live in `src/core/farming/guides.ts` (checked 22 Dec 2026, from
ConquestCapped's 1.0 tier list and farm guides and maxroll's 1.0 strategies,
each page citing its sources). `test/farming.test.ts` checks every item, base
type and stat id against saved trade data, and every Atlas pick against the
1.0 trees. The trees come from the game files via the RePoE export (`node
scripts/build-atlas-data.mjs` rebuilds `src/core/farming/atlas-tree.json`
after a patch); node, tablet and waystone art loads from poe2db's CDN, video
thumbnails from YouTube.

### Trade market (work in progress)

Pick **Trade market** on the dashboard (it says **WIP**: still being built,
so expect changes) or from the tray menu (`npm run market` starts the app with
it open). It is pathofexile.com's trade site inside the app, signed in with
the app's own pathofexile.com sign-in, in the price checker's league, with
these on top:

- **History**: every search you run there, newest first, named by its base
  and main filters. Click one to run it again, even after the site's own
  search link has expired.
- **Saved searches**: **Save search** keeps the search on show under a name
  you can change. **Open** runs it in the league on show; **Check** runs it in
  the background and says how many are listed, the cheapest, and how many are
  new since the last check.
- **Your build**: load a Path of Building (PoE2) build from poe.ninja, a
  pobb.in link, a PoB code, or a build file in PoB's own folder. poe.ninja
  opens over the app: press **Copy PoB code** on your character's page there
  and the build loads. Its gear shows on an equipment screen like the game's (with item
  pictures when it came from poe.ninja). Click an item to search the trade
  site for one like it: close to it, as good or better, or an upgrade.
- **Compare**: each listing gets a **Compare with build** button, and **Paste
  item** takes an item copied in game or in Path of Building. The equipment
  screen lights the slot it would go in (click another glowing slot if the
  guess is wrong), the two items show side by side, and the build's totals
  before and after: life, energy shield, mana, armour, evasion, resistances
  against their cap, attributes against what your gear needs, spirit and
  movement speed. Path of Building's own calculations run in the background
  and the change shows under **Offensive**, **Defensive** and **Other**, with
  the damage of the skills you pick. You don't need PoB installed: the app
  comes with its own copy (see below).
- **Inbox**: another program can hand the app searches and listings through a
  folder ([docs/inbox.md](docs/inbox.md)).

### Path of Building (work in progress)

Pick **Path of Building** on the dashboard (**WIP** too). It opens in
**Simple**, and **Advanced**, top right, brings the whole page with every
number and tool. Both show the same build and the same changes.

Simple has five tabs. **My build** is your character at a glance: damage a
second, life, energy shield, mana and resistances as pictures, your gear, and
what to fix first. Click an item to change it or to find one like it on the
trade site; stats are **Low**, **Okay**, **Good** or **Best** instead of tiers
and rolls. **Skills** shows each skill with its gems: click one to see what
beats it, best first. **Passives** is the tree: click a passive to see if it's
better. **Try an item** answers "is it better?" for an item you copied in game:
better, worse, about the same or a trade-off, with your damage and toughness
before and after. **Upgrades** shows what stronger players of your build wear
that would help you, as cards with the gain and the price.

Advanced is laid out like PoB, as pictures: the totals down
the side, then **Items**, **Create item**, **Skills**, **Passive tree**,
**Compare** (paste an item to see what it would change), **Players like
you** and **Import**. On **Skills**, click any gem to swap it: every support that fits is
listed with what it does to the skill's DPS, best first. You can add supports and whole
skills, set a gem's level, quality and corruption, turn it off or take it
out, and **What your changes do** shows your build before and after. On the
passive tree you can search for a passive by name, effect or type (Ctrl+F),
click passives to take or drop them, and try jewels in any socket, from a
stash of jewels you keep or make yourself. Your build stays as it is: changes
are only tried here, with Undo and a way back to your own gems and items. The
edits, and the numbers they change, are worked out by Path of Building itself.

**Create item** makes any weapon, armour, jewellery, flask or charm, or changes
one you wear, one you made before, or one copied from the game. Pick a base or
a unique, add stats by tier and set their rolls with sliders, put in runes, and
set quality, catalysts, corruption and an anointment. Desecrated, essence and
alloy stats are in the lists too, and only what can roll on the item is
offered. The item card and what wearing it would do to your damage and defences
follow each change. **Put it on** has your build wear it on every tab, **Keep
in My items** saves it for later, and **Copy for Path of Building** takes it to
PoB.

**Players like you** compares your build with players of the same class and
skill. It opens poe.ninja's builds page inside the app, set to players with at
least your DPS and your kind of weapons, and reads the lists on the page you
opened: nothing is read until you open it, and nothing else is asked of
poe.ninja. **Get my character from poe.ninja** brings your build up to date
first: it opens your page there, for you to press **Copy PoB code** on. **What they run** lists the uniques, jewels, support and lineage
gems and anointments you don't have, with how many of them use each one, what
it does to your DPS on bosses and in maps when Path of Building tries it on
your build, and its price. **Change group** picks other DPS or weapons, or
leaves out players with a unique that plays the skill another way. **Best stats
by slot** has Path of Building try every stat each of your rares could roll and
shows how far yours is from the best, with a button that searches for one on
the trade site.

The app comes with the parts of [Path of Building (PoE2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2)
that do its calculations (MIT; its `LICENSE.md` is in `resources\pob`), so
PoB doesn't have to be installed. When PoB brings out a new version, usually
within days of a game patch, the app downloads what changed from PoB's GitHub
while you use these pages, tries the new version out, and moves to it only if
it works (kept in `pob\` in the settings folder). A PoB you have installed is
left alone; the app only runs it when its own copy doesn't start.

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

### Valuable bases

Pick **Valuable bases** on the dashboard or from the tray menu (`npm run bases`
starts the app with it open) to see what white bases are worth picking up:
Exceptional ones with an extra augment socket, Exceptional ones with 27%
quality or more, and plain ones crafters pay for. The list is the one your loot
filter already highlights, in its own colours (NeverSink's, if the filter
picked in the game has none), and others that sell well though the filter
doesn't rank them, marked **Not on your filter's list**. It starts with those
worth 1 divine or more; the buttons at the top narrow it to one kind or to 5 or
10 divine, or show everything.

**Goes for** is the middle of the 3 cheapest sellers' asks at the item level
crafters want, and next to it what one with a lower item level goes for. Bases
with fewer than 3 sellers are listed apart, because one hopeful ask isn't a
price. **Trade** opens the listings in your browser. Prices come from the trade
site, one search a minute to leave room for your own price checks, so the first
full list takes around 5 hours, the best sellers first. It carries on while you
use other pages, and **Stop** pauses it. If the trade site asks for a break,
pricing stops for an hour. After that, opening the page prices those worth 3
divine or more again when they are over 6 hours old, the other valuable ones
every day and the cheap ones every 3 days. **Update prices** does the valuable
ones now.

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
- The app looks at your listings every 30 minutes while it runs (or as often
  as you set), and when you open the window. It uses the trade site's Seller Account search, so it sees
  what the trade site lists: online, offline and instant buyout.
- **Price checks** use the same search as Ctrl+E, leaving your own listing
  out (Ctrl+E does too once your account is set here: it's shown with a "You"
  tag but not counted). New items wait for the night (01:00 to 07:00) so they
  don't eat the trade site's rate limit while you play; the app has to be
  running then. The lightning button checks every item not priced yet, now;
  the circle-arrows button checks every item again. Checks keep a third of
  each rate limit window free for your own Ctrl+E checks, less in the set
  hours once nobody has used the PC for 10 minutes. A look for changes that
  would have to wait long for the rate limit says when it will try again
  instead. **Stop** on the progress bar also holds automatic checks for 12
  hours.
- **Price check settings** (the sliders button): switch automatic checks off
  (the buttons still work), check new items **as found** or in **set hours**
  of your own, check priced items **again** every 12 hours to every week, tick
  the **tabs to check** (the lightning and circle-arrows buttons keep to them
  too; a new tab is checked until you untick it) and pick how often to look
  for changes. **Check** on an item works in any tab.

Settings (`sales` in the settings file): `account`, `autoCheck`, `overnight`
(true = set hours), `nightStart`, `nightEnd`, `recheckHours` (0 = never),
`skipTabs` (tab names left out) and `scanMinutes` (0 = only when you ask). The
log is kept in `sales.json` in the settings folder; gone items are kept 14
days.

### Map history

Off until you set it up: Dashboard > **Map history** (or the tray menu) >
**Set up** walks through three steps.

1. **Drops**: which drops are noted. Pick a value (0.5 to 10 div, or
   **Other** for any amount in divine, exalted or chaos); everything worth
   that or more on poe.ninja's Currency Exchange counts, and the step shows
   how many items that is right now. **Your loot filter's S tier** (on by
   default) also notes every item the S tier of the filter picked in the game's
   options names, whatever it is worth, and follows the filter: save it in the
   designer or pick another in game and the next read uses the new S tier. Rules
   that also ask for a rarity, level or quality (S tier uniques, gems by level)
   are left out, because a ground label only shows the item's name. Add other
   names to note whatever they are worth. While you are in a map, the app reads the screen every 2 seconds
   with Windows' own text reader (the same one the screen check uses) and
   `Client.txt` gives each map's time and deaths. Nothing leaves your PC.
2. **Recording**: **Just notes**, or **Notes and video**. With video, each
   map is recorded once, only the game window and only the game's sound (not
   voice chat or music), with your graphics card's video encoder when there is
   one. The app comes with the ffmpeg it records with, so there is nothing to
   install. Map videos go to `Videos\PoE2 Buddy\Maps` (**Change...**; a
   `Videos\PoE2 Price Checker` from before the rename stays in use),
   one MP4 per map with a chapter at each drop, and the oldest are deleted
   after 14 days or past 50 GB. **Quality** is **High**, **Balanced** or
   **Smaller files**, each with the most an hour of video takes (18, 9 or
   4.5 GB; quiet maps take less), and the **Frame rate** 30 or 60 fps.
   **Format** shows when your graphics card can record AV1 (NVIDIA RTX 40
   and newer): **H.264** plays anywhere, **AV1** keeps the same picture in
   about a quarter less room. Clips you cut from an AV1 video are made H.264,
   so they play anywhere too.
3. **Ready**: what it will do, and whether the game log was found. **Turn on**.
The page is then a library of your maps. On the left, every map by day, with
a thumbnail of its video, its time, deaths and drops and what they were
worth, and totals for today and the last 7 days; search by map, drop or
character, or show only starred maps, maps with drops, deaths or clips. In
the middle, the picked map's video plays in the app. Its timeline marks each
drop, death, level-up, return from town and clip; hover a mark for what it
was, click it to jump there. On the right, **Highlights** lists the same
moments: click one to watch from 3 seconds before it. Keys: Space plays or
pauses, Left and Right skip 5 seconds, F (or a double click on the video)
hides the lists for a bigger video, sized so the controls stay in the window;
**‹ Map list** above the video, F or Esc brings them back. **Star** marks a map to keep track of it, **Show in folder** opens its
video in Explorer and **Delete video** moves it to the Recycle Bin and keeps
the map's notes. The map you are running shows its drops as they come; its
video is ready once the map ends. **End map** (on the running map, or in the
tray menu) ends it now, rather than when you start the next one: its recording
stops and its video is ready to watch, and going back into that map doesn't
start it again.

**Clip**, or **Make clip** beside a drop, picks a clip on the timeline: a band
from 20 seconds before that moment, 30 seconds long, with a handle at each end
to drag (I and O set the start and end where the video is). Under it,
**Play it** plays just the clip, and you pick how it is saved, with the size
it will be: **Original** (as recorded, saved at once), **1080p**, or
**720p 30 fps** (small, to share; these take a few seconds). The last one you
picked is picked next time. **Save clip** puts it in
`Videos\PoE2 Buddy\Clips`; **Open** and **Show in folder** on the
line that says it is saved, and **Open clip** and **Folder** beside it in
Highlights, play it or show it in File Explorer to share. An Original clip
starts at the keyframe before the start you picked, up to 2 seconds early.
Clips are only made when you ask, from the footage already recorded, and never
deleted by the app. A drop in the map you are still running can be clipped
too (Make clip then cuts the usual 30 seconds at once).

**Montage** on the page makes one video of the drops: a short snap of each,
from just before it lands to just after, one after another. Pick the maps
(**This map**, **Today**, **Last 7 days**, **Starred**, or tick them one by
one), which drops (**All noted**, **1 div or more**, **5 div or more**), how
long each snap is (1 to 3 seconds; drops close together share one), the size
(**Full size**, **1080p**, **720p 30 fps**) and whether each drop's name and
worth are written on it. The line under it says how many drops, how long and
how big it will be; **Make montage** cuts them one at a time at idle priority,
so a game being played keeps its frames (about 4 seconds a drop at 1080p),
and **Stop** stops it. It is saved in the Clips folder, with **Open** and
**Show in folder** on the line that says so. The panel keeps your last
choices.

**Turn off** stops the reading and
recording and keeps the history. **Recording** on the page changes the
recording settings (quality, frame rate, sound, how long videos are kept,
clip length) without going through the setup again; they apply from the
next map.

The history is kept in `map-history.json` in the settings folder (the last
2000 maps). Expedition logbooks count as maps, their boss arenas included. A
map ends when you start another one, after 10 minutes away from it, with End
map, or when the game closes. Drops only count while the game is in
front, and text on the app's own windows is left out. The screen is read
every 2 seconds; a drop you pick up straight away still counts, from its
tooltip as you hover it, unless the inventory or a stash is open then.

Items you buy at a Ritual altar count too, marked **(Ritual)**. They go
straight to your inventory, so the app reads the Favours window instead, twice
a second while it is open: an item counts when the tribute falls by its price
(read off its tooltip as you hover it) and nothing else explains the fall, or
when nothing else was spent and its price couldn't be read. Deferring and
rerolling are told apart by their own costs. A fall it can't pin on one item
is left out, so now and then a Ritual buy is missed, rather than one noted that
you didn't buy.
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
  can roll, the same in a word (Best, Great, Good, Weak), the roll range of
  that tier, and how high your roll sits in it.
  **All N tiers** opens the full ladder; tiers your item level can't reach are
  dimmed, and tiers below mod level 40 (which an Ancient bone never rolls) are
  struck through.
- Desecrated mods are highlighted, with the abyss lord (Amanamu, Ulaman,
  Kurgal) for the lord-only ones.
- An **Abyss crafting** card (click it to open; it stays the way you leave it): which bone fits (Jawbone, Rib, Collarbone,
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

**Ctrl+Q screen check.** Press **Ctrl+Q** (or F7) on any of these screens:

- **Well of Souls reveal:** tier badges beside the three options, as above.
- **A reward list such as the Runes of Aldur page:** each row ("2x Exalted
  Orb", "Verisium Pile"...) gets its value beside it from the Currency
  Exchange prices (poe.ninja), in your `pricing.exchangeCurrency`, or in
  divines when it's worth half a divine or more. Stacks show the total and the
  price of one, and the most valuable row is outlined in gold. A pile
  ("Verisium Pile") shows the price of one, since the list doesn't say how
  many are in it. Rows with no price show "?".
- **The Runeshape Combinations list:** gem rows ("Skill Level 20: Conductive
  Runes", "Skill: Repulsion", "Support: Concussive Runes") aren't on the
  Currency Exchange, so each is priced with a trade search: that gem, at the
  row's level (any level when it gives none), not corrupted, instant buyout.
  The tag shows the middle of the 3 cheapest asks and how many are listed.
  Currency rows show at once and gem prices fill in top to bottom, a few
  seconds apart, because the trade site's search limit is shared with your
  price checks; a gem is searched once per half hour. If the limit is too
  full, the rows left say "Trade site busy".
- **Island Rumours on the Atlas:** hover an Uncharted Waters node so its
  panel shows ("Use a logbook to chart the area"), then press Ctrl+Q. Each
  rumour ("It's dry at least...", "Origin of the fall...") gets a tag saying
  what it leads to: the reward or boss, the Grand Expedition island, a line
  on what you find there, and a tier from S (best) to D from
  [conquestcapped.com's 1.0 rumour tier list](https://conquestcapped.com/guides/path-of-exile-2/expedition-tier-list/).
  The tags sit right of the panel (left of it near the screen's right edge)
  and go away when you move the pointer off the node, as the game's panel
  does. The rumours are in a handwriting font that Windows reads badly, so
  each line is matched to the closest of the 20 known rumours; when even
  that can't tell (only "fall..." was read), the tag lists the rumours it
  could be. A rumour a later patch adds shows "Not recognised".
- **A map on the Atlas:** hover it so its tooltip shows ("Biome: Ocean"),
  then press Ctrl+Q. A panel beside it lists the biomes the map counts as and
  what your Atlas passives do there: the biome's Adept and Mastery, a city's
  passives, and the bonuses of a second biome when you have Cultivate the Sea
  (oceans and islands) or a History passive (cities). Passives that would
  help but that you haven't marked are named under "Not taken". The game
  doesn't tell other programs which passives you have, so the first time the
  panel asks: click the ones you have, and for a choice passive the option
  number your tree shows. The picker stays open until you press **Done**, so
  you can open your Atlas tree in the game and drag the panel aside by its
  title bar. Your picks are saved; **Edit my passives** changes them later.
  The panel closes when the pointer leaves it and the map; Ctrl+Q over
  another map shows that one.
- **The Temple Console (Vaal temple):** press Ctrl+Q with the temple builder
  open and the best square for each room card you've been dealt is marked on
  the board, numbered in the order to place them, with the same numbers beside
  the cards. They're picked to grow a snake: one long chain of rooms from the
  entrance to Atziri or the Architect, which a closing temple leaves alone
  while there are spare rooms beside it to take instead. With **Chase** you
  choose what comes first: **Snake** for the longest chain, **Architect** for
  the shortest way to the Architect, or **Atziri** for the way to her chamber,
  then the Royal Access Chamber that the Architect has once killed. The panel
  says how many rooms are left to go. Once you have killed the Architect, his
  console offers Restricted Rooms for the squares it lights up: press Ctrl+Q
  there too, and the ones to take are marked, each on the square where you'll
  reach it soonest. The Royal Access Chamber comes first when you chase Atziri,
  and never goes where it would open before her chamber does. Your medallions are
  planned in too, in purple: where to put the ones that add a room, which rooms
  to raise with a Quipolatl's Medallion and which to lock with a
  Juatalotli's. Clicks go through to the game. As you place a room or use a
  medallion the marks follow within about a second: what's left keeps its
  squares, and the numbers move with the cards. If a
  card is read wrong, **Fix cards** puts it right. Two more tabs show the bigger
  picture: **Full plan** adds every room still to come (gold links are safe,
  orange ones can be lost, dashed squares are the spares, a padlock marks where
  a Juatalotli's Medallion does the most), and **Clean board** shows the snake
  an emptied temple would take. Tick **Tier IV rooms** if you have the Atlas
  passive Transcendent Progress (it isn't asked when your temple has one).
  Drag the panel by its title bar. It goes away with the console, Esc or
  Ctrl+Q.

The Temple Console is recognised by its room icons. Otherwise the whole screen
is read first to look for Island Rumours, a map's tooltip or a reward list; if
there's none, the middle of the screen is read again for
reveal options, then the game's left panel, larger, for a reward list the first
read missed (Windows' text reader now and then misses one on a full screen),
then the area around the pointer for a map. When nothing is found, a short
message says so.

Only the list itself is priced: the rows that line up on one edge and follow
each other down the screen. The same item name somewhere else (a tooltip,
chat, a label on the ground) is left out, and so is text inside the app's own
windows over the game, such as the price overlay. A list with a single row
("1x Olroth's Saga") is priced too: a lone row counts when it sits under the
list's heading, or gives a count ("1x") or a gem ("Skill Level 20: ...");
a bare item name on its own never does. The tags line up in one
column at the list's edge. Reward prices go away by themselves when you
close the list in game, however you close it: while they're up the app
glances at the list's area a few times a second (only its colours, nothing
is read) and hides them once nearly all of it has changed; a tooltip over
part of the list doesn't count. Scroll the list (the mouse wheel over it, or
dragging its scrollbar) and the tags go, then come back for the rows now
showing a moment after the list stops moving: the app hears the
wheel and clicks only while the tags are up, the way Exiled Exchange 2 hears
the wheel over the stash, and never blocks them from the game. Each check leaves `screen-check-last.jpg` (the
screenshot) and `screen-check-last.json` (what was read, which rows were kept
or left out and why, where the tags went) in the settings folder, replaced by
the next check. They stay on your PC; if tags land in the wrong place, these
two files show why.

Mod data comes from [Path of Building's PoE2 fork](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2)
(MIT; item data (c) Grinding Gear Games) and is bundled as
`src/core/mods/mod-data.json`. After a game patch, run `npm run mod-data` to
rebuild it. Until then the item has the last word: an advanced copy (Ctrl+Alt+C)
names each affix and its range, so a tier whose range the patch moved still
reads right. The bone rules (Gnawed up to item level 64, Ancient mod level 40+)
are community-tested numbers from Early Access and may change in 1.0.

> If `npm install` warns that install scripts were skipped, your npm is
> blocking them by default. `package.json` already allows the ones this
> project needs (`allowScripts`); if Electron still fails to start, run
> `npm rebuild electron uiohook-napi`.

### Crafting simulator

Hover a Normal, Magic or Rare item in game and press **Ctrl+T**. An overlay
opens beside your inventory. Nothing in it happens to the real item.

It opens in the **Simple** view, in pictures and few words:

- **Try it:** use orbs on a copy of your item. Each orb says what it does
  ("Add a stat", "Swap a stat"); point at one and the item shows what would
  change, with the chance of every stat beside it. Bars show how good each stat
  is. Click a stat in the list for the best ways to get it, and **Try** one.
- **Plan it:** pick the stats you want from pictures, as **Any**, **Good** or
  **Best**, and see what the item costs to make on a lucky, a usual and an
  unlucky day. Then it tells you one orb at a time what to use, on a practice
  item or your own.

**Advanced**, at the top right, brings up everything there is, with the same
item and the same plan. Its two screens are **Craft**, where you try every
currency, and **Find a path**, which works out the cheapest way to make the item
you want. The simulator opens the way you left it.

**Craft** is three see-through panels: the currencies, the item with what it can
roll, and the history.

- **Currencies:** every basic orb with its Greater and Perfect kinds in rows, the
  essences and alloys that work on the item, abyssal bones with the Well of
  Souls' three choices, Forgemarks and Bloodvials, the runes that change what
  can be crafted, and the omens. One that can't be used is dimmed; point at it to see why.
- **What can roll:** point at a currency and the list below shows the chance
  of every modifier it could add to the item as it is now. Click a stat for
  its tiers, with item level, weight and chance. Below them, on the same side,
  is what only the Well of Souls, essences and alloys, a rune, or Bloodvials give
  (the coloured buttons go there). **Corruption** has the Vaal Orb's enchantments.
- **Best odds:** the bars beside a modifier or a tier compare every way to get
  it onto the item as it is now: orbs, bones, essences, Forgemarks and
  Bloodvials, each with the omens that help. Best chance first, or what a hit
  costs on average (**Cost**), with or without omens; click a currency for its
  other ways. **−** and **+** say how low a tier will do. The currencies that
  can't give it now are listed below with why.
- **Setting it by hand:** the **+** beside a modifier or a tier puts it on the
  item, for free. Click a modifier on the item to change its value, tier or
  whether it's fractured, or to replace it with the next one you pick; the ✕
  takes it off. Click the item level to change that and the rarity.
- **History:** every step with its cost, what it removed and what it added.
  Click a step to go back to it (or forth again, until you use something
  else). The arrow at its top folds it away.
- **Undo** and **Redo** move one step, **My item** starts over from the
  hovered item and **Blank** from its base with nothing on it. The line under
  the currencies adds up what you used, at poe.ninja's prices.

**Find a path** starts from a base of the same kind, in three steps:

1. **Stats:** press **+** beside what you want, up to five, prefixes and
   suffixes side by side. They go on the item on the left, where **−** and **+**
   ask for a tier worse or better and **Take your item's stats** copies the
   hovered one's. Start from a white base, or from a blue one that already has a
   stat or two of them (yours, or one you'd buy like that), and say what one
   costs, its item level and its sockets.
   Stats only a rune, an essence or the Well of Souls gives are in the list too;
   a rune they need is named under the item.
2. **Path:** the cheapest way there, by every currency, omen, essence, bone,
   Forgemark and rune for sale, giving up and starting on a new base included.
   It shows the average cost, the chance per base, how often each step comes up
   (click one to see on which items), what to buy, and a chart of what it costs
   in thousands of simulated crafts. Two or three stats take seconds, five up to
   a minute; it shows the best path so far and can be stopped. Close the window
   and play on: the search goes on, also while you look at other items.
3. **Follow:** go along it one step at a time on a simulated item, or run it to
   the end. Press Ctrl+T over the real item after each currency and it says what
   to do next with that one instead.

**Runes:** six let modifiers roll that the item can't have otherwise (Vorana's
Carnage on helmets, Uhtred's Sidereus on boots, Katla's Gloom and Kolr's Hunt on
gloves, Medved's Tending on body armours, Thrud's Might on weapons), Serle's
Triumph makes room for a fourth suffix and Astrid's Creativity for a second
crafted modifier. They need an empty socket, which an Artificer's Orb adds, and
all but Astrid's stay in it for good.

Special modifiers have a look of their own: runes for a desecrated one that
isn't revealed yet and green once it is, light blue for crafted, tan for
fractured, red for Bloodforged.

The slider in its title bar sets its size, 60% to 150%, apart from the price
check's; click the percentage for 100%.

Closing it (Esc, or Ctrl+T again) keeps the craft: press Ctrl+T over the same
item, or over nothing, to carry on.

Two things to know about the numbers. The game's files say which modifiers an
item can roll but not how often, so the **weights are the community's
estimates** (poe2db). Some are missing, and jewels, swords, axes, daggers,
claws, flails, traps, flasks and charms have none at all: those get a
stand-in from similar modifiers, marked `~`. The simulator also has to guess
the odds of a Vaal Orb and how often desecrated modifiers turn up at the Well
of Souls, which nobody has published. **Best odds** gives a bone's chance as a
range for that reason: from the simulator's own guess to the two others in use
(one of the three choices is always the Well's own, and each other one is in
one of six cases, or in half). The runes' modifiers have no published
weights either: each gets that of the item's middle prefix or suffix. Quality,
catalysts and the runes that turn elemental modifiers into others (Aldur's)
aren't simulated. A path rests on the same numbers, and says so when a stat you
want only has a stand-in. It leaves out Vaal Orbs, Divine Orbs,
Bloodvials, Mark of the Abyssal Lord, Omen of Abyssal Echoes and what an unfinished item would sell for.

Ctrl+T is only taken while the game or this app is in front, so a browser
keeps its new tab key. The game sees it too: with a skill in the T slot of
the second skill bar, pick another key on the Keybinds page.

The modifier pools are `src/core/crafting/craft-data.json`, built from
[CraftedExile](https://github.com/XtremeBOSSNL/crafted-exile)'s data (MIT, see
`src/core/crafting/CRAFTED-EXILE-LICENSE.txt`; item data (c) Grinding Gear
Games). After a game patch, run `npm run craft-data` to rebuild it. The
currencies' pictures are the game's own, loaded from poe2db, the trade site or
poe.ninja; the app ships none of them.

### Build an installer

```powershell
npm run dist:win
```

Makes `release\PoE2-Buddy-Setup-<version>.exe`, an installer to give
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

**ffmpeg (Map history's recorder).** Both builds pack `build\ffmpeg` into the
app (`resources\ffmpeg`). `scripts/ffmpeg.mjs` fills it before each build, from
an ffmpeg 8 or newer on PATH or in a usual folder; give it one with
`node scripts/ffmpeg.mjs --from <path to ffmpeg.exe>` (a static build such as
gyan.dev's essentials). A copy run from source uses `build\ffmpeg` too. The
build's own `LICENSE` and `README.txt` (its licence, GPL v3 for gyan.dev's
builds, and where its source is) are copied beside it. It adds about 100 MB
to the installed app.

**Path of Building.** Both builds also pack `build\pob` into the app
(`resources\pob`): the 68 MB of PoB (PoE2) its calculations need, without its
window and art. `scripts/pob.mjs` (`npm run pob`) fills it before each build
from PoB's latest release on GitHub, checks every file against PoB's own list,
and keeps what hasn't changed. A copy run from source uses `build\pob` too,
if you ran that; without it, the PoB installed on the PC or a download.
`npm run check-pob` starts the build in `release\win-unpacked` just long
enough to test its copy; a release isn't published unless that passes.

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

**Keybinds.** Dashboard > **Keybinds** lists every hotkey. Click a key and
press the new one, with Ctrl, Alt or Shift if you like; Esc cancels. The
arrow button puts a key back to its default and × turns it off. A key another
feature already has is refused, and so is a letter, digit or space on its
own, because a global hotkey takes that key from every app. A key another app
owns says **Taken by another app**. While the page waits for a key, the app
lets go of its hotkeys so the key reaches it. The campaign guide's row also
shows or hides the guide.

**General.** Dashboard > **General** shows whether the game's log
(`Client.txt`), which the dashboard and campaign guide read, was found, with
**Change...** to pick another, signing in to pathofexile.com, the welcome tour,
and under **Advanced** the settings file with **Open** and **Reload**.

**Overlay appearance.** Dashboard or tray menu > **Overlay appearance** opens a page
with a preview where you pick how every overlay looks (price check, mod
tiers, screen check tags, campaign guide): a colour theme (Game tooltip,
Obsidian, Midnight, Ember, Verdant, Amethyst, Galaxy or High contrast), the
item text font (game-style small capitals, a book serif or a clean sans),
text size (80% to 140%), panel opacity and the price check's size. Galaxy
also puts a pink and purple nebula with stars behind the panels. Changes
show on the open overlays at once and are saved.

**Your own overlay themes.** **New theme** on the same page copies the theme you
have and opens it for changes: four main colours that bring their shades along,
every single colour, and a picture behind the panels if you like. Each theme is
a small JSON file in `%APPDATA%\poe2-price-checker\styles\overlay\` (**Open
folder**), and a file that is added or changed there shows up at once, so your
own AI agent can make themes too: tell it to work in that folder, where
`AGENTS.md` explains the format and `_check.json` tells it what the app made of
its file. For an AI that can't write files, **Copy AI instructions** gives you
the same guide to paste into the chat, and **Paste theme** adds the theme from
its answer. **Copy theme** in the editor and **Paste theme** also pass a theme
to a friend (a picture doesn't travel along).

Everything else is in `config.json` in `%APPDATA%\poe2-price-checker\`:
tray menu > **Advanced settings** > **Edit settings file** (or Dashboard >
General > **Open**) opens it; save it, then choose **Reload settings file**
(or **Reload**).

**Signing in (optional).** Right-click the tray icon and choose **Sign in to pathofexile.com...** (or Dashboard > General > **Sign in...**). GGG's own login page opens in an app window; sign in there as you would in a browser. The window closes by itself once you're in, and trade searches then go through that logged-in session, which can ease logged-out rate limits. The app never sees your password and doesn't store a token in config.json; the session lives in the app's own browser storage. Choose the same menu item again to sign out. `trade.poesessid` still works if you prefer to paste a cookie, but you don't need both.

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
| `pricing.allowMissingFilters` | `0` | With 4+ stat filters on, how many a listing may miss. `0` = all must match. Only used with `autoSelectMods` off; the mods it picks must all match. Adjust per search with **Match _n_ of _m_** in the overlay, which goes back to all when you switch a stat. |
| `pricing.exchangeCurrency` | `exalted` | Currency that bulk items are priced in. |
| `overlay.position` | `inventory` | `inventory` docks the overlay to the left of the in-game inventory at full height; `cursor` floats it beside the mouse. |
| `overlay.width` / `height` | `500` / `760` | Size before scaling (height only used in `cursor` mode). The Min and Max column beside a trade search's tooltip is added to this width. |
| `overlay.scale` | `1` | Zoom for the whole overlay. Settings still on the old default, `0.85`, move to `1` (Dec 15 2026); pick another value, such as `0.9`, to keep it smaller. |
| `crafting.scale` | `1` | Zoom for the crafting simulator, `0.6` to `1.5`. Its title bar has a slider for it. |
| `overlay.inventoryWidthRatio` | `0.6163` | Inventory panel width ÷ screen height. Nudge it if the overlay overlaps the panel or leaves a gap. |
| `appearance.theme` | `tooltip` | Colour theme for every overlay: `tooltip`, `obsidian`, `midnight`, `ember`, `verdant`, `amethyst`, `galaxy` or `contrast`, or one of your own as `custom:` and its file name (`custom:deep-sea`). Set it in **Overlay appearance...**. |
| `appearance.font` | `game` | Item text font: `game` (your own Fontin SmallCaps file, else Marcellus SC), `classic` (Constantia) or `clean` (Segoe UI). |
| `appearance.textScale` | `1` | Text size for every overlay, `0.8` to `1.4`. The price check keeps its width (use `overlay.scale` to zoom all of it). |
| `appearance.opacity` | `0.97` | How solid the overlay panels are, `0.6` to `1`. Screen check tags stay solid. |
| `atlas.passives` | `[]` | The Atlas passives you have that depend on a map's biome, as `"Water Adept"` or `"Water Mastery: Gold"`. Set by the picker on the biome panel (Ctrl+Q over a map). |
| `atlas.setUp` | `false` | The picker has been through once; until then the biome panel opens on it. |
| `hotkeys.guideToggle` | `CommandOrControl+Shift+G` | Shows or hides the campaign guide. |
| `hotkeys.guideNext` / `guidePrev` | `CommandOrControl+Shift+Right` / `Left` | Steps the guide by hand. |
| `hotkeys.tierCheck` | `F6` | Mod tier checker (copies with Ctrl+Alt+C). Avoid letter keys: the game reads them as movement or skills even with Ctrl/Alt held. Empty string turns it off. |
| `hotkeys.revealCheck` | `F7` | Tier badges on the Well of Souls reveal screen (screen OCR). Empty string turns it off. |
| `hotkeys.craftSim` | `CommandOrControl+T` | Crafting simulator on the hovered item (copies with Ctrl+Alt+C). Plain Ctrl+T is only taken while the game or this app is in front. Empty string turns it off. |
| `hotkeys.screenCheck` | `CommandOrControl+Q` | Screen check: reveal tiers, reward list prices, Island Rumours, a hovered map's biomes or the best temple snake, whichever is on screen. |
| `hotkeys.moneyGuides` | `CommandOrControl+O` | Opens the money making guides (press again to minimise). While a price check is on screen, Ctrl+O still opens its trade search. Empty string turns it off. |
| `hotkeys.currencyExchange` | `F9` | Opens the currency exchange lookup (press again to minimise). Empty string turns it off. |
| `hotkeys.dashboard` | `F10` | Opens the dashboard (press again to minimise). Clicking the tray icon opens it too. Empty string turns the key off. |
| `guide.showOnStart` | `true` | Remembers whether the guide was open last time. |
| `guide.clientLog` | `""` | Full path to `Client.txt`. Empty looks in the usual install folders. |
| `guide.x` / `y` | `-1` / `-1` | Guide position; `-1` is just left of the minimap. Set by moving it. |
| `guide.width` | `340` | Guide width in pixels; the height fits the content. |
| `guide.opacity` | `0.95` | 0.3 to 1. |
| `maps.enabled` | `false` | Map history on. Set by its setup and the **Turn on** / **Turn off** buttons. |
| `maps.setUp` | `false` | The setup was finished once; the page then shows the history rather than the first step. |
| `maps.minValue` / `minUnit` | `1` / `divine` | Drops worth at least this are noted. `minUnit` is `divine`, `exalted` or `chaos`. |
| `maps.extraItems` | `[]` | Item names to note whatever they are worth, as the game writes them. |
| `maps.filterTier` | `true` | Also note the S tier of the loot filter picked in the game's options (rules that name items with no other condition), read again whenever the filter is saved. |
| `maps.readSeconds` | `2` | How often the screen is read while you are in a map, 1 to 10 seconds. |
| `maps.idleMinutes` | `10` | A map you left ends after this many minutes away, if no other map starts. |
| `maps.record` | `false` | Records each map (needs ffmpeg). |
| `maps.gameSound` | `true` | Records the game's own sound with it, and nothing else. |
| `maps.ffmpeg` | `""` | Full path to an `ffmpeg.exe` to record with instead of the app's own. Empty uses the one that comes with the app, else one on PATH or in a usual install folder. |
| `maps.folder` | `""` | Folder for map videos (`Maps`) and clips (`Clips`). Empty is `Videos\PoE2 Buddy`, or `Videos\PoE2 Price Checker` if that is there from before the rename. |
| `maps.codec` | `h264` | `h264` plays anywhere; `av1` takes about a quarter less room for the same picture, on a graphics card that records AV1 (NVIDIA RTX 40 and newer; else H.264). A map keeps the format it started in, and clips of an AV1 video are made H.264. |
| `maps.fps` / `quality` / `maxMbps` | `60` / `23` / `20` | Recording frame rate, quality (lower is better and bigger: 18 to 28 is sensible), and the most megabits a second a video takes (bounds its size: 20 is up to 9 GB an hour; NVIDIA and the CPU encoder only; `0`: no cap). The page's Quality choices set the last two. |
| `maps.keepDays` / `keepGb` | `14` / `50` | Map videos older than this, or past this much space, are deleted (oldest first). `0` keeps them. Clips are never deleted. |
| `maps.clipLeadSeconds` / `clipSeconds` | `20` / `30` | A clip picked on the timeline starts this long before the moment and lasts this long, until you drag its ends. |
| `maps.clipQuality` | `original` | How a clip is saved: `original` (as recorded), `1080p60` (1080p, its own frame rate) or `720p30` (720p at 30 fps, small to share). The clip picker sets it to the last one picked. |
| `maps.montageSeconds` / `montageQuality` / `montageCaptions` | `2` / `1080p60` / `true` | A montage of drops: seconds of each drop's snap (`1`, `1.5`, `2` or `3`), its size (`original`: the largest of the maps', `1080p60` or `720p30`), and each drop's name and worth written on it. The Montage panel sets them to the last ones used. |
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
     numbered mod on a unique starts on. Heart of the Well
     (`src/core/pricing/heart-of-the-well.ts`) has its own rules: its 73
     desecrated mods come from `heart-mods.json` (built from Path of
     Building by `scripts/build-heart-mods.mjs`), and a table of which
     mods set its price decides what starts on. **Weigh stats**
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
   `PriceResult`. A check that matches nothing tries up to two looser
   searches (`src/core/pricing/closest.ts`: Broad mins, then one filter
   fewer) and returns the first that finds listings, with that draft.
   Only `PriceChecker.check(item, { findClosest: true })` does this (the
   overlay's check); reruns, Weigh stats and the sale tracker don't.
5. **Overlay** (`src/main/overlay-window.ts` + `src/renderer/`) shows the
   result beside the cursor without stealing focus. Edited drafts are sent
   back and re-run by the same provider. Its Listings button opens a second
   window (`src/main/listings-panel.ts` + `src/renderer/listings/`) with the
   same search's items, fetching more through `SearchProvider.more`.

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
- **New hotkey action** (e.g. open the wiki): add it to `KEYBINDS` in
  `src/core/keybinds.ts` and register it in `applyHotkeys` in
  `src/main/index.ts` with `hotkeys.set(...)`.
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
- Some lines are listed under several stat ids with the same words, one for
  each kind of mod that rolls them ("#% more Spell Fire Damage" on a wand and
  on a staff, "+# to Spirit" from a prefix and from a rune). Such a filter
  asks for a listing with any of them, so it finds the item whichever one it
  carries. Turned-around wordings ("slower", "Lose", "fewer"), stats the game
  copies over two or three lines, and the site's tagged stats ("(Jewel)",
  "(Global)") are matched too.
- The hotkey works in every app while the tool runs. Change it in settings if
  it clashes.
- Only English game text is supported.

This is an independent fan project and is not affiliated with or endorsed by
Grinding Gear Games.
