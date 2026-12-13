/**
 * A Polaris field's current value from a React input/change event. The event's
 * currentTarget is the field's host element, which carries `value` like a native input.
 */
export const valueOf = (event: { currentTarget: EventTarget | null }) =>
  (event.currentTarget as unknown as { value?: string } | null)?.value ?? '';
