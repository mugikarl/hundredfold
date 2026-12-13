import { useEffect, useState, type ReactNode } from 'react';

/**
 * Renders a page's slotted actions (primary-action, secondary-actions) one frame after
 * mount.
 *
 * <s-page> assigns its action slots when its children change, not for the children it
 * starts with (verified in the preview: a page whose whole tree renders in its first
 * commit, like the drop form, left its primary action unassigned, so Save never
 * showed). Adding the actions after mount is that change. Pages whose content swaps in
 * after loading happened to work already; every page uses this so none depends on it.
 */
export function PageActions({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return mounted ? <>{children}</> : null;
}
