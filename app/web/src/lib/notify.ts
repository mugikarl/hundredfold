import { appBridge } from './env';

/**
 * Toasts. Inside the admin they are App Bridge toasts (the admin's own, outside the
 * iframe). In the dev preview there is no admin, so they go to a small local stack
 * rendered by <PreviewToasts />.
 */
export interface LocalToast {
  id: number;
  message: string;
  isError: boolean;
}

let toasts: LocalToast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function notify(message: string, options: { isError?: boolean } = {}): void {
  const bridge = appBridge();
  if (bridge) {
    bridge.toast.show(message, {
      isError: options.isError ?? false,
      duration: options.isError ? 8000 : 4000,
    });
    return;
  }
  const toast = { id: nextId++, message, isError: options.isError ?? false };
  toasts = [...toasts, toast];
  emit();
  setTimeout(() => dismissLocalToast(toast.id), toast.isError ? 8000 : 4000);
}

export function dismissLocalToast(id: number): void {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export const localToasts = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  snapshot: () => toasts,
};
