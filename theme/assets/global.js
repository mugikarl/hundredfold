/* Hundredfold — global behaviour. Progressive enhancement only: every control
   here also works as a plain link or form without JS. */
(() => {
  const H = (window.Hundredfold = window.Hundredfold || {});
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  H.reduceMotion = reduceMotion;

  /* ---------- Money ---------- */
  H.formatMoney = (cents, format = H.moneyFormat || '{{amount}}') => {
    if (typeof cents === 'string') cents = cents.replace('.', '');
    const value = Number(cents) || 0;
    const fmt = (n, decimals, thousands = ',', decimal = '.') => {
      const fixed = (n / 100).toFixed(decimals);
      const [whole, frac] = fixed.split('.');
      return whole.replace(/\B(?=(\d{3})+(?!\d))/g, thousands) + (frac ? decimal + frac : '');
    };
    return format.replace(/\{\{\s*(\w+)\s*\}\}/, (_, key) => {
      switch (key) {
        case 'amount': return fmt(value, 2);
        case 'amount_no_decimals': return fmt(value, 0);
        case 'amount_with_comma_separator': return fmt(value, 2, '.', ',');
        case 'amount_no_decimals_with_comma_separator': return fmt(value, 0, '.', ',');
        case 'amount_with_apostrophe_separator': return fmt(value, 2, "'", '.');
        case 'amount_with_space_separator': return fmt(value, 2, ' ', ',');
        default: return fmt(value, 2);
      }
    });
  };

  /* ---------- Announcer ---------- */
  H.announce = (message) => {
    const el = document.getElementById('GlobalAnnouncer');
    if (!el) return;
    el.textContent = '';
    window.setTimeout(() => { el.textContent = message; }, 60);
  };

  /* ---------- Cart API ---------- */
  const jsonHeaders = { 'Content-Type': 'application/json', Accept: 'application/json' };

  H.cart = {
    /** Bumped on every add/change, so a slower stale-cart sync knows not to render over it. */
    seq: 0,
    /** Sections to re-render after cart changes (Section Rendering API). */
    sections() {
      return Array.from(document.querySelectorAll('[data-cart-section]'))
        .map((el) => el.dataset.cartSection)
        .filter((id, i, all) => id && all.indexOf(id) === i);
    },
    fetch() {
      return fetch(`${H.routes.cart}.js`, { headers: { Accept: 'application/json' }, cache: 'no-store' }).then((r) => r.json());
    },
    /** Matches the value theme.liquid prints into H.cartState. */
    signature(cart) {
      return cart.items.map((item) => `${item.key}:${item.quantity},`).join('');
    },
    async request(url, body) {
      this.seq += 1;
      const sections = this.sections();
      const payload = sections.length ? { ...body, sections, sections_url: window.location.pathname } : body;
      const res = await fetch(url, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(payload) });
      const data = await res.json();
      if (!res.ok || data.status) {
        const err = new Error(data.description || data.message || H.strings?.cartError || 'Cart error');
        err.data = data;
        throw err;
      }
      return data;
    },
    async add(items) {
      const data = await this.request(`${H.routes.cartAdd}.js`, { items });
      await this.refresh(data.sections);
      document.dispatchEvent(new CustomEvent('cart:added', { detail: data }));
      return data;
    },
    async change(line, quantity) {
      const data = await this.request(`${H.routes.cartChange}.js`, { line, quantity });
      H.cartState = this.signature(data);
      this.renderSections(data.sections);
      this.updateCount(data.item_count);
      document.dispatchEvent(new CustomEvent('cart:changed', { detail: data }));
      return data;
    },
    async refresh(sections) {
      const cart = await this.fetch();
      H.cartState = this.signature(cart);
      this.updateCount(cart.item_count, true);
      if (sections) this.renderSections(sections);
      return cart;
    },
    renderSections(sections) {
      if (!sections) return;
      Object.entries(sections).forEach(([id, html]) => {
        if (!html) return;
        const doc = new DOMParser().parseFromString(html, 'text/html');
        document.querySelectorAll(`[data-cart-section="${id}"]`).forEach((target) => {
          const fresh = doc.querySelector(`[data-cart-section="${id}"]`);
          if (fresh) target.replaceChildren(...fresh.childNodes);
        });
      });
      document.dispatchEvent(new CustomEvent('cart:rendered'));
    },
    updateCount(count, bump = false) {
      document.querySelectorAll('[data-cart-count]').forEach((el) => {
        el.textContent = count;
        if (bump && !reduceMotion()) {
          el.classList.remove('is-bumped');
          void el.offsetWidth;
          el.classList.add('is-bumped');
        }
      });
      const tmpl = count === 1 ? H.strings?.cartCountOne : H.strings?.cartCountOther;
      if (tmpl) {
        document.querySelectorAll('[data-cart-count-label]').forEach((el) => {
          el.textContent = tmpl.replace('[count]', count);
        });
      }
    },
  };

  /* ---------- Stale cart after Back / tab switch ----------
     Back can show an old cart two ways: a bfcache restore (pageshow, persisted), or, when the browser
     refuses bfcache, the old HTML re-run from the HTTP cache (navigation type back_forward). */
  const reloadKey = () => `hundredfold:cart-reload:${window.location.pathname}`;
  let inflight = null;

  const runSync = async () => {
    const seq = H.cart.seq;
    const cart = await H.cart.fetch();
    if (H.cart.signature(cart) !== H.cartState) {
      const ids = H.cart.sections();
      const sections = ids.length
        ? await fetch(`${window.location.pathname}?sections=${ids.join(',')}`, { cache: 'no-store' }).then((r) => r.json())
        : null;
      // An add/change started meanwhile: its own render is newer than this one.
      if (seq !== H.cart.seq) return;
      try {
        H.cart.renderSections(sections);
        H.cart.updateCount(cart.item_count, true);
        H.cartState = H.cart.signature(cart);
      } catch (err) {
        err.renderFailed = true;
        throw err;
      }
    }
    try { sessionStorage.removeItem(reloadKey()); } catch { /* storage blocked */ }
  };

  /** Re-renders only if the cart changed since the page was drawn; concurrent calls share one run. */
  const syncIfStale = () => (inflight ??= runSync().finally(() => { inflight = null; }));

  window.addEventListener('pageshow', async (e) => {
    const fromHistory = performance.getEntriesByType('navigation')[0]?.type === 'back_forward';
    if (!e.persisted && !fromHistory) return;
    try {
      await syncIfStale();
    } catch (err) {
      // Offline or a failed fetch: keep the page. Reload (once) only if fresh data would not render.
      if (!err?.renderFailed) return;
      try {
        if (sessionStorage.getItem(reloadKey())) return;
        sessionStorage.setItem(reloadKey(), '1');
      } catch {
        return; // Without storage the once-only limit can't be kept.
      }
      window.location.reload();
    }
  });

  /* Fallback for a cart changed elsewhere; an unchanged one keeps focus and typing. */
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncIfStale().catch(() => {});
  });

  /* ---------- Disclosure menus: close on outside click / Escape ---------- */
  const closeDetails = (except) => {
    document.querySelectorAll('details[data-dropdown][open], details[data-mobile-nav][open]').forEach((d) => {
      if (d !== except && !d.contains(except)) d.removeAttribute('open');
    });
  };
  document.addEventListener('click', (e) => {
    const inside = e.target.closest('details[data-dropdown], details[data-mobile-nav]');
    closeDetails(inside);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = document.querySelector('details[data-dropdown][open], details[data-mobile-nav][open]');
    if (open) {
      open.removeAttribute('open');
      open.querySelector('summary')?.focus();
    }
  });

  /* ---------- Focus trap helper for drawers ---------- */
  H.trapFocus = (container) => {
    const selector = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';
    const handler = (e) => {
      if (e.key !== 'Tab') return;
      const items = Array.from(container.querySelectorAll(selector)).filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    container.addEventListener('keydown', handler);
    return () => container.removeEventListener('keydown', handler);
  };
})();
