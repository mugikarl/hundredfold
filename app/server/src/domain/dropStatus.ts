import { canTransition, allowedTransitions, type DropStatus } from '@drop-planner/shared';

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "an ended", "a live": every status reads right after its article. */
const withArticle = (status: DropStatus) => `${/^[aeiou]/.test(status) ? 'an' : 'a'} ${status}`;

/** Thrown for a status change the state machine does not allow. Mapped to HTTP 409. */
export class InvalidTransitionError extends Error {
  constructor(
    readonly from: DropStatus,
    readonly to: DropStatus,
  ) {
    const allowed = allowedTransitions(from);
    super(
      from === to
        ? `Drop is already ${from}.`
        : `Cannot move ${withArticle(from)} drop to ${to}. ` +
            (allowed.length > 0
              ? `Allowed next: ${allowed.join(', ')}.`
              : `${capitalize(withArticle(from))} drop is final.`),
    );
    this.name = 'InvalidTransitionError';
  }
}

export function assertTransition(from: DropStatus, to: DropStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

/**
 * Transitions the scheduler applies on its own, in order. Drafts never auto-advance
 * (scheduling is a merchant decision). A scheduled drop whose whole window has already
 * passed goes live and then ends in one run, so the log shows both steps.
 */
export function dueTransitions(
  drop: { status: DropStatus; launchAt: Date; endAt: Date },
  now: Date,
): DropStatus[] {
  const steps: DropStatus[] = [];
  let status = drop.status;
  if (status === 'scheduled' && drop.launchAt <= now) {
    steps.push('live');
    status = 'live';
  }
  if (status === 'live' && drop.endAt <= now) steps.push('ended');
  return steps;
}
