import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type {
  IDataObject,
  IExecuteFunctions,
  IHookFunctions,
  IHttpRequestOptions,
  IWebhookFunctions,
} from "n8n-workflow";
import {
  IntegrationClassCourseRequest,
  IntegrationClassCreate,
  IntegrationClassMemberRequest,
  IntegrationCourseRunRequest,
  IntegrationCourseUpsert,
  IntegrationEnrollmentRequest,
  IntegrationMentoringRequest,
  IntegrationPersonUpsert,
  IntegrationRequirementCreate,
  IntegrationSubscriptionRequest,
  webhookEventTypes,
} from "@academy/contracts";
import { Academy } from "../src/nodes/Academy/Academy.node.js";
import { AcademyTrigger } from "../src/nodes/AcademyTrigger/AcademyTrigger.node.js";
import { AcademyApi } from "../src/credentials/AcademyApi.credentials.js";
import { collect, EVENTS, verifySignature } from "../src/lib/academy.js";

const BASE = "https://api.academy.test/";
type Answer = (o: IHttpRequestOptions) => unknown;

/** Just enough of n8n's execution context: parameters, the credential, recorded requests. */
function executeContext(params: Record<string, unknown>, answer: Answer, items = 1) {
  const sent: IHttpRequestOptions[] = [];
  const ctx = {
    getInputData: () => Array.from({ length: items }, () => ({ json: {} })),
    getNodeParameter: (name: string, _i: number, fallback?: unknown) => (name in params ? params[name] : fallback),
    getCredentials: async () => ({ baseUrl: BASE }),
    getNode: () => ({ name: "Academy", type: "academy", typeVersion: 1, position: [0, 0], parameters: {} }),
    getExecutionId: () => "42",
    continueOnFail: () => false,
    helpers: {
      httpRequestWithAuthentication: async (type: string, o: IHttpRequestOptions) => {
        expect(type).toBe("academyApi");
        sent.push(o);
        return answer(o);
      },
    },
  };
  return { ctx: ctx as unknown as IExecuteFunctions, sent };
}

describe("the Academy node", () => {
  it("creates or updates a person with a body the API accepts", async () => {
    const { ctx, sent } = executeContext(
      {
        resource: "person",
        operation: "upsert",
        email: " ada@example.com ",
        name: "Ada Lovelace",
        additionalFields: {
          jobTitle: "Analyst",
          entryDate: "2026-11-02T00:00:00.000+01:00",
          managerEmail: "boss@example.com",
          invite: true,
          location: "",
        },
      },
      () => ({ person: { id: "p1" }, created: true }),
    );
    const [out] = await new Academy().execute.call(ctx);
    expect(out).toEqual([{ json: { person: { id: "p1" }, created: true }, pairedItem: { item: 0 } }]);
    expect(sent[0]).toMatchObject({
      method: "PUT",
      url: "https://api.academy.test/v1/integration-api/people",
      json: true,
    });
    expect(sent[0]!.body).toEqual({
      email: "ada@example.com",
      name: "Ada Lovelace",
      jobTitle: "Analyst",
      entryDate: "2026-11-02",
      managerEmail: "boss@example.com",
      invite: true,
    });
    expect(() => IntegrationPersonUpsert.parse(sent[0]!.body)).not.toThrow();
  });

  it("enrols, keeps team members and reads lists page by page", async () => {
    const enrol = executeContext(
      {
        resource: "enrollment",
        operation: "create",
        personId: "8f1e4a52-7f7a-4c3e-9a51-1f8d6f3c2b10",
        courseId: "5b7c9d10-2e3f-4a5b-8c7d-9e0f1a2b3c4d",
        additionalFields: { dueAt: "2026-12-01T10:00:00.000Z" },
      },
      () => ({ created: true }),
    );
    await new Academy().execute.call(enrol.ctx);
    expect(enrol.sent[0]).toMatchObject({
      method: "POST",
      url: "https://api.academy.test/v1/integration-api/enrollments",
    });
    expect(IntegrationEnrollmentRequest.parse(enrol.sent[0]!.body)).toEqual({
      personId: "8f1e4a52-7f7a-4c3e-9a51-1f8d6f3c2b10",
      courseId: "5b7c9d10-2e3f-4a5b-8c7d-9e0f1a2b3c4d",
      dueAt: "2026-12-01T10:00:00.000Z",
    });

    const remove = executeContext(
      { resource: "team", operation: "removeMember", teamId: "t1", personId: "p1" },
      () => ({ changed: true }),
    );
    await new Academy().execute.call(remove.ctx);
    expect(remove.sent[0]).toMatchObject({
      method: "DELETE",
      url: "https://api.academy.test/v1/integration-api/teams/t1/members/p1",
    });
    expect(remove.sent[0]!.body).toBeUndefined();

    const pages: Record<string, { items: IDataObject[]; next: string | null }> = {
      "": { items: [{ id: "a" }, { id: "b" }], next: "b" },
      b: { items: [{ id: "c" }], next: null },
    };
    const list = executeContext(
      { resource: "trainingRecord", operation: "getAll", returnAll: true },
      (o) => pages[String((o.qs as IDataObject).after ?? "")],
    );
    const [records] = await new Academy().execute.call(list.ctx);
    expect(records!.map((r) => r.json.id)).toEqual(["a", "b", "c"]);
    expect(list.sent.map((o) => o.url)).toEqual([
      "https://api.academy.test/v1/integration-api/training-records",
      "https://api.academy.test/v1/integration-api/training-records",
    ]);
    expect(list.sent.map((o) => o.qs)).toEqual([{ limit: 100 }, { limit: 100, after: "b" }]);
  });

  it("onboards with the automation API: classes, required trainings, course runs, mentoring, each write once", async () => {
    const U = {
      person: "8f1e4a52-7f7a-4c3e-9a51-1f8d6f3c2b10",
      course: "5b7c9d10-2e3f-4a5b-8c7d-9e0f1a2b3c4d",
      team: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      other: "2b3c4d5e-6f70-4b8c-9d0e-1f2a3b4c5d6e",
    };
    const run = async (params: Record<string, unknown>) => {
      const c = executeContext(params, () => ({ ok: true }));
      await new Academy().execute.call(c.ctx);
      return c.sent[0]!;
    };
    const klass = await run({
      resource: "class",
      operation: "create",
      name: " Start November ",
      additionalFields: { access: "private", description: "" },
    });
    expect(klass).toMatchObject({
      method: "POST",
      url: BASE + "v1/integration-api/classes",
      body: { name: "Start November", access: "private" },
    });
    expect(() => IntegrationClassCreate.parse(klass.body)).not.toThrow();
    expect((klass.headers as Record<string, string>)["idempotency-key"]).toBe("n8n-42-Academy-0");

    const member = await run({
      resource: "class",
      operation: "addMember",
      classId: "c1",
      personId: "p1",
      role: "teacher",
    });
    expect(member).toMatchObject({ method: "PUT", url: BASE + "v1/integration-api/classes/c1/members/p1" });
    expect(IntegrationClassMemberRequest.parse(member.body)).toEqual({ role: "teacher" });
    const assign = await run({
      resource: "class",
      operation: "assignCourse",
      classId: "c1",
      courseId: U.course,
      additionalFields: { dueAt: "2026-12-01T10:00:00.000Z" },
    });
    expect(IntegrationClassCourseRequest.parse(assign.body)).toEqual({
      courseId: U.course,
      dueAt: "2026-12-01T10:00:00.000Z",
    });

    const required = await run({
      resource: "requirement",
      operation: "create",
      teamId: U.team,
      courseId: U.course,
      kind: "mandatory",
      additionalFields: { dueDays: 14, recurMonths: 12 },
    });
    expect(required.url).toBe(BASE + "v1/integration-api/requirements");
    expect(IntegrationRequirementCreate.parse(required.body)).toMatchObject({
      teamId: U.team,
      courseId: U.course,
      kind: "mandatory",
      dueDays: 14,
      recurMonths: 12,
    });

    const ordered = await run({
      resource: "courseRun",
      operation: "create",
      trainer: "trainer@example.com",
      title: "Arbeitsschutz im Lager",
      additionalFields: { size: "short", notes: "Gabelstapler", audience: "" },
    });
    expect(ordered.body).toEqual({
      trainerEmail: "trainer@example.com",
      title: "Arbeitsschutz im Lager",
      size: "short",
      notes: "Gabelstapler",
    });
    expect(() => IntegrationCourseRunRequest.parse(ordered.body)).not.toThrow();
    expect(await run({ resource: "courseRun", operation: "publish", runId: "r1" })).toMatchObject({
      method: "POST",
      url: BASE + "v1/integration-api/course-runs/r1/publish",
    });
    expect((await run({ resource: "courseRun", operation: "get", runId: "r1" })).headers).toBeUndefined();

    const course = await run({
      resource: "course",
      operation: "findOrCreate",
      title: "Brandschutz",
      additionalFields: { trainer: U.person },
    });
    expect(IntegrationCourseUpsert.parse(course.body)).toMatchObject({ title: "Brandschutz", trainerId: U.person });
    const pair = await run({ resource: "mentoring", operation: "pair", mentorId: U.other, menteeId: U.person });
    expect(IntegrationMentoringRequest.parse(pair.body)).toEqual({ mentorId: U.other, menteeId: U.person });
    expect(await run({ resource: "person", operation: "deactivate", personId: "p1" })).toMatchObject({
      method: "POST",
      url: BASE + "v1/integration-api/people/p1/deactivate",
    });
    expect(
      await run({ resource: "liveSession", operation: "register", sessionId: "s1", personId: "p1" }),
    ).toMatchObject({ method: "PUT", url: BASE + "v1/integration-api/live-sessions/s1/attendees/p1" });

    const found = executeContext(
      {
        resource: "person",
        operation: "getAll",
        returnAll: false,
        limit: 1,
        filters: { email: " ada@example.com ", employeeNumber: "" },
      },
      () => ({ items: [{ id: "p1" }], next: null }),
    );
    await new Academy().execute.call(found.ctx);
    expect(found.sent[0]!.qs).toEqual({ email: "ada@example.com", limit: 1 });
  });

  it("offers an operation for every resource", () => {
    const props = new Academy().description.properties;
    const resources = (props[0]!.options as { value: string }[]).map((o) => o.value);
    for (const r of resources)
      expect(
        props.some((p) => p.name === "operation" && p.displayOptions?.show?.resource?.includes(r)),
        r,
      ).toBe(true);
    expect(resources).toEqual(
      expect.arrayContaining(["class", "courseRun", "requirement", "program", "liveSession", "mentoring"]),
    );
  });

  it("stops at the limit and reports the academy's error on the item", async () => {
    const seen: number[] = [];
    expect(
      await collect(
        async (q) => {
          seen.push(q.limit);
          return { items: Array.from({ length: q.limit }, (_, i) => ({ i })), next: "x" };
        },
        false,
        120,
      ),
    ).toHaveLength(120);
    expect(seen).toEqual([100, 20]);
    const failing = executeContext({ resource: "person", operation: "upsert", email: "a@example.com" }, () => {
      throw Object.assign(new Error("Conflict"), { httpCode: "409" });
    });
    await expect(new Academy().execute.call(failing.ctx)).rejects.toThrow();
  });
});

const SECRET = "whsec_" + Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");
const sign = (id: string, ts: number, body: string, secret = SECRET) =>
  "v1," +
  createHmac("sha256", Buffer.from(secret.slice(6), "base64"))
    .update(`${id}.${ts}.${body}`)
    .digest("base64");

describe("the Academy trigger", () => {
  it("offers exactly the academy's events", () => {
    expect([...EVENTS].sort()).toEqual([...webhookEventTypes].sort());
    const options = new AcademyTrigger().description.properties[0]!.options as { name: string; value: string }[];
    expect(options.find((o) => o.value === "course.completed")!.name).toBe("Course Completed");
  });

  it("subscribes itself, recognises its subscription and removes it", async () => {
    const data: IDataObject = {};
    const sent: IHttpRequestOptions[] = [];
    const url = "https://n8n.example.com/webhook/abc/webhook";
    let existing: { id: string; url: string }[] = [];
    const hooks = {
      getWorkflowStaticData: () => data,
      getNodeWebhookUrl: () => url,
      getNodeParameter: () => ["course.completed", "certificate.issued"],
      getWorkflow: () => ({ id: "w1", name: "Course done → monday.com" }),
      getCredentials: async () => ({ baseUrl: BASE }),
      helpers: {
        httpRequestWithAuthentication: async (_t: string, o: IHttpRequestOptions) => {
          sent.push(o);
          if (o.method === "POST") return { id: "wh1", webhook: { id: "wh1" }, secret: SECRET };
          if (o.method === "GET") return { items: existing };
          return { ok: true };
        },
      },
    } as unknown as IHookFunctions;
    const methods = new AcademyTrigger().webhookMethods.default;
    expect(await methods.checkExists.call(hooks)).toBe(false);
    expect(await methods.create.call(hooks)).toBe(true);
    expect(sent.at(-1)).toMatchObject({
      method: "POST",
      url: "https://api.academy.test/v1/integration-api/subscriptions",
      body: { url, events: ["course.completed", "certificate.issued"], description: "n8n: Course done → monday.com" },
    });
    expect(() => IntegrationSubscriptionRequest.parse(sent.at(-1)!.body)).not.toThrow();
    expect(data).toEqual({ webhookId: "wh1", secret: SECRET });
    existing = [{ id: "wh1", url }];
    expect(await methods.checkExists.call(hooks)).toBe(true);
    existing = [];
    expect(await methods.checkExists.call(hooks)).toBe(false);
    expect(data).toEqual({});
    data.webhookId = "wh1";
    expect(await methods.delete.call(hooks)).toBe(true);
    expect(sent.at(-1)).toMatchObject({
      method: "DELETE",
      url: "https://api.academy.test/v1/integration-api/subscriptions/wh1",
    });
    expect(data).toEqual({});
  });

  it("passes signed deliveries on and refuses others", async () => {
    const body = JSON.stringify({ type: "course.completed", data: { personId: "p1", courseId: "c1" } });
    const now = Math.floor(Date.now() / 1000);
    let status = 0;
    const hook = (headers: Record<string, string>) =>
      ({
        getRequestObject: () => ({ headers, rawBody: Buffer.from(body), body: JSON.parse(body) }),
        getBodyData: () => JSON.parse(body),
        getWorkflowStaticData: () => ({ webhookId: "wh1", secret: SECRET }),
        getResponseObject: () => ({
          status: (s: number) => {
            status = s;
            return { send: () => ({ end: () => undefined }) };
          },
        }),
      }) as unknown as IWebhookFunctions;
    const ok = await new AcademyTrigger().webhook.call(
      hook({ "webhook-id": "e1", "webhook-timestamp": String(now), "webhook-signature": sign("e1", now, body) }),
    );
    expect(ok.workflowData).toEqual([
      [{ json: { type: "course.completed", data: { personId: "p1", courseId: "c1" } } }],
    ]);
    const forged = await new AcademyTrigger().webhook.call(
      hook({
        "webhook-id": "e1",
        "webhook-timestamp": String(now),
        "webhook-signature": sign("e1", now, body, "whsec_" + Buffer.from("x".repeat(32)).toString("base64")),
      }),
    );
    expect(forged).toEqual({ noWebhookResponse: true });
    expect(status).toBe(401);
  });

  it("checks signatures as Standard Webhooks do", () => {
    const now = Date.now(),
      ts = Math.floor(now / 1000),
      body = '{"a":1}';
    const headers = {
      "webhook-id": "e1",
      "webhook-timestamp": String(ts),
      "webhook-signature": `v1,AAAA ${sign("e1", ts, body)}`,
    };
    expect(verifySignature(SECRET, headers, body, now)).toBe(true);
    expect(verifySignature(SECRET, headers, '{"a":2}', now)).toBe(false);
    expect(verifySignature(SECRET, headers, body, now + 6 * 60_000)).toBe(false);
    expect(
      verifySignature(
        SECRET,
        { ...headers, "webhook-signature": sign("e1", ts, body).replace("v1,", "v2,") },
        body,
        now,
      ),
    ).toBe(false);
    expect(verifySignature("", headers, body, now)).toBe(false);
  });
});

describe("the credential and the package", () => {
  it("swaps the client ID and secret for a token", async () => {
    let seen: IHttpRequestOptions | undefined;
    const helper = {
      helpers: {
        httpRequest: async (o: IHttpRequestOptions) => {
          seen = o;
          return { access_token: "acm_1", token_type: "Bearer", expires_in: 900 };
        },
      },
    };
    const result = await new AcademyApi().preAuthentication.call(helper as never, {
      baseUrl: BASE,
      clientId: "id 1",
      clientSecret: "s:ecret",
    });
    expect(result).toEqual({ accessToken: "acm_1" });
    expect(seen).toMatchObject({
      method: "POST",
      url: "https://api.academy.test/v1/integration-oauth/token",
      body: "grant_type=client_credentials",
    });
    expect((seen!.headers as Record<string, string>).authorization).toBe(
      "Basic " + Buffer.from("id%201:s%3Aecret").toString("base64"),
    );
  });

  it("ships example workflows that use only operations the node has", () => {
    const props = new Academy().description.properties;
    const has = (resource: string, operation: string) =>
      props.some(
        (p) =>
          p.name === "operation" &&
          p.displayOptions?.show?.resource?.includes(resource) &&
          (p.options as { value: string }[]).some((o) => o.value === operation),
      );
    for (const file of [
      "hr-new-person-onboarding.json",
      "course-written-assign-class.json",
      "course-completed-to-monday.json",
    ]) {
      const flow = JSON.parse(readFileSync(new URL("../examples/" + file, import.meta.url), "utf8")) as {
        nodes: { name: string; type: string; parameters: Record<string, unknown> }[];
        connections: Record<string, unknown>;
      };
      for (const node of flow.nodes.filter((n) => n.type === "n8n-nodes-academy.academy")) {
        expect(has(String(node.parameters.resource), String(node.parameters.operation)), `${file}: ${node.name}`).toBe(
          true,
        );
      }
      for (const from of Object.keys(flow.connections))
        expect(
          flow.nodes.map((n) => n.name),
          `${file}: ${from}`,
        ).toContain(from);
    }
  });

  it("lists every node and credential that exists", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      n8n: { credentials: string[]; nodes: string[] };
      keywords: string[];
    };
    expect(pkg.keywords).toContain("n8n-community-node-package");
    for (const file of [...pkg.n8n.credentials, ...pkg.n8n.nodes]) {
      expect(
        existsSync(new URL("../" + file.replace(/^dist\//, "src/").replace(/\.js$/, ".ts"), import.meta.url)),
        file,
      ).toBe(true);
    }
  });

  it("asks for the API's address and presumes none", () => {
    const address = new AcademyApi().properties.find((p) => p.name === "baseUrl")!;
    expect(address).toMatchObject({ required: true, default: "" });
  });
});
