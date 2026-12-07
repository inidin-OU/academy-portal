// The database part of deploy/lab-images-check.sh (ADR 0493): read only. Run with the API's settings
// (node --env-file=…) and RELEASE set to the running release, whose postgres package it uses.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { checkServerIdentity } from "node:tls";

const postgres = createRequire(`${process.env.RELEASE}/apps/api/package.json`)("postgres");
const url = process.env.DATABASE_URL;
if (!url) {
  console.log("!! DATABASE_URL is not in the settings");
  process.exit(1);
}
const host = new URL(url).hostname.replace(/^\[(.*)\]$/, "$1");
const caFile = process.env.DATABASE_SSL_CA_FILE;
const ssl = caFile
  ? {
      ca: readFileSync(caFile, "utf8"),
      rejectUnauthorized: true,
      checkServerIdentity: (_n, c) => checkServerIdentity(host, c),
    }
  : undefined;
const sql = postgres(url, {
  max: 1,
  connection: { search_path: "public, platform" },
  onnotice: () => {},
  ...(ssl ? { ssl } : {}),
});
const show = (rows) => (rows.length ? console.table(rows) : console.log("  (none)"));

try {
  const [me] = await sql`select current_user as role, current_database() as database`;
  console.log(`connected as ${me.role} to ${me.database}`);

  const tables = [
    "lab_image_templates",
    "lab_images",
    "lab_image_versions",
    "lab_node_images",
    "lab_env_catalog",
    "lab_nodes",
  ];
  const there = await sql`select t, to_regclass(t)::text as found from unnest(${tables}::text[]) t`;
  console.log("\nthe console's tables (its migrations 0032, 0033):");
  show(there.map((r) => ({ table: r.t, found: r.found ?? "!! missing: update the console, then the portal" })));
  if (there.some((r) => r.t === "lab_node_images" && !r.found)) process.exit(0);

  const wanted = [
    ["lab_image_templates", "INSERT"],
    ["lab_image_templates", "UPDATE"],
    ["lab_image_templates", "DELETE"],
    ["lab_images", "INSERT"],
    ["lab_image_versions", "INSERT"],
    ["lab_node_images", "UPDATE"],
  ];
  console.log("\nwhat the portal's role may do there (the update needs the first five; the last, a node's build):");
  const rights = [];
  for (const [t, p] of wanted) {
    // Some rights are per column (lab_node_images: only the build's columns): any column counts.
    const [r] = await sql`
      select has_table_privilege(current_user, to_regclass(${t}), ${p})
        or has_any_column_privilege(current_user, to_regclass(${t}), ${p}) as ok`;
    rights.push({ table: t, right: p, ok: r.ok ? "yes" : "!! no (the console's update grants it)" });
  }
  show(rights);

  console.log("\ntemplates (what the portal's update read from its release):");
  show(
    await sql`select key, recipe_hash as hash, size_bytes as bytes, seen_at::text as read_at from lab_image_templates order by key`,
  );

  console.log("\nimages of the platform:");
  show(
    await sql`
    select i.key, i.title, i.template_key as template,
      (select max(number) from lab_image_versions v where v.image_id = i.id) as newest, i.archived_at is not null as archived
    from lab_images i where i.tenant_id is null order by i.key`,
  );

  console.log("\nimages of organisations:");
  show(
    await sql`
    select tenant_id::text as organisation, key, archived_at is not null as archived
    from lab_images where tenant_id is not null order by 1, 2`,
  );

  console.log("\nlab nodes:");
  show(
    (
      await sql`
      select n.name, n.status, n.tenant_id is null as shared, n.address, n.last_seen_at::text as seen,
        n.languages::text as languages, to_jsonb(n) as row from lab_nodes n where n.status <> ${"removed"} order by n.name`
    ).map(({ row, ...n }) => ({
      ...n,
      runtime: row.sandbox?.runtime ?? null,
      gvisor: row.sandbox?.gvisor ?? null,
      build_proxy: row.build_proxy ?? null,
    })),
  );

  console.log("\nper node and image (a node builds only what is chosen for it under Lab → Images → an image → Nodes):");
  const rows = await sql`
    select n.name as node, i.key, w.number as wanted, a.number as active, b.number as last_build,
      ni.build_started_at::text as started, ni.build_finished_at::text as finished, ni.build_ok as ok,
      right(ni.build_log, 600) as log
    from lab_node_images ni join lab_images i on i.id = ni.image_id left join lab_nodes n on n.id = ni.node_id
      left join lab_image_versions w on w.id = ni.wanted_version left join lab_image_versions a on a.id = ni.active_version
      left join lab_image_versions b on b.id = ni.build_version
    order by 1, 2`;
  if (!rows.length) console.log("  (none: no image is chosen for any node yet, so no node builds anything)");
  for (const r of rows) {
    const last =
      r.ok === null
        ? r.started
          ? `building since ${r.started}`
          : "not built yet"
        : r.ok
          ? `ok ${r.finished}`
          : `FAILED ${r.finished}`;
    console.log(
      `  ${r.node ?? "?"} / ${r.key}: wanted v${r.wanted ?? "-"} · runs v${r.active ?? "-"} · last build v${r.last_build ?? "-"} ${last}`,
    );
    if (r.log && r.ok === false) console.log(`    ${r.log.replace(/\n/g, "\n    ")}`);
  }
} catch (e) {
  console.log(`!! ${e.message ?? e}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}
