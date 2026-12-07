// Reads the handbooks from the docs site's content folder, on the server or at build time only.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Handbook, HandbookGroup, HandbookId, HandbookPage } from "./handbooks";

/** apps/docs/src/content/docs, from apps/web (where Next and vitest run). */
export const CONTENT_DIR = join(process.cwd(), "../docs/src/content/docs");

/** The docs site's navigation groups, which the help shows the same way. */
export const GROUPS_FILE = join(process.cwd(), "../docs/src/sidebar-groups.json");

/** The handbooks are written in English only, for the beta and the first release (ADR 0274, addendum). */
export const HANDBOOK_LOCALE = "en";

interface Parsed {
  title: string;
  label: string;
  order: number;
  markdown: string;
}

const unquote = (raw: string) => (raw.startsWith('"') ? (JSON.parse(raw) as string) : raw.replace(/^'(.*)'$/, "$1"));

/** The front matter the handbooks use: `title`, `sidebar.order` and `sidebar.label`, nothing nested beyond that. */
export function parsePage(source: string): Parsed {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(source);
  if (!m) return { title: "", label: "", order: 999, markdown: source.trim() };
  const head = m[1] ?? "";
  const body = m[2] ?? "";
  const title = unquote(/^title:\s*(.+)$/m.exec(head)?.[1]?.trim() ?? "");
  const label = unquote(/^\s+label:\s*(.+)$/m.exec(head)?.[1]?.trim() ?? "") || title;
  const order = Number(/^\s+order:\s*(\d+)/m.exec(head)?.[1] ?? 999);
  return { title, label, order, markdown: body.trim() };
}

const read = (path: string) => (existsSync(path) ? parsePage(readFileSync(path, "utf8")) : undefined);

/**
 * The navigation groups of a handbook, with the pages it has: the docs site's groups (entries such as
 * "@api" that the help doesn't have are left out), then "More" for pages no group names.
 */
function groupsOf(id: HandbookId, pages: HandbookPage[]): HandbookGroup[] {
  const all = existsSync(GROUPS_FILE)
    ? (JSON.parse(readFileSync(GROUPS_FILE, "utf8")) as Record<string, HandbookGroup[]>)
    : {};
  const have = new Set(["", ...pages.map((p) => p.id)]);
  const groups = (all[id] ?? []).map((g) => ({ label: g.label, pages: g.pages.filter((p) => have.has(p)) }));
  const named = new Set(groups.flatMap((g) => g.pages));
  const rest = ["", ...pages.map((p) => p.id)].filter((p) => !named.has(p));
  if (rest.length) groups.push({ label: "More", pages: rest });
  return groups.filter((g) => g.pages.length);
}

/** A handbook: its pages in the order of their `sidebar.order`, and its navigation groups. */
export function loadHandbook(id: HandbookId): Handbook {
  const base = join(CONTENT_DIR, HANDBOOK_LOCALE, id);
  const index = read(join(base, "index.md"));
  const pages = readdirSync(base)
    .filter((f) => f.endsWith(".md") && f !== "index.md" && !f.startsWith("_"))
    .map((f): HandbookPage & { order: number } => {
      const p = read(join(base, f))!;
      return { id: f.slice(0, -3), title: p.title, label: p.label, markdown: p.markdown, order: p.order };
    })
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    .map(({ order: _, ...p }) => p);
  return { id, title: index?.title ?? id, intro: index?.markdown ?? "", pages, groups: groupsOf(id, pages) };
}
