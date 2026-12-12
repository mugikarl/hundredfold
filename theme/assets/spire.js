/* <spire-hero>: the tower lights floor tiers as you climb the page.
   - Scroll depth through the home page maps to floors 1–100; tiers ignite cumulatively.
   - Each tier link covers its floor band on the citadel; hovering or focusing it opens the
     plaque inside that floor, isolates the tier and dims the rest.
   - Without JS every window glows (see .no-js rule); with reduced motion, lights change
     instantly (transitions are zeroed in base.css) — colour still carries the meaning. */
class SpireHero extends HTMLElement {
  connectedCallback() {
    this.svg = this.querySelector('.spire');
    this.groups = new Map(Array.from(this.querySelectorAll('.spire__tier')).map((g) => [g.dataset.tier, g]));
    this.items = new Map(Array.from(this.querySelectorAll('.tier-ticks__item')).map((li) => [li.dataset.tier, li]));
    this.readout = this.querySelector('[data-floor-readout]');
    this.order = ['verdant', 'archive', 'forge', 'frost', 'summit'];
    this.bounds = { verdant: 1, archive: 26, forge: 51, frost: 76, summit: 100 };
    this.floor = 0;

    this.onScroll = this.onScroll.bind(this);
    window.addEventListener('scroll', this.onScroll, { passive: true });
    window.addEventListener('resize', this.onScroll, { passive: true });

    this.querySelectorAll('[data-tier-link]').forEach((link) => {
      const key = link.dataset.tierLink;
      link.addEventListener('pointerenter', () => this.revealTier(key));
      link.addEventListener('pointerleave', () => this.revealTier(null));
      link.addEventListener('focus', () => this.revealTier(key));
      link.addEventListener('blur', () => this.revealTier(null));
    });

    // First light: ignite the ground floor once the tower is in view.
    requestAnimationFrame(() => this.onScroll());
  }

  disconnectedCallback() {
    window.removeEventListener('scroll', this.onScroll);
    window.removeEventListener('resize', this.onScroll);
  }

  onScroll() {
    if (this.ticking) return;
    this.ticking = true;
    requestAnimationFrame(() => {
      this.ticking = false;
      const doc = document.documentElement;
      const max = Math.max(1, doc.scrollHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, window.scrollY / max));
      const floor = Math.max(1, Math.round(progress * 100));
      if (floor === this.floor) return;
      this.floor = floor;
      this.order.forEach((key) => {
        const lit = floor >= this.bounds[key];
        this.groups.get(key)?.classList.toggle('is-lit', lit);
        this.items.get(key)?.classList.toggle('is-lit', lit);
      });
      if (this.readout) this.readout.textContent = (this.readout.dataset.template || '[floor]').replace('[floor]', floor);
    });
  }

  revealTier(key) {
    this.focusTier(key);
    this.items.forEach((li, k) => li.classList.toggle('is-revealed', k === key));
  }

  focusTier(key) {
    if (!this.svg) return;
    this.svg.classList.toggle('is-focusing', Boolean(key));
    this.groups.forEach((g, k) => g.classList.toggle('is-focus', k === key));
  }
}
if (!customElements.get('spire-hero')) customElements.define('spire-hero', SpireHero);
