import { ERROR_CODES, type ErrorCode, type FieldErrors } from '@drop-planner/shared';

/**
 * An expected failure with a stable code from the shared contract. The central error
 * handler turns it into `{ error: { code, message, fields } }` with the code's status.
 */
export class AppError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly fields?: FieldErrors,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = ERROR_CODES[code];
  }
}

export const notFound = (what: string) => new AppError('NOT_FOUND', `${what} not found.`);
