import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import mysql from 'mysql2/promise';

/**
 * Recreates the integration database from the committed migrations, so tests always
 * run against exactly what `npm run db:migrate` would produce.
 */
export default async function setup(): Promise<void> {
  const raw = process.env.DATABASE_URL_TEST;
  if (!raw) throw new Error('DATABASE_URL_TEST is not set (see .env.example)');

  const url = new URL(raw);
  const database = url.pathname.replace(/^\//, '');
  // Guard: this drops the database. Never point it at anything but a *_test database.
  if (!/^[a-z0-9_]+_test$/i.test(database)) {
    throw new Error(
      `Refusing to reset "${database}": DATABASE_URL_TEST must name a *_test database`,
    );
  }

  const serverUrl = new URL(raw);
  serverUrl.pathname = '/';
  const admin = await mysql.createConnection({ uri: serverUrl.toString() });
  await admin.query(`DROP DATABASE IF EXISTS \`${database}\``);
  await admin.query(`CREATE DATABASE \`${database}\``);
  await admin.end();

  const connection = await mysql.createConnection({ uri: raw, timezone: 'Z' });
  await migrate(drizzle(connection), { migrationsFolder: 'drizzle/migrations' });
  await connection.end();
}
