---
version: 1
slug: "theme-sections-spire-hero-liquid"
primary_target: "theme/sections/spire-hero.liquid"
related_targets: ["theme/layout/theme.liquid"]
---

# Surface brief: Hundredfold storefront (home + theme-wide component kit)

Scope: whole theme; home is the first surface. Mode: Persuade (home); collection/product/cart/armory inherit the kit with Operate restraint.
Audience: existing Hundredfold players shopping class/tier gear. Action: Shop the drop / add to cart.
Constraints: Ashen Reliquary palette (ash stone, bone, aged gold, one ember); Pixelify for all UI + lore; Alegreya Sans upright only for long descriptions/page text; AA contrast; reduced motion; no-JS shopping.
User feedback driving this round: tower read as a sticker; modern hairline/blur chrome mixed with pixel art read as "too AI". Everything that is not reading text is drawn on one pixel grid.

## Direction contract
THESIS: The store opens like the game: a title screen whose main menu IS the storefront navigation. Refuses the dark-luxe hairline template with pixel stickers.
OWN-WORLD: One pixel unit (--px 4px desktop / 3px mobile). Notched-corner windows (gold rim, dark outline, inner bevel, iron rivets), bevelled ember buttons that push down 1 unit, inset slot boxes, dithered sky/fog bands in 2-tone checker, hard pixel drop shadows, no hairlines, no blur, no smooth gradients in chrome. Palette: #1d1b17 night, #3a3029 dusk, #5a3a22/#8f4a17 ember horizon, bone #e6dcc6, gold #b8975a, ember #d9822b.
STORY: A player recognises the Spire and the title screen instantly, reads "Official merch of the Climbers' Guild", and the ▶ cursor sits on "Shop the drop" — one click into new arrivals; the other menu rows are class, floors, armory, inventory. Scrolling down "climbs": quests, classes, floors, patch notes, each a pixel window.
FIRST VIEWPORT: Triptych inside the dusk vista. Citadel centred at an integer 2 px per art pixel (1 px on phones, 3 px on very tall screens), summit near the top, keel hanging over a dark cumulus bank behind it. Left gutter: HUNDREDFOLD stacked on two lines (HUNDRED / FOLD, gold top-light, hard shadow) with the subtitle beneath. Right gutter: the riveted menu window (▶ Shop the drop NEW + 4 rows, floor readout), aligned with the logotype on the middle floors. One cloud family (cumulus S–XL), dusk-lit clouds drift in front of the hull, dark ones roam and bank behind it. Hovering a set of floors opens its plaque inside that band. Below 1280px the three panels stack inside the vista: title, citadel, menu.
FORM: surface structure 1 of my grounded list "Triptych" (reroll 1 of seed:84ad38b68df1c635; user locked it after rejecting title + menu underneath the vista). Signature interaction: floor plaques open inside the hovered tier; the ▶ cursor jumps between menu rows; tiers light as you scroll.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
