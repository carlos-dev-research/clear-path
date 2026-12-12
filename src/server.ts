import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { startScheduler } from "./agent/scheduler.ts";
import { api } from "./api/routes.ts";
import { area, env } from "./config.ts";
import { log } from "./lib/log.ts";

const app = new Hono();
app.route("/api", api);
// Demo screenshots and video live in docs/media for the README; the landing page shows them too.
app.use("/media/*", serveStatic({ root: "./docs" }));
app.use("/*", serveStatic({ root: "./public" }));

if (!env.anthropicKey || !env.tavilyKey) {
  if (env.fixtures !== "replay") log(null, null, "config", "ANTHROPIC_API_KEY or TAVILY_API_KEY missing: runs will fail until set");
}
if (Bun.env.NO_SCHEDULER !== "1") startScheduler();
log(null, null, "server", `${area.name} on http://localhost:${env.port}`);

export default { port: env.port, fetch: app.fetch };
