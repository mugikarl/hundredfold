/* Hundredfold: <facet-form>. Live filtering + sort through the Section Rendering API.
   Without JS the same markup is a plain GET form. */
(() => {
  if (customElements.get('facet-form')) return;
  const H = window.Hundredfold || {};

  class FacetForm extends HTMLElement {
    connectedCallback() {
      this.sectionId = this.dataset.sectionId;
      this.form = this.querySelector('[data-facet-form]');
      this.drawer = this.querySelector('[data-filter-drawer]');
      this.timer = null;
      this.controller = null;

      this.addEventListener('change', (e) => {
        if (!e.target.closest('[data-facet-form]')) return;
        const wait = e.target.matches('[data-facet-price]') ? 500 : 250;
        this.queue(wait);
      });
      this.addEventListener('input', (e) => {
        if (e.target.matches('[data-facet-price]')) this.queue(700);
      });
      this.form?.addEventListener('submit', (e) => { e.preventDefault(); this.queue(0); });
      this.addEventListener('click', (e) => {
        const link = e.target.closest('a[data-facet-link]');
        if (link) { e.preventDefault(); this.render(new URL(link.href, location.origin).search, link); return; }
        if (e.target.closest('[data-filter-close]')) this.closeDrawer();
      });

      if (this.drawer) {
        this.drawer.addEventListener('toggle', () => {
          if (this.drawer.open) {
            this.releaseTrap = H.trapFocus?.(this.drawer);
            document.documentElement.style.overflow = 'hidden';
            this.drawer.querySelector('.filter-drawer__panel input:not([disabled]), [data-filter-close]:not(.filter-drawer__overlay)')?.focus();
          } else {
            this.releaseTrap?.();
            document.documentElement.style.overflow = '';
          }
        });
        this.drawer.addEventListener('keydown', (e) => {
          if (e.key === 'Escape' && this.drawer.open) { e.stopPropagation(); this.closeDrawer(); }
        });
      }

      window.addEventListener('popstate', () => this.render(location.search, null, false));
    }

    closeDrawer() {
      if (!this.drawer?.open) return;
      this.drawer.open = false;
      this.drawer.querySelector('summary')?.focus();
    }

    queue(wait) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.render(this.paramsFromForm()), wait);
    }

    paramsFromForm() {
      const params = new URLSearchParams();
      for (const [key, value] of new FormData(this.form)) {
        if (value === '') continue;
        params.append(key, value);
      }
      const q = params.toString();
      return q ? `?${q}` : '';
    }

    async render(search, trigger = null, push = true) {
      const results = this.querySelector('[data-facet-region="results"]');
      const activeId = document.activeElement?.id;
      this.controller?.abort();
      this.controller = new AbortController();
      results?.classList.add('is-loading');
      results?.setAttribute('aria-busy', 'true');

      const sep = search ? '&' : '?';
      try {
        const res = await fetch(`${location.pathname}${search}${sep}section_id=${this.sectionId}`, { signal: this.controller.signal });
        if (!res.ok) throw new Error(res.statusText);
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
        this.querySelectorAll('[data-facet-region]').forEach((region) => {
          const fresh = doc.querySelector(`[data-facet-region="${region.dataset.facetRegion}"]`);
          if (!fresh) return;
          region.replaceChildren(...fresh.childNodes);
          for (const attr of ['data-count', 'data-count-label']) {
            if (fresh.hasAttribute(attr)) region.setAttribute(attr, fresh.getAttribute(attr));
          }
        });
        const sort = this.querySelector('[data-facet-sort]');
        const freshSort = doc.querySelector('[data-facet-sort]');
        if (sort && freshSort) sort.value = freshSort.value;

        if (push) {
          // Keep the class tab (?class=) across filter and sort changes.
          const next = new URLSearchParams(search);
          const cls = new URLSearchParams(location.search).get('class');
          if (cls && !next.has('class')) next.set('class', cls);
          const q = next.toString();
          history.pushState({}, '', `${location.pathname}${q ? `?${q}` : ''}`);
        }
        document.dispatchEvent(new CustomEvent('facets:rendered', { detail: { sectionId: this.sectionId } }));

        // With a class tab active, <class-tabs> recounts; otherwise announce the server count.
        const label = this.querySelector('[data-facet-region="results"]')?.dataset.countLabel;
        const classActive = new URLSearchParams(location.search).get('class');
        if (label && (!classActive || classActive === 'all')) H.announce?.(label);

        const refocus = activeId && document.getElementById(activeId);
        if (refocus) refocus.focus();
        else if (trigger && !this.contains(document.activeElement)) {
          (this.drawer?.open ? this.drawer.querySelector('[data-filter-close]:not(.filter-drawer__overlay)') : this.querySelector('[data-facet-sort]'))?.focus();
        }
      } catch (err) {
        if (err.name === 'AbortError') return;
        window.location.search = search;
      } finally {
        results?.classList.remove('is-loading');
        results?.removeAttribute('aria-busy');
      }
    }
  }

  customElements.define('facet-form', FacetForm);
})();
