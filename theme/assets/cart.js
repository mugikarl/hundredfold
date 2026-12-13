/* Hundredfold: <cart-inventory>. The backpack cart.
   Without JS: slot radios + :has() show the selected line, and the /cart form posts updates[].
   With JS: steppers, typed quantities and Remove (in the Item list and the detail panel alike) go
   through H.cart.change; the section re-renders in place (data-cart-section) and the selected slot
   and focused control are restored. */
(() => {
  if (customElements.get('cart-inventory')) return;
  const H = window.Hundredfold || {};
  let selectedKey = null;
  let refocusId = null;

  class CartInventory extends HTMLElement {
    connectedCallback() {
      this.timers = new Map();

      // Restore the slot that was selected before a re-render (line keys survive quantity changes).
      if (selectedKey) {
        const radio = this.querySelector(`[data-line-key="${CSS.escape(selectedKey)}"]`);
        if (radio) radio.checked = true;
      }
      if (refocusId) {
        document.getElementById(refocusId)?.focus();
        refocusId = null;
      }

      this.addEventListener('change', (e) => {
        if (e.target.matches('.bag-grid__radio')) {
          selectedKey = e.target.dataset.lineKey;
          return;
        }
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
          selectedKey = null;
          refocusId = 'Slot-1';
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
        if (qty === 0) { selectedKey = null; refocusId = 'Slot-1'; }
        this.commit(line, qty, origin);
      }, wait));
    }

    async commit(line, qty, origin) {
      // Errors show where the change was made: the list row or the detail panel.
      const scope = origin?.closest('[data-line-row], [data-line-detail]') || this.querySelector(`[data-line-detail="${line}"]`);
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
