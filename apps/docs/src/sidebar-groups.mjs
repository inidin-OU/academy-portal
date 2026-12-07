// The sidebar of each handbook in groups (ADR 0274): what belongs together stands together, in the
// order a reader needs it. "" is the handbook's start page. A page no group names still shows, under
// "More", and test/sidebar-groups.test.mjs fails until it has its group.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The groups live in sidebar-groups.json, which the portal's help reads too (apps/web/src/help/load.ts),
// so both show a handbook the same way.
export const GROUPS = JSON.parse(readFileSync(new URL("./sidebar-groups.json", import.meta.url), "utf8"));

const CONTENT = fileURLToPath(new URL("./content/docs/en/", import.meta.url));

/** The pages a handbook has, by file name; "" for its start page. */
export function pagesOf(handbook) {
  const dir = `${CONTENT}${handbook}`;
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => (f === "index.md" ? "" : f.slice(0, -3)));
}

/**
 * Starlight's sidebar items for a handbook: its groups, then whatever no group names. A handbook
 * without groups keeps the plain list. `extra` stands in for "@…" entries (the API reference).
 */
export function sidebarItems(handbook, extra = {}) {
  const groups = GROUPS[handbook];
  if (!groups) return [{ autogenerate: { directory: handbook } }];
  const present = new Set(pagesOf(handbook));
  const slug = (page) => (page ? `${handbook}/${page}` : handbook);
  const items = groups.map((g) => ({
    label: g.label,
    items: g.pages.flatMap((p) => (p.startsWith("@") ? (extra[p] ? [extra[p]] : []) : present.has(p) ? [slug(p)] : [])),
  }));
  const named = new Set(groups.flatMap((g) => g.pages));
  const rest = [...present].filter((p) => !named.has(p)).sort();
  if (rest.length) items.push({ label: "More", items: rest.map(slug) });
  return items.filter((g) => g.items.length);
}
