import { isDevPreview } from '../lib/env';

export const NAV_ITEMS = [
  { href: '/', label: 'Dashboard', home: true },
  { href: '/drops', label: 'Drops' },
  { href: '/sets', label: 'Class sets' },
  { href: '/activity', label: 'Activity' },
  { href: '/settings', label: 'Settings' },
] as const;

/**
 * The admin's app navigation (left sidebar / mobile menu), declared with App Bridge's
 * <s-app-nav>. The home link is hidden by the admin; the app name opens it.
 * In the dev preview there is no admin chrome, so <PreviewBar> shows the links instead.
 */
export function AppNav() {
  if (isDevPreview) return null;
  return (
    <s-app-nav>
      {NAV_ITEMS.map((item) => (
        <a key={item.href} href={item.href} {...('home' in item ? { rel: 'home' } : {})}>
          {item.label}
        </a>
      ))}
    </s-app-nav>
  );
}
