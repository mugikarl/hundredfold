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

export interface BackLink {
  href: string;
  label: string;
}

/**
 * Errors say what happened and offer the useful action: try again when it might work,
 * or a way back when the thing asked for doesn't exist.
 */
export function PageError({
  error,
  onRetry,
  back,
}: {
  error: unknown;
  onRetry?: () => void;
  back?: BackLink;
}) {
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
      {back ? (
        <s-button slot="secondary-actions" href={back.href}>
          {back.label}
        </s-button>
      ) : null}
    </s-banner>
  );
}

/** Placeholder bars in the shape of content that is on its way. */
export function Skeleton({ label, lines = 4 }: { label: string; lines?: number }) {
  return (
    <div className="dp-skeleton" role="status" aria-label={label}>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} />
      ))}
    </div>
  );
}

/** One section's own loading / error / content, so a slow one holds back no other. */
export function SectionBody<T>({
  query,
  label,
  lines,
  children,
}: {
  query: { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown };
  label: string;
  lines?: number;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.isPending) return <Skeleton label={label} {...(lines ? { lines } : {})} />;
  return <PageError error={query.error} onRetry={() => void query.refetch()} />;
}

/** Loading / error / content in one place, so every screen handles all three. */
export function QueryBoundary<T>({
  query,
  loadingLabel,
  page,
  back,
  children,
}: {
  query: { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown };
  loadingLabel?: string;
  /**
   * For screens whose <s-page> heading comes from the data: loading and error states
   * get a page with this heading, so the frame and header don't jump or go missing.
   */
  page?: string;
  back?: BackLink;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  const state = query.isPending ? (
    <PageLoading {...(loadingLabel ? { label: loadingLabel } : {})} />
  ) : (
    <PageError
      error={query.error}
      onRetry={() => void query.refetch()}
      {...(back ? { back } : {})}
    />
  );
  return page ? <s-page heading={page}>{state}</s-page> : state;
}
