---
version: 1
slug: "theme-sections-main-cart-liquid"
primary_target: "theme/sections/main-cart.liquid"
related_targets: ["theme/assets/cart.js","theme/assets/section-cart.css"]
---

# Surface: The Inventory (cart page)

Mode: Operate. Climbers review what they're carrying, change quantities, see Floor Progress (free shipping threshold) and class set progress (set bonus), then check out. Must work without JS (Shopify cart form with updates[] and remove links).

## Direction contract
THESIS: the cart is a game backpack, square rarity-framed slots in a fixed grid with empty slots showing the room left. Refuses the category default of a stacked line-item table.
OWN-WORLD: existing Hundredfold kit: riveted gold-rim windows on ash stone, inset slots, rarity frames with checker plates, torch-amber primary, tier colours on the Floor Progress bar, class accents on set meters.
STORY: the visitor sees their haul as a bag, selects a slot to inspect and adjust it, reads how far they are up the Spire (shipping) and toward a set bonus, then checks out.
FIRST VIEWPORT: "Inventory" heading with "n of 24 slots used". Left: backpack window, 6-column grid of 96px slots, filled ones rarity-framed with quantity badges, the selected one outlined in ember. Right column: selected item panel (rarity · slot, title, variant, quantity stepper, line price, remove), then summary panel (Floor Progress, set bonus meters, subtotal, Check out).
FORM: Backpack Grid, dealt (position 2 of 7). seed: aea66450856f07ef
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
