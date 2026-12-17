# Decisions

Why things are the way they are, for both parts. Setup is in the [README](README.md).

---

## Part 1: the theme

**Store concept.** Hundredfold is the official merch shop for a fictional 2D pixel-art medieval RPG about climbing a 100-floor tower. The shop is built from the game's systems: floor tiers, loot tables, a cart laid out as an inventory, and the Set Builder with its class set bonuses.

- **Written from scratch, not a Dawn fork.** Liquid, plain CSS and vanilla JS custom elements loaded with `defer`, no build step. Every shopping path (product form, cart, Set Builder) is a real form that works without JavaScript; JS upgrades it to the AJAX Cart API.
- **The store's systems are the game's systems.** Floor tiers are collections, rarity drives the card frames, the cart is laid out as an inventory, the Set Builder as an equipment screen. Menus, buttons and messages use plain shopping words ("Cart", "Set Builder"); headings and lore stay themed.
- **Set bonus counts units, not distinct pieces.** Four items of one class unlock 15% off, so three of one hoodie plus a beanie count. That is exactly what Shopify's automatic discounts can express (a minimum quantity in a collection), so the theme's meters and the checkout total always agree. Requiring four _different_ pieces needs a Discount Function; we chose matching numbers over a stricter rule.
- **One source of truth, stated twice.** The bonus settings live in Theme settings → Set bonus, and the four automatic discounts must match them. Drop Planner's set-bonus check (below) exists because "keep these two in step by hand" is the kind of rule that drifts.
- **Legible numbers in a pixel font.** A Silkscreen digit subset sits first in the display font stack, so prices and counts stay readable; Pixelify's ligatures are off because they drew "fi"/"fl" as other glyphs.
- **Images never leave a hole.** Lazy images sit over a rarity-tinted gem glyph, so an unloaded slot reads as an empty inventory slot.

---

## Part 2: Drop Planner

### The product

Merch drops are planned on guesses: how much stock, which items, when to restock. Hundredfold adds a second failure mode: the class set bonus quietly stops working when any one slot of a set sells out, and nobody notices until a shopper can't complete a loadout. Drop Planner watches both. It scores demand per item, projects sellout, recommends restocks, tracks every class set's slots, and raises alerts that resolve themselves when the condition clears.

**Advisory, not automatic.** Restock numbers and alerts are recommendations; the merchant acts in Shopify. The one write scope exists for the demo seed (below), not for the app. An app that silently changes inventory or discounts needs far more trust than a first version has earned.

### Stack choices

| Choice                                              | Why                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **TypeScript pinned to `~6.0`**                     | typescript-eslint supports `<6.1`; a looser range would break lint on the next minor.                                                                                                                                                                                                                 |
| **Polaris web components, no custom component kit** | It is what the admin itself uses, so the app looks native inside it, and it is the supported App Home path. Custom CSS covers only what Polaris lacks: the drop calendar, the points breakdown, tables with inline detail, charts.                                                                    |
| **`polaris-2.js` pinned**                           | `@shopify/polaris-types@2` describes v2; the unversioned script could move under us.                                                                                                                                                                                                                  |
| **Recharts for the two charts only**                | Polaris has no chart component. Each chart has a hidden data table, and Drop detail is lazy-loaded so Recharts stays out of the first load.                                                                                                                                                           |
| **TanStack Query**                                  | Caching, retries (network and 5xx only, never 4xx) and invalidation after mutations, instead of hand-written fetch state.                                                                                                                                                                             |
| **Drizzle + MySQL 8, migrations committed**         | Typed queries with plain SQL migrations a reviewer can read.                                                                                                                                                                                                                                          |
| **No `ui-styling` or `component-search` skills**    | Both bring in shadcn/Tailwind or third-party React components, which would fight Polaris and look foreign in the admin. Skills used: `impeccable` (decision pages, audit), `ui-ux-pro-max` (table and chart rules), `dataviz` (the chart colour, validated), `emil-design-eng` (light motion polish). |

### Auth and embedding

- **OAuth code grant, written by hand** (`server/src/routes/auth.ts`). `use_legacy_install_flow = true` in `shopify.app.toml` keeps Shopify-managed install and token exchange from taking over, which is the only way the code grant runs. The callback verifies the HMAC, compares `state` with a signed cookie in constant time, and validates the shop domain before swapping the code.
- **Session token on every `/api` call.** The middleware verifies the App Bridge JWT (HS256 with the app secret, audience, expiry with 5 s leeway, `dest` matching `iss`, an installed shop). The shop id the routes see comes only from that token.
- **Missing scope → reauthorize.** When the shop's granted scopes lack one the app now needs (as happened when `read_themes`/`read_discounts` were added), the API answers 401 with App Bridge's reauthorize headers, which sends the merchant back through the code grant instead of failing every call.
- **Tokens encrypted at rest.** AES-256-GCM with a random IV per value, stored as `v1:<iv>:<tag>:<ciphertext>`; the version prefix leaves room for key rotation. The same applies to the `sessions` table that `@shopify/shopify-api` uses.
- **Scopes:** `read_products` (catalog, tags), `read_inventory` (levels), `read_orders` (`orders/create`), `read_themes` (the theme's set-bonus settings), `read_discounts` (the automatic set-bonus discounts) and `write_inventory` (only `db:seed --sync-store`, [below](#the-seed-is-synthetic-and-marked)). Shopify leaves `read_inventory` out of a grant that has `write_inventory`, so the scope check counts write as covering read.
- **Signing in again is not an install.** The code grant also runs for an installed shop (a new scope, a refused token). Only a new shop, one that uninstalled, or one that never finished a sync gets the full catalog sync, which replaces stock. Known limit: an uninstall missed while the server was down looks like a sign-in; **Resync catalog** covers it.
- **`allowPublicKeyRetrieval=true` in the local database URLs** lets mysql2 complete MySQL 8.4's default `caching_sha2_password` login without TLS. Fine on localhost; production uses TLS.

### Tenancy

Every tenant table carries its own `shop_id`, so each query filters on its own table without a join. Routes never import the database client: they call `forShop(shopId)`, whose repositories add the shop filter to every read and set it on every write. An ESLint rule blocks the client import outside the data layer, and an integration test checks that one shop can't read another's rows.

### Data: snapshots, not live reads

The app keeps a local copy of the catalog (products, variants, stock) and its own sales events, rather than asking Shopify on every page view.

- Scores need history (72 h velocity, score trends) that Shopify doesn't keep in the shape we need.
- Pages stay fast and don't spend Admin API rate limit.
- The copy is kept current by webhooks (`products/create`, `products/update`, `products/delete`, `inventory_levels/update`, `orders/create`), a full sync on install, and **Resync catalog** in Settings. A full sync recalculates straight away, and so does a stock webhook for a variant in a live or scheduled drop (debounced per shop, so a burst is one run). `inventory_levels/update` is per location, so the handler re-reads the variant's total rather than trusting the payload. A deleted product is marked, not removed, because drops and sales reference it; a removed variant keeps its row with no stock.

**The theme and the app are tested together.** The app mirrors rules the theme states in Liquid and JSON (classes, slots, tags, set-bonus settings, class collections). Contract tests read the real files in `theme/` and `products.csv`, so changing one side alone fails the suite.

**Webhooks are idempotent.** Each handler runs in one transaction with an insert of `X-Shopify-Webhook-Id`; a replay hits the unique key and returns 200 without side effects, and a failure rolls back so Shopify's retry is processed. Registration is a **reconcile** (list, then create or update), run on install and at every server start, so a new dev tunnel URL or a reinstall never leaves stale or duplicate subscriptions.

**No customer data.** Order webhooks keep the order id and number, line items, prices and times only, never customer ids, names or emails. That is why Level 1 protected-data access is enough, and why the compliance webhooks have little to do (`shop/redact` deletes everything the shop owns through cascading foreign keys).

### Recompute: in-process cron, not a queue

Scores, set health and alerts are recalculated every 15 minutes (and once at boot, and on **Recalculate now**). A per-shop lock in the database means a cron tick and a click never overlap. One server and a handful of shops don't need a queue. With several instances or many shops, this becomes one queue job per shop; set `SCHEDULER_ENABLED=false` on all but one instance until then.

### Demand score

`score = Σ weight × factor`, weights summing to 100, each factor 0–1:

| Factor       | Meaning                                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Sell-through | sold ÷ (sold + available)                                                                                                |
| Velocity     | units per hour over the last 72 h (or since sales opened), against twice the drop's median, so a typical item scores 0.5 |
| Preorder     | preorders ÷ preorder cap                                                                                                 |
| Proximity    | 1 at launch, 0 at 14 days out                                                                                            |
| Set pull     | share of the product's orders that were full set purchases                                                               |

Tiers: Hot ≥ 75, Watch ≥ 50, Steady ≥ 25, Cold below. "Why this score?" shows each factor as points earned out of points possible, so a merchant sees what to change, not a formula. Restock recommendations round class items up to the set size, because the bonus counts units.

**Set health measures distinct slots**, even though the discount counts units: a shopper builds a set in the Set Builder one piece per slot, so a sold-out cloak blocks the set no matter how many hoodies are in stock. A set is **broken** when fewer slots than the set size have stock, **at risk** when fewer than that are above the low-stock threshold.

### Alerts

The recompute produces the set of alerts that _should_ be open; the service diffs it against what _is_ open, opens the new ones, updates changed messages, and resolves the cleared ones as "resolved by the app". A generated `open_key` column with a unique index makes "one open alert per condition" a database guarantee, even if two recomputes race.

### Set-bonus check (stretch)

Settings → Set bonus compares three numbers: the theme's Set bonus settings (read from `config/settings_data.json` of the **published** theme, which is Hundredfold #192240517231), the store's active automatic discounts, and the app's own set size. Drift raises an alert.

- **Recognising a set-bonus discount is a heuristic**: an active automatic basic discount that is percentage-off, has a minimum quantity, and that targets a class collection or whose title or collection names a class or "set". A class discount that doesn't target the theme's collection for that class (`class-<name>`) counts as drift. It is shown as such in the panel, with every discount listed, so a miss is visible.
- If Shopify can't be reached, the check says so and the drift alert is left untouched rather than resolved on missing evidence.

### The seed is synthetic, and marked

`npm run db:seed` writes a fixed story (same random seed every run) so every screen has something real to show: drops, 21 days of orders, score history, a broken Chaplain set and an at-risk Warden set. Nothing in it is a real sale. Everything it writes is marked (`drops.is_seed`, a fake order id prefix, `variants.seed_override`, actor `seed`), it replaces only its own rows on a re-run, and it stops rather than overlap a merchant's own drop. Run before install, it creates placeholder products from `products.csv`; the first real sync **adopts** them (re-keys them to the real Shopify ids) so seeded drops keep working, and a full sync prunes products Shopify no longer has.

**The demo stock is written to Shopify (`--sync-store`).** Stock that existed only in the app's database was lost to the first sync. Writing it to Shopify's inventory makes the two agree, so syncs and webhooks keep the story, with no "demo mode" branch in the sync code and nothing in the app showing numbers the store doesn't have. The tradeoff: every install is asked for `write_inventory`, though only this script uses it; a shipped version would drop the scope. The script refuses production and any store that isn't a development store.

### Local UI preview

`npm run dev:preview` serves the real screens on local data without a Shopify session, which is how the UI was built and audited before the app existed in the Dev Dashboard. It is fenced three ways: config refuses it when `NODE_ENV=production`; the middleware is only mounted when it's configured; and a request qualifies only with an explicit header, no `Authorization` header, a loopback socket, a localhost `Host`, and none of the headers a tunnel adds.

### Things learned about Polaris web components (v2)

- **Events.** React's `onInput`/`onChange`/`onClick` work on Polaris fields. Custom lowercase events (`afterhide`, `nextpage`, `previouspage`) need a listener on the element: `usePolarisEvent`.
- **Page slots are assigned once.** `<s-page>` slots its actions when its children change, so actions rendered in the same commit as the page were dropped. `PageActions` renders them one frame later. The primary action also needs `variant="primary"`.
- **Field hosts are `display: contents`** and measure zero width, so fields sit inside sized wrappers.
- **Design tokens are inside shadow roots.** `var(--p-*)` in app CSS silently fell back to its default. The app defines its own small token set with Polaris palette values instead (found in the audit).
- **Select options are light-DOM text** the browser hides. Automated "hidden content" checks flag the drop form's time pickers; that is a false positive.

### Time

mysql2 returns `DATETIME` as strings, which `new Date()` reads as local time. The connection pins the session time zone to UTC and every value is parsed as UTC, and the suite is run under a non-UTC zone (`TZ=Asia/Manila npm test`) as well as UTC to catch regressions. The activity log orders by time then id, with a time-and-id cursor, because the seed (and webhooks arriving late) write rows out of id order.

### UX decisions picked on decision pages

Four layout choices were presented as options on Impeccable decision pages and I picked one each, rather than the AI assuming: the dashboard leads with the **drop calendar**; the score breakdown shows **points**; set health uses **class cards**; the drop form groups items into **Set Builder slots**.

---

## Tradeoffs

The detail is in the linked sections; this is the list in one place.

- **In-process cron, not a job queue.** Gave up horizontal scaling and per-shop retries, because one server and a handful of shops don't need queue infrastructure. ([Recompute](#recompute-in-process-cron-not-a-queue))
- **Polaris web components, not a custom UI kit.** Gave up design freedom (and hit some v2 quirks), because native look in the admin and the supported App Home path matter more. ([Stack choices](#stack-choices))
- **Catalog and stock snapshots, not live Admin API reads.** Gave up always-fresh data and took on keeping a copy in sync, because scores need history Shopify doesn't keep, and pages stay fast without spending rate limit. ([Data](#data-snapshots-not-live-reads))
- **Hand-written OAuth code grant, not Shopify-managed install with token exchange.** Gave up the simpler managed flow (and needed `use_legacy_install_flow`), because owning the flow keeps every install check (HMAC, state, shop domain) in this repo and under test. ([Auth](#auth-and-embedding))
- **Per-unit set bonus with automatic discounts, not a Discount Function for distinct pieces.** The bonus counts items because automatic discounts count quantity, so requiring distinct pieces would need a discount function. App set health counts distinct stocked slots on purpose. ([Part 1](#part-1-the-theme))
- **Synthetic seed data, not a live store's history.** Gave up real demand signals, because a new dev store has no sales; the seed is fixed, marked and replaceable so it never passes as real. ([Seed](#the-seed-is-synthetic-and-marked))

## What I'd improve with more time

- A real job queue with one recompute job per shop, replacing the in-process cron.
- A Discount Function, so a set bonus requires four distinct pieces, with the theme and the app's set-bonus check updated to match.
- Multi-location inventory: snapshots keep only a variant's total, so stock and alerts can't be broken down by location.
- End-to-end tests against a live dev store, plus CI that runs the integration suite on every push (there is no CI today).
- Alert notifications by email or Shopify Flow; today alerts appear only inside the app.
- Restock suggestions that learn from past drops; today they use only the current drop's velocity.

---

## How AI was used

Built with Claude Code under my direction, one commit-sized stage at a time: I approved the plan, reviewed each stage before it was committed, and made the design calls on the decision pages. The AI wrote code and tests, verified Shopify API fields against Shopify's current docs rather than from memory, and checked every screen in a browser and with Impeccable's detectors. Commits are mine; seed data, the catalog and all figures are synthetic.
