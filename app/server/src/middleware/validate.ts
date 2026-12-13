import type { Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import type { ApiSuccess } from '@drop-planner/shared';
import { requireAuth, type AuthContext } from './locals';

interface Spec {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
  /** Success status, default 200. */
  status?: number;
}

type Parsed<S extends Spec, K extends 'body' | 'query' | 'params'> = S[K] extends z.ZodType
  ? z.output<S[K]>
  : undefined;

export interface HandlerInput<S extends Spec> {
  body: Parsed<S, 'body'>;
  query: Parsed<S, 'query'>;
  params: Parsed<S, 'params'>;
  auth: AuthContext;
  req: Request;
  res: Response;
}

/**
 * Typed, authenticated JSON handler: parses body/query/params with the shared zod
 * schemas (a ZodError becomes a 422 with field errors in the error handler), runs the
 * handler and wraps the result as `{ data }`. Express 5 forwards rejected promises to
 * the error handler, so handlers simply throw.
 */
export function handle<S extends Spec, R>(
  spec: S,
  fn: (input: HandlerInput<S>) => Promise<R>,
): RequestHandler {
  return async (req, res) => {
    const input = {
      body: spec.body ? spec.body.parse(req.body) : undefined,
      query: spec.query ? spec.query.parse(req.query) : undefined,
      params: spec.params ? spec.params.parse(req.params) : undefined,
      auth: requireAuth(res),
      req,
      res,
    } as HandlerInput<S>;
    const data = await fn(input);
    const body: ApiSuccess<R> = { data };
    res.status(spec.status ?? 200).json(body);
  };
}
