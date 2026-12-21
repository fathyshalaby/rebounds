import { serve } from "@hono/node-server";

import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { connect, migrate } from "./db.js";
import { purgeExpired } from "./store.js";

const config = loadConfig();
const sql = connect(config.databaseUrl);

const applied = await migrate(sql);
if (applied.length > 0) console.log(`Database updated: ${applied.join(", ")}`);

const server = serve({ fetch: createApp(sql, config).fetch, port: config.port }, (info) => {
  console.log(`Rebound is running on http://localhost:${info.port} (admin screen at /admin)`);
});

// Daily clean-up: sign-ups past the retention period go, and network clues older than 30 days are wiped.
const purge = () =>
  purgeExpired(sql, config.retentionMonths)
    .then((n) => n > 0 && console.log(`Deleted ${n} sign-up${n === 1 ? "" : "s"} past the ${config.retentionMonths}-month retention period.`))
    .catch((error: unknown) => console.error("[purge]", error instanceof Error ? error.message : error));
void purge();
const purgeTimer = setInterval(purge, 24 * 60 * 60 * 1000);
purgeTimer.unref();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    void sql.end({ timeout: 5 }).then(() => process.exit(0));
  });
}
