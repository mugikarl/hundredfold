import type { ApiErrorBody, ApiSuccess, ErrorCode, FieldErrors } from '@drop-planner/shared';
import { appBridge, isDevPreview } from './env';

/** Every failed call surfaces as one of these: the server's code, message and field errors. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | 'NETWORK',
    message: string,
    readonly fields: FieldErrors = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Worth retrying automatically: the network or the server, never the request itself. */
  get transient(): boolean {
    return this.code === 'NETWORK' || this.status >= 500;
  }
}

async function authHeaders(): Promise<Record<string, string>> {
  if (isDevPreview) return { 'X-Drop-Planner-Preview': '1' };
  const bridge = appBridge();
  if (!bridge) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Open Drop Planner from your Shopify admin.');
  }
  // A fresh session token per request (they live one minute); App Bridge caches it.
  return { Authorization: `Bearer ${await bridge.idToken()}` };
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

/**
 * Calls the Drop Planner API with the session token and unwraps `{ data }`.
 *
 * 401 handling follows Shopify's headers: a token problem is retried once with a fresh
 * token; "app not installed" sends the top frame through OAuth again.
 */
export async function api<T>(
  path: string,
  options: RequestOptions = {},
  retried = false,
): Promise<T> {
  const headers = await authHeaders();
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? null : JSON.stringify(options.body),
      signal: options.signal ?? null,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(
      0,
      'NETWORK',
      'Could not reach Drop Planner. Check your connection and try again.',
    );
  }

  if (res.status === 401) {
    const reauthorizeUrl = res.headers.get('X-Shopify-API-Request-Failure-Reauthorize-Url');
    if (reauthorizeUrl) {
      window.open(reauthorizeUrl, '_top');
      throw new ApiError(401, 'UNAUTHORIZED', 'Reconnecting Drop Planner to your store…');
    }
    if (!retried && res.headers.get('X-Shopify-Retry-Invalid-Session-Request')) {
      return api<T>(path, options, true);
    }
  }

  const payload = (await res.json().catch(() => null)) as ApiSuccess<T> | ApiErrorBody | null;
  if (!res.ok || payload === null || 'error' in payload) {
    const error = payload && 'error' in payload ? payload.error : null;
    throw new ApiError(
      res.status,
      error?.code ?? 'INTERNAL',
      error?.message ?? 'Something went wrong on our side. Try again in a moment.',
      error?.fields ?? {},
    );
  }
  return payload.data;
}

/** `?a=1&b=x` from an object, skipping empty values. */
export function toQueryString(
  params: Record<string, string | number | boolean | null | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}
