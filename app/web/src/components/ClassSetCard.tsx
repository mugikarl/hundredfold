import {
  CLASS_LABELS,
  SLOT_LABELS,
  type SetHealthView,
  type SlotState,
} from '@drop-planner/shared';
import { SET_STATUS } from './SetHealthGrid';

const SLOT_BADGE: Record<SlotState, { tone: 'critical' | 'warning' | 'neutral'; label: string }> = {
  out: { tone: 'critical', label: 'Out' },
  low: { tone: 'warning', label: 'Low' },
  ok: { tone: 'neutral', label: 'In stock' },
  missing: { tone: 'neutral', label: 'No product' },
};

/**
 * One hero class: its status, how many slots are stocked against the set size, and
 * each Armory slot with its product and stock. Blocking slots are named in a sentence,
 * so the fix ("restock the Vigil Cloak") is readable without decoding colors.
 */
export function ClassSetCard({ set }: { set: SetHealthView }) {
  const status = SET_STATUS[set.status];
  const blocking = set.blockingSlots.map((slot) => SLOT_LABELS[slot]);
  return (
    <s-section accessibilityLabel={`${CLASS_LABELS[set.heroClass]} set`}>
      <s-stack gap="base">
        <s-stack gap="small-300">
          <s-stack
            direction="inline"
            justifyContent="space-between"
            alignItems="center"
            gap="small-200"
          >
            <s-heading>{CLASS_LABELS[set.heroClass]}</s-heading>
            <s-badge tone={status.tone}>{status.label}</s-badge>
          </s-stack>
          <s-text color="subdued">
            {`${set.stockedSlots} of ${set.slots.length} slots well stocked · a set needs ${set.setSize}`}
          </s-text>
          {blocking.length > 0 && set.status !== 'healthy' ? (
            <s-text>{`${set.status === 'broken' ? 'Blocked by' : 'Running low'}: ${blocking.join(', ')}`}</s-text>
          ) : null}
        </s-stack>

        <ul className="dp-list dp-slots">
          {set.slots.map((slot) => {
            const badge = SLOT_BADGE[slot.state];
            const titles = slot.products.map((p) => p.title).join(', ');
            return (
              <li
                key={slot.slot}
                className="dp-slot"
                data-blocking={set.blockingSlots.includes(slot.slot) || undefined}
              >
                <s-text color="subdued">{SLOT_LABELS[slot.slot]}</s-text>
                <s-text>{titles || 'No product tagged for this slot'}</s-text>
                {slot.state === 'ok' ? (
                  // Healthy slots stay quiet so the problem slots stand out.
                  <span className="dp-slot__count" aria-label={`${slot.available} in stock`}>
                    {slot.available}
                  </span>
                ) : (
                  <s-badge tone={badge.tone}>
                    {slot.state === 'missing' ? badge.label : `${slot.available} · ${badge.label}`}
                  </s-badge>
                )}
              </li>
            );
          })}
        </ul>
      </s-stack>
    </s-section>
  );
}
