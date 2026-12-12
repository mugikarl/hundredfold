/* Hundredfold: <class-tabs>. Instant class filter over the loot table.
   Cards carry data-class from snippets/product-tags.liquid; cards without one are Guild-wide.
   Without JS each tab is a plain link to its class collection. State lives in ?class=. */
(() => {
  if (customElements.get('class-tabs')) return;
  const H = window.Hundredfold || {};
  const KEYS = ['all', 'vanguard', 'arcanist', 'warden', 'chaplain', 'guild'];

  class ClassTabs extends HTMLElement {
    connectedCallback() {
      this.root = this.closest('facet-form') || document;
      const fromUrl = new URLSearchParams(location.search).get('class');
      this.active = KEYS.includes(fromUrl) ? fromUrl : 'all';

      // Delegate from the section root so the empty-state "Show all" button works too.
      this.onClick = (e) => {
        const tab = e.target.closest('[data-class-tab]');
        if (!tab || !this.root.contains(tab)) return;
        e.preventDefault();
        this.select(tab.dataset.classTab, true);
      };
      this.root.addEventListener('click', this.onClick);
      this.onRendered = () => {
        const cls = new URLSearchParams(location.search).get('class');
        this.active = KEYS.includes(cls) ? cls : 'all';
        this.apply(this.active !== 'all');
      };
      document.addEventListener('facets:rendered', this.onRendered);
      this.apply(false);
    }

    disconnectedCallback() {
      this.root.removeEventListener('click', this.onClick);
      document.removeEventListener('facets:rendered', this.onRendered);
    }

    select(key, announce) {
      this.active = KEYS.includes(key) ? key : 'all';
      const url = new URL(location.href);
      if (this.active === 'all') url.searchParams.delete('class');
      else url.searchParams.set('class', this.active);
      history.replaceState(history.state, '', url);
      this.apply(announce);
    }

    matches(card) {
      if (this.active === 'all') return true;
      const c = card.dataset.class;
      return this.active === 'guild' ? !c : c === this.active;
    }

    apply(announce) {
      this.querySelectorAll('[data-class-tab]').forEach((tab) => {
        if (tab.dataset.classTab === this.active) tab.setAttribute('aria-current', 'true');
        else tab.removeAttribute('aria-current');
      });

      const results = this.root.querySelector('[data-facet-region="results"]');
      if (!results) return;
      let total = 0;
      results.querySelectorAll('.relic-card').forEach((card) => {
        const li = card.closest('li');
        const show = this.matches(card);
        if (li) li.hidden = !show;
        if (show) total += 1;
      });
      results.querySelectorAll('.loot-band').forEach((band) => {
        const n = band.querySelectorAll('li:not([hidden]) .relic-card').length;
        band.hidden = n === 0;
        const count = band.querySelector('[data-band-count]');
        if (count) count.textContent = n;
      });
      const empty = results.querySelector('[data-class-empty]');
      if (empty) empty.hidden = total > 0;

      if (announce) {
        const tmpl = total === 1 ? this.dataset.labelOne : this.dataset.labelOther;
        if (tmpl) H.announce?.(tmpl.replace('[count]', total));
      }
    }
  }

  customElements.define('class-tabs', ClassTabs);
})();
