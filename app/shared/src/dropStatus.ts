import type { DropStatus } from './catalog';

/**
 * Drop lifecycle: draft → scheduled → live → ended, and `cancelled` from any
 * non-terminal state. Shared so the UI only offers legal actions; the server is the
 * authority and rejects anything else (server/src/domain/dropStatus.ts).
 */
export const DROP_TRANSITIONS: Readonly<Record<DropStatus, readonly DropStatus[]>> = {
  draft: ['scheduled', 'cancelled'],
  scheduled: ['live', 'cancelled'],
  live: ['ended', 'cancelled'],
  ended: [],
  cancelled: [],
};

export function allowedTransitions(from: DropStatus): readonly DropStatus[] {
  return DROP_TRANSITIONS[from];
}

export function canTransition(from: DropStatus, to: DropStatus): boolean {
  return DROP_TRANSITIONS[from].includes(to);
}

/** Terminal drops are read-only: their fields and items can no longer be edited. */
export function isTerminal(status: DropStatus): boolean {
  return DROP_TRANSITIONS[status].length === 0;
}

/** Statuses that hold variants and are scored by the recompute job. */
export const SCORED_STATUSES: readonly DropStatus[] = ['scheduled', 'live'];

/** Statuses whose date windows block the same variant from another drop. */
export const OVERLAP_BLOCKING_STATUSES: readonly DropStatus[] = ['draft', 'scheduled', 'live'];

export const TRANSITION_VERBS: Record<DropStatus, string> = {
  draft: 'Move to draft',
  scheduled: 'Schedule',
  live: 'Go live',
  ended: 'End drop',
  cancelled: 'Cancel drop',
};
