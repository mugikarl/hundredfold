import { useEffect } from 'react';
import { useNavigate } from 'react-router';

/**
 * Client-side routing for Polaris links and buttons.
 *
 * A Polaris <s-link href> / <s-button href> dispatches a bubbling "shopify:navigate"
 * event before following the link. If a listener reads the element's href, Polaris
 * treats navigation as handled and cancels the browser's default (verified against
 * polaris-2.js). App paths go through React Router, so the page never reloads; other
 * URLs open where their `target` says.
 */
export function useShopifyNavigation(): void {
  const navigate = useNavigate();
  useEffect(() => {
    const onNavigate = (event: Event) => {
      const element = event.target instanceof Element ? event.target : null;
      const href = element?.getAttribute('href');
      if (!href) return;
      if (href.startsWith('/')) {
        void navigate(href);
      } else {
        window.open(href, element?.getAttribute('target') ?? '_top');
      }
    };
    document.addEventListener('shopify:navigate', onNavigate);
    return () => document.removeEventListener('shopify:navigate', onNavigate);
  }, [navigate]);
}
