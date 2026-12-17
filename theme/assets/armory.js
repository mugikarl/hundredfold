/* Hundredfold: <armory-loadout>. Equip Your Climber.
   Without JS every class panel is a stacked /cart/add form (unticked pieces post quantity 0).
   With JS: class tabs (hash-linked), pieces snap onto the climber and into their sockets,
   the set meter previews the bonus, and the loadout goes to the cart in one AJAX call. */
(() => {
  if (customElements.get('armory-loadout')) return;
  const H = window.Hundredfold || {};
  const fill = (tmpl, map) => (tmpl || '').replace(/\[(\w+)\]/g, (m, k) => (k in map ? map[k] : m));
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  class ArmoryLoadout extends HTMLElement {
    connectedCallback() {
      this.threshold = Number(this.dataset.threshold);
      this.percent = Number(this.dataset.percent) || 0;
      this.panels = Array.from(this.querySelectorAll('[data-armory-panel]'));
      this.tabs = Array.from(this.querySelectorAll('[data-armory-tab]'));
      this.classList.add('is-enhanced');

      this.tabs.forEach((tab) => {
        tab.addEventListener('click', (e) => {
          e.preventDefault();
          this.show(tab.dataset.armoryTab, true);
        });
        tab.addEventListener('keydown', (e) => this.onTabKey(e, tab));
      });

      this.panels.forEach((panel) => {
        panel.addEventListener('change', (e) => {
          if (e.target.matches('[data-equip]')) this.onEquip(panel, e.target);
          else if (e.target.matches('select[data-variant]')) this.update(panel);
        });
        panel.addEventListener('click', (e) => {
          const socket = e.target.closest('[data-socket]');
          if (socket) this.onSocket(panel, socket);
        });
        panel.addEventListener('submit', (e) => this.onSubmit(e, panel));
        this.update(panel, false);
      });

      // Any add or change (here, the drawer, another section) re-renders the cart data: re-read it.
      this.onCart = () => this.panels.forEach((panel) => this.update(panel, false));
      document.addEventListener('cart:rendered', this.onCart);

      this.onHash = () => {
        const key = location.hash.slice(1);
        if (this.panels.some((p) => p.dataset.armoryPanel === key)) this.show(key, false);
      };
      window.addEventListener('hashchange', this.onHash);
      const initial = location.hash.slice(1);
      this.show(this.panels.some((p) => p.dataset.armoryPanel === initial) ? initial : this.panels[0]?.dataset.armoryPanel, false);
    }

    disconnectedCallback() {
      window.removeEventListener('hashchange', this.onHash);
      document.removeEventListener('cart:rendered', this.onCart);
    }

    show(key, fromTab) {
      if (!key) return;
      this.panels.forEach((p) => { p.hidden = p.dataset.armoryPanel !== key; });
      this.tabs.forEach((t) => {
        if (t.dataset.armoryTab === key) t.setAttribute('aria-current', 'true');
        else t.removeAttribute('aria-current');
      });
      const shown = this.panels.find((p) => p.dataset.armoryPanel === key);
      if (shown) this.update(shown, false);
      if (fromTab) history.replaceState(history.state, '', `#${key}`);
    }

    onTabKey(e, tab) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const i = this.tabs.indexOf(tab);
      const next = this.tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + this.tabs.length) % this.tabs.length];
      next.focus();
      this.show(next.dataset.armoryTab, true);
    }

    /* One piece per slot: equipping a piece unequips any other piece in the same slot. */
    onEquip(panel, box) {
      if (box.checked) {
        panel.querySelectorAll(`[data-equip][data-slot="${box.dataset.slot}"]`).forEach((other) => {
          if (other !== box) other.checked = false;
        });
      }
      this.update(panel, true, box.dataset.slot);
    }

    onSocket(panel, socket) {
      const slot = socket.dataset.socket;
      const equipped = panel.querySelector(`[data-equip][data-slot="${slot}"]:checked`);
      if (equipped) {
        equipped.checked = false;
        this.update(panel, true, slot);
        return;
      }
      const first = panel.querySelector(`[data-equip][data-slot="${slot}"]:not([disabled])`);
      if (!first) return;
      first.closest('.bag-item')?.scrollIntoView({ block: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' });
      first.focus({ preventScroll: true });
    }

    priceOf(item) {
      const v = item.querySelector('[data-variant]');
      if (!v) return 0;
      const src = v.tagName === 'SELECT' ? v.selectedOptions[0] : v;
      return Number(src?.dataset.price) || 0;
    }

    readCart() {
      try {
        return JSON.parse(this.querySelector('[data-armory-cart]').textContent);
      } catch {
        return { classes: {}, products: {} };
      }
    }

    update(panel, animate = false, changedSlot = null) {
      const cart = this.readCart();
      const inCart = cart.classes[panel.dataset.armoryPanel] || 0;
      const items = Array.from(panel.querySelectorAll('.bag-item'));
      let count = 0;
      let total = 0;

      items.forEach((item) => {
        const box = item.querySelector('[data-equip]');
        const price = this.priceOf(item);
        const priceEl = item.querySelector('[data-item-price]');
        if (priceEl && H.formatMoney) priceEl.textContent = H.formatMoney(price);
        const on = !!box?.checked;
        item.classList.toggle('is-equipped', on);
        const has = cart.products[item.dataset.productId] > 0;
        item.classList.toggle('is-in-cart', has);
        const flag = item.querySelector('[data-in-cart-flag]');
        if (flag) flag.hidden = !has;
        const state = item.querySelector('[data-equip-state]');
        if (state && !box.disabled) state.textContent = on ? this.dataset.strEquipped : has ? this.dataset.strAddAnother : this.dataset.strEquip;
        if (on) { count += 1; total += price; }
      });

      // A slot shows the ticked piece, else the one already in the cart.
      const pickIn = (slot) => panel.querySelector(`[data-equip][data-slot="${slot}"]:checked`)
        || panel.querySelector(`.bag-item.is-in-cart [data-equip][data-slot="${slot}"]`);

      // Sockets and climber layers
      panel.querySelectorAll('[data-socket]').forEach((socket) => {
        const slot = socket.dataset.socket;
        const box = pickIn(slot);
        let img = socket.querySelector('.socket__img');
        if (!img) {
          img = document.createElement('img');
          img.className = 'socket__img';
          img.alt = '';
          img.width = 96;
          img.height = 96;
          img.hidden = true;
          socket.querySelector('.socket__plate').prepend(img);
        }
        const title = socket.querySelector('[data-socket-title]');
        const meta = socket.querySelector('[data-socket-meta]');
        const slotName = socket.querySelector('.socket__slot')?.textContent.trim() || slot;
        if (!socket.dataset.emptyText) socket.dataset.emptyText = title.textContent;
        socket.classList.toggle('is-filled', !!box);
        socket.classList.toggle('is-in-cart', !!box && !box.checked);
        if (box) {
          const item = box.closest('.bag-item');
          socket.dataset.rarity = item?.dataset.rarity || 'common';
          if (box.dataset.img) { img.src = box.dataset.img; img.hidden = false; } else { img.hidden = true; }
          title.textContent = box.dataset.title;
          meta.textContent = box.checked
            ? `${box.dataset.rarityLabel} · ${H.formatMoney ? H.formatMoney(this.priceOf(item)) : ''}`
            : this.dataset.strInCart;
          socket.setAttribute('aria-label', fill(box.checked ? this.dataset.strSnap : this.dataset.strCartSocket, { slot: slotName, title: box.dataset.title }));
        } else {
          delete socket.dataset.rarity;
          img.hidden = true;
          img.removeAttribute('src');
          title.textContent = socket.dataset.emptyText;
          meta.textContent = '';
          socket.setAttribute('aria-label', fill(this.dataset.strUnsnap, { slot: slotName }));
        }
        if (animate && slot === changedSlot && box && !reduceMotion()) this.snap(socket);
      });

      panel.querySelectorAll('[data-mini-socket]').forEach((mini) => {
        const slot = mini.dataset.miniSocket;
        const box = pickIn(slot);
        const img = mini.querySelector('img');
        mini.classList.toggle('is-filled', !!box);
        if (box) {
          mini.dataset.rarity = box.closest('.bag-item')?.dataset.rarity || 'common';
          if (box.dataset.img) { img.src = box.dataset.img; img.hidden = false; }
        } else {
          delete mini.dataset.rarity;
          img.hidden = true;
          img.removeAttribute('src');
        }
        if (animate && slot === changedSlot && box && !reduceMotion()) this.snap(mini);
      });

      panel.querySelectorAll('[data-layer]').forEach((layer) => {
        const on = !!pickIn(layer.dataset.layer);
        layer.classList.toggle('is-on', on);
        if (animate && on && layer.dataset.layer === changedSlot && !reduceMotion()) this.snap(layer);
      });

      // Meter and bonus copy
      const className = panel.dataset.className;
      const total_count = inCart + count;
      const unlocked = total_count >= this.threshold;
      const cartComplete = inCart >= this.threshold;
      panel.querySelectorAll('.armory__pip').forEach((pip, i) => pip.classList.toggle('is-on', i < total_count));
      panel.classList.toggle('is-unlocked', unlocked);

      const countEl = panel.querySelector('[data-armory-count]');
      if (countEl) countEl.textContent = fill(this.dataset.strProgress, { n: Math.min(total_count, this.threshold), threshold: this.threshold });
      const bonus = panel.querySelector('[data-armory-bonus]');
      if (bonus) {
        const left = this.threshold - total_count;
        const text = cartComplete
          ? fill(this.dataset.strCompleteCart, { percent: this.percent })
          : unlocked
          ? fill(this.dataset.strUnlocked, { percent: this.percent, class: className })
          : fill(left === 1 ? this.dataset.strNeedOne : this.dataset.strNeedOther, { n: left, class: className, percent: this.percent });
        const reward = fill(this.dataset.strReward, { percent: this.percent });
        const [before, ...rest] = text.split('[reward]');
        const strong = document.createElement('strong');
        strong.className = 'armory__reward';
        strong.textContent = reward;
        bonus.replaceChildren(before, ...(rest.length ? [strong, rest.join('[reward]')] : []));
      }

      const pieces = panel.querySelector('[data-armory-pieces]');
      if (pieces) pieces.textContent = fill(count === 1 ? this.dataset.strCountOne : this.dataset.strCountOther, { count });
      const money = (c) => (H.formatMoney ? H.formatMoney(c) : String(c / 100));
      const was = panel.querySelector('[data-armory-was]');
      const totalEl = panel.querySelector('[data-armory-total]');
      const estimate = panel.querySelector('[data-armory-estimate]');
      if (unlocked && count > 0 && this.percent > 0) {
        const after = Math.round(total * (100 - this.percent) / 100);
        was.textContent = money(total);
        was.hidden = false;
        totalEl.textContent = money(after);
        estimate.hidden = false;
      } else {
        was.hidden = true;
        totalEl.textContent = money(total);
        estimate.hidden = true;
      }

      const add = panel.querySelector('[data-armory-add]');
      const label = panel.querySelector('[data-armory-add-label]');
      if (add && !add.hasAttribute('aria-busy')) {
        add.disabled = false;
        add.setAttribute('aria-disabled', count === 0 ? 'true' : 'false');
        label.textContent = count > 0 ? this.dataset.strAdd : this.dataset.strEmptyButton;
      }
      panel.querySelector('[data-armory-error]')?.setAttribute('hidden', '');
      const toCart = panel.querySelector('[data-armory-to-cart]');
      if (toCart) toCart.hidden = !(cartComplete || panel.dataset.justAdded);

      // Set already complete in the cart and nothing picked: no ₱0.00 row, just View cart and a hint.
      const done = cartComplete && count === 0;
      const totalRow = panel.querySelector('.armory__total');
      const hint = panel.querySelector('[data-armory-hint]');
      if (totalRow) totalRow.hidden = done;
      if (hint) hint.hidden = !done;
      if (add) {
        const hide = done && !add.hasAttribute('aria-busy');
        if (hide && document.activeElement === add) toCart?.focus(); // don't drop keyboard focus to <body>
        add.hidden = hide;
      }
    }

    snap(el) {
      el.classList.remove('is-snapping');
      void el.offsetWidth;
      el.classList.add('is-snapping');
      el.addEventListener('animationend', () => el.classList.remove('is-snapping'), { once: true });
    }

    async onSubmit(e, panel) {
      if (!H.cart?.add) return; // let the form post normally
      e.preventDefault();
      const items = Array.from(panel.querySelectorAll('.bag-item'))
        .filter((item) => item.querySelector('[data-equip]')?.checked)
        .map((item) => ({ id: Number(item.querySelector('[data-variant]').value), quantity: 1 }));
      if (!items.length) {
        // Nothing equipped yet: the primary still answers by taking you to the first piece.
        const first = panel.querySelector('[data-equip]:not([disabled])');
        first?.closest('.bag-item')?.scrollIntoView({ block: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' });
        first?.focus({ preventScroll: true });
        return;
      }

      const add = panel.querySelector('[data-armory-add]');
      const label = panel.querySelector('[data-armory-add-label]');
      const error = panel.querySelector('[data-armory-error]');
      const toCart = panel.querySelector('[data-armory-to-cart]');
      error.hidden = true;
      add.setAttribute('aria-busy', 'true');
      try {
        await H.cart.add(items);
        // The picks are in the cart now: untick them so they aren't counted twice.
        panel.querySelectorAll('[data-equip]:checked').forEach((box) => { box.checked = false; });
        if (!document.querySelector('cart-drawer')) panel.dataset.justAdded = 'true';
        this.update(panel, false);
        label.textContent = this.dataset.strAdded;
        H.announce?.(`${this.dataset.strAdded}. ${toCart.textContent.trim()}`);
        window.setTimeout(() => {
          if (label.textContent === this.dataset.strAdded) this.update(panel, false);
        }, 2400);
      } catch (err) {
        error.textContent = err.message || H.strings?.cartError || '';
        error.hidden = false;
      } finally {
        add.removeAttribute('aria-busy');
      }
    }
  }

  customElements.define('armory-loadout', ArmoryLoadout);
})();
