# Hundredfold

The official merch shop for _Hundredfold_, a fictional pixel-art RPG, built as a two-part take-home:

| Part | What                                                                     | Where              |
| ---- | ------------------------------------------------------------------------ | ------------------ |
| 1    | A Shopify Online Store 2.0 theme written from scratch                    | [`theme/`](theme/) |
| 2    | **Drop Planner**, an embedded Shopify Admin app for planning merch drops | [`app/`](app/)     |

The reasoning behind both is in [APP_DECISIONS.md](APP_DECISIONS.md).

> **No real data.** The catalog (`products.csv`) is a synthetic sample, and every order, sale, stock level and score that Drop Planner's seed script writes is generated. Nothing in this repository is a real sale, customer, review or figure.

---

## Part 1: the theme

The shop is shaped like the game's own systems:

- Collections are the Spire's floor tiers, and product grids are loot tables with rarity.
- The cart is laid out like an inventory screen.
- The **Set Builder** is laid out like an equipment screen: adding four pieces of one class unlocks a 15% set bonus.

Product and brand rules are in [PRODUCT.md](PRODUCT.md). The visual system is in [docs/design/DESIGN.md](docs/design/DESIGN.md), and open items are in [docs/TODO.md](docs/TODO.md).

- **Stack:** Liquid, plain CSS and vanilla JS custom elements, with no build step and no framework. Core shopping works without JavaScript.
- **Store:** `hundredfold-yzyjaqrc.myshopify.com`, theme #192240517231.
- **Check:** `cd theme && shopify theme check` reports 0 offenses.
- **Edit safely:** settings changed in the theme editor live only on the store copy. Run `shopify theme pull --theme 192240517231` before `shopify theme push`.
- **Set bonus:** it lives in two places that must match: Theme settings → Set bonus, and the four automatic discounts in admin. Drop Planner checks this for you (below).
- **Free shipping:** the theme only displays the number; it doesn't create a rate. In admin, under Settings → Shipping and delivery, create a free shipping rate for orders of ₱2,500 and up, and keep Theme settings → Cart → "Free shipping threshold" at the same value.

---

## Part 2: Drop Planner

Drop and preorder stock levels are usually guesses, and the theme's class set bonus fails quietly when one slot of a set sells out. Drop Planner gives the merchant:

- **Dashboard:**
  - a 30-day drop calendar with live alert counts;
  - what needs attention, such as sellout risk, low stock or broken sets;
  - class set health and the items in highest demand.
- **Drops:**
  - create and edit drops with items grouped by Set Builder slot, the Shopify product picker, and "Add whole class set";
  - preorder caps;
  - only legal status changes, enforced by the server.
- **Drop detail:**
  - every item's demand score with "Why this score?" in points;
  - sales and score charts, projected sellout and recommended restock;
  - the drop's history.
- **Class sets:** each class's six slots and what blocks a full set in the Set Builder.
- **Activity:** every change by staff, the app's own job, or Shopify webhooks, with before/after detail.
- **Settings:**
  - score weights that must total 100, alert thresholds, and set size;
  - a live check that the theme's set bonus, the admin discounts and the app agree.

**Stack:**

- Vite + React 19 + TypeScript.
- Express 5 on Node 24+, with MySQL 8 and Drizzle (migrations committed).
- Shopify App Bridge and Polaris web components.
- Admin GraphQL `2026-10`, and Recharts for the two charts.

### Layout

```
app/
  shopify.app.toml      app config: scopes, code-grant install, compliance webhooks
  drizzle/              schema.ts and committed SQL migrations
  shared/src/           zod schemas, API types, enums and rules used by both sides
  server/src/
    routes/             OAuth, webhooks and the JSON API (every /api call needs a session token)
    middleware/         session-token check, errors, logging, the local preview guard
    services/           drops, sync, recompute, alerts, settings, set-bonus check
    domain/             pure logic with unit tests: demand score, restock, set health, alert rules, status machine, set bonus
    db/                 client, shop-scoped repositories (every query filtered by shop)
    webhooks/           HMAC-verified, idempotent handlers
    jobs/               the 15-minute recompute
    seed/               the synthetic demo data
  server/test/integration/  API, webhooks, auth, scoping and seed tests against a real MySQL test database
  web/src/
    pages/              Dashboard, Drops, Drop form, Drop detail, Class sets, Activity, Settings
    components/         calendar, alert list, set health, points breakdown, charts, …
    lib/                typed API client, TanStack Query hooks, pure helpers (with tests)
```

### Run it

**You need:** Node 24+, Docker, the Shopify CLI, a Shopify Partner account and the dev store.

1. **Database:**
   ```sh
   docker run -d --name hf-mysql -e MYSQL_ROOT_PASSWORD=dropplanner \
     -e MYSQL_DATABASE=drop_planner -p 3306:3306 mysql:8.4
   docker exec hf-mysql mysql -uroot -pdropplanner -e "CREATE DATABASE drop_planner_test"
   ```
2. **Install and configure:**
   ```sh
   cd app
   npm install
   cp .env.example .env     # then fill it in (next step)
   npm run db:migrate
   ```
   In `.env`, set:
   - `TOKEN_ENCRYPTION_KEY` and `COOKIE_SECRET`: each from `openssl rand -base64 32`.
   - `DATABASE_URL` and `DATABASE_URL_TEST`: the defaults match the Docker command above.
   - `SHOPIFY_API_KEY` and `SHOPIFY_API_SECRET`: the CLI provides these during `npm run dev`. Set them by hand only to run tests or the server outside the CLI, or for `db:seed --sync-store` (`shopify app env pull` fills them).
3. **Create the app in the Shopify Dev Dashboard** (one time):
   - `npx shopify app config link` creates or links the app and fills `client_id`.
   - Under **API access → Protected customer data**, request **Level 1** access for app functionality. Without it, Shopify won't deliver `orders/create` webhooks, even on a dev store. Level 2 isn't needed: the app stores no customer names, emails or addresses.
4. **Run and install:**
   ```sh
   npm run dev              # shopify app dev: tunnel, Vite, server
   ```
   - Open the install link the CLI prints and approve the permissions. Install runs the hand-written OAuth code grant, registers webhooks and syncs the catalog.
   - The permissions are `read_products`, `read_inventory`, `read_orders`, `read_themes`, `read_discounts` and one write scope, `write_inventory`. Only `db:seed --sync-store` writes anything, and only on a development store.
   - If the app was installed before a scope was added, opening it asks you to approve the new access. Activity shows **Signed in again**; nothing is resynced.
5. **Load the demo data** (optional, after installing). See [Demo data](#demo-data).

### Demo data

Five drops tied to Spire events, 21 days of **invented** orders and score history, a broken Chaplain set and an at-risk Warden set.

```sh
cd app
shopify app env pull     # once: puts SHOPIFY_API_KEY and SHOPIFY_API_SECRET in .env
# stop `npm run dev` first
npm run db:seed -- --shop hundredfold-yzyjaqrc.myshopify.com --sync-store
npm run dev
```

- `--sync-store` also sets those demo stock levels in **Shopify's inventory**, so a sync, a webhook or a restart keeps the story. It changes real stock in the store (the primary location gets the level, other locations of the same item get 0). It refuses to run when `NODE_ENV=production`, on a store that isn't a development store, without `write_inventory`, or before the first catalog sync.
- Stop the dev server while it runs: both renew the same rotating access token.
- Without the flag, the demo stock lives only in the app's database, and **Settings → Resync catalog** puts the store's stock back. After `--sync-store`, the store itself holds the demo stock until you change it in admin.
- Everything the seed writes is marked as seed data. A re-run replaces only its own rows, restores the demo stock and recalculates; it never touches the merchant's own drops or orders.

### Check it

```sh
npm run typecheck && npm run lint && npm run format:check
npm test                  # unit (domain, shared, web helpers) + integration (needs MySQL)
npm run build
```

The integration tests run against `drop_planner_test` with a fake Admin API. They cover:

- OAuth: HMAC, state and replay checks, and missing scopes;
- session tokens and shop scoping;
- the drop API: validation, overlap and status transitions;
- webhook idempotency;
- the recompute job: alerts open, update and resolve themselves, and set-bonus drift is detected;
- the seed;
- the theme ↔ app contract: the committed theme settings and product export, through sync, webhooks and the API.

**On the dev store**, once installed:

- Place a test order (Bogus Gateway, card `1`) with four items of one class. It appears as a set purchase in Activity, with Shopify as the actor.
- Change a variant's stock in admin. If it is in a live or scheduled drop, scores, set health and alerts follow within seconds; otherwise on the next recalculation (every 15 minutes, or **Recalculate now**).

### Testing on the dev store

Test without leaving traces in the demo:

1. **Throwaway product.** In admin, create a product with an obvious name, such as "ZZ Test Pin", with no `class:` or `slot:` tags so it stays out of the sets, and don't add it to a drop. It appears in Activity as **Product added**. When done, delete it in admin (Products → the product → **Delete product**). The app logs **Product deleted**.
2. **Test order.** Under Settings → Payments, turn on the **Bogus Gateway** (test mode). Check out on the storefront with card number `1`, any future expiry and any CVV. It appears as **Order recorded**. The order stays in the app's sales figures and lowers the store's stock.
3. **Reset the demo.** Stop `npm run dev`, run `npm run db:seed -- --shop <store>.myshopify.com --sync-store`, and start it again. This restores the demo drops, sales and stock. Your own test orders and drops are kept.

### Local UI preview (no Shopify)

```sh
npm run db:seed -- --shop hundredfold-yzyjaqrc.myshopify.com
npm run dev:preview -- --shop hundredfold-yzyjaqrc.myshopify.com   # http://127.0.0.1:5174
```

- This shows the real screens on the local seeded data without a Shopify session.
- It's for building and checking the UI only. The server refuses it in production, and it answers only plain local requests.
- Without App Bridge, the product picker is disabled and anything that calls Shopify reports that Shopify can't be reached.
