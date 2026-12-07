import { createServer } from "node:http";
import { getMeta, setMeta } from "./db.mjs";
import { router } from "./http.mjs";
import { toolRoutes } from "./toolserver.mjs";
import { webRoutes } from "./web.mjs";
import { Workplace } from "./workplace.mjs";

/*
 * The workplace's process (ADR 0549): the page on 127.0.0.1:8080 (the preview's relay connects there),
 * the tools on 127.0.0.1:8081, and the clock that brings the scenario's timed events.
 */

const listen = (server, port, host) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve(server.address().port));
  });

/**
 * Starts both servers; ports 0 take free ones (the tests). Returns the ports and `close()`.
 * @param {{ webPort?: number, toolPort?: number, host?: string, tickMs?: number, workplace?: Workplace }} opts
 */
export async function startServer(opts = {}) {
  const wp = opts.workplace ?? (await new Workplace().open());
  // A run that was going on when the process stopped can't go on: the panel takes a new message.
  const run = wp.scenario ? getMeta(wp.db, "run") : null;
  if (run?.status === "working") setMeta(wp.db, "run", { ...run, status: "idle", queue: [] });
  const host = opts.host ?? "127.0.0.1";
  const web = createServer(router(webRoutes(wp)));
  const tools = createServer(router(toolRoutes(wp)));
  const webPort = await listen(web, opts.webPort ?? 8080, host);
  const toolPort = await listen(tools, opts.toolPort ?? 8081, "127.0.0.1");
  // H6's graph calls the tools over this port, as an outside harness would (ADR 0555).
  wp.toolUrl = `http://127.0.0.1:${toolPort}`;
  const tick = setInterval(() => {
    try {
      wp.fireDue();
    } catch (err) {
      console.error("timed events:", err);
    }
  }, opts.tickMs ?? 5000);
  tick.unref();
  return {
    workplace: wp,
    webPort,
    toolPort,
    close: async () => {
      clearInterval(tick);
      await Promise.all([new Promise((r) => web.close(r)), new Promise((r) => tools.close(r))]);
      wp.db.close();
    },
  };
}
