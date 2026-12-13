import {
  CLASS_LABELS,
  SLOTS,
  SLOT_LABELS,
  type SetHealthStatus,
  type SetHealthView,
  type SetSlotView,
} from '@drop-planner/shared';

export const SET_STATUS: Record<
  SetHealthStatus,
  { tone: 'success' | 'warning' | 'critical'; label: string }
> = {
  healthy: { tone: 'success', label: 'Healthy' },
  at_risk: { tone: 'warning', label: 'At risk' },
  broken: { tone: 'critical', label: 'Broken' },
};

function describe(slot: SetSlotView | undefined, slotName: string): string {
  if (!slot || slot.state === 'missing') return `${slotName}: no product in this slot`;
  const products = slot.products.map((p) => `${p.title} (${p.available})`).join(', ');
  return `${slotName}: ${slot.available} available. ${products}`;
}

/**
 * Compact class × slot grid for the dashboard. Each cell prints the stock count, tinted
 * by state; hovering (or a screen reader) gives the product names. The full per-class
 * cards live on the Class sets page.
 */
export function SetHealthGrid({ sets }: { sets: SetHealthView[] }) {
  if (sets.length === 0) {
    return (
      <s-paragraph color="subdued">
        No class products found. Resync the catalog in Settings once products carry class and slot
        tags.
      </s-paragraph>
    );
  }
  return (
    <table className="dp-sets">
      <thead>
        <tr>
          <th scope="col">
            <span className="dp-visually-hidden">Class</span>
          </th>
          {SLOTS.map((slot) => (
            <th key={slot} scope="col">
              {SLOT_LABELS[slot]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {sets.map((set) => {
          const status = SET_STATUS[set.status];
          return (
            <tr key={set.heroClass}>
              <th scope="row">
                <s-stack gap="small-500" alignItems="start">
                  <s-text>{CLASS_LABELS[set.heroClass]}</s-text>
                  <s-badge tone={status.tone}>{status.label}</s-badge>
                </s-stack>
              </th>
              {SLOTS.map((slotKey) => {
                const slot = set.slots.find((s) => s.slot === slotKey);
                const label = describe(slot, SLOT_LABELS[slotKey]);
                return (
                  <td
                    key={slotKey}
                    data-state={slot?.state ?? 'missing'}
                    title={label}
                    aria-label={label}
                  >
                    {slot && slot.state !== 'missing' ? slot.available : '–'}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
