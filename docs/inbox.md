# The app's inbox

Another program, such as Claude with access to the player's folders, can hand
the app trade searches and listings by writing a JSON file into the inbox
folder. The app takes it in within a second or so: searches go to the top of
the Trade market's **History**, and listings and items go under **Pinned**.
Both show who sent them and their note, and stay marked as new until the
player opens them. If the Trade market isn't in front, Windows shows a
notification.

- Inbox folder: `inbox` in the settings folder (`%APPDATA%\poe2-price-checker\inbox`).
- After reading a file, the app moves it to `inbox\done\` and writes
  `<time> <name>.result.json` beside it. That file says what was added and
  what was left out, and why. `done\` keeps the last 40 drops.
- Write the whole file in one go. A file that isn't valid JSON yet is tried
  again for 10 seconds, then refused.
- The app's log is `logs\app.log` in the settings folder (`app.1.log` is the
  one before it). History, saved searches and pins are in `trade-market.json`.

## A drop

```json
{
  "from": "Claude",
  "note": "Bows for Gas Arrow under 2 divine",
  "searches": [
    {
      "url": "https://www.pathofexile.com/trade2/search/poe2/Standard?q=%7B...%7D",
      "title": "+3 arrow bows, cheapest first",
      "note": "Sorted by price; the first three are the best value",
      "save": false
    },
    {
      "league": "Standard",
      "query": { "status": { "option": "securable" }, "type": "Double Limb Bow", "stats": [] },
      "sort": { "price": "asc" }
    }
  ],
  "pins": [
    { "listing": { "id": "...", "item": {}, "listing": {} }, "search": 0, "note": "Best DPS per divine" },
    { "text": "Item Class: Bows\nRarity: Rare\n...", "price": "3 divine", "league": "Standard" }
  ]
}
```

Every field is optional except that a drop needs at least one search or pin.

- `from`: the name shown on what the drop adds. The default is "Claude".
- `note`: shown on everything the drop adds, unless an entry has its own `note`.
- `searches[]`: each one is either
  - `url`: a trade site search address **with `?q=`**. An address that has a
    search id instead (`.../poe2/<league>/AbCdEf`) is refused, because the
    site forgets those ids within hours. Or:
  - `query` (and `sort`): the body the trade site sends its API. You can also
    put both under `body`. Use `"kind": "exchange"` for a currency exchange
    search.
  - `league`: the league to run it in. When it's missing, the league comes
    from the address, then from the app's trade league. Always give one if you
    can.
  - `title`: a name of your own. Otherwise the app names the search from its
    filters, as it does for searches run on the site.
  - `save: true`: also put it in Saved searches.
- `pins[]`: each one is either
  - `listing`: one entry of the trade API's `/fetch` result, as it comes
    (`{ id, item, listing }`). The pin keeps the item, price, seller, whisper
    and whether it's an instant buyout. Or:
  - `text`: the item as the game copies it (Ctrl+C), or Path of Building's
    item text, plus an optional `price`.
  - `search`: the search the item was found with, so the pin's **Find it**
    button opens that search narrowed to the seller. Give either the number
    of a search in this drop (counting from 0), or a search written as above.
  - `league`, `note`: as for searches.

At most 50 searches and 50 pins are read from one drop, and a file can be at
most 2 MB. A search that is already in the History moves to the top. A
listing that is already pinned moves to the top and keeps its note.
