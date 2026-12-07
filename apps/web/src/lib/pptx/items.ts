/**
 * The slide's pictures and tables as deck items. Shapes with text, media and animations are read
 * in lib/pptx.ts; these two need nothing but the slide's context.
 */
import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from "@academy/contracts";
import { newId } from "../deck";
import { colourOf } from "./colours";
import { EMU_PER_PT, made, round, toWorld, type Context } from "./context";
import { A, boxOf, deep, kid, kids, num, P, R, type Place } from "./xml";

/** A picture: stored through the context's upload, then placed where it is on the slide. */
export async function pictureItem(el: Element, ctx: Context, place: Place) {
  const box = boxOf(kid(el, P, "spPr"));
  const embed = deep(el, A, "blip")?.getAttributeNS(R, "embed");
  const target = embed ? ctx.slideRels.get(embed)?.target : undefined;
  const bytes = target ? ctx.files[target] : undefined;
  if (!box || !bytes) return;
  const image = await ctx.upload(bytes, target!.split("/").pop() ?? "image");
  if (image) ctx.items.push({ id: newId(), type: "image", image, ...toWorld(ctx, place(box)) });
}

/** A table: its cells' text (a line per paragraph), column widths, heading row, banded rows and colours. */
export function addTable(el: Element, ctx: Context, place: Place) {
  const box = boxOf(el);
  const tbl = deep(el, A, "tbl");
  if (!box || !tbl) return;
  const cellText = (tc: Element) =>
    kids(kid(tc, A, "txBody"), A, "p")
      .map((p) => [...p.getElementsByTagNameNS(A, "t")].map((t) => t.textContent ?? "").join(""))
      .join("\n")
      .trim()
      .slice(0, 2000);
  const trs = kids(tbl, A, "tr").slice(0, MAX_TABLE_ROWS);
  const rows = trs.map((tr) => kids(tr, A, "tc").slice(0, MAX_TABLE_COLUMNS).map(cellText));
  if (!rows.length || !rows.some((r) => r.some(Boolean))) return;
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const widths = kids(kid(tbl, A, "tblGrid"), A, "gridCol").map((g) => num(g.getAttribute("w")));
  const props = kid(tbl, A, "tblPr");
  // Size and colour of the text from a row below the heading row (that one is often white on colour).
  const run = deep(trs[1] ?? trs[0], A, "rPr");
  const size = num(run?.getAttribute("sz"), 1800) / 100;
  const ink = colourOf(kid(run, A, "solidFill"), ctx.theme);
  // The heading row's fill (set on its cells) becomes the accent; the theme's first accent otherwise.
  const accent =
    colourOf(kid(deep(trs[0], A, "tcPr"), A, "solidFill"), ctx.theme) ?? ctx.theme.get("accent1") ?? "#0ea5e9";
  const from = ctx.items.length;
  ctx.items.push({
    id: newId(),
    type: "table",
    ...toWorld(ctx, place(box)),
    rows: rows.map((r) => Array.from({ length: cols }, (_, c) => r[c] ?? "")),
    // PowerPoint's grid is in EMU; the deck keeps shares (percent).
    ...(widths.length === cols && widths.every((w) => w > 0)
      ? { widths: widths.map((w) => Math.max(0.1, Math.round((w / widths.reduce((a, b) => a + b, 0)) * 1000) / 10)) }
      : {}),
    header: props?.getAttribute("firstRow") === "1",
    stripes: props?.getAttribute("bandRow") === "1",
    fontSize: Math.max(4, round(size * EMU_PER_PT * ctx.scale)),
    color: ink && ink !== "#ffffff" ? ink : "#0f172a",
    accent,
  });
  made(ctx, el, from);
}
