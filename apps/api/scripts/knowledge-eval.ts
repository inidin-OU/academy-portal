/**
 * The knowledge evaluation (ADR 0543; docs/testing/knowledge-evaluation.md): runs a set of cases
 * against the route knowledge answers take, as configured where it runs, and writes a report with
 * the route, the versions, the counts per class and area and the critical failures apart.
 *
 *   pnpm --filter @academy/api eval:knowledge --set development --tenant <org id or slug>
 *   pnpm --filter @academy/api eval:knowledge --holdout <path to set B> --tenant <org id or slug> [--cost-cap-eur 5]
 *   pnpm --filter @academy/api eval:knowledge --set regression --fake      (no database, no model: a form run)
 *   … --no-mascot    (answers without the mascot block, to compare; by default it goes with them as in production)
 *   … --dry-run                                                          (route and estimate only, no model call)
 *   … --stages answer,mask                                               (only these stages; the others' cases are left out)
 *   … --scratch-db <url of a database whose name ends in _test or _eval> (the retrieve stage's throwaway organisations)
 *   … --vectors <path>   (the fixture of embeddings the retrieve stage searches with; by default
 *                         apps/api/eval/vectors/<set>.<model>.json.gz, for a holdout set next to its file; ADR 0561)
 *
 * It reads the API's own settings (apps/api/.env or the environment): the database with the route
 * and the keys to open the providers' keys. A route with a paid model runs only with --cost-cap-eur.
 * The holdout set is read from where its curator keeps it and is never copied: its report holds
 * counts only. Reports go to .local/knowledge-eval/ in the repository, or --out.
 */
import "../src/time/set-process-zone.js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { AiKeys, chainFor } from "../src/ai/connections.js";
import { outboundFetch } from "../src/integrations/http.js";
import { AiRouter, createLlmProvider, linkProvider } from "../src/ai/resolver.js";
import { Breaker, RoutedProvider, type RoutedLink } from "../src/ai/routed.js";
import { loadConfig } from "../src/config.js";
import { Keyring } from "../src/crypto/keyring.js";
import { tenantWrapping } from "../src/crypto/tenant-wrap.js";
import { LocalKms } from "../src/crypto/kms.js";
import { createSql } from "../src/db/client.js";
import { organisationMascot } from "../src/mascot/mascot.js";
import { platformTimeZone } from "../src/time/platform-zone.js";
import { zoneOfTenant } from "../src/time/zones.js";
import { renderReport, type Report } from "../src/eval/report.js";
import { NO_DETAILS, readRoute, resolveTenant, type RouteRecord } from "../src/eval/route.js";
import { estimateEur, runSet } from "../src/eval/run.js";
import { scratchDatabase, type ScratchDeps } from "../src/eval/retrieve.js";
import { loadSet, SetFormatError, type EvalCase, type LoadedSet } from "../src/eval/sets.js";
import { doclingFrom } from "../src/knowledge/docling.js";
import { KnowledgeIntake } from "../src/knowledge/intake.js";
import { VectorStore } from "../src/knowledge/vectors.js";
import { runVersions } from "../src/eval/versions.js";
import { searchLine } from "../src/eval/report.js";
import {
  FIXTURE_DEFAULT,
  fixturePath,
  holdoutFixturePath,
  NOT_RUN,
  planSearch,
  retrieveCases,
  type SearchState,
} from "../src/eval/vectors.js";

const SETS = join(import.meta.dirname, "..", "eval");
const { values: args } = parseArgs({
  options: {
    set: { type: "string" },
    holdout: { type: "string" },
    tenant: { type: "string" },
    "cost-cap-eur": { type: "string" },
    "timeout-s": { type: "string", default: "180" },
    out: { type: "string" },
    fake: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
    "no-mascot": { type: "boolean", default: false },
    stages: { type: "string" },
    "scratch-db": { type: "string" },
    vectors: { type: "string" },
  },
});

function stop(code: string, detail = ""): never {
  console.error(`!! ${code}${detail ? `: ${detail}` : ""}`);
  process.exit(2);
}

function chosenSet(): LoadedSet {
  if (!!args.set === !!args.holdout) stop("set_needed", "give --set development|regression or --holdout <path>");
  try {
    if (args.holdout) return loadSet(args.holdout, "holdout");
    if (args.set !== "development" && args.set !== "regression") stop("set_unknown", "development or regression");
    return loadSet(join(SETS, `${args.set}.json`), args.set);
  } catch (err) {
    if (err instanceof SetFormatError) stop("set_invalid", err.paths.join(", "));
    stop("set_unreadable", (err as { code?: string }).code ?? "");
  }
}

/** A form run: the fake provider as the only model of a route, no database. */
function fakeRoute(): { record: RouteRecord; links: RoutedLink[] } {
  const link = {
    modelId: "fake",
    connectionId: "fake",
    vendor: "compatible" as const,
    apiKey: null,
    endpoint: null,
    model: "fake",
    inputPrice: null,
    outputPrice: null,
    cacheReadPrice: null,
    cacheWritePrice: null,
    voice: null,
    effort: null,
    overBudget: false,
  };
  return {
    record: {
      scope: "fake",
      requested: "chat.knowledge_answer",
      serving: "chat.knowledge_answer",
      links: [{ ...link, vendor: "fake", host: null, details: NO_DETAILS }],
      protection: false,
      refusal: null,
      paid: false,
      unpriced: false,
    },
    links: [{ link, provider: createLlmProvider({ vendor: "fake", effort: "medium" }) }],
  };
}

/**
 * The organisation's route (the local model is set for an organisation, owner 02.12.): the one named
 * with --tenant, by its id or its slug. The harness never picks one itself.
 */
async function realRoute(tenant: string | undefined) {
  if (!tenant) stop("tenant_needed", "name the organisation whose route is measured: --tenant <id or slug>");
  const config = loadConfig();
  const sql = createSql(config.databaseUrl, { caFile: config.databaseCaFile });
  const scope = await resolveTenant(sql, tenant);
  if (!scope) {
    await sql.end({ timeout: 5 });
    stop("tenant_unknown", "no organisation has that id or slug");
  }
  const kms = new LocalKms(config.kmsMasterKey, config.consoleKmsKey);
  const router = new AiRouter({
    sql,
    keys: new AiKeys({ keyring: new Keyring(kms, tenantWrapping(kms, config.tenantKeys.okms)), kms }),
    effort: config.ai.effort,
    fallback: null,
  });
  const { record, links } = await readRoute({ sql, router, fetch: outboundFetch as typeof fetch }, scope);
  const routed = links.map((link) => ({ link, provider: linkProvider(link, config.ai.effort) }));
  const keyring = new Keyring(kms, tenantWrapping(kms, config.tenantKeys.okms));
  // Files are read through the intake's own checks and readers (ADR 0543, ingest stage); its warnings stay quiet, they could name a holdout file.
  const quiet = { warn: () => {} };
  const reading = (s: typeof sql, docling: ReturnType<typeof doclingFrom>) =>
    new KnowledgeIntake({
      sql: s,
      keyring,
      docling,
      log: quiet,
      limits: config.knowledge.limits,
      maxFileBytes: config.knowledge.maxFileBytes,
    });
  const docling = doclingFrom(config.knowledge);
  const intake = reading(sql, docling);
  const scratchSql = args["scratch-db"] ? createSql(args["scratch-db"], { caFile: config.databaseCaFile }) : null;
  const scratchIntake = scratchSql ? reading(scratchSql, null) : null;
  const scratch: ScratchDeps | null =
    scratchSql && scratchIntake
      ? { sql: scratchSql, keyring, storeMarkdown: scratchIntake.storeMarkdown.bind(scratchIntake) }
      : null;
  // The mascot the organisation's members see goes with the answers, as in production (ADR 0368).
  const set = args["no-mascot"] ? null : await organisationMascot(sql, scope);
  const mascot = set ? { name: set.row.name, manifest: set.row.manifest } : null;
  return {
    record,
    links: routed,
    router,
    scope,
    mascot,
    // The organisation's zone: calculations count in it, as for its members without a zone of their own (ADR 0535, 0542).
    zone: await zoneOfTenant(sql, scope),
    ingest: { read: (file: Buffer, name: string) => intake.readPlatformFile(file, name), docling: docling !== null },
    scratch,
    close: async () => {
      await scratchSql?.end({ timeout: 5 });
      await sql.end({ timeout: 5 });
    },
  };
}

function capOf(record: RouteRecord, loaded: LoadedSet): number | null {
  const estimate = loaded.set.cases.reduce(
    (s, c) => s + (c.stage === "answer" || c.stage === "fault" ? estimateEur(c, record) : 0),
    0,
  );
  console.log(`estimate: at most ${Math.ceil(estimate * 100) / 100} € for ${loaded.set.cases.length} cases`);
  const cap = args["cost-cap-eur"] === undefined ? null : Number(args["cost-cap-eur"]);
  if (cap !== null && !(Number.isFinite(cap) && cap >= 0)) stop("cost_cap_invalid");
  if (record.unpriced) stop("price_unknown", "a paid model of the route has no prices in its settings; set them first");
  if (record.paid && cap === null)
    stop("cost_cap_needed", "the route has a paid model: confirm a cap with --cost-cap-eur");
  return cap;
}

function write(report: Report): string {
  const dir = args.out ?? join(import.meta.dirname, "..", "..", "..", ".local", "knowledge-eval");
  mkdirSync(dir, { recursive: true });
  const base = join(dir, `${report.set.kind}-${report.startedAt.replace(/[:.]/g, "-")}`);
  writeFileSync(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(`${base}.md`, renderReport(report));
  return `${base}.md`;
}

const STAGES = ["answer", "mask", "dedupe", "fault", "ingest", "retrieve"] as const;
function chosenStages(): ReadonlySet<EvalCase["stage"]> | null {
  if (!args.stages) return null;
  const named = args.stages.split(",").map((s) => s.trim());
  if (named.some((s) => !(STAGES as readonly string[]).includes(s))) stop("stage_unknown", STAGES.join(", "));
  return new Set(named as EvalCase["stage"][]);
}

const loaded = chosenSet();
const stages = chosenStages();
if (args["scratch-db"] && !scratchDatabase(args["scratch-db"]))
  stop("scratch_db_refused", "the scratch database's name must end in _test or _eval: never an installation's own");
const route = args.fake
  ? {
      ...fakeRoute(),
      router: null,
      scope: null,
      mascot: null,
      zone: platformTimeZone(),
      ingest: null,
      scratch: null,
      close: async () => {},
    }
  : await realRoute(args.tenant);
const search = await searchPlan();
console.log(searchLine(search));
try {
  console.log(
    `route: ${route.record.requested} for ${route.record.scope} → ${route.record.serving ?? "nothing"}: ${route.record.links.map((l) => `${l.vendor}/${l.model}`).join(", ") || "no model"}${route.record.refusal ? ` (refused: ${route.record.refusal})` : ""}`,
  );
  const cap = capOf(route.record, loaded);
  if (args["dry-run"]) process.exitCode = 0;
  else await run(cap);
} finally {
  await route.close();
}

/**
 * How the retrieve stage searches (ADR 0561): with the fixture of the organisation's embeddings model,
 * imported into the scratch database, or on full text and why. Never a provider call.
 */
async function searchPlan(): Promise<SearchState> {
  if (!route.scratch) return NOT_RUN;
  let routeModel: string | null | "default" = "default";
  if (route.router && route.scope)
    routeModel = chainFor((await route.router.chains(route.scope)).chains, "embeddings")[0]?.model ?? null;
  const model = routeModel === "default" || routeModel === null ? FIXTURE_DEFAULT.model : routeModel;
  const file =
    args.vectors ?? (args.holdout ? holdoutFixturePath(args.holdout, model) : fixturePath(loaded.set.kind, model));
  const plan = planSearch({
    cases: retrieveCases(loaded.set, stages),
    routeModel,
    file,
    pgvector: await new VectorStore(route.scratch.sql, true).available(),
  });
  route.scratch.vectors = plan.vectors;
  // A holdout fixture's file is named after the set's: the report names neither.
  const state = plan.state;
  return args.holdout && state.fixture ? { ...state, fixture: { ...state.fixture, file: "holdout" } } : state;
}

async function run(cap: number | null) {
  const report = await runSet(loaded, {
    provider: route.record.refusal ? null : new RoutedProvider(route.links, new Breaker()),
    links: route.record.refusal ? [] : route.links,
    route: route.record,
    versions: await runVersions(route.router, route.scope, loaded.sha256),
    mascot: route.mascot,
    zone: route.zone,
    ingest: route.ingest,
    scratch: route.scratch,
    search,
    stages,
    capEur: cap,
    timeoutMs: Number(args["timeout-s"]) * 1000,
    now: () => new Date(),
    clock: () => performance.now(),
    log: (line) => console.log(line),
  });
  console.log(`report: ${write(report)}`);
  console.log(
    `${report.passed ? "passed" : "not passed"}: ${report.totals.passed}/${report.totals.run} cases, critical ${Object.entries(
      report.critical,
    )
      .map(([k, n]) => `${k} ${n}`)
      .join(", ")}`,
  );
  process.exitCode = report.passed ? 0 : 1;
}
