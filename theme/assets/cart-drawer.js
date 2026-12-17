/* Hundredfold: <cart-drawer>. The Inventory, pocket size.
   Opens from the header Inventory link ([data-cart-drawer-toggle]) and after any H.cart.add
   (product form, Armory loadout). Without JS the header link simply goes to /cart.
   The line just added is promoted to the "looted" window at the top; quantities and Remove go
   through H.cart.change, which re-renders [data-cart-section] inside the panel. */
(() => {
  if (customElements.get('cart-drawer')) return;
  const H = window.Hundredfold || {};

  class CartDrawer extends HTMLElement {
    connectedCallback() {
      this.panel = this.querySelector('.drawer__panel');
      this.timers = new Map();
      this.lootedKey = null;
      this.refocusId = null;
      this.opener = null;

      this.addEventListener('click', (e) => this.onClick(e));
      this.addEventListener('change', (e) => {
        if (!e.target.matches('[data-qty-input]')) return;
        const qty = Math.max(0, parseInt(e.target.value, 10) || 0);
        this.queue(Number(e.target.dataset.line), qty, e.target.id, 0);
      });
      this.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.classList.contains('is-open')) {
          e.stopPropagation();
          this.close();
        }
      });

      document.addEventListener('click', (e) => {
        const toggle = e.target.closest('[data-cart-drawer-toggle]');
        if (!toggle || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        this.open(toggle, false);
      });

      document.addEventListener('cart:added', (e) => {
        this.lootedKey = e.detail?.items?.[0]?.key || null;
        this.promote();
        this.open(document.activeElement, true);
      });

      // Signal bag lines hidden below the pinned footer
      this.addEventListener('scroll', () => this.updateMore(), { capture: true, passive: true });
      window.addEventListener('resize', () => this.updateMore(), { passive: true });

      document.addEventListener('cart:rendered', () => {
        this.promote();
        this.updateMore();
        if (this.refocusId) {
          document.getElementById(this.refocusId)?.focus();
          this.refocusId = null;
        }
      });

      this.promote();
    }

    get inner() { return this.querySelector('[data-cart-section]'); }

    /* ---------- Open / close ---------- */
    open(opener, fresh) {
      this.opener = opener instanceof HTMLElement ? opener : document.getElementById('CartLink');
      this.classList.toggle('is-fresh', fresh);
      if (this.classList.contains('is-open')) return;
      this.setBackgroundInert(true);
      document.documentElement.classList.add('has-cart-drawer');
      this.classList.add('is-open');
      this.releaseTrap = H.trapFocus?.(this.panel);
      requestAnimationFrame(() => {
        this.panel.focus({ preventScroll: true });
        this.updateMore();
      });
    }

    updateMore() {
      const body = this.querySelector('.cart-drawer__body');
      const more = !!body && body.scrollHeight - body.scrollTop - body.clientHeight > 4;
      this.classList.toggle('has-more', more);
    }

    close() {
      if (!this.classList.contains('is-open')) return;
      this.classList.remove('is-open', 'is-fresh');
      this.setBackgroundInert(false);
      document.documentElement.classList.remove('has-cart-drawer');
      this.releaseTrap?.();
      const back = this.opener && this.opener.isConnected && !this.opener.hidden ? this.opener : document.getElementById('CartLink');
      back?.focus({ preventScroll: true });
    }

    setBackgroundInert(on) {
      const own = this.closest('.shopify-section') || this;
      Array.from(document.body.children).forEach((el) => {
        if (el === own || el.id === 'GlobalAnnouncer' || el.tagName === 'SCRIPT') return;
        el.inert = on;
      });
    }

    /* ---------- Looted window ---------- */
    promote() {
      const lines = this.querySelector('.cart-drawer__lines');
      const also = lines?.querySelector('[data-cart-drawer-also]');
      if (!lines || !also || !this.lootedKey) return;
      const target = lines.querySelector(`.cd-line[data-key="${CSS.escape(this.lootedKey)}"]`);
      const current = lines.querySelector('.cd-line.is-looted');
      if (!target || target === current) return;
      current?.classList.remove('is-looted');
      target.classList.add('is-looted');
      lines.prepend(target);
      if (current) also.after(current);
    }

    /* ---------- Line edits ---------- */
    onClick(e) {
      if (e.target.closest('[data-cart-drawer-close]')) {
        this.close();
        return;
      }
      const step = e.target.closest('[data-qty-step]');
      if (step) {
        const input = step.closest('[data-qty]').querySelector('[data-qty-input]');
        const qty = Math.max(0, (parseInt(input.value, 10) || 0) + Number(step.dataset.qtyStep));
        input.value = qty;
        this.queue(Number(input.dataset.line), qty, step.id, 350);
        return;
      }
      const remove = e.target.closest('[data-remove-line]');
      if (remove) {
        e.preventDefault();
        this.commit(Number(remove.dataset.removeLine), 0, null);
      }
    }

    queue(line, qty, focusId, wait) {
      clearTimeout(this.timers.get(line));
      this.timers.set(line, setTimeout(() => this.commit(line, qty, qty === 0 ? null : focusId), wait));
    }

    async commit(line, qty, focusId) {
      const inner = this.inner;
      const article = this.querySelector(`.cd-line[data-line="${line}"]`);
      const error = article?.querySelector('[data-line-error]');
      if (error) error.hidden = true;
      // A removed line takes its controls with it: land on the panel instead.
      this.refocusId = focusId;
      if (!focusId) this.panel.focus({ preventScroll: true });
      inner?.classList.add('is-busy');
      inner?.setAttribute('aria-busy', 'true');
      try {
        await H.cart.change(line, qty);
        const count = document.querySelector('[data-cart-count]')?.textContent;
        if (count != null) H.announce?.((Number(count) === 1 ? H.strings?.cartCountOne : H.strings?.cartCountOther)?.replace('[count]', count));
      } catch (err) {
        this.refocusId = null;
        const target = error || this.querySelector('[data-cart-error]');
        if (target) {
          target.textContent = err.message || H.strings?.cartError || '';
          target.hidden = false;
        }
        const fresh = await H.cart.refresh().catch(() => null);
        const real = fresh?.items?.[line - 1]?.quantity;
        const input = article?.querySelector('[data-qty-input]');
        if (input && real != null) input.value = real;
      } finally {
        // The section re-render replaces this wrapper's children, not the wrapper itself,
        // so the busy state has to be cleared here on success as well as on failure.
        inner?.classList.remove('is-busy');
        inner?.removeAttribute('aria-busy');
      }
    }
  }

  customElements.define('cart-drawer', CartDrawer);
})();
