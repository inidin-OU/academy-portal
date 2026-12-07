import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkSettings, type ConnectorSource } from "@academy/connector-protocol";
import type { Change, Connector, SourceContext } from "@academy/connector-sdk";
import { createSharePoint, parseFolder } from "../src/connector";

let server: Server;
let base: string;
let connector: Connector;
const calls: { url: string; auth: string | undefined }[] = [];
const subscriptions: { method: string; url: string; body: Record<string, unknown> }[] = [];

/** What the app "late" may read: nothing until the administrator grants consent. */
let lateRoles: string[] = [];
/** The token of the app "nosearch" carries this marker: Graph refuses it the drive search. */
const nosearch = Buffer.from(JSON.stringify({ roles: ["Sites.Selected", "nosearch"] })).toString("base64url");
const jwt = (roles: string[]) => `h.${Buffer.from(JSON.stringify({ roles })).toString("base64url")}.s`;
const file = (id: string, name: string, parent: string, cTag: string) => ({
  id,
  name,
  file: { mimeType: "application/pdf" },
  size: 3,
  lastModifiedDateTime: "2026-10-01T10:00:00Z",
  cTag,
  webUrl: `https://contoso.sharepoint.com/sites/HR/Shared%20Documents${parent}/${name}`,
  parentReference: { path: `/drive/root:${parent}` },
});

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = req.url!;
    calls.push({ url, auth: req.headers.authorization });
    const json = (v: unknown, status = 200) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v));
    if (url.startsWith("/tenant-1/oauth2/v2.0/token")) {
      let body = "";
      req
        .on("data", (c: Buffer) => (body += c.toString()))
        .on("end", () => {
          const form = new URLSearchParams(body);
          if (form.get("client_secret") !== "secret")
            return json({ error_description: "AADSTS7000215: Invalid client secret." }, 401);
          json({
            access_token: jwt(
              form.get("client_id") === "no-rights"
                ? []
                : form.get("client_id") === "late"
                  ? lateRoles
                  : form.get("client_id") === "nosearch"
                    ? ["Sites.Selected", "nosearch"]
                    : ["Sites.Selected"],
            ),
            expires_in: 3600,
          });
        });
      return;
    }
    if (url === "/v1.0/sites/contoso.sharepoint.com:/sites/HR") return json({ id: "site1" });
    if (url.startsWith("/v1.0/sites/site1/drives")) return json({ value: [{ id: "d1", name: "Documents" }] });
    if (url.startsWith("/v1.0/drives/d1/root/children"))
      return json({
        value: [
          { id: "f1", name: "Policies", folder: { childCount: 2 } },
          { id: "x", name: "a.pdf", file: {} },
        ],
      });
    if (url.startsWith("/v1.0/drives/d1/root/delta?$select")) {
      return json({
        value: [
          { id: "root", name: "root", folder: {} },
          file("p1", "a.pdf", "/Policies", "c1"),
          file("p2", "b.pdf", "/Other", "c1"),
        ],
        "@odata.nextLink": `${base}/v1.0/drives/d1/root/delta?token=2`,
      });
    }
    if (url === "/v1.0/drives/d1/root/delta?token=2") {
      return json({
        value: [file("p3", "c.docx", "/Policies/Sub", "c1"), file("p4", "~$c.docx", "/Policies/Sub", "c1")],
        "@odata.deltaLink": `${base}/v1.0/drives/d1/root/delta?token=3`,
      });
    }
    if (url === "/v1.0/drives/d1/root/delta?token=3") {
      return json({
        value: [{ id: "p9", deleted: { state: "deleted" } }, file("p3", "c.docx", "/Policies/Sub", "c2")],
        "@odata.deltaLink": `${base}/v1.0/drives/d1/root/delta?token=4`,
      });
    }
    if (url === "/v1.0/drives/d1/root/delta?token=old") return json({ error: { code: "resyncRequired" } }, 410);
    if (url === "/v1.0/drives/d1/items/p1/permissions") {
      return json({
        value: [
          {
            roles: ["read"],
            inheritedFrom: { id: "parent" },
            grantedToV2: { group: { id: "g-all", displayName: "All staff" } },
          },
        ],
      });
    }
    if (url === "/v1.0/drives/d1/items/p3/permissions") {
      return json({
        value: [
          { roles: ["read"], grantedToV2: { group: { id: "g-hr", displayName: "HR" } } },
          { roles: ["owner"], grantedToV2: { siteGroup: { id: 3, displayName: "HR Owners", loginName: "HR Owners" } } },
          { roles: ["read"], grantedToV2: { user: { id: "u-1", displayName: "Anna", email: "anna@contoso.com" } } },
          {
            roles: ["read"],
            link: { scope: "users" },
            grantedToIdentitiesV2: [
              { siteUser: { displayName: "Ben", loginName: "i:0#.f|membership|ben@contoso.com" } },
            ],
          },
        ],
      });
    }
    if (url === "/v1.0/drives/d1/items/p3/extractSensitivityLabels")
      return json({ labels: [{ sensitivityLabelId: "lab-1", assignmentMethod: "standard" }] });
    if (url === "/v1.0/security/informationProtection/sensitivityLabels")
      return json({ value: [{ id: "lab-1", displayName: "Confidential" }] });
    if (url === "/v1.0/drives/d1/items/p2/permissions")
      return json({ value: [{ roles: ["read"], link: { scope: "organization" }, inheritedFrom: { id: "root" } }] });
    if (url.startsWith("/v1.0/drives/d1/items/p1?"))
      return json({ name: "a.pdf", size: 3, file: { mimeType: "application/pdf" } });
    if (url === "/v1.0/drives/d1/items/p1/content")
      return res.writeHead(302, { location: `${base}/download/p1` }).end();
    if (url === "/download/p1") return res.writeHead(200, { "content-type": "application/pdf" }).end("PDF");
    if (url.startsWith("/v1.0/drives/d1/root/search(") && req.headers.authorization?.includes(nosearch))
      return json({ error: { code: "accessDenied" } }, 403);
    if (url.startsWith("/v1.0/drives/d1/root:/Policies:/children"))
      return json({
        value: [file("p1", "a.pdf", "/Policies", "c1"), { id: "sub1", name: "Sub", folder: { childCount: 1 } }],
      });
    if (url.startsWith("/v1.0/drives/d1/items/sub1/children"))
      return json({ value: [file("p3", "c.docx", "/Policies/Sub", "c1")] });
    if (url.startsWith("/v1.0/drives/d1/root/search(q='a%20pdf')"))
      return json({ value: [file("p1", "a.pdf", "/Policies", "c1"), file("p2", "b.pdf", "/Other", "c1")] });
    if (url.startsWith("/v1.0/subscriptions")) {
      let body = "";
      req
        .on("data", (c: Buffer) => (body += c.toString()))
        .on("end", () => {
          const parsed = JSON.parse(body || "{}") as Record<string, unknown>;
          subscriptions.push({ method: req.method!, url, body: parsed });
          if (req.method === "PATCH" && url === "/v1.0/subscriptions/sub-gone")
            return json({ error: { code: "ResourceNotFound" } }, 404);
          if (req.method === "PATCH")
            return json({ id: url.split("/").pop(), expirationDateTime: parsed.expirationDateTime });
          json({ id: "sub-new", expirationDateTime: parsed.expirationDateTime }, 201);
        });
      return;
    }
    json({ error: { code: "itemNotFound" } }, 404);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  connector = createSharePoint({ graphUrl: base, loginUrl: base });
});
afterAll(() => server.close());

const settings = (clientId = "app") => ({ directoryId: "tenant-1", clientId, clientSecret: "secret" });
const ctx = (folder: string, extra: Record<string, unknown> = {}, clientId = "app"): SourceContext => ({
  source: {
    id: "s1",
    name: "HR",
    settings: {},
    contentPolicy: "files_allowed",
    syncEvery: 3600,
    paused: false,
    syncRequested: false,
    lastSyncAt: null,
  } as ConnectorSource,
  settings: settings(clientId),
  sourceSettings: checkSettings(
    connector.manifest.sourceSettings,
    { siteUrl: "https://contoso.sharepoint.com/sites/HR", folder, ...extra },
    "all",
  ).values,
  log: { info() {}, warn() {}, error() {} },
});

async function run(c: SourceContext, cursor: string | null) {
  const changes: Change[] = [];
  const gen = connector.changes(c, cursor);
  for (;;) {
    const next = await gen.next();
    if (next.done) return { changes, cursor: next.value };
    changes.push(next.value);
  }
}

describe("the SharePoint and OneDrive connector", () => {
  it("tests the app's sign-in and its permissions", async () => {
    expect((await connector.test(settings())).account).toBe("tenant-1 · Sites.Selected");
    await expect(connector.test(settings("no-rights"))).rejects.toMatchObject({ code: "source_denied" });
    await expect(connector.test({ ...settings("other"), clientSecret: "wrong" })).rejects.toMatchObject({
      code: "source_denied",
      message: expect.stringContaining("Invalid client secret"),
    });
  });

  it("tests with a fresh sign-in, so a consent granted after a failed test counts at once", async () => {
    await expect(connector.test(settings("late"))).rejects.toMatchObject({ code: "source_denied" });
    lateRoles = ["Files.Read.All"];
    expect((await connector.test(settings("late"))).account).toBe("tenant-1 · Files.Read.All");
  });

  it("signs in again when the secret changes, instead of reading on with the old sign-in", async () => {
    const source = { siteUrl: "https://contoso.sharepoint.com/sites/HR" };
    await connector.browse!(settings(), source, "folder", null);
    await expect(
      connector.browse!({ ...settings(), clientSecret: "wrong" }, source, "folder", null),
    ).rejects.toMatchObject({ code: "source_denied", message: expect.stringContaining("Invalid client secret") });
  });

  it("browses a site's libraries, then their folders", async () => {
    const source = { siteUrl: "https://contoso.sharepoint.com/sites/HR" };
    expect((await connector.browse!(settings(), source, "folder", null)).entries).toEqual([
      { name: "Documents", path: "d1:", kind: "container", hasChildren: true },
    ]);
    expect((await connector.browse!(settings(), source, "folder", "d1:")).entries).toEqual([
      { name: "Policies", path: "d1:/Policies", kind: "folder", hasChildren: true },
    ]);
    expect(parseFolder("d1:/Policies/Sub")).toEqual({ driveId: "d1", path: "/Policies/Sub" });
  });

  it("reads the folder through the delta query, then only what changed", async () => {
    const first = await run(ctx("d1:/Policies"), null);
    const upserts = first.changes
      .filter((c): c is Extract<Change, { type: "upsert" }> => c.type === "upsert")
      .map((c) => c.item);
    expect(upserts.map((i) => [i.externalId, i.path, i.restricted])).toEqual([
      ["p1", "/Policies/a.pdf", false],
      ["p3", "/Policies/Sub/c.docx", true],
    ]);
    expect(upserts[0]).toMatchObject({ title: "a.pdf", etag: "c1", link: expect.stringContaining("sharepoint.com") });
    // Outside the folder or left out by a pattern: reported as gone (the portal ignores ids it doesn't hold).
    expect(
      first.changes.filter((c) => c.type === "delete").map((c) => (c as { externalId: string }).externalId),
    ).toEqual(["p2", "p4"]);
    expect(JSON.parse(first.cursor!)).toEqual({
      driveId: "d1",
      folder: "/Policies",
      filters: expect.any(String),
      deltaLink: `${base}/v1.0/drives/d1/root/delta?token=3`,
    });

    const second = await run(ctx("d1:/Policies"), first.cursor);
    expect(
      second.changes.map((c) =>
        c.type === "delete" ? ["delete", c.externalId] : ["upsert", c.item.externalId, c.item.etag],
      ),
    ).toEqual([
      ["delete", "p9"],
      ["upsert", "p3", "c2"],
    ]);
    expect(JSON.parse(second.cursor!).deltaLink).toContain("token=4");

    // An expired delta link, or another folder than last time: a full pass.
    const expired = await run(
      ctx("d1:/Policies"),
      JSON.stringify({ driveId: "d1", folder: "/Policies", deltaLink: `${base}/v1.0/drives/d1/root/delta?token=old` }),
    );
    expect(expired.changes.some((c) => c.type === "upsert" && c.item.externalId === "p1")).toBe(true);
    const moved = await run(ctx("d1:/Other"), first.cursor);
    expect(
      moved.changes
        .filter((c) => c.type === "upsert")
        .map((c) => (c as { item: { externalId: string } }).item.externalId),
    ).toEqual(["p2"]);
  });

  it("starts a full pass when the file filter changed, so files it now takes in are read", async () => {
    const first = await run(ctx("d1:/Policies", { include: ["**/*.pdf"] }), null);
    const kept = (r: { changes: Change[] }) =>
      r.changes
        .filter((c): c is Extract<Change, { type: "upsert" }> => c.type === "upsert")
        .map((c) => c.item.externalId);
    expect(kept(first)).toEqual(["p1"]);
    // The same filter again: only what changed since.
    expect(kept(await run(ctx("d1:/Policies", { include: ["**/*.pdf"] }), first.cursor))).toEqual([]);
    // A wider filter: the unchanged c.docx comes now, not only with its next change.
    expect(kept(await run(ctx("d1:/Policies", { include: ["**/*.pdf", "**/*.docx"] }), first.cursor))).toEqual([
      "p1",
      "p3",
    ]);
  });

  it("downloads a file through Graph's redirect", async () => {
    const f = await connector.read(ctx("d1:/Policies"), "p1");
    const chunks: Buffer[] = [];
    for await (const c of f.stream) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe("PDF");
    expect(f).toMatchObject({ name: "a.pdf", mime: "application/pdf", size: 3 });
    expect(calls.filter((c) => c.url.startsWith("/v1.0/")).every((c) => c.auth?.startsWith("Bearer h."))).toBe(true);
  });
});

describe("change notifications", () => {
  const request = (current: { id: string; expiresAt: string } | null) => ({
    url: "https://api.academy.test/v1/connector-hooks/s1",
    clientState: "state-1",
    current,
  });

  it("subscribe to the library's root, for at most 29 days", async () => {
    expect(connector.manifest.capabilities.notifications).toBe(true);
    subscriptions.length = 0;
    const sub = await connector.subscribe!(ctx("d1:/Policies"), request(null));
    expect(sub.id).toBe("sub-new");
    const days = (Date.parse(sub.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(28);
    expect(days).toBeLessThanOrEqual(29.4);
    expect(subscriptions[0]).toMatchObject({
      method: "POST",
      body: {
        changeType: "updated",
        resource: "/drives/d1/root",
        notificationUrl: "https://api.academy.test/v1/connector-hooks/s1",
        clientState: "state-1",
      },
    });
  });

  it("renew a subscription in place, and make a new one when it is gone", async () => {
    subscriptions.length = 0;
    const renewed = await connector.subscribe!(
      ctx("d1:/Policies"),
      request({ id: "sub-ok", expiresAt: new Date().toISOString() }),
    );
    expect(renewed.id).toBe("sub-ok");
    expect(subscriptions.map((s) => s.method)).toEqual(["PATCH"]);
    subscriptions.length = 0;
    const replaced = await connector.subscribe!(
      ctx("d1:/Policies"),
      request({ id: "sub-gone", expiresAt: new Date().toISOString() }),
    );
    expect(replaced.id).toBe("sub-new");
    expect(subscriptions.map((s) => s.method)).toEqual(["PATCH", "POST"]);
  });
});

describe("permissions", () => {
  it("report people, Entra groups, site groups, links and sensitivity labels", async () => {
    const changes: Change[] = [];
    const gen = connector.changes(ctx("d1:/Policies"), null);
    for (let next = await gen.next(); !next.done; next = await gen.next()) changes.push(next.value);
    const c = changes.find((x) => x.type === "upsert" && x.item.externalId === "p3");
    expect(c?.type === "upsert" && c.item).toMatchObject({
      restricted: true,
      access: {
        readers: [
          { kind: "group", system: "entra", id: "g-hr", name: "HR" },
          { kind: "group", system: "sharepoint", id: "HR Owners", name: "HR Owners" },
          { kind: "user", system: "entra", id: "u-1", name: "Anna", email: "anna@contoso.com" },
          { kind: "user", system: "email", id: "ben@contoso.com", name: "Ben" },
        ],
        labels: [{ system: "purview", id: "lab-1", name: "Confidential" }],
      },
    });
    // Inherited permissions count the same.
    const a = changes.find((x) => x.type === "upsert" && x.item.externalId === "p1");
    expect(a?.type === "upsert" && a.item).toMatchObject({
      restricted: false,
      access: { readers: [{ kind: "group", system: "entra", id: "g-all" }], labels: [] },
    });
  });
});

describe("live search", () => {
  it("searches the library and keeps to the source's folder", async () => {
    const hits = await connector.query!(ctx("d1:/Policies"), "a pdf", 10);
    expect(hits).toEqual([
      {
        externalId: "p1",
        title: "a.pdf",
        path: "/Policies/a.pdf",
        link: expect.stringContaining("a.pdf"),
        snippet: null,
        modifiedAt: "2026-10-01T10:00:00Z",
      },
    ]);
  });

  it("finds files by name in the folder when Graph refuses its search (Sites.Selected)", async () => {
    const hits = await connector.query!(ctx("d1:/Policies", {}, "nosearch"), "a pdf", 10);
    expect(hits.map((h) => [h.externalId, h.path])).toEqual([["p1", "/Policies/a.pdf"]]);
    // Walked the folder and its subfolder, never outside it.
    expect(calls.some((c) => c.url.startsWith("/v1.0/drives/d1/items/sub1/children"))).toBe(true);
  });
});
