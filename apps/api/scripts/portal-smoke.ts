// CI-only check of the built web app against a real API and the disposable test database.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { get as httpGet } from "node:http";
import { access } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { createServices } from "../src/services.js";
import { buildApp } from "../src/app.js";
import { createSql } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { TEST_OPERATOR } from "../test/global-setup.js";
if (
  !process.env.CI ||
  !process.env.TEST_DATABASE_URL ||
  !new URL(process.env.TEST_DATABASE_URL).pathname.endsWith("_test")
) {
  throw new Error("This smoke check runs only in CI against its disposable database");
}
await access("dist/modules/organisation/portal-cli.js");
// The disposable database as the tests leave it: migrated, with the tests' operator. A pull request
// without the API suite (ADR 0323) runs no test before this check, so nothing else has done it.
{
  const setup = createSql(process.env.TEST_DATABASE_URL, { max: 1 });
  try {
    await migrate(setup);
    await setup.unsafe(TEST_OPERATOR);
  } finally {
    await setup.end();
  }
}
const config = loadConfig({
  ...process.env,
  NODE_ENV: "test",
  DATABASE_URL: process.env.TEST_DATABASE_URL,
  REDIS_URL: process.env.TEST_REDIS_URL,
  PUBLIC_WEB_URL: "https://platform.example.net",
  CORS_ORIGINS: "https://platform.example.net",
  LOG_LEVEL: "silent",
});
const services = createServices(config);
const app = await buildApp(config, services);
const apiUrl = await app.listen({ port: 0, host: "127.0.0.1" });
config.cell.apiUrl = apiUrl;
const listener = createServer();
listener.listen(0, "127.0.0.1");
await once(listener, "listening");
const port = (listener.address() as { port: number }).port;
await new Promise<void>((r) => listener.close(() => r()));
const webDir = resolve("../web");
let logs = "";
const child = spawn(
  process.execPath,
  [resolve(webDir, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)],
  {
    cwd: webDir,
    env: { ...process.env, NODE_ENV: "production", ACADEMY_INTERNAL_API_URL: apiUrl },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
child.stdout.on("data", (b) => {
  logs = (logs + b).slice(-10000);
});
child.stderr.on("data", (b) => {
  logs = (logs + b).slice(-10000);
});
// Node's fetch may replace Host with the URL authority. Use HTTP directly to exercise
// exactly the virtual host that the reverse proxy passes to the built application.
const get = (path: string, host = "platform.example.net") =>
  new Promise<Response>((resolve, reject) => {
    const req = httpGet(
      { hostname: "127.0.0.1", port, path, headers: { host }, signal: AbortSignal.timeout(15000) },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        res.on("error", reject);
        res.on("end", () => resolve(new Response(Buffer.concat(chunks), { status: res.statusCode! })));
      },
    );
    req.on("error", reject);
  });
try {
  let up = false;
  for (let i = 0; i < 50; i++) {
    try {
      const r = await get("/login");
      if (r.status === 200) {
        up = true;
        break;
      }
    } catch {
      /* not up yet: asked again */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  assert(up, "built web app did not start");
  const slug = "portal-smoke-" + randomBytes(5).toString("hex");
  const asked = await app.inject({
    method: "POST",
    url: "/v1/tenants",
    payload: { tenantName: "Runtime Academy", tenantSlug: slug, ownerName: "Owner", ownerEmail: slug + "@example.com" },
  });
  assert.equal(asked.statusCode, 202, asked.body);
  // The organisation is made by the email's link (ADR 0422); development hands the token back.
  const created = await app.inject({
    method: "POST",
    url: "/v1/tenants/confirm",
    payload: { token: asked.json().devConfirmToken },
  });
  assert.equal(created.statusCode, 201, created.body);
  const owner = created.json();
  const tenantId = owner.user.tenantId;
  const domain = slug + ".example.com",
    proof = randomBytes(32).toString("base64url");
  await services.sql`insert into portal_branding(tenant_id,enabled,title,primary_color,welcome) values(${tenantId},true,'Runtime Academy','#254166','Welcome from our portal')`;
  await services.sql`insert into portal_domains(tenant_id,hostname,proof,requested,status,verified_at,valid_until)
    values(${tenantId},${domain},${proof},true,'ready',now(),now()+interval '1 hour')`;
  await services.portals.claim(domain, tenantId, config.cell.id);
  const context = await app.inject({ url: "/v1/portal/context?host=" + domain });
  assert.equal(context.statusCode, 200, context.body);
  assert.equal(context.json().branding.title, "Runtime Academy");
  const own = await get("/login", domain),
    html = await own.text();
  assert.equal(own.status, 200, html.slice(0, 200));
  assert(html.includes("Runtime Academy"), "custom title missing");
  assert(html.includes("academy-api") && html.includes(apiUrl), "canonical API metadata missing");
  assert(html.includes("#254166"), "custom theme missing");
  const marker = await get("/.well-known/academy-portal", domain);
  assert.equal(marker.status, 200);
  assert.deepEqual(await marker.json(), { proof });
  const standard = await get("/login");
  assert.equal(standard.status, 200);
  assert(!(await standard.text()).includes("Welcome from our portal"), "cross-host rendering leaked");
  assert.equal((await get("/login", "unknown-" + domain)).status, 404);
  await services.sql`update portal_domains set requested=false,status='paused' where tenant_id=${tenantId}`;
  assert.equal((await get("/login", domain)).status, 404, "removed portal remained available");
  assert.equal((await get("/.well-known/academy-portal", domain)).status, 404);
  console.log("Portal runtime smoke: 8 built-web checks passed; production CLI artifact exists.");
} catch (e) {
  console.error(logs);
  throw e;
} finally {
  child.kill("SIGTERM");
  await app.close();
  await services.close();
}
