# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: the Hundredfold merchant, planned for "owner first". A small-store owner checks in once or twice a day to see what needs attention, acts on it, and leaves. The same person, or an ops planner, also runs longer planning sessions: setting up drops, comparing them, and editing caps and preorders. Quick check-ins lead the design, and the depth for planning stays one click away.

Secondary (evaluation context): reviewers of the QTech take-home, who judge creativity, product thinking, UI/UX, code quality and architecture by installing the app on the dev store.

## Product Purpose

Drop Planner is an embedded Shopify Admin app for planning and watching limited merch drops and preorders. It answers three questions:

- Which drop items are in demand, and why (a weighted, explainable demand score)?
- Will stock last to the end of the drop, and how much should be reordered (projected sellout, restock recommendation)?
- Can shoppers still complete a 4-piece class set for the store's set bonus (set health per hero class)?

Success: the merchant notices a sellout, a stalled drop or a broken set before shoppers do, and acts.

## Positioning

The planner is built on the store's own mechanics, not generic inventory math:

- The theme's class-set bonus (4 units of one hero class) and its Armory loadout (one piece per slot: head, body, cloak, weapon, trinket, companion) define "set health".
- The store's tag scheme (`class:`, `slot:`, `rarity:`, `floor:`) defines what a product is.
- Restock recommendations round up to whole set-sized lots, because the discount counts units.

## Operating Context

- Runs inside the Shopify admin (desktop browser mainly). It must work, but is not optimized, in the Shopify mobile app.
- Used alongside Shopify's own Products, Orders and Discounts pages; the store theme's "Set bonus" settings and 4 automatic discounts.
- A 15-minute background recalculation keeps scores, set health and alerts current, with "Recalculate now" on demand.

## Capabilities and Constraints

- **Drops:** name, event, floor, launch/end window, items (variant, stock cap, preorder on/off with cap). Status: draft → scheduled → live → ended, or cancelled. Server-enforced. The same variant cannot sit in two overlapping active drops.
- **Demand score (0–100):** five weighted factors (sell-through, velocity, preorder pressure, event proximity, set pull). Weights are merchant-set and sum to 100. Tiers: Hot ≥ 75, Watch ≥ 50, Steady ≥ 25, Cold. Each score's factor breakdown is stored.
- **The score drives two actions equally** (confirmed): restock for hot items (quantity, projected sellout), and attention or promotion for cold or underperforming ones (trend, sell-through against the drop's elapsed time).
- **Alerts:** sellout risk, low stock, underperforming, preorder cap near, set at risk, set broken. Deduplicated and auto-resolved; staff can acknowledge or resolve.
- **Activity log** of every staff, system and webhook change, with before/after diffs.
- **Read-only Shopify scopes** (products, inventory, orders): recommendations are advisory; the merchant acts in Shopify.
- **UI:** Polaris web components inside App Bridge. Charts are the one exception (Recharts, themed to Polaris).
- **Terminology:** drop, event, floor (verdant, archive, forge, frost, summit), hero class (Vanguard, Arcanist, Warden, Chaplain), slot, rarity, set bonus, Armory.

## Brand Commitments

- Hundredfold is a fantasy "climb the Spire" merch store; the app's copy may use its terms (floors, classes, Armory).
- The app itself is admin software: it follows Shopify admin conventions rather than the storefront's look.

## Evidence on Hand

- Real catalog: 29 products in `../products.csv` (handles, tags, variants, prices).
- All sales, drops, stock levels and score history in the demo are synthetic (`npm run db:seed`), clearly labelled.
- There are no real sales figures, testimonials or press. Do not invent any.

## Product Principles

1. Say what to do, not just what happened: every alert and score points at an action (restock N, promote, fix slot X).
2. Explainable over clever: any number can be traced to its inputs ("Why this score?").
3. Quick check-in first: the most urgent thing is visible without scrolling or clicking; depth is one step away.
4. Advisory, never presumptuous: the app recommends; the merchant decides and acts in Shopify.
5. Honest data: synthetic demo data is labelled as such; empty and stale states say so plainly.

## Accessibility & Inclusion

Shopify admin baseline (WCAG 2.1 AA): color is never the only signal (tiers and statuses always carry text), keyboard reachable, labelled controls.
