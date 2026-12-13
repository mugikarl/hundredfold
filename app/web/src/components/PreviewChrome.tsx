import { useSyncExternalStore } from 'react';
import { useLocation } from 'react-router';
import { dismissLocalToast, localToasts } from '../lib/notify';
import { useSession } from '../lib/queries';
import { NAV_ITEMS } from './AppNav';

/**
 * Dev preview only: stands in for the admin around the app (navigation, toasts) and
 * says plainly that this is a local preview on seeded data. Never rendered embedded.
 */
export function PreviewBar() {
  const session = useSession();
  const { pathname } = useLocation();
  return (
    <div className="dp-preview-bar">
      <s-stack
        direction="inline"
        gap="base"
        alignItems="center"
        justifyContent="space-between"
        padding="small base"
      >
        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-badge tone="caution">Dev preview</s-badge>
          <s-text color="subdued">
            Local only, no Shopify session{session.data ? ` · ${session.data.shopDomain}` : ''}
          </s-text>
        </s-stack>
        <s-stack direction="inline" gap="base">
          {NAV_ITEMS.map((item) => {
            const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
            return (
              <s-link key={item.href} href={item.href} tone={active ? 'neutral' : 'auto'}>
                {active ? <s-text type="strong">{item.label}</s-text> : item.label}
              </s-link>
            );
          })}
        </s-stack>
      </s-stack>
    </div>
  );
}

export function PreviewToasts() {
  const toasts = useSyncExternalStore(localToasts.subscribe, localToasts.snapshot);
  if (toasts.length === 0) return null;
  return (
    <div className="dp-preview-toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <s-box key={toast.id} padding="small base" background="strong" borderRadius="base">
          <s-stack direction="inline" gap="base" alignItems="center">
            <s-text tone={toast.isError ? 'critical' : 'auto'}>{toast.message}</s-text>
            <s-button
              variant="tertiary"
              accessibilityLabel="Dismiss"
              icon="x"
              onClick={() => dismissLocalToast(toast.id)}
            />
          </s-stack>
        </s-box>
      ))}
    </div>
  );
}
