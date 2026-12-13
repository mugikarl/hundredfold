import type { ActivityDiff } from '@drop-planner/shared';

type Plain = Record<string, unknown>;

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Before/after for the activity log, keeping only the keys that changed, so the log
 * shows "launchAt: Dec 20 → Dec 21" instead of two full records. null = nothing changed.
 */
export function diffFields(before: Plain, after: Plain): ActivityDiff | null {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const b: Plain = {};
  const a: Plain = {};
  for (const key of keys) {
    if (!same(before[key], after[key])) {
      b[key] = before[key] ?? null;
      a[key] = after[key] ?? null;
    }
  }
  return Object.keys(a).length === 0 ? null : { before: b, after: a };
}

export interface ItemSnapshot {
  key: string;
  label: string;
  stockCap: number;
  preorderEnabled: boolean;
  preorderCap: number;
}

export interface ItemChanges {
  added: string[];
  removed: string[];
  changed: { label: string; before: Plain; after: Plain }[];
}

/** What happened to a drop's item list between two saves, keyed by variant. */
export function diffItems(
  before: readonly ItemSnapshot[],
  after: readonly ItemSnapshot[],
): ItemChanges | null {
  const prev = new Map(before.map((i) => [i.key, i]));
  const next = new Map(after.map((i) => [i.key, i]));
  const changes: ItemChanges = { added: [], removed: [], changed: [] };

  for (const [key, item] of next) {
    const old = prev.get(key);
    if (!old) {
      changes.added.push(item.label);
      continue;
    }
    const fields = diffFields(
      {
        stockCap: old.stockCap,
        preorderEnabled: old.preorderEnabled,
        preorderCap: old.preorderCap,
      },
      {
        stockCap: item.stockCap,
        preorderEnabled: item.preorderEnabled,
        preorderCap: item.preorderCap,
      },
    );
    if (fields?.before && fields.after) {
      changes.changed.push({ label: item.label, before: fields.before, after: fields.after });
    }
  }
  for (const [key, item] of prev) if (!next.has(key)) changes.removed.push(item.label);

  const empty = !changes.added.length && !changes.removed.length && !changes.changed.length;
  return empty ? null : changes;
}
