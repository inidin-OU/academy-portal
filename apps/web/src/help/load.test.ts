import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { isSource, READ_SOURCES_TIMEOUT_MS, readSourceFiles, type SourceFile } from "@/test/source-files";
import { HANDBOOKS, headingsOf, slug, type Handbook } from "./handbooks";
import { handbookLink } from "./place";

const helpHref = (href: string) => handbookLink(href, HANDBOOKS, null)!.href;
import { CONTENT_DIR, loadHandbook, parsePage } from "./load";

const PUBLIC = join(process.cwd(), "public");
// The pictures the docs site carries on its own (the console's handbook "Administer the server", copied
// into ../docs/public/administer by its build), beside the help's here.
const DOCS_PUBLIC = join(process.cwd(), "../docs/public");

// Read once for all cases: the handbooks' pages, each handbook as the help loads it, and the app's source.
let markdown: SourceFile[];
let books: Handbook[];
let sources: SourceFile[];
beforeAll(async () => {
  [markdown, sources] = await Promise.all([
    readSourceFiles(CONTENT_DIR, (f) => f.endsWith(".md")),
    readSourceFiles(join(process.cwd(), "src"), isSource),
  ]);
  // The pages were just read, so loading the handbooks the help's way reads them again from memory.
  books = HANDBOOKS.map((id) => loadHandbook(id));
}, READ_SOURCES_TIMEOUT_MS);

/** Each page of the handbooks, with the anchors of its parts. */
const anchors = (book: Handbook) =>
  new Map(book.pages.map((p) => [p.id, new Set(headingsOf(p.markdown).map((h) => h.id))] as const));

describe("the handbooks of the help (ADR 0274)", () => {
  it("reads the front matter the pages use", () => {
    expect(parsePage('---\ntitle: "Mein: Kurs"\nsidebar:\n  order: 4\n---\n\nText\n')).toEqual({
      title: "Mein: Kurs",
      label: "Mein: Kurs",
      order: 4,
      markdown: "Text",
    });
    expect(parsePage("---\r\ntitle: Plain\r\n---\r\nBody")).toEqual({
      title: "Plain",
      label: "Plain",
      order: 999,
      markdown: "Body",
    });
    expect(
      parsePage('---\ntitle: "The Overview"\nsidebar:\n  order: 1\n  label: "Overview page"\n---\nText').label,
    ).toBe("Overview page");
  });

  it("loads every handbook, with unique pages that have a title and text", () => {
    for (const book of books) {
      const id = book.id;
      expect(book.title, id).not.toBe(id);
      expect(book.pages.length, id).toBeGreaterThan(5);
      expect(new Set(book.pages.map((p) => p.id)).size).toBe(book.pages.length);
      for (const p of book.pages) {
        expect(p.title, `${id}/${p.id}`).not.toBe("");
        expect(p.markdown.length, `${id}/${p.id}`).toBeGreaterThan(20);
      }
    }
  });

  it("groups every page in the navigation as the docs site does, none under More", () => {
    for (const book of books) {
      expect(
        book.groups.map((g) => g.label),
        book.id,
      ).not.toContain("More");
      expect(new Set(book.groups.flatMap((g) => g.pages)), book.id).toEqual(
        new Set(["", ...book.pages.map((p) => p.id)]),
      );
    }
  });

  it("makes heading anchors as the docs site does", () => {
    expect(slug("AI assistants (MCP)")).toBe("ai-assistants-mcp");
    expect(slug("Set up with gcloud (Google Workspace directory)")).toBe(
      "set-up-with-gcloud-google-workspace-directory",
    );
    expect(
      headingsOf("## Who does what\n\n### Step 1\n```\n## not a heading\n```\n## Who does what").map((h) => h.id),
    ).toEqual(["who-does-what", "step-1", "who-does-what-1"]);
  });

  it("is written in English only, for the beta and the first release", () => {
    expect(readdirSync(CONTENT_DIR).filter((l) => statSync(join(CONTENT_DIR, l)).isDirectory())).toEqual(["en"]);
  });

  it("names only pictures that exist", () => {
    for (const { name, text } of markdown) {
      for (const [, src] of text.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) {
        expect(existsSync(join(PUBLIC, src!)) || existsSync(join(DOCS_PUBLIC, src!)), `${name}: ${src}`).toBe(true);
      }
    }
  });

  it("has a page, and the part named, for every link from a screen into the help (/help#page, /help#page/part, <MoreHelp to=…>)", () => {
    const pages = new Map(books.flatMap((book) => [...anchors(book)]));
    const links = /["'`]\/help#([a-z0-9-]+)(?:\/([a-z0-9-]+))?|<MoreHelp to="([a-z0-9-]+)(?:\/([a-z0-9-]+))?"/g;
    let count = 0;
    for (const { name, text } of sources) {
      for (const m of text.matchAll(links)) {
        const page = m[1] ?? m[3]!;
        const part = m[2] ?? m[4];
        count++;
        expect(pages.has(page), `${name}: ${page}`).toBe(true);
        if (part) expect(pages.get(page)!.has(part), `${name}: ${page}/${part}`).toBe(true);
      }
    }
    expect(count).toBeGreaterThan(60);
  });

  it("opens a link between handbook pages (/en/learn/trash/) in the help, and every such link has its page and part", () => {
    expect(helpHref("/en/learn/trash/")).toBe("/help#trash");
    expect(helpHref("/en/teach/avatars/#live-avatars")).toBe("/help#avatars/live-avatars");
    expect(helpHref("/en/manage/")).toBe("/help#manage");
    expect(helpHref("/en/operate/mascot/")).toBe("/en/operate/mascot/");
    expect(helpHref("https://example.test/en/learn/trash/")).toBe("https://example.test/en/learn/trash/");
    const byId = new Map(books.map((b) => [b.id, anchors(b)] as const));
    let count = 0;
    for (const { id, pages: own } of books) {
      for (const page of own) {
        for (const [, book, target, part] of page.markdown.matchAll(
          /\]\(\/en\/(learn|teach|manage)\/([a-z0-9-]+)\/(?:#([a-z0-9-]+))?\)/g,
        )) {
          count++;
          const pages = byId.get(book as (typeof HANDBOOKS)[number])!;
          expect(pages.has(target!), `${id}/${page.id}: ${book}/${target}`).toBe(true);
          if (part) expect(pages.get(target!)!.has(part), `${id}/${page.id}: ${book}/${target}#${part}`).toBe(true);
        }
      }
    }
    expect(count).toBeGreaterThan(4);
  });

  it("writes no placeholder in angle brackets outside code: the docs site would swallow it as a tag (help audit H12)", () => {
    const found: string[] = [];
    for (const { name, text } of markdown) {
      let fence = false;
      for (const line of text.split(/\r?\n/)) {
        if (/^\s*```/.test(line)) fence = !fence;
        if (fence) continue;
        const plain = line.replace(/`[^`]*`/g, "");
        for (const m of plain.matchAll(/<([a-zA-Z][^<>\n]{0,60})>/g))
          if (!/^(https?:|\/|br\b|kbd|img|a |details|summary|sup|sub)/.test(m[1]!)) found.push(`${name}: <${m[1]}>`);
      }
    }
    expect(found, "write *your organisation* or `<your organisation>` instead").toEqual([]);
  });
});
