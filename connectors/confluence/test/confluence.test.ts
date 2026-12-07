import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkSettings, type ConnectorSource, type DocumentMeta } from "@academy/connector-protocol";
import type { Change, Connector, SourceContext } from "@academy/connector-sdk";
import { createConfluence, htmlToMarkdown, parseLocation } from "../src/connector";

let server: Server;
let base: string;
let connector: Connector;
const auths: string[] = [];

const page = (
  id: string,
  title: string,
  version: number,
  ancestors: { id: string; title: string }[] = [],
  readRestricted = false,
) => ({
  id,
  title,
  version: { number: version, when: "2026-10-01T10:00:00.000Z" },
  ancestors,
  space: { key: "HR" },
  restrictions: {
    read: { restrictions: { user: { results: readRestricted ? [{ accountId: "a1" }] : [] }, group: { results: [] } } },
  },
  _links: { webui: `/spaces/HR/pages/${id}` },
});
const home = { id: "100", title: "HR Home" };

beforeAll(async () => {
  server = createServer((req, res) => {
    const u = new URL(req.url!, "http://x");
    auths.push(req.headers.authorization ?? "");
    const json = (v: unknown, status = 200) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v));
    const auth = req.headers.authorization ?? "";
    if (auth !== `Basic ${Buffer.from("reader@example.com:token-1").toString("base64")}` && auth !== "Bearer pat-1")
      return json({ message: "Unauthorized" }, 401);
    const path = u.pathname.replace(/^\/wiki/, "");
    if (path === "/rest/api/user/current")
      return json({ displayName: "Knowledge Reader", email: "reader@example.com" });
    if (path === "/rest/api/space")
      return json({
        results: [
          { key: "HR", name: "Human Resources" },
          { key: "IT", name: "IT" },
        ],
        _links: {},
      });
    if (path === "/rest/api/space/HR/content/page")
      return json({ results: [{ ...home, children: { page: { size: 2 } } }], _links: {} });
    if (path === "/rest/api/content/100/child/page")
      return json({ results: [{ id: "101", title: "Travel", children: { page: { size: 0 } } }], _links: {} });
    if (path === "/rest/api/content" && u.searchParams.get("spaceKey") === "HR") {
      if (u.searchParams.get("start") === "2")
        return json({ results: [page("102", "Salaries", 1, [home], true)], _links: {} });
      return json({
        results: [page("100", "HR Home", 3), page("101", "Travel", 7, [home])],
        _links: { next: "/rest/api/content?spaceKey=HR&type=page&limit=2&start=2" },
      });
    }
    if (path === "/rest/api/content" && u.searchParams.get("spaceKey") === "SEC") {
      const restricted = (
        id: string,
        title: string,
        ancestors: { id: string; title: string }[],
        users: string[],
        groups: string[],
        labels: string[] = [],
      ) => ({
        ...page(id, title, 1, ancestors),
        space: { key: "SEC" },
        restrictions: {
          read: {
            restrictions: {
              user: { results: users.map((a) => ({ accountId: a, displayName: a.toUpperCase() })) },
              group: { results: groups.map((name) => ({ name })) },
            },
          },
        },
        metadata: { labels: { results: labels.map((name) => ({ name })) } },
      });
      const top = { id: "s1", title: "HR" };
      return json({
        results: [
          restricted("s1", "HR", [], [], ["hr"], ["policy"]),
          restricted("s2", "Pay", [top], ["a2"], ["hr"]),
          restricted("s3", "Board", [top], ["a3"], []),
          restricted("s4", "Minutes", [{ id: "999", title: "Elsewhere" }], [], []),
          { ...page("s5", "Open", 1), space: { key: "SEC" } },
        ],
        _links: {},
      });
    }
    if (path === "/rest/api/search") {
      expect(u.searchParams.get("cql")).toBe('type=page and space="HR" and text ~ "travel rules"');
      return json({
        results: [
          {
            content: { id: "101", title: "Travel", _links: { webui: "/spaces/HR/pages/101" } },
            excerpt: "Book @@@hl@@@travel@@@endhl@@@ by <b>rail</b>",
            lastModified: "2026-10-02T09:00:00.000Z",
          },
        ],
      });
    }
    if (path === "/rest/api/content/999")
      return json({
        id: "999",
        title: "Elsewhere",
        restrictions: { read: { restrictions: { user: { results: [] }, group: { results: [{ name: "board" }] } } } },
      });
    if (path === "/rest/api/content/search") {
      expect(u.searchParams.get("cql")).toBe("type=page and (id=100 or ancestor=100)");
      return json({ results: [page("100", "HR Home", 3), page("101", "Travel", 7, [home])], _links: {} });
    }
    if (path === "/rest/api/content/101") {
      return json({
        id: "101",
        title: "Travel",
        body: {
          export_view: {
            value:
              "<h2>Booking</h2><p>Book <strong>trains</strong> first.</p><ul><li>Rail</li><li>Air</li></ul>" +
              '<div class="confluence-information-macro confluence-information-macro-note"><p>Ask your manager.</p></div>' +
              '<div class="code panel"><div class="codeContent"><pre class="syntaxhighlighter-pre">curl https://travel\n</pre></div></div>' +
              "<table><tbody><tr><th>Country</th><th>Rate</th></tr><tr><td>DE</td><td>40</td></tr></tbody></table><script>alert(1)</script>",
          },
        },
      });
    }
    json({ message: "not found" }, 404);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/wiki`;
  connector = createConfluence();
});
afterAll(() => server.close());

const cloud = () => ({ baseUrl: base, deployment: "cloud", email: "reader@example.com", apiToken: "token-1" });
const ctx = (location: string, settings: Record<string, unknown> = cloud()): SourceContext => ({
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
  settings: settings as never,
  sourceSettings: checkSettings(connector.manifest.sourceSettings, { location }, "all").values,
  log: { info() {}, warn() {}, error() {} },
});

async function run(c: SourceContext) {
  const changes: Change[] = [];
  const gen = connector.changes(c, null);
  for (;;) {
    const next = await gen.next();
    if (next.done) return { changes, cursor: next.value };
    changes.push(next.value);
  }
}

describe("Confluence connector", () => {
  it("signs in to Cloud with the account's token and to Data Center with a personal access token", async () => {
    expect(await connector.test(cloud() as never)).toEqual({
      account: `Knowledge Reader <reader@example.com> · ${base}`,
    });
    expect(await connector.test({ baseUrl: base, deployment: "datacenter", apiToken: "pat-1" } as never)).toMatchObject(
      { account: expect.stringContaining("Knowledge Reader") },
    );
    await expect(connector.test({ ...cloud(), apiToken: "wrong" } as never)).rejects.toMatchObject({
      code: "source_denied",
    });
    await expect(connector.test({ ...cloud(), email: undefined } as never)).rejects.toMatchObject({
      code: "settings_invalid",
    });
  });

  it("browses spaces and their page trees", async () => {
    const spaces = await connector.browse!(cloud() as never, {}, "location", null);
    expect(spaces.entries.map((e) => [e.name, e.path])).toEqual([
      ["Human Resources (HR)", "HR"],
      ["IT (IT)", "IT"],
    ]);
    expect((await connector.browse!(cloud() as never, {}, "location", "HR")).entries).toEqual([
      { name: "HR Home", path: "HR:100", kind: "folder", hasChildren: true },
    ]);
    expect((await connector.browse!(cloud() as never, {}, "location", "HR:100")).entries).toEqual([
      { name: "Travel", path: "HR:101", kind: "folder", hasChildren: false },
    ]);
  });

  it("lists a space's pages with their versions, across pages of results", async () => {
    const { changes, cursor } = await run(ctx("HR"));
    expect(cursor).toBeNull();
    expect(
      changes.map((c) =>
        c.type === "upsert" ? [c.item.externalId, c.item.path, c.item.etag, c.item.restricted] : null,
      ),
    ).toEqual([
      ["100", "/HR/HR Home", "3", false],
      ["101", "/HR/HR Home/Travel", "7", false],
      // Read restrictions of its own: held for review.
      ["102", "/HR/HR Home/Salaries", "1", true],
    ]);
    const first = changes[1]!;
    expect(first.type === "upsert" && first.item.link).toBe(`${base}/spaces/HR/pages/101`);
  });

  it("lists a page and everything below it", async () => {
    const { changes } = await run(ctx("HR:100"));
    expect(changes.map((c) => (c.type === "upsert" ? c.item.externalId : null))).toEqual(["100", "101"]);
  });

  it("turns a page into Markdown", async () => {
    const content = await connector.describe!(ctx("HR"), { externalId: "101", title: "Travel" } as DocumentMeta);
    expect(content).toMatchObject({ type: "document", version: 1 });
    const md = (content as { markdown: string }).markdown;
    expect(md).toContain("# Travel");
    expect(md).toContain("## Booking");
    expect(md).toContain("Book **trains** first.");
    expect(md).toMatch(/^- +Rail$/m);
    expect(md).toContain("> Ask your manager.");
    expect(md).toContain("```\ncurl https://travel\n```");
    expect(md).toContain("| Country | Rate |");
    expect(md).toContain("| DE | 40 |");
    expect(md).not.toContain("alert(1)");
    const file = await connector.read(ctx("HR"), "101");
    expect(file).toMatchObject({ name: "Travel.html", mime: "text/html" });
  });

  it("reads a location as a space or a space and page", () => {
    expect(parseLocation("HR")).toEqual({ space: "HR", page: null });
    expect(parseLocation("HR:100")).toEqual({ space: "HR", page: "100" });
    expect(() => parseLocation("")).toThrow();
    expect(htmlToMarkdown("<p>a | b</p>")).toBe("a | b");
  });
});

describe("Confluence permissions", () => {
  it("report who may read a page, with the restrictions of the pages above it and its labels", async () => {
    const { changes } = await run(ctx("SEC"));
    const item = (id: string) => {
      const c = changes.find((x) => x.type === "upsert" && x.item.externalId === id);
      return c?.type === "upsert" ? c.item : null;
    };
    expect(item("s1")).toMatchObject({
      restricted: true,
      access: {
        readers: [{ kind: "group", system: "confluence", id: "hr" }],
        labels: [{ system: "confluence", id: "policy" }],
      },
    });
    // Below a restricted page: only those named on both levels.
    expect(item("s2")).toMatchObject({ restricted: true, access: { readers: [{ kind: "group", id: "hr" }] } });
    // No one in common: held for review.
    expect(item("s3")).toMatchObject({ restricted: true, access: null });
    // A restricted page above the source's pages counts too.
    expect(item("s4")).toMatchObject({
      restricted: true,
      access: { readers: [{ kind: "group", system: "confluence", id: "board" }] },
    });
    // No restriction anywhere: everyone the space is open to.
    expect(item("s5")).toMatchObject({
      restricted: false,
      access: { readers: [{ kind: "everyone", system: "org", id: "org" }], labels: [] },
    });
  });
});

describe("Confluence live search", () => {
  it("searches the space with CQL and cleans up the excerpts", async () => {
    const hits = await connector.query!(ctx("HR"), "travel rules", 10);
    expect(hits).toEqual([
      {
        externalId: "101",
        title: "Travel",
        path: null,
        link: `${base}/spaces/HR/pages/101`,
        snippet: "Book travel by rail",
        modifiedAt: "2026-10-02T09:00:00.000Z",
      },
    ]);
  });
});
