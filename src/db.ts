import { readdir, readFile } from "node:fs/promises";

import postgres from "postgres";

export type Sql = postgres.Sql;

export function connect(databaseUrl: string, connection: Record<string, string> = {}): Sql {
  return postgres(databaseUrl, { max: 10, onnotice: () => {}, connection });
}

const MIGRATIONS_DIR = new URL("../migrations/", import.meta.url);
/** Any fixed number works: it only keeps two servers from migrating at the same time. */
const MIGRATION_LOCK = 4_120_001;

/** Applies every file in migrations/ that hasn't run yet, in name order, in one transaction: all or nothing. */
export async function migrate(sql: Sql): Promise<string[]> {
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${MIGRATION_LOCK})`;
    await tx`
      create table if not exists rebound_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      )`;
    const done = new Set((await tx`select name from rebound_migrations`).map((r) => r.name as string));
    for (const file of files) {
      if (done.has(file)) continue;
      const body = await readFile(new URL(file, MIGRATIONS_DIR), "utf8");
      await tx.unsafe(body);
      await tx`insert into rebound_migrations (name) values (${file})`;
      applied.push(file);
    }
  });
  return applied;
}
