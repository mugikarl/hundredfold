import { drizzle, type MySql2Database } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';
import * as schema from '../../../drizzle/schema';

export { schema };
export type Schema = typeof schema;
export type Db = MySql2Database<Schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** Anything that can run a query: the pool-backed db or an open transaction. */
export type DbOrTx = Db | Tx;

interface Connection {
  db: Db;
  pool: mysql.Pool;
}

export function createDb(url: string): Connection {
  const pool = mysql.createPool({
    uri: url,
    // Store and read every DATETIME as UTC, whatever the host's timezone.
    timezone: 'Z',
    connectionLimit: 10,
    waitForConnections: true,
  });
  // The session clock in UTC too, so SQL date functions (UNIX_TIMESTAMP, NOW) agree with
  // the stored values on any MySQL server, not just one that happens to run in UTC.
  pool.pool.on('connection', (conn) => {
    conn.query("SET time_zone = '+00:00'");
  });
  return { db: drizzle(pool, { schema, mode: 'default' }), pool };
}

let connection: Connection | undefined;

/**
 * Process-wide database. Only db/, services/, jobs/ and scripts may import this; request
 * handlers go through `forShop()` (db/scoped.ts), enforced by ESLint.
 */
export function getDb(): Db {
  if (!connection) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    connection = createDb(url);
  }
  return connection.db;
}

export async function closeDb(): Promise<void> {
  if (connection) {
    await connection.pool.end();
    connection = undefined;
  }
}

/** True for MySQL duplicate-key errors (used for idempotent inserts). */
export function isDuplicateKeyError(error: unknown): boolean {
  let current: unknown = error;
  // Drizzle wraps driver errors; walk the cause chain.
  for (let depth = 0; depth < 4 && current; depth++) {
    if (typeof current === 'object' && 'code' in current && current.code === 'ER_DUP_ENTRY') {
      return true;
    }
    current = typeof current === 'object' && 'cause' in current ? current.cause : undefined;
  }
  return false;
}
