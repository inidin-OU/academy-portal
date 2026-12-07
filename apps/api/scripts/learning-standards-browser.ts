// Runs only in CI, against its disposable database. Real Chromium exercises the opaque-origin H5P player.
import assert from "node:assert/strict";
import { createServer as netServer } from "node:net";
import { createServer } from "node:http";
import { once } from "node:events";
import { chromium } from "playwright-core";
import { loadConfig } from "../src/config.js";
import { createServices } from "../src/services.js";
import { buildApp } from "../src/app.js";
import { signup, addUser, draftCourse, bearer, rememberServices } from "../test/helpers.js";
import { h5pFixture } from "../test/learning-package-fixtures.js";
import setup from "../test/global-setup.js";
if (
  !process.env.CI ||
  !process.env.TEST_DATABASE_URL ||
  !new URL(process.env.TEST_DATABASE_URL).pathname.endsWith("_test")
)
  throw Error("CI disposable database required");
await setup();
console.log("Learning standards browser: disposable database migrated.");
async function freePort() {
  const s = netServer();
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  const p = (s.address() as { port: number }).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}
const port = await freePort(),
  webPort = await freePort();
const config = loadConfig({
  ...process.env,
  NODE_ENV: "test",
  DATABASE_URL: process.env.TEST_DATABASE_URL,
  REDIS_URL: process.env.TEST_REDIS_URL,
  PUBLIC_WEB_URL: "http://127.0.0.1:" + webPort,
  CORS_ORIGINS: "http://127.0.0.1:" + webPort,
  LOG_LEVEL: "silent",
});
config.cell.apiUrl = "http://127.0.0.1:" + port;
config.scorm.contentUrl = "http://127.0.0.2:" + port;
const services = createServices(config),
  app = await buildApp(config, services);
rememberServices(app, services); // signup(app) reads the link from its mail (ADR 0422)
await app.listen({ port, host: "0.0.0.0" });
const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1").searchParams.get("url") ?? "";
  res.setHeader("content-type", "text/html");
  res.end(
    '<!doctype html><title>Academy browser test</title><iframe id="content" sandbox="allow-scripts allow-forms allow-popups allow-downloads" style="width:100%;height:800px" src="' +
      url.replace(/&/g, "&amp;").replace(/"/g, "&quot;") +
      '"></iframe>',
  );
});
server.listen(webPort, "127.0.0.1");
await once(server, "listening");
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
try {
  const owner = await signup(app),
    learner = await addUser(app, owner, "student"),
    { course, module } = await draftCourse(app, owner.token, "Browser package");
  const item = await app.inject({
    method: "POST",
    url: "/v1/modules/" + module.id + "/learning-objects",
    headers: bearer(owner.token),
    payload: { type: "external", title: "H5P browser" },
  });
  assert.equal(item.statusCode, 201, item.body);
  const id = item.json().learningObject.id;
  const imported = await app.inject({
    method: "POST",
    url: "/v1/learning-objects/" + id + "/external/package",
    headers: { ...bearer(owner.token), "content-type": "application/zip" },
    payload: h5pFixture(),
  });
  assert.equal(imported.statusCode, 201, imported.body);
  await app.inject({
    method: "POST",
    url: "/v1/courses/" + course.id + "/publish",
    headers: bearer(owner.token),
    payload: {},
  });
  async function launch() {
    const r = await app.inject({
      method: "POST",
      url: "/v1/learning-objects/" + id + "/external/package/launch",
      headers: bearer(learner.token),
      payload: {},
    });
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  }
  const first = await launch(),
    page = await browser.newPage();
  console.log("Learning standards browser: package imported and launched.");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  const visit = async (url: string) => {
    await page.goto("http://127.0.0.1:" + webPort + "/?url=" + encodeURIComponent(url));
  };
  await visit(first.url);
  const player = page.frameLocator("#content"),
    content = player;
  try {
    await content.getByRole("button", { name: "Complete lesson 0", exact: true }).waitFor({ timeout: 30000 });
  } catch (e) {
    throw new Error(
      "H5P did not render: " + JSON.stringify(errors) + " / " + (await player.locator("#error").textContent()),
      { cause: e },
    );
  }
  assert.equal(
    await player.locator("body").evaluate(() => {
      try {
        void window.parent.document.body;
        return "leaked";
      } catch {
        return "blocked";
      }
    }),
    "blocked",
    "package reached portal DOM",
  );
  await content.getByRole("button", { name: "Complete lesson 0", exact: true }).click();
  let completed = false;
  for (let i = 0; i < 100; i++) {
    if (
      (
        await services.sql`select status from lo_progress where user_id=${learner.user.id} and learning_object_id=${id}`
      )[0]?.status === "completed"
    ) {
      completed = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  assert(
    completed,
    "H5P result did not reach normal progress: " +
      JSON.stringify(errors) +
      " / " +
      (await player.locator("#error").textContent()),
  );
  let saved = false;
  for (let i = 0; i < 150; i++) {
    const [row] = await services.sql<
      { body: Buffer }[]
    >`select body from package_states where registration_id=${first.registrationId} and state_id='H5P.state'`;
    if (row && JSON.parse(row.body.toString()).count === 1) {
      saved = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  assert(
    saved,
    "H5P state was not saved: " + JSON.stringify(errors) + " / " + (await player.locator("#error").textContent()),
  );
  console.log("Learning standards browser: isolated player, completion and state save passed.");
  const second = await launch();
  assert.equal(second.registrationId, first.registrationId);
  await visit(second.url);
  await page
    .frameLocator("#content")
    .getByRole("button", { name: "Complete lesson 1", exact: true })
    .waitFor({ timeout: 30000 });
  assert.equal(await page.frameLocator("#content").locator("#error").textContent(), "");
  console.log(
    "Learning standards browser: H5P import, real player, opaque-origin isolation, CORS, completion, state save and resume passed.",
  );
} finally {
  await browser.close();
  await new Promise<void>((r) => server.close(() => r()));
  await app.close();
  await services.close();
}
