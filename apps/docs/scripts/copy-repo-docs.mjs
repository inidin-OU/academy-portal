// Copies the repository's docs for operators and developers (src/repo-docs.mjs) into the handbooks
// operate and develop (ADR 0274). The files in the repository stay the source; the copies are not
// committed. Each page's title comes from its first heading. A link to another copied page goes to
// that page here, a link to any other file of the repository to the file on the web.
//
// Pages of the admin console and the lab node come from their snapshot (snapshots/<from>, made by
// scripts/sync-console-docs.mjs), and so does the handbook "Administer the server": the console's platform
// handbook, its pictures into public/administer/images, links to the console's own pages as plain text.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CONSOLE_HANDBOOK, REPO_DOCS, sourceUrl } from "../src/repo-docs.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const snapshots = resolve(here, "../snapshots");
const content = resolve(here, "../src/content/docs/en");
const key = (file, from) => `${from ?? ""}:${file}`;
const pages = new Map(REPO_DOCS.map((d) => [key(d.file, d.from), d]));

/** Where a listed page's source is: this repository, or the snapshot of the one it comes from. */
export const sourcePath = (doc) => resolve(doc.from ? resolve(snapshots, doc.from) : root, doc.file);

/** A link of a page in `file` (of the repository `from`, this one when unset), as the site needs it. */
export function rewrite(target, file, from) {
  if (/^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(target)) return target;
  const [path, anchor = ""] = target.split(/(?=#)/);
  const repoPath = posix.normalize(posix.join(posix.dirname(file), path));
  const page = pages.get(key(repoPath, from));
  if (page) return `/en/${page.handbook}/${page.slug}/${anchor}`;
  return sourceUrl(repoPath.replace(/\/$/, ""), from) + anchor;
}

/**
 * A placeholder such as <domain> outside code: the site would read it as a tag and drop it, so it is
 * written out as text (help audit H12; apps/web/src/help/load.test.ts checks every handbook page).
 */
export function keepPlaceholders(line) {
  return line
    .split(/(`[^`]*`)/)
    .map((part, i) =>
      i % 2
        ? part
        : part.replace(/<([a-zA-Z][^<>\n]{0,60})>/g, (tag, inner) =>
            /^(https?:|\/|br\b|kbd|img|a |details|summary|sup|sub)/.test(inner) ? tag : `&lt;${inner}&gt;`,
          ),
    )
    .join("");
}

/** The page with front matter: the first heading becomes its title. */
export function convert(source, file, order, label, from) {
  const text = source.replace(/\r\n/g, "\n");
  const heading = /^# (.+)\n+/m.exec(text);
  if (!heading) throw new Error(`${file} has no "# " heading`);
  const body = text.slice(0, heading.index) + text.slice(heading.index + heading[0].length);
  let fenced = false;
  const linked = body
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      if (fenced) return line;
      return keepPlaceholders(
        line.replace(/(\]\()([^)\s]+)(\))/g, (_, open, target, close) => open + rewrite(target, file, from) + close),
      );
    })
    .join("\n");
  const front = [
    "---",
    `title: ${JSON.stringify(heading[1].trim())}`,
    "sidebar:",
    `  order: ${order}`,
    ...(label ? [`  label: ${JSON.stringify(label)}`] : []),
    `editUrl: ${JSON.stringify(sourceUrl(file, from))}`,
    "---",
    "",
  ];
  return front.join("\n") + linked;
}

/**
 * A page of the console's platform handbook as a page of "Administer the server": its front matter
 * (title, area, order) becomes the site's; its pictures (`images/<name>`) are the site's
 * /administer/images/<name>; a link to one of the console's own pages keeps only its text (the reader may
 * have no console, and the site never names an installation's addresses).
 */
export function convertHandbookPage(source, id) {
  const text = source.replace(/\r\n/g, "\n");
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!front) throw new Error(`console handbook page ${id} has no front matter`);
  const value = (name) => {
    const m = new RegExp(`^${name}:\\s*(.+)$`, "m").exec(front[1]);
    if (!m) return null;
    const raw = m[1].trim();
    return raw.startsWith('"') ? JSON.parse(raw) : raw;
  };
  const title = value("title");
  if (!title) throw new Error(`console handbook page ${id} has no title`);
  let fenced = false;
  const body = text
    .slice(front[0].length)
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      if (fenced) return line;
      return keepPlaceholders(
        line
          .replace(/(!\[[^\]]*\]\()images\/([a-z0-9][a-z0-9-]*\.(?:jpg|png))\)/g, "$1/administer/images/$2)")
          .replace(/(?<!!)\[([^\]]+)\]\(\/[^)\s]*\)/g, "$1"),
      );
    })
    .join("\n");
  return (
    [
      "---",
      `title: ${JSON.stringify(title)}`,
      "sidebar:",
      `  order: ${Number(value("order") ?? 99)}`,
      `editUrl: ${JSON.stringify(sourceUrl(`${CONSOLE_HANDBOOK}/${id}.md`, "console"))}`,
      "---",
      "",
    ].join("\n") + body.replace(/^\n+/, "")
  );
}

/**
 * A console handbook page with its chapters in place: a line that is only a link to `<page>.<chapter>.section.md`
 * is that chapter's text, as the console itself reads it (its apps/api/src/handbook-source.ts).
 */
export function expandChapters(dir, file) {
  const prefix = file.slice(0, -3) + ".";
  const page = readFileSync(resolve(dir, file), "utf8").replace(/\r\n/g, "\n");
  return page.replace(/^\[[^\]\n]+\]\(([a-z0-9-]+\.[a-z0-9-]+\.section\.md)\)$/gm, (_, chapter) => {
    if (!chapter.startsWith(prefix)) throw new Error(`console handbook chapter ${chapter} belongs to another page`);
    return readFileSync(resolve(dir, chapter), "utf8").replace(/\r\n/g, "\n").replace(/\n$/, "");
  });
}

/** The console's handbook from the snapshot into "Administer the server", with its pictures; how many pages. */
export function copyConsoleHandbook() {
  const from = resolve(snapshots, "console", CONSOLE_HANDBOOK);
  const dir = resolve(content, "administer");
  const pictures = resolve(here, "../public/administer/images");
  mkdirSync(dir, { recursive: true });
  for (const name of readdirSync(dir))
    if (name !== "index.md") rmSync(resolve(dir, name), { recursive: true, force: true });
  rmSync(pictures, { recursive: true, force: true });
  if (!existsSync(from)) return 0;
  // The pages only; a chapter (`<page>.<chapter>.section.md`) is part of its page.
  const files = readdirSync(from).filter((f) => /^[a-z0-9-]+\.md$/.test(f));
  for (const f of files) writeFileSync(resolve(dir, f), convertHandbookPage(expandChapters(from, f), f.slice(0, -3)));
  if (existsSync(resolve(from, "images"))) {
    mkdirSync(pictures, { recursive: true });
    cpSync(resolve(from, "images"), pictures, { recursive: true });
  }
  return files.length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Last build's copies go first, so a page taken off the list goes too; the start pages stay.
  for (const handbook of new Set(REPO_DOCS.map((d) => d.handbook))) {
    const dir = resolve(content, handbook);
    mkdirSync(dir, { recursive: true });
    for (const name of readdirSync(dir))
      if (name !== "index.md") rmSync(resolve(dir, name), { recursive: true, force: true });
  }
  REPO_DOCS.forEach((doc, i) => {
    const source = readFileSync(sourcePath(doc), "utf8");
    writeFileSync(
      resolve(content, doc.handbook, `${doc.slug}.md`),
      convert(source, doc.file, i + 1, doc.label, doc.from),
    );
  });
  console.log(`repository docs: ${REPO_DOCS.length} pages copied, console handbook: ${copyConsoleHandbook()} pages`);
}
