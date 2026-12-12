---
version: 1
slug: "theme-sections-main-product-liquid"
primary_target: "theme/sections/main-product.liquid"
related_targets: ["theme/sections/complete-the-set.liquid"]
---

# Surface brief: Product page (inspect window)

Scope: templates/product.json (main-product + complete-the-set). Mode: Operate. Audience: players choosing a size and buying; gift buyers. Task: inspect, choose variant, Add to cart.
Constraints: inherits the home kit; Pixelify UI, Alegreya for lore/description; variant select works without JS; cart via AJAX with `cart:added` for the Stage 5 drawer; AA; reduced motion.

## Direction contract
THESIS: The product page is the game's item-inspect screen: the item in one big rarity-framed slot, its numbers in a stats panel. Refuses the bare image-left/text-right template with stats buried in tabs.
OWN-WORLD: Large stage with the rarity frame and checker ground, thumbnails as inventory slots (ember rim on current). Riveted buy window: rarity gem + slot/class tag chips, pixel title with hard shadow, price, italic Alegreya flavor line, size slots (struck when sold out), inset qty + ember Add to cart. Separate riveted Item Stats window: segmented 10-pip meters in rarity colour, then label/value rows; tier name in tier colour.
STORY: A Vanguard player sees the hoodie is Rare, reads Warmth 8/10, picks M, adds to cart in seconds, then scrolls into the lore and "Complete the Vanguard set".
FIRST VIEWPORT: Breadcrumb; left ~620px stage + 4 thumbnail slots; right buy window then Item Stats window starting above the fold. Below: lore on vellum, then Complete the set (4 relic cards + Armory hint). Phones: stage, thumbs row, buy window, stats, lore.
FORM: Inspect Window, position 3 of my grounded list (dealt lead), seed:83b99b511aff9985. Signature interaction: Add to cart "equip snap": button steps to "Added to your inventory ✓" for 1.2s; thumbnail slots move the stage with arrow keys.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
