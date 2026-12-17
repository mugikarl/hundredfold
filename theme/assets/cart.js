/* Hundredfold: <cart-inventory>. The cart page.
   Without JS the /cart form posts updates[]. With JS: steppers, typed quantities and Remove go
   through H.cart.change; the section re-renders in place (data-cart-section) and focus is restored. */
(() => {
  if (customElements.get('cart-inventory')) return;
  const H = window.Hundredfold || {};
  let refocusId = null;

  class CartInventory extends HTMLElement {
    connectedCallback() {
      this.timers = new Map();

      if (refocusId) {
        // After Remove the row may be gone: fall back to the row above, then the page title.
        (document.getElementById(refocusId) || this.querySelector('.item-row:last-child .item-row__remove') || document.getElementById('CartTitle'))?.focus();
        refocusId = null;
      }

      this.addEventListener('change', (e) => {
        if (e.target.matches('[data-qty-input]')) {
          const qty = Math.max(0, parseInt(e.target.value, 10) || 0);
          this.queue(Number(e.target.dataset.line), qty, e.target.id, 0, e.target);
        }
      });

      this.addEventListener('click', (e) => {
        const step = e.target.closest('[data-qty-step]');
        if (step) {
          const input = step.closest('[data-qty]').querySelector('[data-qty-input]');
          const qty = Math.max(0, (parseInt(input.value, 10) || 0) + Number(step.dataset.qtyStep));
          input.value = qty;
          this.queue(Number(input.dataset.line), qty, step.id, 350, step);
          return;
        }
        const remove = e.target.closest('[data-remove-line]');
        if (remove) {
          e.preventDefault();
          refocusId = `RowRemove-${remove.dataset.removeLine}`;
          this.commit(Number(remove.dataset.removeLine), 0, remove);
        }
      });

      const note = this.querySelector('[data-cart-note]');
      note?.addEventListener('input', () => {
        clearTimeout(this.noteTimer);
        this.noteTimer = setTimeout(() => {
          fetch(`${H.routes.cartUpdate}.js`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ note: note.value }),
          }).catch(() => {});
        }, 500);
      });
    }

    queue(line, qty, focusId, wait, origin) {
      clearTimeout(this.timers.get(line));
      this.timers.set(line, setTimeout(() => {
        refocusId = focusId;
        if (qty === 0) refocusId = `RowRemove-${line}`;
        this.commit(line, qty, origin);
      }, wait));
    }

    async commit(line, qty, origin) {
      // Errors show in the row where the change was made.
      const scope = origin?.closest('[data-line-row]') || this.querySelector(`[data-line-row="${line}"]`);
      const error = scope?.querySelector('[data-line-error]');
      this.querySelectorAll('[data-line-error]').forEach((el) => { el.hidden = true; });
      this.classList.add('is-busy');
      this.setAttribute('aria-busy', 'true');
      try {
        await H.cart.change(line, qty);
        const count = document.querySelector('[data-cart-count]')?.textContent;
        if (count != null) H.announce?.((Number(count) === 1 ? H.strings?.cartCountOne : H.strings?.cartCountOther)?.replace('[count]', count));
      } catch (err) {
        this.classList.remove('is-busy');
        this.removeAttribute('aria-busy');
        const target = error || this.querySelector('[data-cart-error]');
        if (target) {
          target.textContent = err.message || H.strings?.cartError || '';
          target.hidden = false;
        }
        // Put the input back to what the cart really holds.
        const fresh = await H.cart.refresh().catch(() => null);
        const real = fresh?.items?.[line - 1]?.quantity;
        if (real != null) this.querySelectorAll(`[data-qty-input][data-line="${line}"]`).forEach((input) => { input.value = real; });
      }
    }
  }

  customElements.define('cart-inventory', CartInventory);
})();
