import { DROP_STATUS_LABELS, type DropStatus } from '@drop-planner/shared';

type Tone = 'neutral' | 'info' | 'success' | 'caution' | 'warning' | 'critical' | 'auto';

/** Live is the state that needs eyes, so it is the one with color; the rest stay quiet. */
const TONES: Record<DropStatus, Tone> = {
  draft: 'neutral',
  scheduled: 'info',
  live: 'success',
  ended: 'auto',
  cancelled: 'auto',
};

export function StatusBadge({ status }: { status: DropStatus }) {
  return <s-badge tone={TONES[status]}>{DROP_STATUS_LABELS[status]}</s-badge>;
}
