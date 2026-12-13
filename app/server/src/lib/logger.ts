import { pino, type Logger } from 'pino';

export type { Logger };

/**
 * Structured JSON logs (pretty-printed in development). Secrets are redacted at the
 * logger, so a careless `log.info({ req })` can never leak a session token or cookie.
 */
export function createLogger(level: string, pretty: boolean): Logger {
  return pino({
    level,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        '*.accessToken',
        '*.access_token',
        '*.accessTokenEnc',
      ],
      censor: '[redacted]',
    },
    ...(pretty
      ? {
          transport: {
            target: 'pino-pretty',
            options: { singleLine: true, ignore: 'pid,hostname' },
          },
        }
      : {}),
  });
}
