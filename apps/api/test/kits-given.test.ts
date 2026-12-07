import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, KitTopicSourcesView } from "@academy/contracts";
import type { JobRow } from "../src/kits/factory.js";
import { below, ensureGiven, givenMaterial, pickGiven } from "../src/kits/given.js";
import { research, type ResearchTools } from "../src/kits/research.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * A course built from sources a person gives (ADR 0230): a section with the pages below it, let in
 * on the person's word; the research reads them first, and with "only these sources" nothing else.
 * In an organisation's course factory (ADR 0245), on a topic for everyone.
 */

let ctx: TestContext;
let token: string;
let org: AuthResponse & { slug: string };
let topicId = "";
const tag = randomBytes(3).toString("hex");
const HELP = `https://help-${tag}.example.org/handbook/`;
const ADMINS = `${HELP}admins/roles`;
const USERS = `${HELP}users/sign-in`;
const ELSEWHERE = `https://help-${tag}.example.org/blog/news`;
let searches = 0;
const notes: string[] = [];

const PAGES: Record<string, { title: string; text: string }> = {
  [HELP]: {
    title: "Handbuch",
    text: "## Für Administratoren\nRollen und Rechte.\n## Für Benutzer\nAnmelden und Kurse.",
  },
  [ADMINS]: {
    title: "Rollen vergeben",
    text: "## Rollen vergeben\nAdministratoren vergeben Rollen unter Organisation → Mitglieder.",
  },
  [USERS]: { title: "Anmelden", text: "## Anmelden\nBenutzer melden sich mit E-Mail und Passwort oder Passkey an." },
  [ELSEWHERE]: { title: "News", text: "Neuigkeiten." },
};
const LINKS: Record<string, string[]> = { [HELP]: [ADMINS, USERS, ELSEWHERE], [ADMINS]: [HELP], [USERS]: [] };

function reply(system: string, prompt: string): unknown {
  if (system.includes("decide what a step of building a course must look up")) return { questions: [] };
  if (system.includes("answer a research question")) {
    if (prompt.includes("Kubernetes")) return { found: false, answer: "", sources: [] };
    const url = /<page url="([^"]+)"/.exec(prompt)![1]!;
    return {
      found: true,
      answer: "Unter Organisation → Mitglieder.",
      sources: [{ url, quote: "Organisation → Mitglieder" }],
    };
  }
  if (system.includes("into web searches")) return { queries: ["kubernetes"] };
  throw new Error(`unexpected call: ${system.slice(0, 60)}`);
}

const tools = (): ResearchTools => ({
  sql: ctx.services.sql,
  ask: <T>(
    _job: JobRow,
    _task: string,
    _avoid: unknown,
    req: { system: string; prompt: string; schema: { parse: (v: unknown) => T } },
  ) =>
    Promise.resolve({
      value: req.schema.parse(reply(req.system, req.prompt)),
      provider: "anthropic",
      model: "scripted",
    }),
  note: (_job, _stage, note) => (notes.push(note), Promise.resolve()),
  search: () => ((searches += 1), Promise.resolve({ hits: [], costEur: 0 })),
  read: (url) => Promise.resolve(PAGES[url] ? { ...PAGES[url]!, trust: "general", license: "unknown" } : null),
  links: (url) => Promise.resolve(LINKS[url] ?? []),
  spend: () => Promise.resolve(),
});

async function jobRow(): Promise<JobRow> {
  const [row] = await ctx.services.sql<{ id: string }[]>`
    insert into kit_jobs (topic_id, kind, stage, state, cost_cap_eur, stepwise, status) values (${topicId}, 'plan', 'understand', '{}'::jsonb, 1, false, 'running') returning id
  `;
  return {
    id: row!.id,
    topicId,
    tenantId: org.user.tenantId,
    workPath: "org_public",
    blockId: null,
    blockKey: null,
    versionId: null,
    kind: "plan",
    status: "running",
    stage: "understand",
    state: {},
    stepwise: false,
    costEur: "0",
    costCapEur: "1",
    attempts: 0,
  };
}

const api = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

beforeAll(async () => {
  ctx = await createTestApp();
  org = await signup(ctx.app);
  token = org.token;
  topicId = (
    await api("POST", "/v1/admin/kits", { key: `help-${tag}`, title: "Academy-Handbuch", workPath: "org_public" })
  ).json().topic.id;
});
afterAll(async () => {
  await ctx.services.sql`delete from kit_jobs where topic_id = ${topicId}`;
  await ctx.services.sql`delete from kit_topics where id = ${topicId}`;
  await ctx.services.sql`delete from kit_sources where url like ${`%help-${tag}%`}`;
  await ctx.close();
});

describe("a course from sources a person gives (ADR 0230)", () => {
  it("tells what is below a section", () => {
    expect(below(HELP, ADMINS)).toBe(true);
    expect(below(HELP, ELSEWHERE)).toBe(false);
    expect(below(`${HELP}index.html`, USERS)).toBe(true);
    expect(below(HELP, HELP)).toBe(false);
    const pages = [1, 2, 3, 4, 5].map((i) => ({
      url: `https://x.example/${i}`,
      title: i === 4 ? "Rollen vergeben" : `Seite ${i}`,
      headings: [],
    }));
    expect(pickGiven(pages, "Wie vergeben Administratoren Rollen?")).toEqual(["https://x.example/4"]);
  });

  it("lets a section in on a person's word, with the person in the organisation's log", async () => {
    expect(
      (
        await api("POST", `/v1/admin/kits/${topicId}/given`, {
          url: HELP,
          scope: "section",
          basis: "Unsere Hilfeseiten",
        })
      ).statusCode,
    ).toBe(400);
    const r = await api("POST", `/v1/admin/kits/${topicId}/given`, {
      url: HELP,
      scope: "section",
      basis: "Unsere Hilfeseiten",
      confirm: true,
    });
    expect(r.statusCode).toBe(200);
    const view = r.json() as KitTopicSourcesView;
    expect(view.given).toMatchObject([{ url: HELP, scope: "section", addedBy: "Owner", pages: 0 }]);
    expect(view.sources.find((s) => s.url === HELP)).toMatchObject({
      approval: "person",
      basis: "Unsere Hilfeseiten",
      status: "ok",
    });
    const [logged] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where tenant_id = ${org.user.tenantId} and action = 'kit.source_given' and details->>'target' = ${`kit_topic:${topicId}`}
    `;
    expect(logged!.n).toBe(1);
  });

  it("walks the section once per job and lets the pages below in as the person's", async () => {
    const job = await jobRow();
    const pages = await ensureGiven(tools(), job);
    expect(pages.map((p) => p.url)).toEqual([HELP, ADMINS, USERS]);
    expect(pages[1]!.headings).toEqual(["Rollen vergeben"]);
    expect(job.state.given).toBe(pages);
    const view = (await api("GET", `/v1/admin/kits/${topicId}/sources`)).json() as KitTopicSourcesView;
    expect(view.given[0]!.pages).toBe(2);
    expect(view.sources.find((s) => s.url === ADMINS)).toMatchObject({
      approval: "person",
      basis: `below ${HELP}, given by a person`,
    });
    expect(view.sources.find((s) => s.url === ELSEWHERE)).toBeUndefined();
    const material = await givenMaterial(tools(), job, "de", true);
    expect(material).toContain("build the course from it first");
    expect(material).toContain("Organisation → Mitglieder");
  });

  it("answers from the given sources first, without searching", async () => {
    const [a] = await research(
      tools(),
      await jobRow(),
      "understand",
      [{ question: "Wie vergeben Administratoren Rollen?", why: "Modul Verwaltung" }],
      "de",
    );
    expect(a!.answer).toBe("Unter Organisation → Mitglieder.");
    expect(searches).toBe(0);
    expect(notes).toContain("research: answered from the given sources");
  });

  it("with only these sources, leaves open what they don't say and searches nothing", async () => {
    expect((await api("PATCH", `/v1/admin/kits/${topicId}`, { sourcesOnly: true })).statusCode).toBe(200);
    expect(((await api("GET", `/v1/admin/kits/${topicId}/sources`)).json() as KitTopicSourcesView).sourcesOnly).toBe(
      true,
    );
    const [a] = await research(
      tools(),
      await jobRow(),
      "structure",
      [{ question: "Wie betreibt man Kubernetes?", why: "Betrieb" }],
      "de",
    );
    expect(a!.answer).toBeNull();
    expect(searches).toBe(0);
    const material = await givenMaterial(tools(), await jobRow(), "de");
    expect(material).toContain("build the course only from it");
  });

  it("takes a given source off the topic with the pages below it", async () => {
    const view = (await api("GET", `/v1/admin/kits/${topicId}/sources`)).json() as KitTopicSourcesView;
    const r = await api("DELETE", `/v1/admin/kits/${topicId}/given/${view.given[0]!.sourceId}`);
    expect(r.statusCode).toBe(200);
    expect((r.json() as KitTopicSourcesView).given).toEqual([]);
    const [left] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from kit_topic_sources where topic_id = ${topicId}`;
    expect(left!.n).toBe(0);
  });
});
