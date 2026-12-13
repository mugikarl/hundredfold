import { useEffect, useRef, type RefObject } from 'react';

/**
 * Native listener for Polaris events React does not know about.
 *
 * React 19 routes its own event names (onClick, onInput, onChange, …) to custom
 * elements, but for any other `onFoo` prop it calls addEventListener('Foo') with the
 * case kept, so `onDismiss` listens for "Dismiss" while Polaris dispatches "dismiss".
 * This hook attaches the lowercase event directly and always calls the latest handler.
 */
export function usePolarisEvent<E extends HTMLElement>(
  ref: RefObject<E | null>,
  eventName: string,
  handler: (event: Event) => void,
): void {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const listener = (event: Event) => latest.current(event);
    element.addEventListener(eventName, listener);
    return () => element.removeEventListener(eventName, listener);
  }, [ref, eventName]);
}
