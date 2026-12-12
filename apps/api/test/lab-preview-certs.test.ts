import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CreateEnvironmentRequest, type LabProject } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { createEnvironment, environmentView } from "../src/labs/environments/store.js";
import { PREVIEW_LABEL, previewConfigOf } from "../src/labs/preview.js";
import { certificateFor, PROJECT_LABEL, projectPreviewLabel, startCertGate } from "../src/labs/preview-certs.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * Single preview certificates (ADR 0186 addendum, PREVIEW_CERTIFICATES=single): the root service
 * that gets one host's certificate at a time, within its budget, and the preview link that waits
 * for it without stopping the session.
 */

const DOMAIN = "preview.localhost";
const pipe = (name: string, dir: string) =>
  process.platform === "win32" ? `\\\\.\\pipe\\academy-preview-certs-${name}-${Date.now()}` : join(dir, `${name}.sock`);

/** Stands in for certbot: notes its arguments; "made" writes the copy the deploy hook would, "limited" answers like a rate limit. */
function fakeCertbot(dir: string, tls: string): string {
  const script = join(dir, "certbot.mjs");
  writeFileSync(
    script,
    `
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(join(dir, "calls.jsonl"))}, JSON.stringify(args) + "\\n");
const host = args[args.indexOf("-d") + 1];
const how = readFileSync(${JSON.stringify(join(dir, "mode"))}, "utf8").trim();
if (how === "limited") { console.error("Error creating new order :: too many certificates (50) already issued for \\"localhost\\" in the last 168h0m0s"); process.exit(1); }
if (how === "refused") { console.error("Challenge failed for domain " + host); process.exit(1); }
mkdirSync(join(${JSON.stringify(tls)}, host), { recursive: true });
writeFileSync(join(${JSON.stringify(tls)}, host, "fullchain.pem"), "cert");
writeFileSync(join(${JSON.stringify(tls)}, host, "privkey.pem"), "key");
`,
  );
  return script;
}

describe("the preview certificates' service", () => {
  const dir = mkdtempSync(join(tmpdir(), "preview-certs-"));
  const tls = join(dir, "tls");
  const socket = pipe("gate", dir);
  const certbot = fakeCertbot(dir, tls);
  const mode = (m: string) => writeFileSync(join(dir, "mode"), m);
  const calls = () =>
    existsSync(join(dir, "calls.jsonl"))
      ? readFileSync(join(dir, "calls.jsonl"), "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as string[])
      : [];
  let now = Date.parse("2026-11-08T10:00:00Z");
  let server: Server & { settled?: () => Promise<unknown> };
  const label = (n: number) => `p-${n.toString(16).padStart(16, "0")}`;
  const ask = async (l: string) => {
    const first = await certificateFor(socket, l);
    await server.settled?.();
    return first;
  };

  beforeAll(async () => {
    mode("made");
    server = await startCertGate({
      socket,
      domain: DOMAIN,
      certbot: [process.execPath, certbot],
      webroot: join(dir, "webroot"),
      tls,
      hook: "/opt/academy/deploy/preview-cert-copy.sh",
      state: join(dir, "state.json"),
      email: "ops@example.test",
      weekly: 2,
      now: () => now,
    });
  });
  afterAll(() => new Promise<void>((done) => server.close(() => done())));

  it("refuses every host but a project's under its domain", async () => {
    for (const l of [
      "s-0123456789abcdef",
      "p-0123",
      "p-0123456789abcdef.evil.test",
      "../etc",
      "",
      "P-0123456789ABCDEF",
    ]) {
      expect(await certificateFor(socket, l)).toEqual({ state: "failed", reason: "invalid", retryAfter: null });
    }
    expect(calls()).toEqual([]);
  });

  it("gets a host's certificate once over HTTP-01 and then only says it is there", async () => {
    expect(await ask(label(1))).toEqual({ state: "pending" });
    expect(calls()).toEqual([
      [
        "certonly",
        "--webroot",
        "-w",
        join(dir, "webroot"),
        "-d",
        `${label(1)}.${DOMAIN}`,
        "--cert-name",
        `${label(1)}.${DOMAIN}`,
        "--non-interactive",
        "--agree-tos",
        "--keep-until-expiring",
        "--deploy-hook",
        "/opt/academy/deploy/preview-cert-copy.sh",
        "-m",
        "ops@example.test",
      ],
    ]);
    expect(await ask(label(1))).toEqual({ state: "ready" });
    expect(await ask(label(1))).toEqual({ state: "ready" });
    expect(calls()).toHaveLength(1);
  });

  it("stops at its weekly budget, and a week later goes on", async () => {
    expect(await ask(label(2))).toEqual({ state: "pending" });
    expect(await ask(label(2))).toEqual({ state: "ready" });
    // Two new this week: the third waits until the first is a week old.
    expect(await ask(label(3))).toEqual({ state: "failed", reason: "budget", retryAfter: "2026-11-15T10:00:00.000Z" });
    expect(calls()).toHaveLength(2);
    now += 7 * 24 * 3600_000 + 1;
    expect(await ask(label(3))).toEqual({ state: "pending" });
    expect(await ask(label(3))).toEqual({ state: "ready" });
  });

  it("after a rate limit or a refusal waits before it asks Let's Encrypt for that host again", async () => {
    now += 7 * 24 * 3600_000 + 1;
    mode("limited");
    expect(await ask(label(4))).toEqual({ state: "pending" });
    expect(await ask(label(4))).toEqual({
      state: "failed",
      reason: "rate_limited",
      retryAfter: new Date(now + 24 * 3600_000).toISOString(),
    });
    const asked = calls().length;
    expect(await ask(label(4))).toMatchObject({ state: "failed", reason: "rate_limited" });
    expect(calls()).toHaveLength(asked);

    mode("refused");
    expect(await ask(label(5))).toEqual({ state: "pending" });
    expect(await ask(label(5))).toEqual({
      state: "failed",
      reason: "refused",
      retryAfter: new Date(now + 3600_000).toISOString(),
    });
    // An hour later it may try again, and this time it works.
    mode("made");
    now += 3600_000 + 1;
    expect(await ask(label(5))).toEqual({ state: "pending" });
    expect(await ask(label(5))).toEqual({ state: "ready" });
  });

  it("is simply not there for the API when it doesn't run", async () => {
    expect(await certificateFor(pipe("absent", dir), label(1), 500)).toEqual({
      state: "failed",
      reason: "refused",
      retryAfter: null,
    });
  });

  it("gives a project one host for all its sessions, which nobody can guess", () => {
    const a = projectPreviewLabel("secret-1", "7d5c2f0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f");
    expect(a).toBe(projectPreviewLabel("secret-1", "7d5c2f0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f"));
    expect(a).not.toBe(projectPreviewLabel("secret-2", "7d5c2f0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f"));
    expect(a).not.toBe(projectPreviewLabel("secret-1", "8e6d3a1f-2b3c-4d5e-9f0a-1b2c3d4e5f60"));
    expect(a).toMatch(PROJECT_LABEL);
    expect(a).toMatch(PREVIEW_LABEL);
  });
});

describe("the preview link with single certificates", () => {
  let ctx: TestContext;
  let gate: Server & { settled?: () => Promise<unknown> };
  const dir = mkdtempSync(join(tmpdir(), "preview-link-"));
  const tls = join(dir, "tls");
  const socket = pipe("link", dir);
  const preview = { domain: DOMAIN, port: 0, certificates: "single" as const, certSocket: socket };

  beforeAll(async () => {
    writeFileSync(join(dir, "mode"), "made");
    gate = await startCertGate({
      socket,
      domain: DOMAIN,
      certbot: [process.execPath, fakeCertbot(dir, tls)],
      webroot: join(dir, "webroot"),
      tls,
      hook: "/hook",
      state: join(dir, "state.json"),
      weekly: 5,
    });
    const config = loadConfig();
    ctx = await createTestApp({ labs: { ...config.labs, workers: 0, preview } }, { nodes: true });
  }, 60_000);
  afterAll(async () => {
    await ctx.close();
    await new Promise<void>((done) => gate.close(() => done()));
  });

  it("waits for the project's certificate without stopping the session, then opens on the project's own host", async () => {
    const id = await createEnvironment(
      ctx.services.sql,
      {
        tenantId: null,
        ...CreateEnvironmentRequest.parse({
          key: `php-cert-${randomBytes(3).toString("hex")}`,
          title: "PHP",
          spec: { base: "php-8.4", preview: { kind: "web-http" } },
        }),
      },
      null,
    );
    const env = await environmentView(ctx.services.sql, id);
    // Built, as a node would have built it (this file doesn't build images).
    await ctx.services
      .sql`update lab_environment_images set status = 'ready' where hash = ${env.latest.resolution.hash}`;
    const learner = await signup(ctx.app);
    const call = (url: string) => ctx.app.inject({ method: "POST", url, headers: bearer(learner.token) });
    const project: LabProject = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/lab-projects",
        headers: bearer(learner.token),
        payload: { title: "Site", language: "php", environmentId: env.id },
      })
    ).json().project;

    // A running session on the project's host, as the session start makes it in this mode.
    const secret = previewConfigOf({ ...loadConfig(), labs: { ...loadConfig().labs, preview } })!.hostSecret;
    const host = projectPreviewLabel(secret, project.id);
    const spec = { preview: { port: 8080 } };
    await ctx.services.sql`
      insert into lab_sessions (tenant_id, project_id, user_id, image, spec, status, preview_host)
      values (${learner.user.tenantId}, ${project.id}, ${learner.user.id}, 'img', ${ctx.services.sql.json(spec)}, 'running', ${host})
    `;

    const pending = await call(`/v1/lab-projects/${project.id}/session/preview`);
    expect(pending.statusCode, pending.body).toBe(409);
    expect(pending.json().error).toBe("lab_preview_certificate_pending");
    await gate.settled?.();
    const [s] = await ctx.services.sql<
      { status: string }[]
    >`select status from lab_sessions where project_id = ${project.id}`;
    expect(s!.status).toBe("running");

    const ready = await call(`/v1/lab-projects/${project.id}/session/preview`);
    expect(ready.statusCode, ready.body).toBe(200);
    expect(new URL(ready.json().url).hostname).toBe(`${host}.${DOMAIN}`);

    // The next session of the project keeps the host: the old one stopped, the new one runs on it.
    await ctx.services
      .sql`update lab_sessions set status = 'stopped', stopped_at = now() where project_id = ${project.id}`;
    await ctx.services.sql`
      insert into lab_sessions (tenant_id, project_id, user_id, image, spec, status, preview_host)
      values (${learner.user.tenantId}, ${project.id}, ${learner.user.id}, 'img', ${ctx.services.sql.json(spec)}, 'running', ${host})
    `;
    expect((await call(`/v1/lab-projects/${project.id}/session/preview`)).statusCode).toBe(200);
  });
});
