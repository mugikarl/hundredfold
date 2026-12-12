# Hundredfold: what's still needed

Last updated: 2026-12-12

## Done (this pass)
- Catalog: one page (no pagination), class tabs (All · Vanguard · Arcanist · Warden · Chaplain · Guild-wide).
- Class cards link to the real `class-*` collections.
- Quest Board → Set bounties (live cart progress, link to the Armory).
- Armory (`page.armory`, `sections/main-armory.liquid`): equip screen, set meter, add loadout to cart.
- Inventory (`templates/cart.json`, `sections/main-cart.liquid`): backpack grid, Floor Progress, set progress, notes, checkout.
- Theme settings → Set bonus (prefix, 4 pieces, 15%, Armory page) as the single source of truth.
- Admin: Hundredfold theme pushed (#192240517231), Armory page created, 4 automatic set-bonus discounts created and tested (4 of a class = 15% off; mixed classes or non-class items don't count), Armory added to the Main menu.

## Still to do

### Build
- [ ] **Contact page form.** `/pages/contact` renders an empty page: the theme has no `page.contact` template. Build a vellum "Send word to the Guild" form (name, email, order number, message) posting to Shopify's contact form, then set the Contact page's template to `contact`.
- [ ] **Cart drawer.** The Inventory is page-only. `settings.cart_type` only offers "Page" until a drawer exists; `product.js` already checks for `<cart-drawer>`.
- [ ] **Blog `patch-notes`.** The home Patch notes section falls back to its blocks because the blog doesn't exist. Either create the blog in admin or leave the blocks.
- [ ] **`new-arrivals` collection** holds all 29 products. Nothing depends on it now; make it a real subset or delete it.
- [ ] **Impeccable finish review** for the Armory and the Inventory (surface briefs in `.impeccable/surfaces/`). The shipped reviewer agent wasn't available, so only the detector ran.

### Verify
- [ ] Confirm **Hundredfold is the published theme** and Theme settings → Set bonus → Armory page is set to "The Armory". Until it's set, the bounty and Complete-the-set links fall back to class collections.
- [ ] Run a **real test checkout** with a full class set to confirm the set bonus survives to payment (only the cart was tested).
- [ ] Mobile pass on the live theme: Armory sticky set bar, Inventory grid on phones.

## Working rules
- Edits made in the theme editor (Customize) live on the store copy. **Pull before pushing:**
  `shopify theme pull --theme 192240517231` (from `theme/`), then push.
- If the set bonus % or piece count changes, change both the 4 automatic discounts in admin **and** Theme settings → Set bonus.
- Nothing from this pass is committed to git yet.
