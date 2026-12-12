---
version: 1
slug: "theme-sections-main-collection-liquid"
primary_target: "theme/sections/main-collection.liquid"
related_targets: ["theme/sections/collection-banner.liquid","theme/snippets/facets.liquid"]
---

# Surface brief: Collection page (loot table)

Scope: templates/collection.json (collection-banner + main-collection + facets). Mode: Operate. Audience: players hunting class/tier gear. Task: narrow the tier's loot and open an item.
Constraints: inherits the home kit (theme-sections-spire-hero-liquid brief): one --px grid, notched gold-rim windows, inset slots, bevel buttons, Pixelify for all UI, Alegreya only for lore lines; Shopify storefront filtering via GET form; works without JS; AA; reduced motion.

## Direction contract
THESIS: The collection is the tier's loot table, read from Legendary down. Refuses the generic side-rail filter grid that hides rarity in a badge.
OWN-WORLD: Slim riveted tier sign tinted with the tier accent (emblem in a slot, floors range in tier colour, pixel title with hard shadow, one lore line, count). Rarity bands: diamond gem + RARITY · n + a 1-unit rule in the rarity colour. Relic cards with rarity frames, standard filter/sort controls in kit chrome.
STORY: A Climber lands on the Ashen Forge, sees what's legendary first, filters to their class with one button, and opens an item.
FIRST VIEWPORT: Header; tier sign strip full width; toolbar row: ember "Filter (n)" button opening a left drawer of filter groups, active chips + Clear all, Sort select right; then the first rarity band and 5-up cards (4 at 1100, 3 at 750, 2 on phones).
FORM: Loot Table by Rarity, position 3 of my grounded list (dealt lead), seed:8e11b7079c273b1c. Bands render only under the default "rarity" sort (best-selling/manual collection order grouped by rarity tag); any explicit price/title/date sort collapses to one grid. Signature interaction: filter drawer unfolds stepped, grid re-renders in place via Section Rendering API.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
