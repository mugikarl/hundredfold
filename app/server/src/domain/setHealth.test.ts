import { describe, expect, it } from 'vitest';
import { computeSetHealth } from './setHealth';
import { catalog } from './fixtures';

const options = { setSize: 4, lowStockThreshold: 5 };
const byClass = (results: ReturnType<typeof computeSetHealth>, heroClass: string) => {
  const found = results.find((r) => r.heroClass === heroClass);
  if (!found) throw new Error(`no result for ${heroClass}`);
  return found;
};

describe('computeSetHealth', () => {
  it('a fully stocked catalog is healthy for every class', () => {
    const results = computeSetHealth(catalog(25), options);
    expect(results.map((r) => r.status)).toEqual(['healthy', 'healthy', 'healthy', 'healthy']);
    expect(results.every((r) => r.blockingSlots.length === 0)).toBe(true);
  });

  it('Chaplain with 3 slots out is broken and names those slots (the seeded scenario)', () => {
    const results = computeSetHealth(
      catalog(25, { 'chaplain-replica-lantern': 0, 'vigil-cloak': 0, 'candlehood-beanie': 0 }),
      options,
    );
    const chaplain = byClass(results, 'chaplain');
    expect(chaplain.status).toBe('broken');
    expect(chaplain.anyStockSlots).toBe(3);
    expect(chaplain.blockingSlots.sort()).toEqual(['cloak', 'head', 'weapon']);
    expect(byClass(results, 'vanguard').status).toBe('healthy');
  });

  it('exactly set-size slots with stock is still completable', () => {
    const chaplain = byClass(
      computeSetHealth(catalog(25, { 'chaplain-replica-lantern': 0, 'vigil-cloak': 0 }), options),
      'chaplain',
    );
    expect(chaplain.status).toBe('healthy');
    expect(chaplain.stockedSlots).toBe(4);
  });

  it('low slots make a set at risk but not broken, and they are the blockers', () => {
    const warden = byClass(
      computeSetHealth(
        catalog(25, { 'warden-fletcher-cap': 2, 'longbow-pin-set': 5, 'mossweave-field-cloak': 0 }),
        options,
      ),
      'warden',
    );
    // ok: body, companion, trinket (3) · low: head, weapon · out: cloak
    expect(warden.status).toBe('at_risk');
    expect(warden.stockedSlots).toBe(3);
    expect(warden.anyStockSlots).toBe(5);
    expect(warden.blockingSlots.sort()).toEqual(['cloak', 'head', 'weapon']);
    expect(warden.slots.find((s) => s.slot === 'head')?.state).toBe('low');
  });

  it('a class with a missing slot reports it as missing', () => {
    const products = catalog(25).filter((p) => p.handle !== 'ironjaw-plush');
    const vanguard = byClass(computeSetHealth(products, options), 'vanguard');
    const companion = vanguard.slots.find((s) => s.slot === 'companion');
    expect(companion?.state).toBe('missing');
    expect(companion?.products).toEqual([]);
    // 5 stocked slots still clears a 4-piece set.
    expect(vanguard.status).toBe('healthy');
  });

  it('a class with missing slots and stock-outs below set size is broken', () => {
    const products = catalog(25, { 'arcanist-sigil-tee': 0, 'starweave-cloak': 0 }).filter(
      (p) => p.handle !== 'bookmoth-plush',
    );
    const arcanist = byClass(computeSetHealth(products, options), 'arcanist');
    expect(arcanist.status).toBe('broken');
    expect(arcanist.blockingSlots.sort()).toEqual(['body', 'cloak', 'companion']);
  });

  it('a class with no products at all is broken with every slot missing', () => {
    const products = catalog(25).filter((p) => p.heroClass !== 'warden');
    const warden = byClass(computeSetHealth(products, options), 'warden');
    expect(warden.status).toBe('broken');
    expect(warden.slots.every((s) => s.state === 'missing')).toBe(true);
  });

  it('Guild-wide products never count toward a set, even with a slot tag', () => {
    // Zero out every Chaplain trinket; the Guild-wide Summit trinkets must not fill it.
    const chaplain = byClass(
      computeSetHealth(catalog(25, { 'vigil-bead-bracelet': 0 }), options),
      'chaplain',
    );
    const trinket = chaplain.slots.find((s) => s.slot === 'trinket');
    expect(trinket?.state).toBe('out');
    expect(trinket?.products.map((p) => p.handle)).toEqual(['vigil-bead-bracelet']);
  });

  it('sums stock across several products sharing a slot', () => {
    const products = [
      ...catalog(25, { 'vanguard-bulwark-beanie': 1 }),
      {
        id: 99,
        title: 'Second Helm',
        handle: 'second-helm',
        heroClass: 'vanguard' as const,
        slot: 'head' as const,
        available: 6,
      },
    ];
    const head = byClass(computeSetHealth(products, options), 'vanguard').slots.find(
      (s) => s.slot === 'head',
    );
    expect(head?.available).toBe(7);
    expect(head?.state).toBe('ok');
    expect(head?.products).toHaveLength(2);
  });

  it('respects a different set size', () => {
    const products = catalog(25, { 'pip-plush': 0, 'vigil-cloak': 0 });
    expect(byClass(computeSetHealth(products, { ...options, setSize: 5 }), 'chaplain').status).toBe(
      'broken',
    );
    expect(byClass(computeSetHealth(products, { ...options, setSize: 4 }), 'chaplain').status).toBe(
      'healthy',
    );
  });
});
