import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { sendOutage, type OutageKind } from "../src/ai/outages.js";
import {
  RefusalError,
  ResourcesExhaustedError,
  type FellBack,
  type JsonRequest,
  type LlmProvider,
  type TutorRequest,
} from "../src/ai/provider.js";
import { AiRouter } from "../src/ai/resolver.js";
import { Breaker, RoutedProvider, type RoutedLink } from "../src/ai/routed.js";
import { createSql } from "../src/db/client.js";
import { ProviderError } from "../src/integrations/http.js";
import { sweepOutages } from "../src/retention/platform.js";

/**
 * A call on which every model of the task failed is reported to the console's log (ADR 0547): only
 * the platform's chains, with codes only, counted once a minute per chain and reasons.
 */

/** Words a provider might send back that must never reach the log. */
const QUOTED = "your prompt was: the learner's secret question";

/** A provider that answers, fails with an HTTP status, or refuses. */
const provider = (name: string, fails?: number | "refuse" | "after_text"): LlmProvider =>
  ({
    name,
    generateJson: async <T>(req: JsonRequest<T>) => {
      if (fails === "refuse") throw new RefusalError(null);
      if (typeof fails === "number") throw new ProviderError(name, fails, QUOTED);
      return {
        value: req.schema.parse({ ok: true }),
        model: `${name}-model`,
        usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
        stopReason: "end_turn",
      };
    },
    streamTutor: async (_req: TutorRequest, onText: (d: string) => void) => {
      if (fails === "after_text") {
        onText("Hel");
        throw new ProviderError(name, 500, QUOTED);
      }
      if (fails === "refuse") throw new RefusalError(null);
      if (typeof fails === "number") throw new ProviderError(name, fails, QUOTED);
      onText("Hello");
      return {
        text: "Hello",
        citations: [],
        usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
        stopReason: "end_turn",
      };
    },
    check: async () => {},
  }) as unknown as LlmProvider;

const link = (id: string, p: LlmProvider): RoutedLink =>
  ({
    provider: p,
    link: {
      modelId: id,
      model: `${id}-model`,
      vendor: "anthropic",
      connectionId: `c-${id}`,
      inputPrice: 1,
      outputPrice: 1,
      overBudget: false,
    },
  }) as unknown as RoutedLink;

const jsonReq = {
  feature: "kit_plan",
  system: "",
  prompt: "",
  sources: [],
  schema: z.object({ ok: z.boolean() }),
} as JsonRequest<{ ok: boolean }>;
const tutorReq = { system: "", messages: [] } as unknown as TutorRequest;

/** A routed provider whose total outages are collected. */
const routed = (links: RoutedLink[], breaker = new Breaker()) => {
  const outages: { kind: OutageKind; codes: string[] }[] = [];
  const router = new RoutedProvider(links, breaker, [1], {
    onOutage: (kind, fellBack) => outages.push({ kind, codes: fellBack.map((f) => `${f.modelId}:${f.code}`) }),
  });
  return { router, outages };
};

describe("a total outage of a chain is reported", () => {
  it("when every model of a JSON call fails, with each model and its code, and the call keeps its error", async () => {
    const { router, outages } = routed([link("a", provider("a", 529)), link("b", provider("b", 401))]);
    await expect(router.generateJson(jsonReq)).rejects.toMatchObject({ status: 401 });
    expect(outages).toEqual([{ kind: "json", codes: ["a:http_529", "b:http_401"] }]);
  });

  it("when every model of a streamed answer fails before any text", async () => {
    const { router, outages } = routed([link("a", provider("a", 503)), link("b", provider("b", 500))]);
    await expect(
      router.streamTutor(
        tutorReq,
        () => {},
        () => {},
      ),
    ).rejects.toMatchObject({ status: 500 });
    expect(outages).toEqual([{ kind: "chat", codes: ["a:http_503", "b:http_500"] }]);
  });

  it("when every model is out of credit, also those left out before asking", async () => {
    const breaker = new Breaker();
    breaker.trip("a", { status: 402 });
    const { router, outages } = routed([link("a", provider("a")), link("b", provider("b", 402))], breaker);
    await expect(router.generateJson(jsonReq)).rejects.toBeInstanceOf(ResourcesExhaustedError);
    expect(outages).toEqual([
      { kind: "json", codes: ["a:no_credit:payment_required", "b:no_credit:payment_required"] },
    ]);
    breaker.trip("b", { status: 402 });
    await expect(router.generateJson(jsonReq)).rejects.toBeInstanceOf(ResourcesExhaustedError);
    expect(outages.at(-1)).toEqual({
      kind: "json",
      codes: ["a:no_credit:payment_required", "b:no_credit:payment_required"],
    });
  });

  it("not when a later model answers, the answer was refused, or text was already shown", async () => {
    const answered = routed([link("a", provider("a", 503)), link("b", provider("b"))]);
    await answered.router.generateJson(jsonReq);
    await answered.router.streamTutor(
      tutorReq,
      () => {},
      () => {},
    );
    expect(answered.outages).toEqual([]);

    const refused = routed([link("a", provider("a", "refuse")), link("b", provider("b"))]);
    await expect(refused.router.generateJson(jsonReq)).rejects.toBeInstanceOf(RefusalError);
    await expect(
      refused.router.streamTutor(
        tutorReq,
        () => {},
        () => {},
      ),
    ).rejects.toBeInstanceOf(RefusalError);
    expect(refused.outages).toEqual([]);

    const shown = routed([link("a", provider("a", "after_text")), link("b", provider("b"))]);
    await expect(
      shown.router.streamTutor(
        tutorReq,
        () => {},
        () => {},
      ),
    ).rejects.toMatchObject({ status: 500 });
    expect(shown.outages).toEqual([]);
  });
});

describe("every chain reports, each to its own place", () => {
  it("the platform's scope and an organisation's both have a report (ADR 0547, 0551)", () => {
    const router = new AiRouter({ sql: null as never, keys: null as never, effort: "medium", fallback: null });
    expect(router.outage(null, "chat.default")).toBeTypeOf("function");
    expect(router.outage(randomUUID(), "chat.default")).toBeTypeOf("function");
  });
});

describe("the console's log of total outages (ADR 0547)", () => {
  const sql = createSql(process.env.DATABASE_URL!, { max: 1 });
  const purpose = `chat.outage_${randomBytes(4).toString("hex")}`;
  const given = (code = "http_529"): FellBack[] => [
    { modelId: randomUUID(), connectionId: randomUUID(), vendor: "anthropic", model: "claude-x", code, error: QUOTED },
  ];
  const rows = () =>
    sql<{ kind: string; links: unknown; count: number }[]>`
      select kind, links, count from platform.ai_outages where purpose like ${`${purpose}%`} order by id`;
  /** The report function as the portal calls it, with what it is handed as it is. */
  const report = (kind: string, p: string, links: unknown) =>
    sql<
      { kept: boolean }[]
    >`select platform.ai_outage_report_portal(${kind}, ${p}, ${JSON.stringify(links)}::text::jsonb) as kept`.then(
      (r) => r[0]!.kept,
    );

  afterAll(async () => {
    await sql`delete from platform.ai_outages where purpose like ${`${purpose}%`}`;
    await sql.end();
  });

  it("keeps codes only, and counts the same chain failing the same way within a minute once", async () => {
    const links = given();
    expect(await sendOutage(sql, "json", purpose, links)).toBe(true);
    const [row] = await rows();
    expect(row).toMatchObject({ kind: "json", count: 1 });
    expect(row!.links).toEqual([
      {
        modelId: links[0]!.modelId,
        connectionId: links[0]!.connectionId,
        vendor: "anthropic",
        model: "claude-x",
        code: "http_529",
      },
    ]);
    expect(JSON.stringify(row)).not.toContain("secret");

    // Within one transaction the database's clock stands still: the same minute for certain.
    const p = `${purpose}.same`;
    const counted = await sql.begin(async (tx) => {
      const same = {
        modelId: links[0]!.modelId,
        connectionId: links[0]!.connectionId,
        vendor: "anthropic",
        model: "claude-x",
      };
      for (const code of ["http_529", "http_529", "http_529", "network"])
        await tx`select platform.ai_outage_report_portal('chat', ${p}, ${JSON.stringify([{ ...same, code }])}::text::jsonb)`;
      return tx<{ code: string; count: number }[]>`
        select links->0->>'code' as code, count from platform.ai_outages where purpose = ${p} order by code`;
    });
    expect(counted).toEqual([
      { code: "http_529", count: 3 },
      { code: "network", count: 1 },
    ]);
  });

  it("drops a wrong or too large report and keeps nothing of it", async () => {
    const p = `${purpose}.wrong`;
    const ok = {
      modelId: randomUUID(),
      connectionId: randomUUID(),
      vendor: "openai",
      model: "gpt-x",
      code: "http_500",
    };
    expect(await report("chat", p, [ok])).toBe(true);
    const wrong: [string, string, unknown][] = [
      ["other", p, [ok]],
      ["chat", "Chat Default", [ok]],
      ["chat", `${p}; drop table x`, [ok]],
      ["chat", p, ok],
      ["chat", p, []],
      ["chat", p, Array.from({ length: 11 }, () => ok)],
      ["chat", p, [{ ...ok, error: QUOTED }]],
      ["chat", p, [{ ...ok, code: `HTTP 500: ${QUOTED}` }]],
      ["chat", p, [{ ...ok, modelId: "m-a" }]],
      ["chat", p, [{ ...ok, model: "x".repeat(201) }]],
      ["chat", p, [{ ...ok, vendor: 7 }]],
      ["chat", p, ["text"]],
    ];
    for (const [kind, purposeGiven, links] of wrong) expect(await report(kind, purposeGiven, links)).toBe(false);
    expect((await rows()).filter((r) => JSON.stringify(r).includes("gpt-x")).length).toBe(1);
  });

  it("goes after the months of the AI records, counted from a minute's last failure", async () => {
    const p = `${purpose}.old`;
    const links = JSON.stringify([
      { modelId: randomUUID(), connectionId: randomUUID(), vendor: "mistral", model: "m-x", code: "error" },
    ]);
    await sql`insert into platform.ai_outages (minute, kind, purpose, chain_key, links, first_at, last_at)
      values (date_trunc('minute', now() - interval '14 months'), 'json', ${p}, md5('old'), ${links}::text::jsonb,
              now() - interval '14 months', now() - interval '14 months'),
             (date_trunc('minute', now() - interval '12 months'), 'json', ${p}, md5('kept'), ${links}::text::jsonb,
              now() - interval '12 months', now() - interval '12 months')`;
    expect(await sweepOutages(sql, 13)).toBeGreaterThanOrEqual(1);
    const left = await sql<{ chainKey: string }[]>`select chain_key from platform.ai_outages where purpose = ${p}`;
    expect(left.map((r) => r.chainKey)).toEqual([(await sql<{ k: string }[]>`select md5('kept') as k`)[0]!.k]);
  });
});
