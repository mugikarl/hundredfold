# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Shopify Online Store 2.0 theme, written from scratch (not a Dawn fork): Liquid, plain CSS, and vanilla JS custom elements loaded with `defer`. No frameworks, no build step, no jQuery. It must pass `shopify theme check` with zero errors. Dev store: hundredfold-yzyjaqrc.myshopify.com.

## Users

The primary users are existing players of *Hundredfold*, a fictional, hugely popular 2D pixel-art medieval RPG. They know the lore, identify with a class (Vanguard, Arcanist, Warden, Chaplain), and shop for gear that signals their class and how far they've climbed. Gift buyers and newcomers are secondary. Lore language leads, and plain shopping labels always sit next to it.

## Product Purpose

Hundredfold is the official merch shop. It sells apparel, plushies, pins, vinyl, an art book, deskmats, keycaps, and a replica lantern. Success means fans find their class/tier gear fast, build bundles, and check out without confusion.

## Positioning

The shop is shaped like the game's own systems. Collections are the Spire's floor tiers. Product grids are loot tables with rarity. The cart is an inventory screen. "Equip Your Climber" is an RPG equipment screen where equipping a 4+ piece class set unlocks a set-bonus discount.

## Operating Context

Lore: the Spire, a 100-floor iron-and-stone tower over the kingdom of Varrow. Climbers belong to the Climbers' Guild. Floor tiers:
- Verdant Halls (1–25, green)
- Sunken Archive (26–50, teal)
- Ashen Forge (51–75, orange)
- Frostcrown (76–99, pale blue)
- Summit (100, gold, "???")

Mascot: Pip, a lantern-wisp who appears in empty states, the 404 page, and loading moments.

## Capabilities and Constraints

- Products carry tags `slot:*`, `class:*`, `rarity:*`, and `floor:*`, plus metafields `custom.sprite_layer`, `custom.item_stats`, and `custom.flavor_text`.
- Cart actions go through the AJAX Cart API. Core shopping must work without JS.
- Store currency is PHP (₱). The default free-shipping threshold is ₱2,500 and can be changed in theme settings.
- Strings live in locales. Images use `image_url`/`image_tag`.
- Set bonus counts **units**, not distinct pieces: 4 items of one class (3 of the same hoodie plus a beanie counts) unlock 15% off. This matches the store's native automatic discounts, so the theme's meters and the checkout total agree. Requiring 4 distinct pieces would need a Shopify Discount Function, since automatic discounts can't express it.

## Brand Commitments (binding, from the brief)

- All names are original. Never reference a real game, anime, or IP.
- Tone: an in-game guild notice that is medieval, adventurous, and a little playful. Clarity is never sacrificed: buttons say "Add to cart", with flavor text placed nearby.
- Aesthetic: a pixel-art medieval UI with parchment panels, iron-riveted frames, torchlight glow, and stone textures. It should read as "a polished in-game menu", not a cluttered retro gimmick.
- Type: a pixel display face for headings (Pixelify Sans or Silkscreen, OFL, self-hosted). Body text uses a highly legible serif or humanist sans (Alegreya / Alegreya Sans).
- Palette: a dark stone background, parchment surfaces, iron gray, and torch amber as the primary accent, plus one accent per floor tier.
- Pixel art is original, hand-written SVG. Motion is subtle and purposeful (torch flicker, panel unfold, equip snap) and always respects reduced motion.

## Evidence on Hand

There are no real product photos, reviews, or sales figures. The sample catalog (products.csv) is synthetic and labeled as such. Do not invent testimonials, press, or player counts.

## Product Principles

1. The shop speaks the game's language but never hides the shopping action.
2. Systems over decoration: tiers, rarity, slots, and sets organize real browsing.
3. Reward completion: bundles, set bonuses, and floor progress make buying more feel like climbing.
4. Works for everyone: mobile-first, keyboard-friendly, and readable at length.

## Accessibility & Inclusion

WCAG AA contrast, semantic HTML, visible focus, ARIA where needed, `prefers-reduced-motion` respected everywhere, and progressive enhancement without JS.
