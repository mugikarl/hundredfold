---
version: 1
slug: "theme-sections-cart-drawer-liquid"
primary_target: "theme/sections/cart-drawer.liquid"
related_targets: ["theme/assets/cart-drawer.js","theme/assets/section-cart-drawer.css"]
---

# Surface: Cart drawer (the Inventory, pocket size)

Mode: Operate. Slides in from the right after any add-to-cart (product form, Armory loadout) and from the header Inventory link. Climbers confirm what they just picked up, see how it moved their set and Floor Progress, adjust quantities, and check out or open the full Inventory. Without JS the header link goes to /cart. Not rendered on /cart itself.

## Direction contract
THESIS: the drawer opens on the loot you just picked up, like a game's loot pop-up, instead of a flat list of every line with the newest buried at the bottom.
OWN-WORLD: Hundredfold kit: ash stone panel with a gold edge, riveted gold-rim window for the looted card, rarity-framed checker slots, ember "LOOTED" tab, class-accent set ticks with the new tick ringed in ember, tier-coloured Floor Progress track, torch-amber Check out.
STORY: the climber sees what they just looted and which set it advanced, scans the rest of the bag, tweaks a quantity, and checks out or opens the full Inventory.
FIRST VIEWPORT: 480px right panel. Header row: "Inventory" + item count, close button. Looted window: 120px rarity slot left; rarity badge, slot · class, title, price, set ticks + "n more for x% off" right. "Also in your bag": 64px slot rows with title, variant, stepper, line price. Pinned footer: Floor Progress track + line, subtotal, full-width Check out, "View full Inventory" link + taxes note. Opened from the header with no recent add, the looted window shows the newest line under the label "Last looted".
FORM: Loot drop, position 3 of 6 (Slot list, Mini backpack, Loot drop, Grouped by set, Paper doll, Tabbed). seed:96f940cb7398d116
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
