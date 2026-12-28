// The repository's guides on the docs site (scripts/copy-repo-docs.mjs, ADR 0274).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  convert,
  convertHandbookPage,
  expandChapters,
  keepPlaceholders,
  rewrite,
  sourcePath,
} from "../scripts/copy-repo-docs.mjs";
import { REPO_DOCS, sourceUrl } from "../src/repo-docs.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

test("a link to a listed guide goes to its page, any other to the repository", () => {
  assert.equal(rewrite("deploy.md#updating", "docs/install.md"), "/en/operate/deploy/#updating");
  assert.equal(rewrite("../mcp.md", "docs/integrations/api-v1.md"), "/en/develop/mcp/");
  assert.equal(rewrite("../CONTRIBUTING.md", "docs/architecture.md"), "/en/develop/contributing/");
  assert.equal(rewrite("adr/0261-x.md", "docs/install.md"), sourceUrl("docs/adr/0261-x.md"));
  assert.equal(rewrite("../apps/api/.env.example", "docs/configuration.md"), sourceUrl("apps/api/.env.example"));
  for (const kept of ["https://example.com/a.md", "#section", "/en/learn/", "mailto:a@example.com"])
    assert.equal(rewrite(kept, "docs/install.md"), kept);
});

test("the first heading becomes the title; code blocks keep their text", () => {
  const page = convert(
    "# Install it\r\n\r\nSee [deploy](deploy.md).\r\n\r\n```md\r\n[deploy](deploy.md)\r\n```\r\n",
    "docs/install.md",
    1,
    "Install",
  );
  assert.match(
    page,
    /^---\ntitle: "Install it"\nsidebar:\n {2}order: 1\n {2}label: "Install"\neditUrl: ".+docs\/install\.md"\n---\n/,
  );
  assert.ok(page.includes("See [deploy](/en/operate/deploy/)."));
  assert.ok(page.includes("```md\n[deploy](deploy.md)\n```"));
  assert.ok(!page.includes("# Install it"));
});

test("every listed guide exists, has a heading, and links only files that exist", () => {
  const slugs = new Set();
  for (const doc of REPO_DOCS) {
    const key = `${doc.handbook}/${doc.slug}`;
    assert.ok(!slugs.has(key), `${key} twice`);
    slugs.add(key);
    const source = readFileSync(sourcePath(doc), "utf8");
    assert.match(source, /^# .+/m, `${doc.file} has no heading`);
    // A page of another repository links that repository's files, which its own checks keep whole.
    if (doc.from) continue;
    let fenced = false;
    for (const line of source.split(/\r?\n/)) {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      if (fenced) continue;
      for (const [, target] of line.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(target)) continue;
        const path = resolve(root, dirname(doc.file), target.split("#")[0]);
        assert.ok(existsSync(path), `${doc.file} links ${target}, which doesn't exist`);
      }
    }
  }
});

test("a placeholder outside code stays readable; code, links and markup keep theirs (help audit H12)", () => {
  assert.equal(
    keepPlaceholders("Set it to <domain> on <this server's address>."),
    "Set it to &lt;domain&gt; on &lt;this server's address&gt;.",
  );
  assert.equal(
    keepPlaceholders("Run `curl <domain>` or see <https://example.com>."),
    "Run `curl <domain>` or see <https://example.com>.",
  );
  assert.equal(keepPlaceholders("Press <kbd>Enter</kbd>.<br>"), "Press <kbd>Enter</kbd>.<br>");
  const page = convert("# Title\n\nUse <domain>.\n\n```sh\necho <domain>\n```\n", "docs/install.md", 1);
  assert.match(page, /Use &lt;domain&gt;\./);
  assert.match(page, /echo <domain>/);
});

test("a page of the console's or the lab node's snapshot links its own pages here and its files there", () => {
  assert.equal(rewrite("host-probe.md#install", "docs/install.md", "console"), "/en/operate/host-probe/#install");
  assert.equal(
    rewrite("../apps/api/src/config.ts", "docs/install.md", "console"),
    sourceUrl("apps/api/src/config.ts", "console"),
  );
  assert.ok(sourceUrl("README.md", "lab-node").endsWith("/main/README.md"));
  assert.notEqual(sourceUrl("README.md", "lab-node"), sourceUrl("README.md"));
  const page = convert(
    "# Installing the console\n\nSee [the probe](host-probe.md).\n",
    "docs/install.md",
    3,
    "Install",
    "console",
  );
  assert.ok(page.includes("[the probe](/en/operate/host-probe/)"));
  assert.match(page, /editUrl: ".+\/academy-admin\/.+docs\/install\.md"/);
});

test("a page of the console's handbook keeps its title and order, its pictures, and its console links as text", () => {
  const page = convertHandbookPage(
    [
      "---",
      'title: "Lab: nodes and images"',
      "area: operations",
      "order: 3.7",
      "---",
      "",
      "Open [Lab nodes](/lab/nodes#pools), see [the site](https://example.com).",
      "",
      "![The nodes](images/lab-nodes.jpg)",
      "",
      "```sh",
      "curl [x](/y)",
      "```",
      "",
    ].join("\r\n"),
    "lab",
  );
  assert.match(page, /^---\ntitle: "Lab: nodes and images"\nsidebar:\n {2}order: 3\.7\neditUrl: ".+lab\.md"\n---\n/);
  assert.ok(page.includes("Open Lab nodes, see [the site](https://example.com)."));
  assert.ok(page.includes("![The nodes](/administer/images/lab-nodes.jpg)"));
  assert.ok(page.includes("curl [x](/y)"));
  assert.ok(!page.includes("area:"));
  assert.throws(() => convertHandbookPage("No front matter", "x"), /front matter/);
});

test("the snapshot holds every page the list takes from it, and the console's handbook with its pictures", () => {
  const snapshot = resolve(root, "apps/docs/snapshots");
  const source = JSON.parse(readFileSync(resolve(snapshot, "SOURCE.json"), "utf8"));
  for (const from of ["console", "lab-node"]) assert.match(source[from].commit, /^[0-9a-f]{40}$/);
  for (const doc of REPO_DOCS.filter((d) => d.from)) assert.ok(existsSync(sourcePath(doc)), `${doc.from}: ${doc.file}`);
  const handbook = resolve(snapshot, "console/docs/handbooks/platform/en");
  const pages = readdirSync(handbook).filter((f) => f.endsWith(".md"));
  assert.ok(pages.length >= 10, "the console's handbook is in the snapshot");
  for (const f of pages) {
    const text = readFileSync(resolve(handbook, f), "utf8");
    for (const [, name] of text.matchAll(/!\[[^\]]*\]\(images\/([^)\s]+)\)/g))
      assert.ok(
        existsSync(resolve(handbook, "images", name)),
        `${f} shows images/${name}, which isn't in the snapshot`,
      );
  }
});

test("a console handbook page takes in its chapters, as the console reads it, and only its own", () => {
  const dir = mkdtempSync(join(tmpdir(), "handbook-"));
  writeFileSync(
    join(dir, "ai.md"),
    "---\r\ntitle: AI\r\n---\r\n\r\nIntro\r\n\r\n[AI providers](ai.ai-providers.section.md)\r\n",
  );
  writeFileSync(join(dir, "ai.ai-providers.section.md"), "## AI providers\r\n\r\nKeys.\r\n");
  assert.equal(expandChapters(dir, "ai.md"), "---\ntitle: AI\n---\n\nIntro\n\n## AI providers\n\nKeys.\n");
  writeFileSync(join(dir, "lab.md"), "---\ntitle: Lab\n---\n\n[AI providers](ai.ai-providers.section.md)\n");
  assert.throws(() => expandChapters(dir, "lab.md"), /belongs to another page/);
  // Every page of the snapshot comes out without a link left to a chapter.
  const snap = resolve(root, "apps/docs/snapshots/console/docs/handbooks/platform/en");
  for (const f of readdirSync(snap).filter((f) => /^[a-z0-9-]+\.md$/.test(f)))
    assert.doesNotMatch(expandChapters(snap, f), /\.section\.md\)/, f);
});
