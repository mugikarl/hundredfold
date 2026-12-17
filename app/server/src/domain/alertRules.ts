import {
  CLASS_LABELS,
  SCORED_STATUSES,
  SLOT_LABELS,
  severityRank,
  type AlertSeverity,
  type AlertType,
  type DropStatus,
  type HeroClass,
  type Settings,
} from '@drop-planner/shared';
import type { SetHealthResult } from './setHealth';
import { formatHours, hoursBetween, safeRatio } from './stats';

export interface AlertItemInput {
  dropItemId: number;
  variantId: number;
  /** "Vanguard Guild Hoodie / M" */
  label: string;
  available: number;
  stockCap: number;
  unitsSold: number;
  preorderEnabled: boolean;
  preorders: number;
  preorderCap: number;
  projectedSelloutAt: Date | null;
}

export interface AlertDropInput {
  id: number;
  name: string;
  status: DropStatus;
  launchAt: Date;
  endAt: Date;
  items: AlertItemInput[];
}

export interface DesiredAlert {
  type: AlertType;
  severity: AlertSeverity;
  /** Identity of the condition: one open alert per key, ever. */
  dedupeKey: string;
  message: string;
  /** Short name for activity rows: "Chaplain set broken". */
  subject: string;
  dropId: number | null;
  variantId: number | null;
  heroClass: HeroClass | null;
}

export interface AlertRuleInput {
  drops: readonly AlertDropInput[];
  setHealth: readonly SetHealthResult[];
  settings: Pick<
    Settings,
    'lowStockPct' | 'underperformSellThroughPct' | 'preorderNearPct' | 'setSize'
  >;
  now: Date;
}

const ITEM_SUBJECTS = {
  SELLOUT_RISK: 'sellout risk',
  LOW_STOCK: 'low stock',
  PREORDER_CAP_NEAR: 'preorder cap',
  UNDERPERFORMING: 'underperforming',
} as const;

const itemKey = (type: AlertType, dropId: number, variantId: number) =>
  `${type}:drop:${dropId}:variant:${variantId}`;
const classKey = (type: AlertType, heroClass: HeroClass) => `${type}:class:${heroClass}`;

function itemAlerts(drop: AlertDropInput, input: AlertRuleInput): DesiredAlert[] {
  const { settings, now } = input;
  const alerts: DesiredAlert[] = [];
  const windowHours = hoursBetween(drop.launchAt, drop.endAt);
  const elapsedShare = windowHours > 0 ? hoursBetween(drop.launchAt, now) / windowHours : 0;

  const base = (type: keyof typeof ITEM_SUBJECTS, item: AlertItemInput) => ({
    type,
    subject: `${item.label} · ${ITEM_SUBJECTS[type]}`,
    dedupeKey: itemKey(type, drop.id, item.variantId),
    dropId: drop.id,
    variantId: item.variantId,
    heroClass: null,
  });

  for (const item of drop.items) {
    // SELLOUT_RISK: stock is projected to run out while the drop is still running.
    if (item.projectedSelloutAt && item.projectedSelloutAt < drop.endAt) {
      const hoursToSellout = Math.max(0, hoursBetween(now, item.projectedSelloutAt));
      const earlyBy = hoursBetween(item.projectedSelloutAt, drop.endAt);
      alerts.push({
        ...base('SELLOUT_RISK', item),
        severity: hoursToSellout <= 24 ? 'critical' : 'warning',
        message: `${item.label} is projected to sell out in ${formatHours(hoursToSellout)}, ${formatHours(earlyBy)} before ${drop.name} ends.`,
      });
    }

    // LOW_STOCK: below X% of the stock cap. Sold out is the critical form of it.
    if (item.stockCap > 0 && item.available < (item.stockCap * settings.lowStockPct) / 100) {
      const soldOut = item.available <= 0;
      alerts.push({
        ...base('LOW_STOCK', item),
        severity: soldOut ? 'critical' : 'warning',
        message: soldOut
          ? `${item.label} is sold out in ${drop.name}.`
          : `${item.label} has ${item.available} left of a ${item.stockCap} cap (below ${settings.lowStockPct}%).`,
      });
    }

    // PREORDER_CAP_NEAR: at or above the configured share of the cap.
    if (item.preorderEnabled && item.preorderCap > 0) {
      const share = item.preorders / item.preorderCap;
      if (share >= settings.preorderNearPct / 100) {
        const full = item.preorders >= item.preorderCap;
        alerts.push({
          ...base('PREORDER_CAP_NEAR', item),
          severity: full ? 'critical' : 'warning',
          message: full
            ? `${item.label} has reached its preorder cap (${item.preorders}/${item.preorderCap}).`
            : `${item.label} preorders are at ${Math.round(share * 100)}% of the cap (${item.preorders}/${item.preorderCap}).`,
        });
      }
    }

    // UNDERPERFORMING: past half the window and sell-through under the threshold.
    if (drop.status === 'live' && elapsedShare > 0.5) {
      const sellThrough = safeRatio(item.unitsSold, item.unitsSold + Math.max(0, item.available));
      if (sellThrough * 100 < settings.underperformSellThroughPct) {
        alerts.push({
          ...base('UNDERPERFORMING', item),
          severity: 'info',
          message: `${item.label} has sold ${Math.round(sellThrough * 100)}% with ${Math.round(elapsedShare * 100)}% of ${drop.name} gone (target ${settings.underperformSellThroughPct}%).`,
        });
      }
    }
  }
  return alerts;
}

function setAlerts(input: AlertRuleInput): DesiredAlert[] {
  return input.setHealth.flatMap((set): DesiredAlert[] => {
    if (set.status === 'healthy') return [];
    const type: AlertType = set.status === 'broken' ? 'SET_BROKEN' : 'SET_AT_RISK';
    const blockers = set.slots
      .filter((s) => set.blockingSlots.includes(s.slot))
      .map((s) => {
        const name = s.products.map((p) => p.title).join(' / ') || 'no product';
        const detail = s.state === 'low' ? `${s.available} left` : s.state;
        return `${SLOT_LABELS[s.slot]} (${name}, ${detail})`;
      });
    const className = CLASS_LABELS[set.heroClass];
    const message =
      set.status === 'broken'
        ? `${className} set broken: only ${set.anyStockSlots} of 6 slots have stock, ${set.setSize} needed for a full set in the Set Builder. Blocking: ${blockers.join('; ')}.`
        : `${className} set at risk: ${set.stockedSlots} of 6 slots are comfortably stocked, ${set.setSize} needed. Running low: ${blockers.join('; ')}.`;
    return [
      {
        type,
        severity: set.status === 'broken' ? 'critical' : 'warning',
        dedupeKey: classKey(type, set.heroClass),
        message,
        subject: `${className} set ${set.status === 'broken' ? 'broken' : 'at risk'}`,
        dropId: null,
        variantId: null,
        heroClass: set.heroClass,
      },
    ];
  });
}

/**
 * The alerts that *should* be open right now. Pure: the service diffs this against the
 * database with `reconcileAlerts`. Only scheduled and live drops are evaluated, so an
 * ended or cancelled drop's alerts resolve themselves on the next run.
 */
export function evaluateAlerts(input: AlertRuleInput): DesiredAlert[] {
  const drops = input.drops.filter((d) => SCORED_STATUSES.includes(d.status));
  return [...drops.flatMap((d) => itemAlerts(d, input)), ...setAlerts(input)].sort(
    (a, b) => severityRank(a.severity) - severityRank(b.severity),
  );
}

export interface ExistingAlert {
  id: number;
  dedupeKey: string;
  status: 'open' | 'acknowledged';
  severity: AlertSeverity;
  message: string;
  subject: string | null;
}

export interface AlertReconciliation {
  open: DesiredAlert[];
  /** Condition cleared: resolve automatically (resolved_by = system). */
  resolve: number[];
  /** Same condition, new numbers or severity. `reopen` = escalated while acknowledged. */
  update: {
    id: number;
    severity: AlertSeverity;
    message: string;
    subject: string;
    reopen: boolean;
  }[];
}

/**
 * Dedupe + auto-resolve as a pure diff:
 * - a desired alert whose key is already open/acknowledged is not opened again;
 * - an existing alert whose key is no longer desired is resolved;
 * - an acknowledged alert that gets *more* severe goes back to open, because the
 *   merchant acknowledged a milder version of the problem.
 * A staff-resolved alert is not "existing" here, so if its condition still holds the
 * next run opens a fresh one: resolve means "fixed", acknowledge means "seen".
 */
export function reconcileAlerts(
  desired: readonly DesiredAlert[],
  existing: readonly ExistingAlert[],
): AlertReconciliation {
  const byKey = new Map(existing.map((a) => [a.dedupeKey, a]));
  const desiredKeys = new Set<string>();
  const result: AlertReconciliation = { open: [], resolve: [], update: [] };

  for (const alert of desired) {
    if (desiredKeys.has(alert.dedupeKey)) continue;
    desiredKeys.add(alert.dedupeKey);
    const current = byKey.get(alert.dedupeKey);
    if (!current) {
      result.open.push(alert);
      continue;
    }
    // A missing subject (an alert opened before they were stored) is filled in once.
    if (
      current.severity !== alert.severity ||
      current.message !== alert.message ||
      current.subject === null
    ) {
      const escalated = severityRank(alert.severity) < severityRank(current.severity);
      result.update.push({
        id: current.id,
        severity: alert.severity,
        message: alert.message,
        subject: current.subject ?? alert.subject,
        reopen: escalated && current.status === 'acknowledged',
      });
    }
  }

  for (const alert of existing) {
    if (!desiredKeys.has(alert.dedupeKey)) result.resolve.push(alert.id);
  }
  return result;
}
