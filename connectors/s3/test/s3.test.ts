import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkSettings, type ConnectorSource } from "@academy/connector-protocol";
import type { Change, SourceContext } from "@academy/connector-sdk";
import { s3 } from "../src/connector";

let server: Server;
let endpoint: string;
const auths: string[] = [];

const object = (key: string, etag: string) =>
  `<Contents><Key>${key}</Key><LastModified>2026-10-01T10:00:00.000Z</LastModified><ETag>&quot;${etag}&quot;</ETag><Size>4</Size></Contents>`;
const xml = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult>${body}</ListBucketResult>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const auth = req.headers.authorization ?? "";
    auths.push(auth);
    const url = new URL(req.url!, "http://x");
    const send = (status: number, body: string, type = "application/xml") =>
      res.writeHead(status, { "content-type": type }).end(body);
    if (!auth.includes("Credential=AKIATEST/")) return send(403, "<Error><Code>InvalidAccessKeyId</Code></Error>");
    if (url.pathname === "/") return send(403, "<Error><Code>AccessDenied</Code></Error>");
    if (url.pathname === "/docs-bucket" || url.pathname === "/docs-bucket/") {
      if (url.searchParams.get("delimiter") === "/")
        return send(
          200,
          xml(
            "<CommonPrefixes><Prefix>handbook/a/</Prefix></CommonPrefixes><CommonPrefixes><Prefix>handbook/b/</Prefix></CommonPrefixes>",
          ),
        );
      if (url.searchParams.get("continuation-token") === "t2")
        return send(200, xml(`${object("handbook/b/c.md", "e3")}<IsTruncated>false</IsTruncated>`));
      return send(
        200,
        xml(
          `${object("handbook/a/a&amp;b.pdf", "e1")}${object("handbook/a/", "dir")}${object("handbook/a/x.exe", "e2")}<IsTruncated>true</IsTruncated><NextContinuationToken>t2</NextContinuationToken>`,
        ),
      );
    }
    if (url.pathname === "/docs-bucket/handbook/b/c.md") return send(200, "# C\n", "text/markdown");
    send(404, "<Error><Code>NoSuchKey</Code></Error>");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const settings = (key = "AKIATEST") => ({
  endpoint,
  region: "eu-central-1",
  pathStyle: true,
  accessKeyId: key,
  secretAccessKey: "s3cret",
});
const ctx = (): SourceContext => ({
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
  sourceSettings: checkSettings(s3.manifest.sourceSettings, { bucket: "docs-bucket", prefix: "handbook" }, "all")
    .values,
  log: { info() {}, warn() {}, error() {} },
});

describe("the S3 connector", () => {
  it("signs every request and accepts a key that may only read", async () => {
    expect((await s3.test(settings())).account).toBe(`${endpoint} · AKIATEST`);
    await expect(s3.test(settings("AKIABAD"))).rejects.toMatchObject({
      code: "source_denied",
      message: expect.stringContaining("InvalidAccessKeyId"),
    });
    expect(
      auths.filter((a) => a.includes("AKIATEST")).every((a) => a.startsWith("AWS4-HMAC-SHA256 Credential=AKIATEST/")),
    ).toBe(true);
  });

  it("lists objects below the prefix across pages, by its patterns", async () => {
    const out: Change[] = [];
    for await (const c of s3.changes(ctx(), null)) out.push(c);
    const items = out.map((c) => (c as Extract<Change, { type: "upsert" }>).item);
    expect(items.map((i) => [i.externalId, i.etag, i.title])).toEqual([
      ["handbook/a/a&b.pdf", "e1", "a&b.pdf"],
      ["handbook/b/c.md", "e3", "c.md"],
    ]);
    expect(items[0]).toMatchObject({ link: "s3://docs-bucket/handbook/a/a&b.pdf", mime: "application/pdf", size: 4 });
  });

  it("browses prefixes and reads objects of its source only", async () => {
    const listed = await s3.browse!(settings(), { bucket: "docs-bucket" }, "prefix", "handbook");
    expect(listed.entries.map((e) => [e.name, e.path])).toEqual([
      ["a", "handbook/a"],
      ["b", "handbook/b"],
    ]);
    const f = await s3.read(ctx(), "handbook/b/c.md");
    const chunks: Buffer[] = [];
    for await (const c of f.stream) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe("# C\n");
    await expect(s3.read(ctx(), "other/x.pdf")).rejects.toMatchObject({ code: "path_outside_root" });
  });
});
