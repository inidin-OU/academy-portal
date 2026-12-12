// The API's build: every entry point tsup bundles into dist/ (the server, and the command-line tools the update runs).
import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: [
      "src/main.ts",
      "src/db/migrate-cli.ts",
      "src/crypto/console-keys-cli.ts",
      // The organisations' data keys wrapped anew (ADR 0618): run by the update's migrations and before a rollback.
      "src/crypto/tenant-keys-cli.ts",
      "src/compliance/erasure-log-cli.ts",
      "src/modules/organisation/portal-cli.ts",
      "src/labs/tunnel-cli.ts",
      // The lab images' templates into the console's tables, run by the update (ADR 0493).
      "src/labs/lab-templates-cli.ts",
      "src/inventory-cli.ts",
      "src/ops/compliance-status-cli.ts",
      "src/git/gate-cli.ts",
      "src/git/gate-probe-cli.ts",
      "src/labs/preview-certs-cli.ts",
      "src/media/c2pa-signer-cli.ts",
      "src/storage/dump-seal-cli.ts",
      // The update's check of the database and Redis settings against the TLS policy (ADR 0615).
      "src/db/connection-tls-cli.ts",
    ],
    format: ["esm"],
    target: "node26",
    platform: "node",
    clean: true,
    sourcemap: true,
    // Workspace packages ship TypeScript source, so bundle them into the output.
    noExternal: [/^@academy\//],
  },
  {
    // The table reader's own process (ADR 0473) as one file that imports only Node's own modules:
    // under the permission model it may read nothing but this file and the table. Split into the
    // build's shared chunks it loaded the database client and its packages, and every table failed.
    entry: { "reader-cli": "src/knowledge/tables/reader-cli.ts" },
    outDir: "dist-table-reader",
    format: ["esm"],
    outExtension: () => ({ js: ".mjs" }),
    target: "node26",
    platform: "node",
    clean: true,
    sourcemap: false,
    splitting: false,
    noExternal: [/.*/],
  },
]);
