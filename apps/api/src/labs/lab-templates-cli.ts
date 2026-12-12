// First: TLS 1.3 and the post-quantum hybrid for every outgoing connection (ADR 0610).
import "../commons/pq-tls-boot.js";
import { loadConfig } from "../config.js";
import { createSql } from "../db/client.js";
import { findRecipesDir, readRecipes } from "./recipes.js";
import { refreshEnvironments } from "./environments/bases.js";
import { importCatalogTemplates } from "./environments/catalog-db.js";
import { addEnvironmentVersion } from "./environments/store.js";
import { importTemplates, nodeImagesTables } from "./node-images.js";

// The lab images' templates from this checkout (infra/lab-images/, ADR 0493), run by the update
// (deploy/update.sh) after the migrations, never while the system runs. A key the platform never had
// an image of gets its first image from its template, once; everything after is the console's.
//   node dist/labs/lab-templates-cli.js
const config = loadConfig();
const sql = createSql(config.databaseUrl, { max: 1 });
try {
  if (!(await nodeImagesTables(sql))) {
    // Updated before the console: nothing is written, and the console shows no images until the portal's
    // update runs again. The update shows it with "!!".
    console.error(
      "!! lab templates: the console's tables aren't there yet (its migration 0032): update the console, then the portal again",
    );
    process.exitCode = 1;
  } else {
    const { recipes, refused } = readRecipes(findRecipesDir());
    for (const r of refused) console.error(`!! lab templates: ${r.key} left out: ${r.why}`);
    const { templates, created } = await importTemplates(sql, recipes);
    console.error(
      `lab templates: ${templates} from this checkout${created.length ? `; first images made: ${created.join(", ")}` : ""}`,
    );
  }
  // The environments' catalogue (ADR 0493, K4c): its stock into the templates, each new entry once.
  const catalogue = await importCatalogTemplates(sql);
  if (!catalogue.templates) process.exitCode = 1;
  console.error(
    catalogue.templates
      ? `lab catalogue: ${catalogue.templates} entries${catalogue.created.length ? `; new: ${catalogue.created.join(", ")}` : ""}`
      : "!! lab catalogue: the console's tables aren't there yet (its migration 0033): update the console, then the portal again",
  );
  // Every environment onto the base versions the nodes run now (ADR 0517): a version on them where it builds on others.
  const refreshed = await refreshEnvironments(sql, addEnvironmentVersion);
  for (const r of refreshed.refused)
    console.error(`!! lab environments: ${r.environmentId} stays as it is: ${r.error}`);
  console.error(`lab environments: ${refreshed.created} new version(s) on the base versions running now`);
} finally {
  await sql.end();
}
