# Drop Planner surfaces brief (Operate, code-led)

## Decision log (2026-12-14, Impeccable decision pages)
Sketches are in `.impeccable/decision/`. Each is the composition to build against; build in Polaris web components.
1. **Dashboard → Calendar first** (`dashboard-calendar.html`).
   - Top: a 30-day drop Gantt with a Today line, status colours and alert counts on each bar.
   - Below: Needs attention (7 cols) beside a compact class-set grid (5 cols).
2. **Score breakdown → Points earned** (`score-points.html`).
   - Inline expansion under the item row in drop detail.
   - Five factor rows: name, input in plain words, a bar as wide as the factor's weight filled to its strength, and "25.5 of 30".
   - Right column: the score, plus a note on where points were missed.
3. **Set health → Class cards** (`sets-cards.html`).
   - Four cards: class, status badge, "n of 6 slots well stocked", and six slot rows (slot, item, stock badge).
   - The dashboard keeps its compact grid; the cards are the full view.
4. **Drop form items → Grouped by slot** (`form-slots.html`).
   - A set-completeness banner per class, then rows for the six Armory slots, each with cap and preorder controls inline.
   - Guild-wide (classless) items go in a final "Guild-wide" group.
   - Overlap errors sit on the variant's row.

## Direction contract
- **THESIS:** A drop planner that speaks the store's own mechanics (time windows, Armory slots, set bonus). It refuses the generic KPI-tiles-plus-table admin dashboard.
- **OWN-WORLD:** The standard Shopify admin (Polaris tokens, badges, cards). Colour does real work only: tier and status tones, red Today line, red-outlined blocking slots. No custom fonts or palette.
- **STORY:** The owner opens it, sees when drops run and what's burning, acts (acknowledge, restock, fix a slot), and leaves. Planners drill into drop detail and use the points breakdown to see why a score is what it is.
- **FIRST VIEWPORT:**
  - Dashboard: page header with Recalculate and Create drop, then the full-width 30-day calendar card, then the attention list and set grid.
  - Primary action: Create drop, top right.
  - Signature move: the drop calendar with live alert counts on each bar.
- **FORM:** Calendar first, dealt lead (position 6 of 7 in the ranked list). seed: none (unavailable).
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
