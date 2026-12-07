import { createVerify, generateKeyPairSync } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkSettings, type ConnectorSource, type DocumentMeta } from "@academy/connector-protocol";
import type { Change, Connector, SourceContext } from "@academy/connector-sdk";
import { createDrive, csvToMarkdown } from "../src/connector";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
let server: Server;
let base: string;
let connector: Connector;
const assertions: { sub: string; iss: string; scope: string }[] = [];

const FOLDER = "application/vnd.google-apps.folder";
const file = (id: string, name: string, mimeType: string, parents: string[], version = "1") => ({
  id,
  name,
  mimeType,
  parents,
  version,
  modifiedTime: "2026-10-01T10:00:00.000Z",
  webViewLink: `https://drive.google.com/file/d/${id}/view`,
  ...(mimeType.startsWith("application/vnd.google-apps.") ? {} : { size: "3" }),
});
const tree: Record<string, ReturnType<typeof file>[]> = {
  sd1: [
    file("f1", "Policies", FOLDER, ["sd1"]),
    file("g1", "Welcome", "application/vnd.google-apps.document", ["sd1"]),
    file("form1", "Survey", "application/vnd.google-apps.form", ["sd1"]),
  ],
  f1: [
    file("p1", "travel.pdf", "application/pdf", ["f1"]),
    file("s1", "Rates", "application/vnd.google-apps.spreadsheet", ["f1"]),
  ],
};

beforeAll(async () => {
  server = createServer((req, res) => {
    const u = new URL(req.url!, "http://x");
    const json = (v: unknown, status = 200) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v));
    if (u.pathname === "/token") {
      let body = "";
      req
        .on("data", (c: Buffer) => (body += c.toString()))
        .on("end", () => {
          const form = new URLSearchParams(body);
          const [h, p, s] = (form.get("assertion") ?? "").split(".");
          const valid =
            form.get("grant_type") === "urn:ietf:params:oauth:grant-type:jwt-bearer" &&
            createVerify("RSA-SHA256")
              .update(`${h}.${p}`)
              .verify(publicKey, s ?? "", "base64url");
          if (!valid) return json({ error: "invalid_grant" }, 400);
          const claims = JSON.parse(Buffer.from(p!, "base64url").toString()) as {
            sub: string;
            iss: string;
            scope: string;
          };
          assertions.push(claims);
          if (claims.sub === "nobody@example.com")
            return json(
              {
                error: "unauthorized_client",
                error_description: "Client is unauthorized to retrieve access tokens using this method",
              },
              401,
            );
          json({ access_token: "token-1", expires_in: 3600 });
        });
      return;
    }
    if (req.headers.authorization !== "Bearer token-1") return json({ error: { code: 401 } }, 401);
    const path = u.pathname.replace(/^\/drive\/v3/, "");
    if (path === "/about") return json({ user: { emailAddress: "reader@example.com" } });
    if (path === "/drives") return json({ drives: [{ id: "sd1", name: "Handbook" }] });
    if (path === "/files") {
      const q = u.searchParams.get("q") ?? "";
      if (q.startsWith("fullText contains 'travel'")) {
        return json({
          files: [
            file("p1", "travel.pdf", "application/pdf", ["f1"]),
            file("x9", "travel elsewhere.pdf", "application/pdf", ["other"]),
          ],
        });
      }
      const parent = /^'([^']+)' in parents/.exec(q)?.[1] ?? "";
      let files = tree[parent] ?? [];
      if (q.includes(`mimeType = '${FOLDER}'`)) files = files.filter((f) => f.mimeType === FOLDER);
      return json({ files });
    }
    if (path === "/changes/startPageToken") return json({ startPageToken: "t1" });
    if (path === "/changes" && u.searchParams.get("pageToken") === "t1") {
      return json({
        changes: [
          { fileId: "p1", file: file("p1", "travel.pdf", "application/pdf", ["f1"], "2") },
          { fileId: "g1", removed: true },
          { fileId: "x9", file: file("x9", "elsewhere.pdf", "application/pdf", ["other"]) },
        ],
        newStartPageToken: "t2",
      });
    }
    if (path === "/files/f1") return json({ id: "f1", name: "Policies", parents: ["sd1"] });
    if (path === "/files/p1/permissions") {
      return json({
        permissions: [
          { type: "group", emailAddress: "HR@example.com", displayName: "HR" },
          { type: "user", emailAddress: "Anna@example.com", displayName: "Anna" },
          { type: "user", emailAddress: "gone@example.com", deleted: true },
        ],
      });
    }
    if (path === "/files/p1/listLabels") return json({ labels: [{ id: "label-confidential" }] });
    if (path === "/files/g1/permissions") return json({ permissions: [{ type: "domain", domain: "Example.com" }] });
    if (path === "/files/other") return json({ id: "other", name: "Other", parents: ["outside"] });
    if (path === "/files/g1/export") {
      if (u.searchParams.get("mimeType") === "text/markdown")
        return res.writeHead(200).end("# Welcome\n\nHello **team**.");
      return res.writeHead(200, { "content-type": "application/pdf" }).end("PDF");
    }
    if (path === "/files/s1/export") return res.writeHead(200).end('Country,Rate\nGermany,"1,5"\n');
    if (path === "/files/g1") return json({ name: "Welcome", mimeType: "application/vnd.google-apps.document" });
    if (path === "/files/p1" && u.searchParams.get("alt") === "media")
      return res.writeHead(200, { "content-type": "application/pdf" }).end("PDF");
    if (path === "/files/p1") return json({ name: "travel.pdf", mimeType: "application/pdf", size: "3" });
    json({ error: { code: 404 } }, 404);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  connector = createDrive({ apiUrl: base });
});
afterAll(() => server.close());

const key = () =>
  JSON.stringify({
    client_email: "academy@project.iam.gserviceaccount.com",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    token_uri: `${base}/token`,
  });
const settings = (subject = "reader@example.com") => ({ subject, serviceAccountKey: key() });
const ctx = (folder: string): SourceContext => ({
  source: {
    id: "s1",
    name: "Handbook",
    settings: {},
    contentPolicy: "files_allowed",
    syncEvery: 3600,
    paused: false,
    syncRequested: false,
    lastSyncAt: null,
  } as ConnectorSource,
  settings: settings(),
  sourceSettings: checkSettings(connector.manifest.sourceSettings, { folder }, "all").values,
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

describe("Google Drive connector", () => {
  it("signs in as the service account on the account's behalf", async () => {
    expect(await connector.test(settings())).toEqual({
      account: "reader@example.com · academy@project.iam.gserviceaccount.com",
    });
    expect(assertions.at(-1)).toMatchObject({
      sub: "reader@example.com",
      iss: "academy@project.iam.gserviceaccount.com",
      scope: "https://www.googleapis.com/auth/drive.readonly",
    });
    await expect(connector.test(settings("nobody@example.com"))).rejects.toMatchObject({ code: "source_denied" });
    await expect(connector.test({ subject: "x@example.com", serviceAccountKey: "not json" })).rejects.toMatchObject({
      code: "settings_invalid",
    });
  });

  it("browses My Drive, shared drives and their folders", async () => {
    const top = await connector.browse!(settings(), {}, "folder", null);
    expect(top.entries.map((e) => [e.name, e.path])).toEqual([
      ["My Drive", "my:root"],
      ["Handbook", "sd1:root"],
    ]);
    const inside = await connector.browse!(settings(), {}, "folder", "sd1:root");
    expect(inside.entries.map((e) => [e.name, e.path])).toEqual([["Policies", "sd1:f1"]]);
  });

  it("lists everything below the folder first, then only what changed", async () => {
    const first = await run(ctx("sd1:root"), null);
    const upserts = first.changes
      .filter((c) => c.type === "upsert")
      .map((c) => (c.type === "upsert" ? [c.item.externalId, c.item.path] : []));
    // Forms and other Google formats without text are left out.
    expect(upserts).toEqual([
      ["g1", "/Welcome"],
      ["p1", "/Policies/travel.pdf"],
      ["s1", "/Policies/Rates"],
    ]);
    expect(JSON.parse(first.cursor!)).toEqual({ drive: "sd1", folder: "root", pageToken: "t1" });

    const next = await run(ctx("sd1:root"), first.cursor);
    expect(next.changes).toEqual([
      { type: "upsert", item: expect.objectContaining({ externalId: "p1", path: "/Policies/travel.pdf", etag: "2" }) },
      { type: "delete", externalId: "g1" },
      // Not below the folder: gone from the source's point of view.
      { type: "delete", externalId: "x9" },
    ]);
    expect(JSON.parse(next.cursor!).pageToken).toBe("t2");
  });

  it("exports Google's formats as text and hands other files to the portal", async () => {
    const item = (externalId: string, mime: string, title: string) => ({ externalId, mime, title }) as DocumentMeta;
    expect(
      await connector.describe!(ctx("sd1:root"), item("g1", "application/vnd.google-apps.document", "Welcome")),
    ).toEqual({
      type: "document",
      version: 1,
      markdown: "# Welcome\n\nHello **team**.",
    });
    const sheet = await connector.describe!(
      ctx("sd1:root"),
      item("s1", "application/vnd.google-apps.spreadsheet", "Rates"),
    );
    expect(sheet).toMatchObject({ markdown: "# Rates\n\n| Country | Rate |\n| --- | --- |\n| Germany | 1,5 |" });
    expect(await connector.describe!(ctx("sd1:root"), item("p1", "application/pdf", "travel.pdf"))).toBeNull();

    const doc = await connector.read(ctx("sd1:root"), "g1");
    expect(doc).toMatchObject({ name: "Welcome.pdf", mime: "application/pdf" });
    const pdf = await connector.read(ctx("sd1:root"), "p1");
    expect(pdf).toMatchObject({ name: "travel.pdf", mime: "application/pdf", size: 3 });
  });

  it("turns CSV into a Markdown table", () => {
    expect(csvToMarkdown('a,"b ""c""",d|e\r\n1,2,3\n')).toBe(
      '| a | b "c" | d\\|e |\n| --- | --- | --- |\n| 1 | 2 | 3 |',
    );
    expect(csvToMarkdown("")).toBe("");
  });
});

describe("Google Drive permissions", () => {
  it("report people and groups by address, domains and labels, and hold unreadable ones for review", async () => {
    const { changes } = await run(ctx("sd1:root"), null);
    const item = (id: string) => {
      const c = changes.find((x) => x.type === "upsert" && x.item.externalId === id);
      return c?.type === "upsert" ? c.item : null;
    };
    expect(item("p1")).toMatchObject({
      restricted: true,
      access: {
        readers: [
          { kind: "group", system: "google", id: "hr@example.com", name: "HR" },
          { kind: "user", system: "email", id: "anna@example.com", name: "Anna" },
        ],
        labels: [{ system: "drive_label", id: "label-confidential" }],
      },
    });
    expect(item("g1")).toMatchObject({
      restricted: false,
      access: { readers: [{ kind: "group", system: "domain", id: "example.com" }], labels: [] },
    });
    // Permissions that couldn't be read: nothing claimed, held for review.
    expect(item("s1")).toMatchObject({ restricted: true });
    expect(item("s1")).not.toHaveProperty("access");
  });
});

describe("Google Drive live search", () => {
  it("searches the drive's text and keeps to the source's folder", async () => {
    const hits = await connector.query!(ctx("sd1:root"), "travel", 10);
    expect(hits).toEqual([
      expect.objectContaining({ externalId: "p1", title: "travel.pdf", path: "/Policies/travel.pdf" }),
    ]);
  });
});
