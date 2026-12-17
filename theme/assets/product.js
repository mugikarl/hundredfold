/* Hundredfold: product page elements. Each one enhances markup that already works
   without JS: <product-gallery>, <variant-picker>, <product-form>, <product-recommendations>. */
(() => {
  const H = window.Hundredfold || {};
  const reduce = () => H.reduceMotion?.() ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Back to results: return to the filtered catalog or search view ---------- */
  const backLink = document.querySelector('[data-back-link]');
  if (backLink) {
    const key = 'hundredfold:back';
    try {
      const ref = document.referrer ? new URL(document.referrer) : null;
      const path = ref && ref.origin === location.origin ? ref.pathname : '';
      // A hop between items (or a reload of one) keeps the saved view.
      if (!path.includes('/products/')) {
        if (/\/(collections\/[^/]+|search)/.test(path)) sessionStorage.setItem(key, path + ref.search);
        else sessionStorage.removeItem(key);
      }
      const back = sessionStorage.getItem(key);
      if (back) {
        backLink.href = back;
        backLink.hidden = false;
      }
    } catch {
      /* Storage blocked: the breadcrumbs still work. */
    }
  }

  /* ---------- Gallery: stage + thumbnail slots (roving tabindex, arrow keys) ---------- */
  if (!customElements.get('product-gallery')) {
    class ProductGallery extends HTMLElement {
      connectedCallback() {
        this.thumbs = Array.from(this.querySelectorAll('[data-thumb]'));
        this.classList.add('is-enhanced');
        this.addEventListener('click', (e) => {
          const t = e.target.closest('[data-thumb]');
          if (t) this.show(t.dataset.thumb);
        });
        this.addEventListener('keydown', (e) => {
          const t = e.target.closest('[data-thumb]');
          if (!t) return;
          const i = this.thumbs.indexOf(t);
          let next = null;
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = this.thumbs[(i + 1) % this.thumbs.length];
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = this.thumbs[(i - 1 + this.thumbs.length) % this.thumbs.length];
          else if (e.key === 'Home') next = this.thumbs[0];
          else if (e.key === 'End') next = this.thumbs[this.thumbs.length - 1];
          if (!next) return;
          e.preventDefault();
          this.show(next.dataset.thumb);
          next.focus();
        });
      }

      show(id) {
        const target = this.querySelector(`.gallery__item[data-media-id="${id}"]`);
        if (!target) return;
        this.querySelectorAll('.gallery__item').forEach((item) => {
          const on = item === target;
          item.classList.toggle('is-active', on);
          if (!on) item.querySelectorAll('video').forEach((v) => v.pause());
        });
        this.thumbs.forEach((t) => {
          const on = t.dataset.thumb === String(id);
          if (on) t.setAttribute('aria-current', 'true');
          else t.removeAttribute('aria-current');
          t.tabIndex = on ? 0 : -1;
        });
        target.querySelector('img')?.setAttribute('loading', 'eager');
      }
    }
    customElements.define('product-gallery', ProductGallery);
  }

  /* ---------- Variant picker ---------- */
  if (!customElements.get('variant-picker')) {
    class VariantPicker extends HTMLElement {
      connectedCallback() {
        this.variants = JSON.parse(this.querySelector('[data-variants]')?.textContent || '[]');
        this.select = this.querySelector('[data-variant-select]');
        this.section = this.closest('.inspect');
        this.addEventListener('change', (e) => {
          if (e.target.matches('.variants__radio')) this.update();
        });
        this.markAvailability(this.selectedOptions());
      }

      selectedOptions() {
        return Array.from(this.querySelectorAll('.variants__option')).map(
          (fs) => fs.querySelector('.variants__radio:checked')?.value
        );
      }

      update() {
        const options = this.selectedOptions();
        const variant = this.variants.find((v) => v.options.every((o, i) => o === options[i]));
        this.querySelectorAll('.variants__option').forEach((fs, i) => {
          const chosen = fs.querySelector('[data-option-chosen]');
          if (chosen) chosen.textContent = options[i] || '';
        });
        this.markAvailability(options);

        const form = this.section?.querySelector('product-form');
        if (!variant) {
          form?.setState('unavailable');
          return;
        }
        if (this.select) this.select.value = String(variant.id);
        form?.setState(variant.available ? 'available' : 'soldout');
        this.renderPrice(variant);
        if (variant.featured_media) this.section?.querySelector('product-gallery')?.show(variant.featured_media.id);

        const url = new URL(window.location.href);
        url.searchParams.set('variant', variant.id);
        history.replaceState({}, '', url);
      }

      /* Strike values that can't make an in-stock variant with the other current choices. */
      markAvailability(options) {
        this.querySelectorAll('.variants__option').forEach((fs, pos) => {
          fs.querySelectorAll('.variants__radio').forEach((radio) => {
            const test = options.slice();
            test[pos] = radio.value;
            const ok = this.variants.some((v) => v.available && v.options.every((o, i) => o === test[i]));
            const label = fs.querySelector(`label[for="${radio.id}"]`);
            label?.classList.toggle('is-unavailable', !ok);
            const note = label?.querySelector('[data-unavailable-note]');
            if (note) note.textContent = ok ? '' : ` ${H.strings?.unavailableVariant || ''}`;
          });
        });
      }

      renderPrice(variant) {
        const box = this.section?.querySelector('[data-product-price] .price');
        if (!box) return;
        const money = (c) => H.formatMoney(c, H.moneyFormat);
        const s = H.strings || {};
        if (variant.compare_at_price && variant.compare_at_price > variant.price) {
          box.innerHTML =
            `<span class="visually-hidden">${s.priceSale || ''}</span><span class="price__current">${money(variant.price)}</span>` +
            `<span class="visually-hidden">${s.priceRegular || ''}</span><s class="price__compare">${money(variant.compare_at_price)}</s>`;
        } else {
          box.innerHTML = `<span class="price__current">${money(variant.price)}</span>`;
        }
      }
    }
    customElements.define('variant-picker', VariantPicker);
  }

  /* ---------- Product form: AJAX add with an "equip snap" confirmation ---------- */
  if (!customElements.get('product-form')) {
    class ProductForm extends HTMLElement {
      connectedCallback() {
        this.form = this.querySelector('form');
        this.button = this.querySelector('[data-add-button]');
        this.label = this.querySelector('[data-add-label]');
        this.error = this.querySelector('[data-form-error]');
        this.qty = this.querySelector('input[name="quantity"]');
        this.state = this.button?.disabled ? 'soldout' : 'available';

        this.querySelectorAll('[data-qty]').forEach((b) =>
          b.addEventListener('click', () => {
            const next = Math.max(1, (parseInt(this.qty.value, 10) || 1) + Number(b.dataset.qty));
            this.qty.value = next;
          })
        );
        this.form?.addEventListener('submit', (e) => this.onSubmit(e));
      }

      setState(state) {
        this.state = state;
        if (!this.button) return;
        const s = H.strings || {};
        this.button.disabled = state !== 'available';
        this.label.textContent = state === 'available' ? s.addToCart : state === 'soldout' ? s.soldOut : s.unavailable;
        this.hideError();
      }

      showError(msg) {
        if (!this.error) return;
        this.error.textContent = msg;
        this.error.hidden = false;
      }
      hideError() { if (this.error) { this.error.hidden = true; this.error.textContent = ''; } }

      async onSubmit(e) {
        if (!H.cart || this.state !== 'available') return;
        e.preventDefault();
        if (this.button.getAttribute('aria-busy') === 'true') return;
        const id = Number(new FormData(this.form).get('id'));
        const quantity = Math.max(1, parseInt(this.qty?.value, 10) || 1);
        this.hideError();
        this.button.setAttribute('aria-busy', 'true');
        try {
          await H.cart.add([{ id, quantity }]);
          this.confirm();
        } catch (err) {
          this.showError(err.message || H.strings?.cartError);
        } finally {
          this.button.removeAttribute('aria-busy');
        }
      }

      confirm() {
        const s = H.strings || {};
        H.announce?.(s.added);
        if (H.cartType === 'drawer' && document.querySelector('cart-drawer')) return;
        clearTimeout(this.snapTimer);
        this.button.classList.add('is-added');
        this.label.textContent = s.added;
        this.snapTimer = setTimeout(() => {
          this.button.classList.remove('is-added');
          if (this.state === 'available') this.label.textContent = s.addToCart;
        }, reduce() ? 2000 : 1400);
      }
    }
    customElements.define('product-form', ProductForm);
  }

  /* ---------- Recommendations fallback (lazy) ---------- */
  if (!customElements.get('product-recommendations')) {
    class ProductRecommendations extends HTMLElement {
      connectedCallback() {
        const io = new IntersectionObserver(
          (entries) => {
            if (!entries.some((en) => en.isIntersecting)) return;
            io.disconnect();
            this.load();
          },
          { rootMargin: '0px 0px 400px 0px' }
        );
        io.observe(this);
      }
      async load() {
        try {
          const html = await fetch(this.dataset.url).then((r) => r.text());
          const doc = new DOMParser().parseFromString(html, 'text/html');
          const result = doc.querySelector('[data-recommendations-result]');
          if (result && result.children.length) this.replaceChildren(...result.childNodes);
          else this.classList.add('is-empty');
        } catch (_) {
          this.classList.add('is-empty');
        }
      }
    }
    customElements.define('product-recommendations', ProductRecommendations);
  }
})();
