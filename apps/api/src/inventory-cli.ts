// First: TLS 1.3 and the post-quantum hybrid for every outgoing connection (ADR 0610).
import "./commons/pq-tls-boot.js";
import { readFileSync } from "node:fs";
import { hostname } from "node:os";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { createSql } from "./db/client.js";
import { components, npmPackages, thisHost } from "./inventory.js";

// What this release installed on this server (the console's ADR 0012), run by deploy/app-update.sh after a
// successful update and its companions, from the release:
//   node dist/inventory-cli.js
// The release's production npm packages and the components replace this server's row of the portal in the
// console's platform.server_inventory, through platform.inventory_report_portal. A failure fails nothing but
// this report.
const release = fileURLToPath(new URL("../../../", import.meta.url));
let commit: string | null = null;
try {
  const manifest = JSON.parse(readFileSync(`${release}.release/manifest.json`, "utf8")) as { commit?: unknown };
  if (typeof manifest.commit === "string") commit = manifest.commit;
} catch {
  // Run from a checkout: the row has no commit.
}
const items = [...components(thisHost(release)), ...npmPackages(release)];
const config = loadConfig();
const sql = createSql(config.databaseUrl, { max: 1 });
try {
  const [ready] = await sql<{ ok: boolean }[]>`
    select to_regprocedure('platform.inventory_report_portal(text, text, jsonb)') is not null as ok`;
  if (!ready?.ok) {
    console.error("!! installed here: the console's function isn't there yet (its migration 0036): update the console");
    process.exitCode = 1;
  } else {
    const [row] = await sql<{ n: number }[]>`
      select platform.inventory_report_portal(${hostname()}, ${commit}, ${JSON.stringify(items)}::text::jsonb) as n`;
    console.error(`installed here: ${row?.n ?? 0} packages and components of the portal`);
  }
} finally {
  await sql.end();
}
