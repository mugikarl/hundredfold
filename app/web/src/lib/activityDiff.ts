import {
  DROP_STATUSES,
  DROP_STATUS_LABELS,
  FACTOR_LABELS,
  FACTOR_KEYS,
  FLOORS,
  FLOOR_LABELS,
  isOneOf,
  type ActivityDiff,
} from '@drop-planner/shared';
import { formatDateTime } from './format';

/**
 * The before/after view of an activity entry as rows a person can read. Drop edits log
 * item changes as { added, removed, changed } (server/src/services/dropService.ts);
 * everything else is a flat before/after map, with settings weights as "weights.x".
 */
export interface DiffRow {
  field: string;
  before: string;
  after: string;
}

export interface ItemChangeSummary {
  added: string[];
  removed: string[];
  changed: { label: string; rows: DiffRow[] }[];
}

const FIELD_LABELS: Record<string, string> = {
  name: 'Name',
  eventName: 'In-game event',
  floor: 'Floor',
  launchAt: 'Launch',
  endAt: 'End',
  notes: 'Notes',
  status: 'Status',
  reason: 'Reason',
  available: 'Stock',
  stockCap: 'Stock cap',
  preorderEnabled: 'Preorders',
  preorderCap: 'Preorder cap',
  lowStockPct: 'Low stock below (% of cap)',
  underperformSellThroughPct: 'Underperforming below (% sold)',
  preorderNearPct: 'Preorder cap warning at (%)',
  setLowStockThreshold: 'Set slot stocked above (units)',
  safetyBufferPct: 'Restock safety buffer (%)',
  setSize: 'Set bonus size',
  message: 'Message',
  severity: 'Severity',
  type: 'Type',
  units: 'Units',
  lines: 'Order lines',
  setPurchase: 'Set purchase',
  preorderLines: 'Preorder lines',
  unmatchedLines: 'Lines not in the catalog',
};

export function fieldLabel(key: string): string {
  if (key.startsWith('weights.')) {
    const factor = key.slice('weights.'.length);
    return isOneOf(FACTOR_KEYS, factor) ? `Weight: ${FACTOR_LABELS[factor]}` : key;
  }
  if (FIELD_LABELS[key]) return FIELD_LABELS[key];
  const words = key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[._]/g, ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export function formatValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') {
    if (key === 'preorderEnabled') return value ? 'On' : 'Off';
    return value ? 'Yes' : 'No';
  }
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    if (key === 'status' && isOneOf(DROP_STATUSES, value)) return DROP_STATUS_LABELS[value];
    if (key === 'floor' && isOneOf(FLOORS, value)) return FLOOR_LABELS[value];
    if (ISO.test(value) && !Number.isNaN(Date.parse(value))) return formatDateTime(value);
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => formatValue(key, v)).join(', ');
  return JSON.stringify(value);
}

function rowsFrom(before: Record<string, unknown>, after: Record<string, unknown>): DiffRow[] {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (k) => k !== 'items',
  );
  return keys.map((key) => ({
    field: fieldLabel(key),
    before: formatValue(key, before[key]),
    after: formatValue(key, after[key]),
  }));
}

function isItemChanges(value: unknown): value is {
  added: string[];
  removed: string[];
  changed: { label: string; before: Record<string, unknown>; after: Record<string, unknown> }[];
} {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as { added?: unknown }).added) &&
    Array.isArray((value as { removed?: unknown }).removed) &&
    Array.isArray((value as { changed?: unknown }).changed)
  );
}

export function describeDiff(diff: ActivityDiff | null): {
  rows: DiffRow[];
  items: ItemChangeSummary | null;
} {
  if (!diff) return { rows: [], items: null };
  const before = diff.before ?? {};
  const after = diff.after ?? {};
  const raw = after.items;
  const items = isItemChanges(raw)
    ? {
        added: raw.added,
        removed: raw.removed,
        changed: raw.changed.map((c) => ({ label: c.label, rows: rowsFrom(c.before, c.after) })),
      }
    : null;
  return { rows: rowsFrom(before, after), items };
}

export function hasDiff(diff: ActivityDiff | null): boolean {
  const { rows, items } = describeDiff(diff);
  return rows.length > 0 || items !== null;
}
