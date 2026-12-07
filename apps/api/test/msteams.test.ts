import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, SignJWT } from "jose";
import type { AuthResponse, DeliveryOverview, MyDeliveryView, TeamsAppView } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { deliverToPerson } from "../src/notify/deliver.js";
import { sendTrainingReminders } from "../src/modules/teams/reminders.js";
import { middayOf } from "./time.js";

let ctx: TestContext;
let microsoft: Server;
let base = "";
const txt = new Map<string, string[]>();
const notices: { oid: string; body: Record<string, unknown> }[] = [];
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });

beforeAll(async () => {
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  microsoft = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
    });
    req.on("end", () => {
      const url = new URL(req.url!, "http://x");
      const json = (status: number, b: unknown) =>
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(b));
      if (url.pathname.endsWith("/discovery/v2.0/keys")) return json(200, { keys: [jwk] });
      if (url.pathname.endsWith("/oauth2/v2.0/token"))
        return json(200, { access_token: "graph-token", expires_in: 3600 });
      const m = /^\/v1\.0\/users\/([^/]+)\/teamwork\/sendActivityNotification$/.exec(url.pathname);
      if (m && req.headers.authorization === "Bearer graph-token") {
        if (m[1] === "not-installed") return json(404, { error: { code: "NotFound" } });
        notices.push({ oid: decodeURIComponent(m[1]!), body: JSON.parse(raw) });
        return res.writeHead(204).end();
      }
      return json(404, {});
    });
  });
  await new Promise<void>((resolve) => microsoft.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(microsoft.address() as AddressInfo).port}`;
  ctx = await createTestApp({ msGraph: { loginUrl: base, graphUrl: base } });
  ctx.services.dns.resolveTxt = async (name) => {
    const v = txt.get(name);
    if (!v) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return v.map((x) => [x]);
  };
});
afterAll(async () => {
  await ctx.close();
  microsoft.closeAllConnections();
  await new Promise((r) => microsoft.close(r));
});
const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, token?: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });
const apiHost = () => new URL(loadConfig().cell.apiUrl).host;

/** An organisation whose Microsoft sign-in is set up for its own domain. */
async function organisation() {
  const org = await signup(ctx.app);
  const directoryId = randomUUID();
  const clientId = randomUUID();
  const c = (
    await call("POST", "/v1/admin/sso/connections", org.token, {
      provider: "microsoft",
      name: "Entra",
      directoryId,
      clientId,
      clientSecret: "secret-1234",
    })
  ).json().connection;
  const domain = `${org.slug}.test`;
  const record = (await call("POST", `/v1/admin/sso/connections/${c.id}/domains`, org.token, { domain })).json()
    .connection.domains[0].record;
  txt.set(record.name, [record.value]);
  await call("POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`, org.token);
  await ctx.services.sql`update sso_connections set active = true where id = ${c.id}`;
  return { org, connectionId: c.id as string, directoryId, clientId };
}
/** What Teams hands the tab: a v1 token for the Application ID URI, with the tab's scope. */
const teamsToken = (
  o: { directoryId: string; clientId: string },
  claims: Record<string, unknown>,
  opts: { aud?: string; scp?: string } = {},
) =>
  new SignJWT({ tid: o.directoryId, scp: opts.scp ?? "access_as_user", ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(`https://sts.windows.net/${o.directoryId}/`)
    .setAudience(opts.aud ?? `api://${apiHost()}/${o.clientId}`)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(keys.privateKey);
const session = async (token: string) => call("POST", "/v1/auth/teams/session", undefined, { token });

describe("the Teams app (ADR 0072)", () => {
  it("signs people in from the tab with the organisation's Entra app, by the company sign-in's rules", async () => {
    const o = await organisation();
    const learner = await addUser(ctx.app, o.org, "student");
    const token = await teamsToken(o, { oid: "oid-learner", upn: learner.user.email, name: "Lea" });
    // Not set up yet: no organisation takes the token.
    expect((await session(token)).json().error).toBe("teams_not_set_up");

    const view = (await call("GET", "/v1/admin/msteams", o.org.token)).json().teams as TeamsAppView;
    expect(view.connections.map((c) => c.id)).toEqual([o.connectionId]);
    const saved = (
      await call("PUT", "/v1/admin/msteams", o.org.token, { connectionId: o.connectionId, activity: true })
    ).json().teams as TeamsAppView;
    expect(saved.applicationIdUri).toBe(`api://${apiHost()}/${o.clientId}`);
    expect(saved.scope).toBe(`api://${apiHost()}/${o.clientId}/access_as_user`);

    const signedIn = await session(token);
    expect(signedIn.statusCode, signedIn.body).toBe(200);
    expect((signedIn.json() as AuthResponse).user.id).toBe(learner.user.id);
    const [member] = await ctx.services.sql<
      { aadObjectId: string }[]
    >`select aad_object_id from teams_members where user_id = ${learner.user.id}`;
    expect(member!.aadObjectId).toBe("oid-learner");
    // A v2 token for the client id works too.
    const v2 = await new SignJWT({
      tid: o.directoryId,
      scp: "access_as_user",
      oid: "oid-learner",
      preferred_username: learner.user.email,
    })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(`https://login.microsoftonline.com/${o.directoryId}/v2.0`)
      .setAudience(o.clientId)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(keys.privateKey);
    expect((await session(v2)).statusCode).toBe(200);

    // Without the scope, from another domain, or someone not invited: no session.
    expect(
      (await session(await teamsToken(o, { oid: "x", upn: learner.user.email }, { scp: "User.Read" }))).statusCode,
    ).toBe(401);
    expect((await session(await teamsToken(o, { oid: "x", upn: "eve@elsewhere.test" }))).json().error).toBe(
      "sso_domain_not_allowed",
    );
    // New staff join when the connection lets them (its default), and are refused when it does not.
    expect((await session(await teamsToken(o, { oid: "new-1", upn: `new@${o.org.slug}.test` }))).statusCode).toBe(200);
    await ctx.services.sql`update sso_connections set auto_join = false where id = ${o.connectionId}`;
    expect((await session(await teamsToken(o, { oid: "new-2", upn: `other@${o.org.slug}.test` }))).json().error).toBe(
      "sso_not_invited",
    );
    // Someone else's signature is not Microsoft's.
    const forged = await new SignJWT({ tid: o.directoryId, scp: "access_as_user", oid: "x", upn: learner.user.email })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(`https://sts.windows.net/${o.directoryId}/`)
      .setAudience(`api://${apiHost()}/${o.clientId}`)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey);
    expect((await session(forged)).statusCode).toBe(401);
  });

  it("makes the app package, serves the tab framed only by Teams, and sends notices to the activity feed", async () => {
    const o = await organisation();
    const learner = await addUser(ctx.app, o.org, "student");
    await call("PUT", "/v1/admin/msteams", o.org.token, { connectionId: o.connectionId, activity: true });
    const { setup } = (await call("GET", "/v1/admin/msteams", o.org.token)).json().teams as TeamsAppView;

    const pkg = await call("GET", "/v1/admin/msteams/package", o.org.token);
    expect(pkg.headers["content-type"]).toBe("application/zip");
    const zip = pkg.rawPayload;
    expect(zip.subarray(0, 2).toString()).toBe("PK");
    const text = zip.toString("latin1");
    // The first entry is the manifest, stored uncompressed: its size and name length are in the local header.
    const size = zip.readUInt32LE(18),
      nameLength = zip.readUInt16LE(26);
    expect(zip.subarray(30, 30 + nameLength).toString()).toBe("manifest.json");
    const manifest = JSON.parse(zip.subarray(30 + nameLength, 30 + nameLength + size).toString("utf8"));
    expect(manifest).toMatchObject({
      id: setup!.appId,
      manifestVersion: "1.17",
      webApplicationInfo: { id: o.clientId, resource: `api://${apiHost()}/${o.clientId}` },
    });
    expect(manifest.staticTabs.map((t: { contentUrl: string }) => new URL(t.contentUrl).pathname)).toEqual([
      "/v1/teams/tab",
      "/v1/teams/tab",
    ]);
    expect(manifest.activities.activityTypes[0].type).toBe("academyNotice");
    expect(manifest.validDomains).toContain(new URL(loadConfig().webUrl).host);
    expect(text).toContain("\x89PNG");
    expect(setup!.packageOutdated).toBe(false);

    // A package made for the portal's earlier host (before it moved, ADR 0261): the administration
    // says so, and the next download is a new version Teams takes as an update.
    await ctx.services
      .sql`update teams_apps set package_host = 'academy.old.test' where tenant_id = ${o.org.user.tenantId}`;
    const moved = (await call("GET", "/v1/admin/msteams", o.org.token)).json().teams as TeamsAppView;
    expect(moved.setup!.packageOutdated).toBe(true);
    await call("GET", "/v1/admin/msteams/package", o.org.token);
    const again = (await call("GET", "/v1/admin/msteams", o.org.token)).json().teams as TeamsAppView;
    expect(again.setup).toMatchObject({ packageOutdated: false, version: moved.setup!.version + 1 });
    await call("GET", "/v1/admin/msteams/package", o.org.token);
    expect(((await call("GET", "/v1/admin/msteams", o.org.token)).json().teams as TeamsAppView).setup!.version).toBe(
      again.setup!.version,
    );

    // A package downloaded with older texts (before the bot said it is an AI assistant): the
    // administration asks for a new upload, and the next download is a new version.
    await ctx.services.sql`update teams_apps set package_revision = 1 where tenant_id = ${o.org.user.tenantId}`;
    const revised = (await call("GET", "/v1/admin/msteams", o.org.token)).json().teams as TeamsAppView;
    expect(revised.setup).toMatchObject({ packageOutdated: false, packageRevised: true });
    await call("GET", "/v1/admin/msteams/package", o.org.token);
    const current = (await call("GET", "/v1/admin/msteams", o.org.token)).json().teams as TeamsAppView;
    expect(current.setup).toMatchObject({ packageRevised: false, version: revised.setup!.version + 1 });

    // A package with other icons than the operator's mascot gives now (ADR 0373; here: none, so the
    // generated ones): the same, a new upload and a new version.
    await ctx.services
      .sql`update teams_apps set package_icons = 'mascot:old1' where tenant_id = ${o.org.user.tenantId}`;
    const icons = (await call("GET", "/v1/admin/msteams", o.org.token)).json().teams as TeamsAppView;
    expect(icons.setup).toMatchObject({ packageRevised: true, version: current.setup!.version });
    await call("GET", "/v1/admin/msteams/package", o.org.token);
    expect(((await call("GET", "/v1/admin/msteams", o.org.token)).json().teams as TeamsAppView).setup).toMatchObject({
      packageRevised: false,
      version: current.setup!.version + 1,
    });
    const [row] = await ctx.services.sql<
      { packageIcons: string }[]
    >`select package_icons from teams_apps where tenant_id = ${o.org.user.tenantId}`;
    expect(row?.packageIcons).toBe("generated");

    const tab = await ctx.app.inject({ method: "GET", url: "/v1/teams/tab?view=trainings" });
    expect(tab.statusCode).toBe(200);
    expect(tab.headers["x-frame-options"]).toBeUndefined();
    expect(String(tab.headers["content-security-policy"])).toContain("frame-ancestors teams.microsoft.com");
    expect(tab.body).toContain("/v1/auth/teams/session");
    // Days in the zone of whose deadline it is (ADR 0535): a manager's people in theirs, my own in the zone I chose,
    // else the device's, as in the web app; never only the Teams client's.
    expect(tab.body).toContain("list(p.trainings,page,p.timeZone)");
    expect(tab.body).toContain("/v1/me/account");
    expect(tab.body).toContain("{timeZone:z}");
    const lib = await ctx.app.inject({ method: "GET", url: "/v1/teams/teams.js" });
    expect(lib.statusCode).toBe(200);
    expect(lib.body.length).toBeGreaterThan(10_000);
    // Every other API answer stays unframeable.
    expect((await ctx.app.inject({ method: "GET", url: "/healthz" })).headers["x-frame-options"]).toBe("DENY");

    // Teams becomes a channel; a person who opened the app gets the notice there.
    const deps = {
      sql: ctx.services.sql,
      keyring: ctx.services.keyring,
      kms: ctx.services.kms,
      config: { ...loadConfig(), msGraph: { loginUrl: base, graphUrl: base } },
    };
    const msg = {
      title: "Fire safety is due",
      text: "Please complete it by Friday.",
      link: { url: `${loadConfig().webUrl}/courses/c1`, label: "Fire safety" },
    };
    expect(
      ((await call("GET", "/v1/admin/delivery", o.org.token)).json().delivery as DeliveryOverview).available,
    ).toEqual(["email", "teams"]);
    expect(
      (await call("PUT", "/v1/me/delivery", learner.token, { channel: "teams" })).json().delivery as MyDeliveryView,
    ).toMatchObject({ effective: "teams" });
    expect(await deliverToPerson(deps, o.org.user.tenantId, learner.user.id, msg)).toBeNull();
    await session(await teamsToken(o, { oid: "oid-2", upn: learner.user.email }));
    expect(await deliverToPerson(deps, o.org.user.tenantId, learner.user.id, msg)).toBe("teams");
    const notice = notices.at(-1)!;
    expect(notice.oid).toBe("oid-2");
    expect(notice.body).toMatchObject({
      activityType: "academyNotice",
      previewText: { content: "Please complete it by Friday." },
    });
    expect(String((notice.body.topic as { webUrl: string }).webUrl)).toContain(`/l/entity/${setup!.appId}/trainings`);
    // Not installed for the person: email instead.
    await ctx.services.sql`update teams_members set aad_object_id = 'not-installed' where user_id = ${learner.user.id}`;
    expect(await deliverToPerson(deps, o.org.user.tenantId, learner.user.id, msg)).toBeNull();
    // Without the activity feed, Teams is no channel.
    await call("PUT", "/v1/admin/msteams", o.org.token, { connectionId: o.connectionId, activity: false });
    expect(
      ((await call("GET", "/v1/admin/delivery", o.org.token)).json().delivery as DeliveryOverview).available,
    ).toEqual(["email"]);
    expect((await call("PUT", "/v1/admin/delivery", o.org.token, { defaultChannel: "teams" })).json().error).toBe(
      "delivery_unavailable",
    );
  });

  it("sends training reminders through the person's channel instead of the mail", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { course } = await draftCourse(ctx.app, owner.token, "Datenschutz");
    await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
    const team = (await call("POST", "/v1/teams", owner.token, { name: "Office" })).json().team;
    await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [learner.user.id] });
    await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId: course.id, kind: "mandatory" });
    const mailer = ctx.services.mailer as MemoryMailer;
    const told: { userId: string; title: string; text: string; link: { url: string } }[] = [];
    await sendTrainingReminders(
      ctx.services.sql,
      mailer,
      "https://academy.test",
      middayOf(new Date()),
      async (_tenant, userId, m) => {
        if (userId !== learner.user.id) return null;
        told.push({ userId, ...m });
        return "teams";
      },
    );
    const mine = told.find((x) => x.userId === learner.user.id)!;
    expect(mine.title).toContain("Datenschutz");
    expect(mine.link.url).toBe(`https://academy.test/courses/${course.id}`);
    expect(mine.text).not.toContain("https://");
    expect(
      mailer.sent.some((m) => m.to === learner.user.email.toLowerCase() && m.subject.includes("Datenschutz")),
    ).toBe(false);
  });
});
