/** Clicks on a slide: when items and their lines appear, and how many clicks a slide takes. */

import { richLines, type CanvasDeck, type DeckItem } from "@academy/contracts";

/** Rows of a table that can come one by one: all but the heading row. */
export const tableLines = (item: Extract<DeckItem, { type: "table" }>) => item.rows.length - (item.header ? 1 : 0);

/** A text (or table) that comes line by line (row by row): its first line's click and how many lines it has. */
export const linesOf = (item: DeckItem) =>
  item.type === "text" && item.build === "lines" && item.doc
    ? { from: item.appear ?? 1, count: richLines(item.doc) }
    : item.type === "table" && item.build === "lines" && tableLines(item) > 0
      ? { from: item.appear ?? 1, count: tableLines(item) }
      : null;

/** The last click an item waits for: its disappearing, its appearing, or its last line. */
export const lastClickOf = (item: DeckItem) => {
  const lines = linesOf(item);
  return Math.max(item.appear ?? 0, item.disappear ?? 0, lines ? lines.from + lines.count - 1 : 0);
};

/** How many clicks a slide has before the next one: the last click any of its items waits for. */
export const clicksOf = (deck: CanvasDeck, frameId: string) =>
  deck.items.reduce((n, i) => (i.parent === frameId ? Math.max(n, lastClickOf(i)) : n), 0);

/** The slide an item lies on at the top: its frame, that frame's frame, and so on (itself for a slide on no other). */
export function slideOf(deck: CanvasDeck, item: DeckItem): DeckItem {
  const byId = new Map(deck.items.map((i) => [i.id, i]));
  let at = item;
  const seen = new Set<string>();
  while (at.parent && !seen.has(at.id)) {
    seen.add(at.id);
    const up = byId.get(at.parent);
    if (!up) break;
    at = up;
  }
  return at;
}

/** Whether an item shows after `click` clicks on its slide. */
export const shownAt = (item: DeckItem, click: number) =>
  (!item.appear || click >= item.appear) && (!item.disappear || click < item.disappear);
