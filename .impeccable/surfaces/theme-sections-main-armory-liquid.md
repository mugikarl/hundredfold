---
version: 1
slug: "theme-sections-main-armory-liquid"
primary_target: "theme/sections/main-armory.liquid"
related_targets: ["theme/assets/armory.js","theme/assets/section-armory.css"]
---

# Surface: The Armory (Equip Your Climber)

Mode: Operate. Fans pick a class, equip up to 6 class pieces (one per slot), see the set bonus unlock at the threshold (settings.set_bonus_threshold, default 4 → settings.set_bonus_percent, default 15%), and add the loadout to the cart in one action. The discount itself is an automatic discount in Shopify admin; the page only previews it.

Constraints: no JS → each class panel works as a plain /cart/add form; strings in locales; pixel font for UI and Alegreya only for lore; reduced motion respected.

## Direction contract
THESIS: an RPG equipment screen, not a product list. The climber stands centre stage ringed by six sockets; the satchel below holds the class's gear. Refuses the category default of a bundle-builder checklist beside a total.
OWN-WORLD: the existing Hundredfold kit (ash stone, gold-rimmed riveted windows, inset slots, rarity frames, torch-amber primary), tinted per class accent; the climber sprite and layer SVGs at 6x, pixelated.
STORY: the visitor picks their class, clicks satchel pieces and watches them snap onto the climber and into their sockets, sees the meter cross the 4 notch, then adds the whole loadout to the Inventory.
FIRST VIEWPORT: heading "Equip your Climber" left, class tabs right. A wide class-tinted window: 3 sockets left (Head, Body, Cloak), climber in a slot frame centre, 3 sockets right (Weapon, Trinket, Companion). Right column: set meter (6 pips, notch at threshold), bonus line, loadout total, "Add loadout to cart" primary. The satchel row begins at the fold.
FORM: Sockets and Satchel, dealt lead (position 4 of 7). seed: fa1dea6de4ce0364
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
