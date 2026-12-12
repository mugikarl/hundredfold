---
name: Hundredfold
description: Official merch of the Climbers' Guild, sold from a pixel-art title screen.
colors:
  ash-stone: "#26241f"
  deep-stone: "#1d1b17"
  raised-stone: "#302d27"
  fog: "#4a463e"
  outline: "#1a1815"
  bone: "#e6dcc6"
  faded-bone: "#b9ae98"
  vellum: "#e6dcc6"
  ink: "#2a241c"
  aged-gold: "#b8975a"
  iron: "#8f897c"
  torch-amber: "#d9822b"
  on-torch-amber: "#1d1712"
  wound-red: "#f0a08a"
  tier-verdant: "#8fb46a"
  tier-archive: "#5fb3a8"
  tier-forge: "#e5823a"
  tier-frost: "#aed2e4"
  tier-summit: "#ddb94f"
  rarity-common: "#a8a294"
  rarity-uncommon: "#86b86f"
  rarity-rare: "#6ea9de"
  rarity-epic: "#b98ae0"
  rarity-legendary: "#e6a83e"
  class-vanguard: "#c95a4a"
  class-arcanist: "#a383e6"
  class-warden: "#c49a6c"
  class-chaplain: "#efe0b0"
typography:
  display:
    fontFamily: "Hundredfold Digits, Pixelify Sans, ui-monospace, system-ui, sans-serif"
    fontSize: "clamp(2.75rem, 1.8rem + 3.6vw, 4.75rem)"
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: "0.01em"
    fontFeature: "\"liga\" 0, \"clig\" 0"
  headline:
    fontFamily: "Hundredfold Digits, Pixelify Sans, ui-monospace, system-ui, sans-serif"
    fontSize: "clamp(2.125rem, 1.6rem + 2vw, 3.25rem)"
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: "0.01em"
    fontFeature: "\"liga\" 0, \"clig\" 0"
  title:
    fontFamily: "Hundredfold Digits, Pixelify Sans, ui-monospace, system-ui, sans-serif"
    fontSize: "clamp(1.375rem, 1.2rem + 0.6vw, 1.625rem)"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "0.01em"
    fontFeature: "\"liga\" 0, \"clig\" 0"
  ui:
    fontFamily: "Hundredfold Digits, Pixelify Sans, ui-monospace, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 500
    lineHeight: 1.5
    fontFeature: "\"liga\" 0, \"clig\" 0"
  prose:
    fontFamily: "Alegreya Sans, Gill Sans, Segoe UI, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.65
  label:
    fontFamily: "Hundredfold Digits, Pixelify Sans, ui-monospace, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0.06em"
    fontFeature: "\"liga\" 0, \"clig\" 0"
  badge:
    fontFamily: "Hundredfold Digits, Pixelify Sans, ui-monospace, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0.06em"
    fontFeature: "\"liga\" 0, \"clig\" 0"
rounded:
  none: "0px"
spacing:
  px-mobile: "3px"
  px-desktop: "4px"
  sp-1: "0.25rem"
  sp-2: "0.5rem"
  sp-3: "0.75rem"
  sp-4: "1rem"
  sp-5: "1.5rem"
  sp-6: "2rem"
  sp-7: "3rem"
  sp-8: "4rem"
  sp-9: "6rem"
  gutter: "clamp(1rem, 0.5rem + 2.5vw, 3rem)"
  section-gap: "clamp(3.5rem, 2rem + 6vw, 7rem)"
components:
  button-primary:
    backgroundColor: "{colors.torch-amber}"
    textColor: "{colors.on-torch-amber}"
    typography: "{typography.ui}"
    rounded: "{rounded.none}"
    padding: "0.65rem 1.4rem"
    height: "3rem"
  button-ghost:
    backgroundColor: "{colors.fog}"
    textColor: "{colors.bone}"
    rounded: "{rounded.none}"
    padding: "0.65rem 1.4rem"
    height: "3rem"
  button-quiet:
    textColor: "{colors.bone}"
    rounded: "{rounded.none}"
    padding: "0.65rem 0"
    height: "2.75rem"
  button-small:
    padding: "0.5rem 1rem"
    height: "2.75rem"
  button-disabled:
    backgroundColor: "{colors.raised-stone}"
    textColor: "{colors.faded-bone}"
  input:
    backgroundColor: "{colors.deep-stone}"
    textColor: "{colors.bone}"
    typography: "{typography.ui}"
    rounded: "{rounded.none}"
    padding: "0.6rem 0.9rem"
    height: "3rem"
  window:
    backgroundColor: "{colors.raised-stone}"
    textColor: "{colors.bone}"
    rounded: "{rounded.none}"
  window-vellum:
    backgroundColor: "{colors.vellum}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
  slot:
    backgroundColor: "{colors.deep-stone}"
    rounded: "{rounded.none}"
  badge:
    backgroundColor: "{colors.deep-stone}"
    textColor: "{colors.bone}"
    typography: "{typography.badge}"
    rounded: "{rounded.none}"
    padding: "0.1rem 0.55rem"
  pagination-item:
    backgroundColor: "{colors.deep-stone}"
    textColor: "{colors.faded-bone}"
    height: "2.75rem"
  pagination-item-current:
    backgroundColor: "{colors.torch-amber}"
    textColor: "{colors.on-torch-amber}"
---

# Design System: Hundredfold

## Overview

**Creative North Star: "The Title Screen"**

The store opens like the game. Every piece of chrome that is not reading text is drawn on one pixel grid: windows with notched corners and a gold rim, bevelled ember buttons that push down one unit, inset slots where items sit, two-tone dither in place of soft fades, and hard pixel drop shadows. The shop speaks the guild's language (Inventory, Armory, Floors, Patch Notes) while every shopping action stays plainly labelled.

The world is the Ashen Reliquary at dusk: ash stone, bone text, aged gold frames and one torch-amber action colour. Item rarity, floor tier and class each own a small accent family that is applied through data attributes, never painted ad hoc. The system was built to refuse the dark-luxe storefront template with pixel stickers pasted on: hairlines, blur, rounded cards and smooth gradients in chrome all read as that template and are absent.

Theme settings own every colour (Shopify `settings_schema.json` defaults below). Merchants may retune the palette; the structure, the pixel unit and the rules here do not move.

**Key Characteristics:**
- One pixel unit (`--px`: 3px under 990px, 4px from 990px) sizes every rim, bevel, rule, focus ring and shadow.
- Notched gold-rim windows with iron rivets; inset slots; ember bevel buttons; hard offset shadows with zero blur.
- Square corners everywhere; no hairlines, no blur, no smooth gradients in chrome.
- Pixelify Sans for all UI and lore, Silkscreen digits, Alegreya Sans only for long reading.
- Rarity, tier and class accents arrive through `data-rarity`, `data-tier` and `data-class`.
- Authored pixel SVGs replace typed glyphs; motion steps.

## Colors

A warm, low-lit stone palette with bone text, gold metalwork and a single torch-amber for action; game-state colours (rarity, tier, class) are the only saturated hues.

### Primary
- **Torch Amber** (#d9822b): primary buttons, the current pagination page, selection highlight, caret, focus rings, hover text on links and quiet buttons, the title-menu cursor. Text on it is **On Torch Amber** (#1d1712).

### Secondary
- **Aged Gold** (#b8975a): window rims, link underlines, breadcrumb pips, patch version plates, the title-screen readout. On vellum it darkens to a gold ink (`color_darken: 22`).
- **Iron** (#8f897c): rivets and the end caps of the riveted rule.

### Neutral
- **Ash Stone** (#26241f): page background.
- **Deep Stone** (#1d1b17): the inside of every inset (slots, inputs, qty, pagination, badge ground, scrollbar track).
- **Raised Stone** (#302d27): window surface. **Surface 2** is derived at runtime (raised stone mixed 55% with fog) for slot rims, ghost-button ground and table rules.
- **Fog** (#4a463e): bevel highlight inside insets, dither ink, scrollbar thumb.
- **Outline** (#1a1815): the dark pixel outline around windows and buttons, the 1-unit heading shadow.
- **Bone** (#e6dcc6) and **Faded Bone** (#b9ae98): primary and secondary text on stone.
- **Vellum** (#e6dcc6) and **Ink** (#2a241c): parchment windows for lore, letters and product descriptions; ink muted is ink mixed 72% toward vellum.
- **Wound Red** (#f0a08a): form errors and "removed" patch notes.

### Game-state accents
- **Rarity**: Common #a8a294, Uncommon #86b86f, Rare #6ea9de, Epic #b98ae0, Legendary #e6a83e. `[data-rarity]` sets `--rarity`; `:root` falls back to Common so any frame outside a rarity context still renders.
- **Floor tiers**: Verdant Halls #8fb46a, Sunken Archive #5fb3a8, Ashen Forge #e5823a, Frostcrown #aed2e4, The Summit #ddb94f. `[data-tier]` sets `--tier`; the Floor Progress bar paints all five in fixed quarters.
- **Classes**: Vanguard #c95a4a, Arcanist #a383e6, Warden #c49a6c, Chaplain #efe0b0. `[data-class]` and `[data-class-tab]` set `--class-accent` (hard-coded in base.css, not theme settings).

### Named Rules
**The One Torch Rule.** Torch amber is the only action colour. If something is clickable and primary, it is amber; nothing decorative is amber.

**The Attribute Accent Rule.** Rarity, tier and class colours are never written onto a component directly; the component reads `var(--rarity)`, `var(--tier)` or `var(--class-accent)` and the nearest `data-*` attribute decides the hue.

## Typography

**Display / UI Font:** Pixelify Sans (500 to 600), stacked behind "Hundredfold Digits", a Silkscreen subset covering U+0030 to U+0039 only, with ui-monospace and system-ui fallbacks. Every UI string, heading, price, badge and line of lore uses it.
**Prose Font:** Alegreya Sans (400 and 700), used only in `.rte` and `.prose`: product descriptions, articles and page bodies.

Digits come from Silkscreen because Pixelify's 5 reads as an S or an 8; the subset's advance is narrowed to 625/1000 so numerals sit in Pixelify's rhythm. Ligatures are switched off on `body` (`font-variant-ligatures: none`, `"liga" 0, "clig" 0`) because Pixelify's fi/fl ligature draws an A-like shape. Prices and counters add `tabular-nums lining-nums`.

### Hierarchy
- **Display** (600, clamp 2.75rem to 4.75rem, line-height 1.05, +0.01em): h1 and the page hero.
- **Headline** (600, clamp 2.125rem to 3.25rem, 1.05): h2 and page-header titles, always carrying a 1-unit hard outline shadow on stone (dropped on vellum).
- **Title** (600, clamp 1.375rem to 1.625rem, 1.15): h3, window titles; h4 is 1.25rem at 1.2.
- **UI** (500, 1.125rem, 1.5): body text, lore (`.lore` in faded bone), buttons at 1.25rem/600.
- **Prose** (Alegreya Sans 400, 1.125rem, 1.65, max 68ch): long reading only; its inner headings switch back to Pixelify.
- **Label** (500, 1rem, +0.06em, uppercase): footer column headings and small UI captions. Badges are the same at 0.9375rem, the smallest pixel size allowed.

### Named Rules
**The Pixel Voice Rule.** If a reader scans it, it is Pixelify. Alegreya appears only where someone reads a paragraph through.

**The 15px Floor Rule.** No pixel text is set below 0.9375rem (15px); smaller Pixelify breaks into noise.

## Layout

Content sits in `.page-width` (theme setting, default 1320px, plus a fluid gutter of clamp 1rem to 3rem); `.page-width--narrow` caps at 52rem. Sections are separated by a fluid section gap (clamp 3.5rem to 7rem). Spacing follows a rem scale from 0.25rem to 6rem (`--sp-1` to `--sp-9`); chrome geometry (rims, ticks, rivet offsets, cursor sizes) is always a multiple of `--px`, never a rem.

Breakpoints observed: 750px (card grid 2 to 3 columns), 990px (`--px` 3 to 4, hero triptych collapses below), 1100px (4-column card grid), 1280px (home triptych stacks below). Product grids gap at 3rem rows by 1.5rem columns. A section head is a wrapping flex row: heading block (max 44rem) left, actions right, aligned to the baseline end.

## Elevation & Depth

Depth is built from stacked, zero-blur `box-shadow` rings measured in `--px`, never from blur or translucency. Surfaces lift with a hard offset drop shadow; insets sink with a dark top-left and a fog bottom-right edge.

**Shadow Vocabulary:**
- **Window**: a 1-unit rim, a 2-unit outline with notched corners (the four diagonal outline pixels), an inner bevel (fog top-left, deep stone bottom-right) and a 3-unit drop at `rgba(0,0,0,0.42)`.
- **Button**: a 1-unit outline, inner bevel from amber mixed with light and dark, and a 2.5-unit drop at `rgba(0,0,0,0.5)` that shrinks to 1.5 units while pressed.
- **Inset slot**: outline top-left, fog bottom-right, a 1-unit surface-2 ring outside.
- **Heading shadow**: `--px --px 0` in outline on h2 and page titles.
- **Drawer edge**: gold then outline rings on the open side, 5-unit drop.

### Named Rules
**The Zero Blur Rule.** Every shadow's blur radius is 0. A soft shadow or `backdrop-filter` anywhere in chrome is a defect.

**The One Unit Rule.** Every rim, bevel, outline, rule and focus ring is `var(--px)` or a whole multiple of it; a 1px line in chrome is a hairline and does not belong.

## Shapes

All corners are square (`border-radius: 0`). Roundness is never implied with radius; windows get their notched corners by leaving the four diagonal outline pixels to sit inside the outer ring. Rules are riveted bars (2 units tall, iron end caps, a 1-unit surface-2 bar). Dither is a 2-tone `repeating-conic-gradient` checker at 2 units square, used for fog bands, the drawer overlay and the relic-card ground (rarity at 12% over deep stone).

Icons and glyphs are authored pixel SVGs with `shape-rendering: crispEdges`: the 16x16 icon set, the 12x12 slot silhouettes (head, body, cloak, weapon, trinket, companion), the 5x5 patch marks, the 4x7 title-menu cursor and the 5x3 scroll cue arrow. Raster art renders with `image-rendering: pixelated`.

### Named Rules
**The Drawn Glyph Rule.** Arrows, cursors, checks, gems and slot marks are drawn on a pixel grid as SVG or CSS boxes. Typed Unicode glyphs (▶, ✓, ★, →) never stand in for them.

## Components

### Buttons
Bevelled blocks that push down one unit.
- **Primary** (`.btn`): torch amber, on-amber text, Pixelify 600 at 1.25rem, min height 3rem, padding 0.65rem 1.4rem. Hover (fine pointers) runs a stepped torch flicker; active translates down 1 unit and swaps the bevel.
- **Ghost** (`.btn--ghost`): surface-2 ground, bone text, ember text on hover; on vellum it takes a parchment ground with ink text.
- **Quiet** (`.btn--quiet`): no ground or shadow, gold 2px underline, ember on hover.
- **Small** (`.btn--small`): 2.75rem min height, 1.125rem type. **Block** fills its row.
- **Disabled**: raised stone ground, faded bone text, no flicker. **Busy**: label hidden, three stepped pixel dots.

### Windows
Notched gold-rim panels (`.window`, `.frame`) with an optional pair of iron rivets (`--rivets`) at the top corners. **Vellum** (`.vellum`) swaps to parchment, ink text, a tan rim and drops heading shadows; used for lore, item descriptions and the footer letter.

### Inset slots and inputs
Where items and values sit: `.slot`, `.input`, `.select`, `.textarea`, `.qty`, pagination items and thumbnail slots share one inset recipe on deep stone. Focus on a field turns its outer ring torch amber. Selects use a drawn gold pixel chevron.

### Relic card
The product card is an item slot: a square plate with a rarity-tinted dither ground, a rarity outer ring, then an outline ring. Below it: Pixelify title (1.25rem/600), price and rarity badge. Hover lifts the plate 1 unit, reveals the alternate image in two steps and turns the title ember. Keyboard focus rings the plate in ember 3 units out.

### Badges and rarity gem
`.badge` is a deep-stone pixel tag in uppercase label type with a 0.75-unit currentColor ring. `.rarity-badge` colours itself from `--rarity` and leads with a CSS-drawn diamond gem.

### Floor Progress and set meters
Floor Progress is a segmented track in the five tier colours that fills with `steps(12)`, with a pixel climber riding the fill. Set meters are rows of inset ticks that fill with the class accent; the newest tick is ringed in ember and a complete set turns its text legendary.

### Title menu (signature)
The home hero's riveted menu window: rows in Pixelify at the large title size, a drawn amber cursor resting on the primary row and jumping to whichever row is hovered or focused, with a stepped 1-unit nudge. NEW tags are amber blocks; counts are inset surface-2 chips.

### Focus
Global `:focus-visible` is a 1-unit torch-amber outline offset 1 unit; on vellum the ring turns ink.

## Do's and Don'ts

### Do:
- **Do** size every rim, bevel, outline, shadow offset and focus ring from `var(--px)` (3px under 990px, 4px from 990px).
- **Do** build depth from stacked zero-blur `box-shadow` rings: window, button and inset recipes from base.css.
- **Do** set every UI string, heading, price and line of lore in Pixelify Sans via `--font-display`, so digits come from the Silkscreen subset.
- **Do** keep Alegreya Sans inside `.rte` and `.prose` for paragraphs and long descriptions.
- **Do** colour rarity, tier and class elements through `data-rarity`, `data-tier` and `data-class` and the `--rarity`, `--tier` and `--class-accent` variables.
- **Do** draw arrows, cursors, marks and slot silhouettes as crisp-edged pixel SVGs.
- **Do** animate with `steps()` timing, and wrap movement in a `prefers-reduced-motion: reduce` override that stops it while keeping colour and light changes.
- **Do** keep primary actions labelled in plain shopping words ("Add to cart") with flavour text beside them, not instead of them.

### Don't:
- **Don't** use `border-radius`, 1px hairline borders, blur, `backdrop-filter` or smooth gradients in chrome.
- **Don't** place eyebrow or kicker labels above headings; a heading stands on its own.
- **Don't** type Unicode glyphs (▶, ✓, ★, →, ×) as icons or cursors.
- **Don't** re-enable ligatures or set pixel text below 0.9375rem.
- **Don't** introduce a second action colour beside torch amber, or hard-code a rarity, tier or class hue onto a component.
- **Don't** use system or serif display faces for headings; Pixelify is the only display voice.
