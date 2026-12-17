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
  subject: null,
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
    ).toEqual({ title: 'Scheduled → Live', subject: null, detail: 'Launch time reached' });
  });

  it('names what a row is about', () => {
    expect(
      describeActivity(entry({ action: 'product.added', subject: 'ZZ Test Pin' })),
    ).toMatchObject({ title: 'Product added', subject: 'ZZ Test Pin' });
    expect(describeActivity(entry({ action: 'order.recorded', subject: '#1003' }))).toMatchObject({
      title: 'Order recorded',
      subject: '#1003',
    });
    const ended = entry({
      action: 'drop.status_changed',
      subject: 'Sunken Archive Reprint',
      diff: { before: { status: 'live' }, after: { status: 'ended' } },
    });
    expect(describeActivity(ended)).toMatchObject({
      title: 'Drop ended',
      subject: 'Sunken Archive Reprint',
    });
  });

  it('lists the fields an edit changed', () => {
    const result = describeActivity(
      entry({
        action: 'drop.updated',
        diff: { before: { launchAt: 'a', items: [] }, after: { launchAt: 'b', items: [1] } },
      }),
    );
    expect(result).toEqual({
      title: 'Drop edited',
      subject: null,
      detail: 'Changed: launch, items',
    });
  });

  it('shows alert messages and tells a system clear from a staff resolve', () => {
    const diff = { before: { message: 'Low stock' }, after: null };
    expect(
      describeActivity(entry({ action: 'alert.resolved', actorType: 'system', diff })).title,
    ).toBe('Alert cleared');
    expect(describeActivity(entry({ action: 'alert.resolved', diff })).detail).toBe('Low stock');
  });

  it('names what an alert row is about', () => {
    const cleared = entry({
      action: 'alert.resolved',
      actorType: 'system',
      entityType: 'alert',
      subject: 'Chaplain set broken',
    });
    expect(describeActivity(cleared)).toMatchObject({
      title: 'Alert cleared',
      subject: 'Chaplain set broken',
    });
    const opened = entry({
      action: 'alert.opened',
      actorType: 'system',
      entityType: 'alert',
      subject: 'Frostcrown Wyrm Plush · preorder cap',
    });
    expect(describeActivity(opened)).toMatchObject({
      title: 'Alert opened',
      subject: 'Frostcrown Wyrm Plush · preorder cap',
    });
  });

  it('words a sign-in and a recalculation', () => {
    expect(describeActivity(entry({ action: 'app.reauthorized' })).title).toBe('Signed in again');
    const diff = { before: null, after: { reason: 'After a catalog sync' } };
    expect(describeActivity(entry({ action: 'scores.recalculated', diff }))).toMatchObject({
      title: 'Scores recalculated',
      detail: 'After a catalog sync',
    });
  });

  it('falls back to a readable action name', () => {
    expect(describeActivity(entry({ action: 'shop.redact_completed' })).title).toBe(
      'Shop redact completed',
    );
  });
});
