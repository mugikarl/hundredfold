import type { Response } from 'express';
import type { ShopScope } from '../db/scoped';
import { AppError } from '../lib/errors';

/** Who is calling, established by the session-token middleware. */
export interface AuthContext {
  shopId: number;
  shopDomain: string;
  /** Staff user id from the token's `sub`; the activity-log actor for staff actions. */
  userId: string | null;
  /** Repositories bound to this shop. The only way handlers reach tenant data. */
  scope: ShopScope;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Locals {
      requestId?: string;
      auth?: AuthContext;
    }
  }
}

export function requireAuth(res: Response): AuthContext {
  const auth = res.locals.auth;
  if (!auth) throw new AppError('UNAUTHORIZED', 'Missing session.');
  return auth;
}
