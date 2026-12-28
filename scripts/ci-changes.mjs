#!/usr/bin/env node
// Decides how much of CI a pull request needs (ADR 0323, docs/deploy.md → "What CI runs").
// The API's test suite, the learning standards checks, the lab sandbox test and the failover drill
// take most of a run. A pull request that changes only the web app, the docs site, the docs or
// the deploy scripts skips them and runs the API tests that read those files instead
// (REPO_FILE_TESTS). Everything else, every push to main and every manual run tests everything:
// so whatever deploys has passed the whole suite.
//
// Since ADR 0391 the test impact map's choice (scripts/test-impact.mjs) decides first on a pull
// request; this split is the fallback when that choice is missing or "all", and it still keeps the
// whole API suite (and ffmpeg, the root container) away from web-, docs- and deploy-only changes.
//
// In CI: `node scripts/ci-changes.mjs` (writes api=… and tests=… to $GITHUB_OUTPUT).
// Locally: `node scripts/ci-changes.mjs <base> [<head>]` prints the decision for that range.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Paths the API never reads at run time or in its tests, apart from REPO_FILE_TESTS. Anything else runs the whole suite. */
export const OUTSIDE_API = [
  /^apps\/web\//,
  /^apps\/docs\//,
  /^docs\//,
  /^deploy\//,
  /^install\.sh$/,
  /^install\.env\.example$/,
  /^(README|CONTRIBUTING|SECURITY)\.md$/,
  /^LICENSE$/,
  /^\.gitignore$/,
];

/**
 * API test files that read files outside apps/api (deploy scripts, docs, the ADR index, web
 * pictures, git hooks), import a script from outside, or scan the whole tree: they run when the
 * API suite is skipped. apps/api/test/ci-changes.test.ts fails when a test reaching outside
 * apps/api is missing here. A test the public export leaves out (scripts/public-export.sh) stands in
 * LEFT_OUT_TESTS instead: it is listed where it exists, so the list holds in the public tree too.
 */
const LEFT_OUT_TESTS = [
  "test/provider-register-migrations.test.ts", // scripts/public-export.sh
];
const api = fileURLToPath(new URL("../apps/api/", import.meta.url));

/** The API test files that read files outside apps/api, as described above: they run even when the API suite is skipped. */
export const REPO_FILE_TESTS = [
  "test/attendance-deploy.test.ts", // deploy/configure-livekit-webhook.mjs
  "test/c2pa-binary-cache.test.ts", // deploy/c2pa-binary.mjs, deploy/c2pa-binaries.json
  "test/ci-changes.test.ts", // this list against what the tests read
  "test/comment-check.test.ts", // scripts/comment-check.mjs, scripts/quality/, .oxlintrc.comment.json
  "test/config-doc.test.ts", // deploy/api.env.example
  "test/content-credentials-uploads.test.ts", // a picture in apps/web/public/help
  "test/course-path-check.test.ts", // scripts/course-path-check.mjs
  "test/cycle-check.test.ts", // scripts/cycle-check.mjs, scripts/quality/ratchet.mjs, .oxlintrc.cycle.json
  "test/deploy-docs-site.test.ts", // deploy/update.sh
  "test/deploy-edge-tls.test.ts", // deploy/edge-tls.sh, deploy/nginx-tls.conf
  "test/deploy-host-probe.test.ts", // deploy/update.sh
  "test/deploy-log-retention.test.ts", // deploy/host-probe/log-retention.sh, install.sh, deploy/update.sh
  "test/deploy-log-ship.test.ts", // deploy/host-probe/log-ship.sh, host-update.sh, install.sh, deploy/update.sh
  "test/deploy-installer-roles.test.ts", // install.sh, deploy/ (sizing, answers, keys, update, app-update, provision, install-clamav/-gvisor, epel)
  "test/deploy-installer-roles-checkout.test.ts", // install.sh, deploy/answers.sh, deploy/keys.sh, deploy/db/ask.sh
  "test/deploy-closed-start.test.ts", // install.sh, install.env.example, deploy/nginx-catch-all.sh
  "test/deploy-data-dir.test.ts", // deploy/data-dir.sh, deploy/data-dirs.list
  "test/deploy-app-update.test.ts", // deploy/app-update.sh, deploy/update.sh, scripts/deliver.mjs
  "test/deploy-db-setup.test.ts", // deploy/db/, deploy/database-role.sql, install.sh
  "test/deploy-site-templates.test.ts", // the site templates in deploy/, update.sh, install-rtc-node.sh
  "test/deploy-shared-keys.test.ts", // deploy/keys.sh, deploy/answers.sh, deploy/update.sh, deploy/app-update.sh, install.sh
  "test/deploy-lab-door.test.ts", // deploy/update.sh, nginx-lab-door.conf, nginx-lab-tunnel.conf, install.sh
  "test/deploy-docker-pg18.test.ts", // deploy/docker/compose.yml, deploy/install/docker-pg18.sh, versions.json (ADR 0622)
  "test/lab-ca-rotation.test.ts", // deploy/lab-ca.sh, deploy/update/preview-lab.sh (ADR 0617)
  "test/deploy-dumps-sealed.test.ts", // every pg_dump in deploy/, deploy/update/deploy.sh (ADR 0617)
  "test/deploy-maintenance-page.test.ts", // deploy/update.sh, deploy/maintenance, tsup.config.ts
  "test/deploy-readyz.test.ts", // deploy/update.sh, deploy/nginx-api.conf, deploy/Caddyfile, install.sh
  "test/deploy-pins.test.ts", // deploy/node-release.env, versions.json, install.sh, update.sh, app-update.sh, deploy/install-gvisor.sh, scripts/pin-node.sh
  "test/deploy-legacy-hosts.test.ts", // deploy/update.sh, deploy/nginx-legacy.conf (old host names, ADR 0501)
  "test/deploy-preview-wildcard.test.ts", // deploy/update.sh
  "test/deploy-relay-node.test.ts", // deploy/update.sh (relay_node with the database elsewhere)
  "test/deploy-relay-port.test.ts", // deploy/update.sh, nginx-relay.conf, Caddyfile, relay.env.example, apps/relay
  "test/deploy-rtc-node.test.ts", // deploy/install-rtc-node.sh, academy-network, sizing.sh, provision.sh, install.sh, update.sh
  "test/deploy-turn-node.test.ts", // deploy/install-turn-node.sh, academy-network, sizing.sh, provision.sh, install.sh
  "test/dev-keys.test.ts", // docs/development-keys.md (the rule shared with the admin console)
  "test/docker-context.test.ts", // .dockerignore
  "test/git-gate.test.ts", // infra/git/hooks
  "test/git-repos.test.ts", // infra/git/hooks
  "test/lab-image-builds.test.ts", // infra/lab-images (the update's import as it runs)
  "test/lab-recipes.test.ts", // infra/lab-images (the recipes), infra/ci/lab-recipes.sh, .gitea/workflows/lab-recipes.yml, deploy/update.sh, install.sh
  "test/i18n-open-texts.test.ts", // apps/web's translation catalogs, translation/lock.json and overrides
  "test/inventory.test.ts", // deploy/ (the pins the inventory reads: LiveKit, OpenBao, docling-serve, the Python locks)
  "test/lab-node-images.test.ts", // install.sh (data_disk_guess)
  "test/node-version.test.ts", // .nvmrc, package.json, deploy/, the tsup configs, the Dockerfiles and workflows (one Node line, ADR 0441)
  "test/mcp-stable.test.ts", // docs/integrations/mcp-stable-v1.json
  "test/openapi.test.ts", // docs/integrations/openapi-v1.json
  "test/operator.test.ts", // scans apps/ and packages/ for an operator's own names
  "test/provenance.test.ts", // a picture in apps/web/public/help
  ...LEFT_OUT_TESTS.filter((test) => existsSync(resolve(api, test))),
  "test/release-artifacts.test.ts", // scripts/release, deploy/release.json, the CI workflow
  "test/running-release.test.ts", // deploy/academy-api.service, deploy/academy-web.service (their stop settings)
  "test/test-impact-fallbacks.test.ts", // scripts/test-impact.mjs, test-impact-store/-users/-routes/-narrow.mjs
  "test/test-impact.test.ts", // scripts/test-impact.mjs, test-impact-places/-plan/-users.mjs
  "test/vulnerability-check.test.ts", // scripts/vulnerability-check.mjs, security/vulnerability-exceptions.json
  "test/vulnerability-advisory-report.test.ts", // scripts/vulnerability-check.mjs
  "test/workflow-keys.test.ts", // scripts/workflow-keys.mjs, .gitea/workflows
  "test/zone-check.test.ts", // scripts/zone-check.mjs
];

/** API source files that read files outside apps/api, each with the test in REPO_FILE_TESTS that covers it. */
export const SOURCE_READS = {
  "src/git/server-core.ts": "test/git-repos.test.ts", // infra/git/hooks (infra/ runs everything anyway)
  "src/labs/recipes.ts": "test/lab-recipes.test.ts", // infra/lab-images (the templates' recipes)
  "src/inventory-cli.ts": "test/inventory.test.ts", // the release's deploy/ (the pins of what the update installs)
};

/** Whether these changed files need the API suite, and the first file that does. */
export function decide(files) {
  if (files.length === 0) return { api: true, reason: "no changed files found" };
  const first = files.find((file) => !OUTSIDE_API.some((pattern) => pattern.test(file)));
  return first
    ? { api: true, reason: `${first} can reach the API` }
    : { api: false, reason: "only the web app, docs or deploy scripts changed" };
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/** The files a range changes, without rename detection (it would need the files' contents). */
export function changedFiles(base, head = "HEAD") {
  const from = git("merge-base", base, head);
  return git("diff", "--name-only", "--no-renames", from, head).split("\n").filter(Boolean);
}

function main(argv) {
  let files = [];
  let decision;
  const event = process.env.CI_EVENT || process.env.GITHUB_EVENT_NAME || "";
  const baseRef = process.env.CI_BASE_REF || process.env.GITHUB_BASE_REF || "";
  const base = argv[0] ?? (event === "pull_request" && baseRef ? `origin/${baseRef}` : "");
  if (!base) {
    decision = { api: true, reason: `a ${event || "local"} run tests everything` };
  } else {
    try {
      files = changedFiles(base, argv[1]);
      decision = decide(files);
    } catch (error) {
      decision = {
        api: true,
        reason: `the changes could not be read (${String(error.message ?? error).split("\n")[0]})`,
      };
    }
  }
  console.log(`${decision.api ? "whole suite" : "without the API suite"}: ${decision.reason}`);
  if (files.length)
    console.log(
      `${files.length} changed file(s):\n  ${files.slice(0, 60).join("\n  ")}${files.length > 60 ? "\n  …" : ""}`,
    );
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `api=${decision.api}\ntests=${REPO_FILE_TESTS.join(" ")}\n`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main(process.argv.slice(2));
