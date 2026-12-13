import { describe, expect, it } from 'vitest';
import type { ActivityEntry } from '@drop-planner/shared';
import { describeActivity } from './activityText';

const entry = (patch: Partial<ActivityEntry>): ActivityEntry => ({
  id: 1,
  actorType: 'staff',
  actorId: null,
  entityType: 'drop',
  entityId: '6',
  action: 'drop.created',
  diff: null,
  createdAt: '2026-12-14T00:00:00Z',
  ...patch,
});

describe('describeActivity', () => {
  it('names status changes with their reason', () => {
    expect(
      describeActivity(
        entry({
          action: 'drop.status_changed',
          actorType: 'system',
          diff: {
            before: { status: 'scheduled' },
            after: { status: 'live', reason: 'Launch time reached' },
          },
        }),
      ),
    ).toEqual({ title: 'Scheduled → Live', detail: 'Launch time reached' });
  });

  it('lists the fields an edit changed', () => {
    const result = describeActivity(
      entry({
        action: 'drop.updated',
        diff: { before: { launchAt: 'a', items: [] }, after: { launchAt: 'b', items: [1] } },
      }),
    );
    expect(result).toEqual({ title: 'Drop edited', detail: 'Changed: launch, items' });
  });

  it('shows alert messages and tells a system clear from a staff resolve', () => {
    const diff = { before: { message: 'Low stock' }, after: null };
    expect(
      describeActivity(entry({ action: 'alert.resolved', actorType: 'system', diff })).title,
    ).toBe('Alert cleared');
    expect(describeActivity(entry({ action: 'alert.resolved', diff })).detail).toBe('Low stock');
  });

  it('falls back to a readable action name', () => {
    expect(describeActivity(entry({ action: 'shop.redact_completed' })).title).toBe(
      'Shop redact completed',
    );
  });
});
