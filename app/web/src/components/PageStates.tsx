import type { ReactNode } from 'react';
import { ApiError } from '../lib/api';

/** Loading: a labelled spinner in the page's own frame, so the layout does not jump. */
export function PageLoading({ label = 'Loading' }: { label?: string }) {
  return (
    <s-section accessibilityLabel={label}>
      <s-stack alignItems="center" padding="large">
        <s-spinner accessibilityLabel={label} size="large" />
      </s-stack>
    </s-section>
  );
}

/** Errors say what happened and offer the one useful action: try again. */
export function PageError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message =
    error instanceof ApiError ? error.message : 'Something went wrong while loading this page.';
  const notFound = error instanceof ApiError && error.code === 'NOT_FOUND';
  return (
    <s-banner
      tone={notFound ? 'warning' : 'critical'}
      heading={notFound ? 'Not found' : 'Couldn’t load this page'}
    >
      <s-paragraph>{message}</s-paragraph>
      {onRetry && !notFound ? (
        <s-button slot="secondary-actions" onClick={onRetry}>
          Try again
        </s-button>
      ) : null}
    </s-banner>
  );
}

/** Loading / error / content in one place, so every screen handles all three. */
export function QueryBoundary<T>({
  query,
  loadingLabel,
  children,
}: {
  query: { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown };
  loadingLabel?: string;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.isPending) return <PageLoading {...(loadingLabel ? { label: loadingLabel } : {})} />;
  return <PageError error={query.error} onRetry={() => void query.refetch()} />;
}
