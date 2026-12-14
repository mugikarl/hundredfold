import { describe, expect, it } from 'vitest';
import { DROP_STATUSES, canTransition, type DropStatus } from '@drop-planner/shared';
import { InvalidTransitionError, assertTransition, dueTransitions } from './dropStatus';
import { HOUR_MS } from './stats';

const legal: [DropStatus, DropStatus][] = [
  ['draft', 'scheduled'],
  ['scheduled', 'live'],
  ['live', 'ended'],
  ['draft', 'cancelled'],
  ['scheduled', 'cancelled'],
  ['live', 'cancelled'],
];

describe('assertTransition', () => {
  it.each(legal)('%s → %s is allowed', (from, to) => {
    expect(() => assertTransition(from, to)).not.toThrow();
  });

  const illegal = DROP_STATUSES.flatMap((from) =>
    DROP_STATUSES.filter((to) => !legal.some(([f, t]) => f === from && t === to)).map(
      (to) => [from, to] as [DropStatus, DropStatus],
    ),
  );

  it.each(illegal)('%s → %s is rejected', (from, to) => {
    expect(() => assertTransition(from, to)).toThrow(InvalidTransitionError);
    expect(canTransition(from, to)).toBe(false);
  });

  it('explains what is allowed next', () => {
    expect(() => assertTransition('draft', 'live')).toThrow(
      'Cannot move a draft drop to live. Allowed next: scheduled, cancelled.',
    );
    expect(() => assertTransition('ended', 'cancelled')).toThrow(
      'Cannot move an ended drop to cancelled. An ended drop is final.',
    );
    expect(() => assertTransition('cancelled', 'live')).toThrow('A cancelled drop is final.');
    expect(() => assertTransition('live', 'live')).toThrow('Drop is already live.');
  });
});

describe('dueTransitions', () => {
  const now = new Date('2026-12-14T12:00:00Z');
  const at = (h: number) => new Date(now.getTime() + h * HOUR_MS);

  it('scheduled → live at launch', () => {
    expect(dueTransitions({ status: 'scheduled', launchAt: at(-1), endAt: at(10) }, now)).toEqual([
      'live',
    ]);
  });

  it('live → ended at end', () => {
    expect(dueTransitions({ status: 'live', launchAt: at(-10), endAt: at(0) }, now)).toEqual([
      'ended',
    ]);
  });

  it('a scheduled drop whose window already passed goes live then ends', () => {
    expect(dueTransitions({ status: 'scheduled', launchAt: at(-10), endAt: at(-1) }, now)).toEqual([
      'live',
      'ended',
    ]);
  });

  it('drafts, future drops and terminal drops do not move', () => {
    expect(dueTransitions({ status: 'draft', launchAt: at(-10), endAt: at(-1) }, now)).toEqual([]);
    expect(dueTransitions({ status: 'scheduled', launchAt: at(1), endAt: at(10) }, now)).toEqual(
      [],
    );
    expect(dueTransitions({ status: 'ended', launchAt: at(-10), endAt: at(-1) }, now)).toEqual([]);
    expect(dueTransitions({ status: 'cancelled', launchAt: at(-10), endAt: at(-1) }, now)).toEqual(
      [],
    );
  });
});
