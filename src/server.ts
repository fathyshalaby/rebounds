import { serve } from "@hono/node-server";

import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { connect, migrate } from "./db.js";

const config = loadConfig();
const sql = connect(config.databaseUrl);

const applied = await migrate(sql);
if (applied.length > 0) console.log(`Database updated: ${applied.join(", ")}`);

const server = serve({ fetch: createApp(sql, config).fetch, port: config.port }, (info) => {
  console.log(`Rebound is running on http://localhost:${info.port} (site at /, admin screen at /admin)`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    void sql.end({ timeout: 5 }).then(() => process.exit(0));
  });
}
