// The open-source HR system tests' fixtures (ADR 0060): fake HR systems on free ports, an organisation with a
// verified sign-in domain (TXT records answered by the test), a person's synced fields and a first run.
// hr-open-source*.test.ts are one topic in two files (each builds its own app).
import { expect } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { HrRunView } from "@academy/contracts";
import { bearer, signup, type TestContext } from "./helpers.js";

/** What a fake HR system answers to a request: a status and JSON, or nothing for 404. */
export type Handler = (req: IncomingMessage, url: URL, body: string) => { status?: number; json: unknown } | undefined;

/**
 * One test file's HR fixtures: the TXT records the test answers, the fake systems it started (closed in its
 * afterAll), and the helpers. `ctx` gives the file's app once its beforeAll made it.
 */
export function hrFixtures(ctx: () => TestContext) {
  const txt = new Map<string, string[]>();
  const servers: Server[] = [];
  /** A fake HR system on a free port; answers 404 to anything its handler does not know. */
  async function fake(handler: Handler): Promise<string> {
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      let body = "";
      req.on("data", (c) => {
        body += c;
      });
      req.on("end", () => {
        const url = new URL(req.url!, "http://localhost");
        const out = handler(req, url, body) ?? { status: 404, json: { message: "not found" } };
        res.writeHead(out.status ?? 200, { "content-type": "application/json" });
        res.end(JSON.stringify(out.json));
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, token: string, payload?: object) =>
    ctx().app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

  async function organisation() {
    const org = await signup(ctx().app);
    const c = (
      await call("POST", "/v1/admin/sso/connections", org.token, {
        provider: "microsoft",
        name: "Entra",
        directoryId: randomUUID(),
        clientId: "c",
        clientSecret: "secret-1234",
      })
    ).json().connection;
    const domain = `oss-${randomBytes(4).toString("hex")}.test`;
    const record = (await call("POST", `/v1/admin/sso/connections/${c.id}/domains`, org.token, { domain })).json()
      .connection.domains[0].record;
    txt.set(record.name, [record.value]);
    await call("POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`, org.token);
    return { org, domain };
  }
  const person = async (email: string) =>
    (
      await ctx().services.sql<
        {
          id: string;
          name: string;
          department: string | null;
          location: string | null;
          jobTitle: string | null;
          entryDate: string | null;
          managerId: string | null;
          suspendedAt: Date | null;
          employeeNumber: string | null;
        }[]
      >`
      select id, name, department, location, job_title, entry_date::text, manager_id, suspended_at, employee_number from users where email = ${email}`
    )[0];

  /** Save, preview, confirm: the first run creates who matched. */
  async function connectAndRun(token: string, settings: object): Promise<HrRunView> {
    const saved = await call("PUT", "/v1/admin/hr", token, settings);
    expect(saved.statusCode, saved.body).toBe(200);
    const preview = (await call("POST", "/v1/admin/hr/preview", token)).json().run as HrRunView;
    expect(preview.status, preview.error ?? "").toBe("succeeded");
    return (await call("POST", "/v1/admin/hr/run", token, { previewRunId: preview.id })).json().run as HrRunView;
  }
  return { txt, servers, fake, call, organisation, person, connectAndRun };
}
