// First: TLS 1.3 and the post-quantum hybrid for every outgoing connection (ADR 0610).
import "../../commons/pq-tls-boot.js";
import { resolveTxt, resolve4, resolve6 } from "node:dns/promises";
import { loadConfig } from "../../config.js";
import { createSql } from "../../db/client.js";
import { PortalDirectory } from "../../cells/portals.js";
import { syncPortalDomains } from "./portal-provision.js";
import { localPortalEdge } from "./portal-edge.js";
const config = loadConfig();
const sql = createSql(config.databaseUrl, { max: 2 });
const control =
  config.controlDatabaseUrl === config.databaseUrl ? sql : createSql(config.controlDatabaseUrl, { max: 2 });
const addresses = async (host: string) => {
  const r = await Promise.allSettled([resolve4(host), resolve6(host)]);
  for (const result of r)
    if (result.status === "rejected" && !["ENODATA", "ENOTFOUND"].includes(result.reason?.code)) throw result.reason;
  return r.flatMap((v) => (v.status === "fulfilled" ? v.value : []));
};
try {
  const portals = new PortalDirectory(control);
  await portals.ensureSchema();
  const result = await syncPortalDomains(
    sql,
    portals,
    config,
    { resolveTxt, addresses },
    await localPortalEdge(config.webPort, config.port),
  );
  console.log("portal domains:", JSON.stringify(result));
} catch (e) {
  console.error("portal domains could not be reconciled:", e instanceof Error ? e.message : "unknown error");
  process.exitCode = 1;
} finally {
  await sql.end();
  if (control !== sql) await control.end();
}
