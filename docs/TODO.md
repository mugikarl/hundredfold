# Hundredfold: what's still needed

Last updated: 2026-12-14

## Done (this pass)
- Catalog: one page (no pagination), class tabs (All · Vanguard · Arcanist · Warden · Chaplain · Guild-wide).
- Class cards link to the real `class-*` collections.
- Quest Board → Set bounties (live cart progress, link to the Armory).
- Armory (`page.armory`, `sections/main-armory.liquid`): equip screen, set meter, add loadout to cart.
- Inventory (`templates/cart.json`, `sections/main-cart.liquid`): backpack grid, Floor Progress, set progress, notes, checkout.
- Theme settings → Set bonus (prefix, 4 pieces, 15%, Armory page) as the single source of truth.
- Admin: Hundredfold theme pushed (#192240517231), Armory page created, 4 automatic set-bonus discounts created and tested (4 of a class = 15% off; mixed classes or non-class items don't count), Armory added to the Main menu.
- Admin cleanup (2026-12-13): removed the menu's Contact link and deleted `/pages/contact` (the contact form lives in the footer, `#FooterContact`); deleted the `new-arrivals` collection.
- **Cart drawer: built and live.** (`sections/cart-drawer.liquid`, `cart-drawer.js`): "Loot drop" layout, opens after any add (product, Armory) and from the header; Cart type set to Drawer on the store. Floor Progress and set meters now shared snippets (`cart-floor-progress`, `cart-set-rows`). Tested in Chrome on desktop: add, stepper, remove, empty, Escape/focus, Armory 4/4 set bonus.
- Patch notes: decided to keep the home section's fallback blocks (edited in Customize). No `patch-notes` blog. If one is ever created with at least one published post, the section switches to the posts automatically.
- **Impeccable finish review, whole site (2026-12-13):** shipped `impeccable-finish-reviewer` run on home + kit, collection, product, Armory, Inventory, cart drawer and the secondary templates; fixes applied and re-scored over up to four Verdict Passes. Captures in `.impeccable/review/<surface>/`. Final dispositions: collection **ship**, cart drawer **ship**, secondary templates **ship**; home, product, Armory, Inventory **fix** with only the user items below left open.
- Rarity frames: the grey default is gone sitewide (`:root` carries the common fallback; elements no longer override `[data-rarity]`).
- Product metafields (2026-12-13): `custom.flavor_text` and `custom.item_stats` defined and filled on all 29 products. Flavor came in via `metafields-import.csv`; the product CSV import skips JSON metafields, so item stats were entered per product in the bulk editor (`/bulk/product?edit=metafields.custom.item_stats&ids=…`). Edit them there or on each product's Metafields panel.
- Finish-review fixes pushed to the store on 2026-12-13 (#192240517231 is the **live** theme; pushes need `--allow-live`).
- Digits: a Silkscreen digit subset (`assets/silkscreen-digits.woff2`, OFL, advance narrowed to 625/1000) sits first in `--font-display`, so every number on the site is legible. Pixelify ligatures are off (they drew "fl"/"fi" as an A).

- Decisions closed and pushed (2026-12-13):
  - **Home menu:** keep "Browse the loot" → /collections/all. `new-arrivals` stays deleted, and the hero schema defaults now match.
  - **Patch notes:** the fallback blocks name only real catalog items.
  - **Product page note:** reads the free-shipping threshold from Theme settings → Cart ("Free shipping on orders over ₱2,500."). The block has a toggle to hide it. The unverifiable "Ships from the Guild hall in 2–4 days." line is gone.
  - **Announcement:** "Free shipping over ₱2,500 at the Summit." fits on one line at 390px.
  - **Set counting:** stays per unit, matching the admin automatic discounts (see `docs/design/PRODUCT.md`). Distinct-piece sets would need a Discount Function, a possible Part 2 item.
  - **Direction-contract seeds:** the provenance note for Armory and Inventory is accepted as is. No action.
  - Removed an unused `glyph` assign in `sections/patch-notes.liquid`, so `shopify theme check` reports 0 offenses.

## Reviewer pass (2026-12-14)
A reviewer checked the live store at 1440×900 and 375×812. Fixed and pushed:
- [x] **Content hidden until scrolled (#1):** the theme has no scroll-reveal. The blank cards were lazy images not yet loaded in a full-page capture. Every image slot (relic cards, Inventory bag, drawer) now shows a rarity-tinted gem glyph under the image, so an unloaded slot reads as an empty slot on purpose. `loading="lazy"` kept. Without JS the recommendations fallback hides instead of leaving a gap. Audited every `opacity: 0` / `fill-mode: both`: all JS-gated (`.no-js`, `.is-fresh`) and covered by the reduced-motion rule.
- [x] **Inventory Item list (#2):** layout A from the decision page (`.impeccable/decision-payload-inventory-list.json`): an always-visible list under the bag with thumbnail, name, size, stepper, line price with the set-bonus discount, and Remove. The list's inputs are the only `updates[]`, so without JS it's a plain `/cart` form with Update; the detail panel shows the quantity as text then. Same `cart.js` logic as the detail panel; errors show in the row that changed. Phones: bag → list → detail → summary.
- [x] **`/collections/all` (#3):** title "The Loot Table", subtitle "Every relic from every floor", breadcrumb and `<title>` via `collections.all.*` locale strings. Nothing to rename in admin (the "all" collection is automatic).
- [x] **Mobile header (#4):** wordmark sized per width (≤420, ≤374, ≤359px; the pip hides below 360), ≥12px gaps; measured ≥19px wordmark-to-search gap at 320/360/375/414.
- [x] **Lore font (#5):** `--font-lore` now points at Alegreya Sans (`--font-body`); `.lore`, class-card lore and bounty subtitles use it. Contrast 5.2–7.8:1.
- [x] **Small fixes (#6):** screen-reader names read naturally ("Take the Vanguard bounty", "Remove … from inventory", "Details for …"); drawer looted card is compact under 900px tall (price on the stepper row, single-line meta), Check out stays visible. "HundredFold" appears nowhere in the theme or locales, and the live footer already reads "Hundredfold". The 404 footer cut-off didn't reproduce: the full footer renders at 320–1440px.

## Still to do

### Verify (later)
- [ ] Hundredfold is the published theme (confirmed 2026-12-13). Still confirm Theme settings → Set bonus → Armory page is set to "The Armory". Until it's set, the bounty and Complete-the-set links fall back to class collections.
- [ ] Run a **real test checkout** with a full class set to confirm the set bonus survives to payment (only the cart was tested).
- [ ] Mobile pass on the live theme (store is password-protected; checked locally at 390px: Armory dock, 6×4 Inventory bag, hero menu).

## Working rules
- Edits made in the theme editor (Customize) live on the store copy. **Pull before pushing:**
  `shopify theme pull --theme 192240517231` (from `theme/`), then push.
- If the set bonus % or piece count changes, change both the 4 automatic discounts in admin **and** Theme settings → Set bonus.
- Commit only when asked.
