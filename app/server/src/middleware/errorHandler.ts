import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { toFieldErrors, type ApiErrorBody } from '@drop-planner/shared';
import { InvalidTransitionError } from '../domain/dropStatus';
import { AppError } from '../lib/errors';

function isBodyParserError(error: unknown): error is { type: string; status: number } {
  return typeof error === 'object' && error !== null && 'type' in error && 'status' in error;
}

/**
 * The single place errors become HTTP responses. Expected errors map to stable codes
 * from the shared contract; anything else is logged with the request id and returned
 * as a generic 500 that leaks no internals.
 */
export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const requestId = res.locals.requestId ?? (typeof req.id === 'string' ? req.id : undefined);
  const send = (status: number, body: ApiErrorBody['error']) => {
    res.status(status).json({ error: { ...body, ...(requestId ? { requestId } : {}) } });
  };

  if (error instanceof AppError) {
    send(error.status, {
      code: error.code,
      message: error.message,
      ...(error.fields ? { fields: error.fields } : {}),
    });
    return;
  }
  if (error instanceof ZodError) {
    send(422, {
      code: 'VALIDATION_FAILED',
      message: 'Some fields need attention.',
      fields: toFieldErrors(error),
    });
    return;
  }
  if (error instanceof InvalidTransitionError) {
    send(409, { code: 'INVALID_TRANSITION', message: error.message });
    return;
  }
  if (isBodyParserError(error) && error.type === 'entity.parse.failed') {
    send(422, { code: 'VALIDATION_FAILED', message: 'Request body is not valid JSON.' });
    return;
  }

  req.log.error({ err: error }, 'unhandled error');
  send(500, { code: 'INTERNAL', message: 'Something went wrong. Try again.' });
};
