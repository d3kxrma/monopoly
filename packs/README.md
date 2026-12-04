# Card Packs

This directory stores themed game packs — board properties/streets and the Chance and Community Chest card decks. General UI strings and currency formatting are configured separately in `locales/`.

Every subfolder in `packs/` is automatically discovered by the server as a separate pack. The folder name is displayed in the pack selector when creating a room.

If a pack fails validation (missing file, invalid JSON, or schema error), the server logs the reason and omits the pack from the selection list.

## Pack files (`packs/<name>/`)

- `tiles.json` — array of exactly 40 board tiles (indices `0..39`, where `tiles[0].tileType === "start"` and `tiles[10].tileType === "jail"`).
  - `name` — tile name (a string `"My Business"` or a localized object `{ "uk": "...", "en": "..." }`). If omitted, falls back to the default localized name from `locales/` by tile type or `nameKey`.
  - `shortName` and `badge` — optional short label and badge displayed on the tile (e.g. `shortName: "Metro"`, `badge: "PRO"`).
  - `logo` — filename of a logo image located in `packs/<name>/logos/` (e.g. `"my-brand.png"`). If the file is missing, no logo is rendered.
  - `icon` — built-in icon for railroads/utilities (`railroad`, `electric`, `water`, `server`, `network`, `storage`, `chart`, `backup`, `vault`, etc.).
  - `tileType` — `start`, `normal`, `chest`, `chance`, `expense`, `railroad`, `jail`, `gojail`, `company`, `parking`.
  - `color` — colour group (`brown`, `lightblue`, `pink`, `orange`, `red`, `yellow`, `green`, `blue`, `railroad`).
  - `price`, `rent`, `rentTiers` (array of 5 numbers: 1–4 houses and hotel), `houseCost`.

- `chanceCards.json` and `chestCards.json` — non-empty arrays of Chance and Community Chest cards.
  - `text` — card text (a string or a localized object `{ "uk": "...", "en": "..." }`). Supports `{money:200}` and `{currency}` placeholders for automatic currency formatting.
  - `id` — optional unique card identifier.
  - `task` — optional tag/label shown on the card.
  - Effects (all optional and combinable):
    - `reward` — receive amount from the Bank
    - `penalty` — pay amount to the Bank
    - `moveToTile` — move to tile index (`0..39`)
    - `moveBy` — move by N tiles (negative = backwards)
    - `goToJail` — go directly to Jail (`true`)
    - `collectFromEachPlayer` — collect amount from each player
    - `payEachPlayer` — pay amount to each player
    - `getOutOfJailFree` — receive a Get Out of Jail Free card (`true`)
    - `payPerHouse` / `payPerHotel` — pay per owned house / hotel
