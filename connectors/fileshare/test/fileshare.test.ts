import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkSettings, type ConnectorSource } from "@academy/connector-protocol";
import type { Change, SourceContext } from "@academy/connector-sdk";
import type { AclEntry } from "../src/acl";
import { createFileshare } from "../src/connector";

// Permissions aren't read here (see "NTFS permissions" below): the listing stays quick on any machine.
const fileshare = createFileshare({ acls: null });

let root: string;
const quiet = { info() {}, warn() {}, error() {} };

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "fileshare-"));
  await mkdir(join(root, "docs", "sub"), { recursive: true });
  await mkdir(join(root, "secret"), { recursive: true });
  await writeFile(join(root, "docs", "a.pdf"), "%PDF");
  await writeFile(join(root, "docs", "b.md"), "# B\n\nText.");
  await writeFile(join(root, "docs", "~$b.docx"), "lock");
  await writeFile(join(root, "docs", ".hidden.txt"), "x");
  await writeFile(join(root, "docs", "skip.tmp"), "x");
  await writeFile(join(root, "docs", "sub", "c.txt"), "C");
  await writeFile(join(root, "secret", "pay.txt"), "salaries");
  await writeFile(join(root, "outside.txt"), "x");
  // A link out of the folder must not be followed (Windows may not allow creating one).
  await symlink(join(root, "secret"), join(root, "docs", "link"), "junction").catch(() => {});
});
afterAll(() => rm(root, { recursive: true, force: true }));

const settings = (extra: Record<string, unknown> = {}) => ({ root, ...extra });
const ctx = (sourceSettings: Record<string, unknown>, extra: Record<string, unknown> = {}): SourceContext => ({
  source: {
    id: "s1",
    name: "Docs",
    settings: sourceSettings,
    contentPolicy: "files_allowed",
    syncEvery: 3600,
    paused: false,
    syncRequested: false,
    lastSyncAt: null,
  } as ConnectorSource,
  settings: settings(extra),
  sourceSettings: checkSettings(fileshare.manifest.sourceSettings, sourceSettings, "all").values,
  log: quiet,
});

async function all(c: SourceContext) {
  const out: Change[] = [];
  for await (const change of fileshare.changes(c, null)) out.push(change);
  return out.map((c) => (c.type === "upsert" ? c.item : c));
}

describe("the file share connector", () => {
  it("lists files under the source folder by its patterns, skipping noise and links", async () => {
    const items = await all(ctx({ path: "docs" }));
    expect(items.map((i) => ("externalId" in i ? i.externalId : "")).sort()).toEqual([
      "docs/a.pdf",
      "docs/b.md",
      "docs/sub/c.txt",
    ]);
    const a = items.find((i) => "externalId" in i && i.externalId === "docs/a.pdf")!;
    expect(a).toMatchObject({ title: "a.pdf", path: "/docs/a.pdf", mime: "application/pdf", size: 4 });
    expect((a as { etag: string }).etag).toMatch(/^4-\d+$/);

    expect(
      (await all(ctx({ path: "docs", include: ["**/*.md"] }))).map((i) => ("externalId" in i ? i.externalId : "")),
    ).toEqual(["docs/b.md"]);
    expect(
      (await all(ctx({ path: "docs", exclude: ["sub/**"] })))
        .map((i) => ("externalId" in i ? i.externalId : ""))
        .sort(),
    ).toEqual(["docs/a.pdf", "docs/b.md"]);
    // The whole shared folder when no folder is given.
    expect((await all(ctx({}))).map((i) => ("externalId" in i ? i.externalId : ""))).toContain("secret/pay.txt");
  });

  it("links to originals under the path people know", async () => {
    const [b] = await all(ctx({ path: "docs", include: ["**/b.md"] }, { linkPrefix: "\\\\fs01\\share\\" }));
    expect((b as { link: string }).link).toBe("\\\\fs01\\share\\docs\\b.md");
    const [c] = await all(ctx({ path: "docs", include: ["**/c.txt"] }, { linkPrefix: "/mnt/share" }));
    expect((c as { link: string }).link).toBe("/mnt/share/docs/sub/c.txt");
  });

  it("reads files inside its source and nothing outside the shared folder", async () => {
    const file = await fileshare.read(ctx({ path: "docs" }), "docs/b.md");
    const chunks: Buffer[] = [];
    for await (const c of file.stream) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe("# B\n\nText.");
    expect(file).toMatchObject({ name: "b.md", mime: "text/markdown" });

    await expect(fileshare.read(ctx({ path: "docs" }), "../../etc/passwd")).rejects.toMatchObject({
      code: "path_outside_root",
    });
    await expect(fileshare.read(ctx({ path: "docs" }), "secret/pay.txt")).rejects.toMatchObject({
      code: "path_outside_root",
    });
    await expect(fileshare.read(ctx({ path: "docs" }), "docs/link/pay.txt")).rejects.toMatchObject({
      code: expect.stringMatching(/path_outside_root|source_unreachable/),
    });
  });

  it("browses folders and tests its root", async () => {
    const top = await fileshare.browse!(settings(), {}, "path", null);
    expect(top.entries.map((e) => e.name)).toEqual(["docs", "secret"]);
    expect((await fileshare.browse!(settings(), {}, "path", "docs")).entries.map((e) => e.path)).toEqual(["docs/sub"]);
    await expect(fileshare.browse!(settings(), {}, "path", "..")).rejects.toMatchObject({ code: "path_outside_root" });

    expect((await fileshare.test(settings())).account).toContain(root);
    await expect(fileshare.test({ root: join(root, "missing") })).rejects.toMatchObject({ code: "source_unreachable" });
  });
});

describe("NTFS permissions", () => {
  const domain = "S-1-5-21-1111-2222-3333";
  const reader = (bySuffix: Record<string, AclEntry[] | null>) => ({
    read: async (paths: string[]) =>
      new Map(
        paths.map((p) => [
          p,
          bySuffix[Object.keys(bySuffix).find((s) => p.replace(/\\/g, "/").endsWith(s)) ?? ""] ?? null,
        ]),
      ),
  });
  const items = async (acls: ReturnType<typeof reader> | null, extra: Record<string, unknown> = {}) => {
    const connector = createFileshare({ acls });
    const out: Change[] = [];
    for await (const change of connector.changes(ctx({ path: "docs" }, extra), null)) out.push(change);
    return Object.fromEntries(out.map((c) => (c.type === "upsert" ? [c.item.externalId, c.item] : [c.externalId, c])));
  };

  it("report each file's readers by SID, everyone for the whole domain, and leave services out", async () => {
    const byPath = await items(
      reader({
        "a.pdf": [`${domain}-1201`, "S-1-5-18", "S-1-5-32-544", `${domain}-1202`],
        "b.md": [`${domain}-513`, `${domain}-1201`],
        "c.txt": null,
      }),
    );
    expect(byPath["docs/a.pdf"]).toMatchObject({
      restricted: true,
      access: {
        readers: [
          { kind: "group", system: "ad", id: `${domain}-1201` },
          { kind: "group", system: "ad", id: `${domain}-1202` },
        ],
        labels: [],
      },
    });
    expect(byPath["docs/b.md"]).toMatchObject({
      restricted: false,
      access: { readers: [{ kind: "everyone", system: "org", id: "org" }] },
    });
    // Couldn't be read: unknown, the source's audience applies.
    expect(byPath["docs/sub/c.txt"]).toMatchObject({ restricted: null, access: null });
  });

  it("name accounts and groups as Windows does, once per SID", async () => {
    const byPath = await items(
      reader({
        "a.pdf": [{ sid: `${domain}-1201`, name: "CONTOSO\\HR" }, `${domain}-1201`, { sid: `${domain}-1202` }],
      }),
    );
    expect(byPath["docs/a.pdf"]).toMatchObject({
      access: {
        readers: [
          { kind: "group", system: "ad", id: `${domain}-1201`, name: "CONTOSO\\HR" },
          { kind: "group", system: "ad", id: `${domain}-1202` },
        ],
      },
    });
  });

  it("let a denied read win: nobody reads such a file through the portal (POR-F-X014)", async () => {
    const byPath = await items(
      reader({
        // Everyone may read, the guests are denied.
        "a.pdf": ["S-1-1-0", { sid: "S-1-5-32-546", name: "BUILTIN\\Guests", deny: true }],
        // A group may read, one of its members is denied.
        "b.md": [`${domain}-1201`, { sid: `${domain}-1105`, deny: true }],
        // Only a service is denied: the people's permissions stand.
        "c.txt": [`${domain}-1201`, { sid: "S-1-5-18", deny: true }],
      }),
    );
    expect(byPath["docs/a.pdf"]).toMatchObject({ restricted: true, access: { readers: [], labels: [] } });
    expect(byPath["docs/b.md"]).toMatchObject({ restricted: true, access: { readers: [], labels: [] } });
    expect(byPath["docs/sub/c.txt"]).toMatchObject({
      restricted: true,
      access: { readers: [{ kind: "group", system: "ad", id: `${domain}-1201` }] },
    });
  });

  it("send no permissions where they can't be read or aren't wanted", async () => {
    expect((await items(null))["docs/a.pdf"]).not.toHaveProperty("access");
    expect(
      (await items(reader({ "a.pdf": [`${domain}-1201`] }), { readPermissions: false }))["docs/a.pdf"],
    ).not.toHaveProperty("access");
  });
});

describe("live search", () => {
  it("finds files below the source's folder by every word of their name", async () => {
    const hits = await fileshare.query!(ctx({ path: "docs" }), "c TXT", 10);
    expect(hits).toEqual([
      expect.objectContaining({ externalId: "docs/sub/c.txt", title: "c.txt", path: "/docs/sub/c.txt" }),
    ]);
    expect(await fileshare.query!(ctx({ path: "docs" }), "pay", 10)).toEqual([]);
  });
});
