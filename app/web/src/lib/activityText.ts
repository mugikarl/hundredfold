import {
  DROP_STATUS_LABELS,
  isOneOf,
  DROP_STATUSES,
  type ActivityEntry,
  type ActorType,
} from '@drop-planner/shared';

/**
 * Activity entries in plain words. The log stores machine actions ("drop.status_changed")
 * and before/after diffs; this turns them into "Scheduled → Live" or "Changed: launch,
 * items". Unknown actions fall back to a readable form of the action name, so a new
 * server action never shows up blank.
 */
export const ACTOR_LABELS: Record<ActorType, string> = {
  staff: 'Staff',
  system: 'Drop Planner',
  webhook: 'Shopify',
};

/** Every action the server logs, with its plain-words title (also the action filter). */
export const ACTION_TITLES: Record<string, string> = {
  'drop.created': 'Drop created',
  'drop.updated': 'Drop edited',
  'drop.status_changed': 'Status changed',
  'alert.opened': 'Alert opened',
  'alert.reopened': 'Alert reopened',
  'alert.acknowledged': 'Alert acknowledged',
  'alert.resolved': 'Alert resolved',
  'settings.updated': 'Settings changed',
  'catalog.synced': 'Catalog synced',
  'catalog.products_synced': 'Drop products synced',
  'catalog.resync_requested': 'Catalog resync requested',
  'product.added': 'Product added',
  'product.updated': 'Product updated',
  'product.deleted': 'Product deleted',
  'inventory.updated': 'Stock changed',
  'order.recorded': 'Order recorded',
  'order.already_recorded': 'Duplicate order ignored',
  'app.installed': 'App installed',
  'app.reinstalled': 'App reinstalled',
  'app.reauthorized': 'Signed in again',
  'app.uninstalled': 'App uninstalled',
  'scores.recalculated': 'Scores recalculated',
  'seed.applied': 'Synthetic demo data loaded',
};

const FIELD_LABELS: Record<string, string> = {
  name: 'name',
  eventName: 'event',
  floor: 'floor',
  launchAt: 'launch',
  endAt: 'end',
  notes: 'notes',
  items: 'items',
};

function humanize(action: string): string {
  const text = action.replace(/[._]/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const str = (value: unknown) => (typeof value === 'string' ? value : null);

export interface ActivityText {
  title: string;
  /** The name the row is about, shown after the title ("Product added: ZZ Test Pin"). */
  subject: string | null;
  detail: string | null;
}

export function describeActivity(entry: ActivityEntry): ActivityText {
  const { subject } = entry;
  const before = entry.diff?.before ?? null;
  const after = entry.diff?.after ?? null;
  const title = ACTION_TITLES[entry.action] ?? humanize(entry.action);

  switch (entry.action) {
    case 'scores.recalculated':
      return { title, subject, detail: str(after?.reason) };
    case 'drop.created':
      return { title, subject, detail: subject ? null : str(after?.name) };
    case 'drop.status_changed': {
      const from = str(before?.status);
      const to = str(after?.status);
      const label = (s: string | null) =>
        s && isOneOf(DROP_STATUSES, s) ? DROP_STATUS_LABELS[s] : s;
      const change = from && to ? `${label(from)} → ${label(to)}` : title;
      const named = subject && to ? `Drop ${label(to)?.toLowerCase()}` : change;
      return { title: named, subject, detail: str(after?.reason) };
    }
    case 'alert.opened':
    case 'alert.reopened':
    case 'alert.resolved':
    case 'alert.acknowledged':
      return {
        title:
          entry.action === 'alert.resolved' && entry.actorType === 'system'
            ? 'Alert cleared'
            : title,
        subject,
        detail: str(after?.message) ?? str(before?.message),
      };
    default: {
      const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
      if (keys.length === 0 || !entry.action.endsWith('updated')) {
        return { title, subject, detail: null };
      }
      const named = keys.map((k) => FIELD_LABELS[k] ?? k.replace(/\./g, ' '));
      return { title, subject, detail: `Changed: ${named.join(', ')}` };
    }
  }
}
