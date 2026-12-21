import { connect, migrate, type Sql } from "../src/db.js";
import type { Config } from "../src/config.js";
import { newKeys } from "../src/signals.js";

/** Set TEST_DATABASE_URL to a throwaway Postgres database to run the database tests. */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

/**
 * A fresh schema of its own for one test file, so files can run side by side in one
 * database. Every table is created by the real migrations.
 */
export async function testDb(name: string): Promise<{ sql: Sql; drop: () => Promise<void> }> {
  const schema = `test_${name}`;
  const admin = connect(TEST_DATABASE_URL!);
  await admin.unsafe(`drop schema if exists ${schema} cascade; create schema ${schema}`);
  await admin.end();
  const sql = connect(TEST_DATABASE_URL!, { search_path: schema });
  await migrate(sql);
  return {
    sql,
    drop: async () => {
      await sql.unsafe(`drop schema if exists ${schema} cascade`);
      await sql.end();
    },
  };
}

export function testConfig(overrides: Partial<Config> = {}): Config {
  const keys = newKeys();
  return {
    databaseUrl: TEST_DATABASE_URL ?? "",
    port: 0,
    publicKey: keys.REBOUND_PUBLIC_KEY,
    serverKey: keys.REBOUND_SERVER_KEY,
    adminPassword: keys.REBOUND_ADMIN_PASSWORD,
    secret: keys.REBOUND_SECRET,
    trustProxy: true,
    retentionMonths: 13,
    aiUrl: "http://127.0.0.1:9/v1",
    aiKey: "",
    aiModel: "test-model",
    stripeKey: "",
    ...overrides,
  };
}
