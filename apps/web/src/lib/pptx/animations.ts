/**
 * A PowerPoint slide's animations as deck clicks: which shape appears or disappears at which click, with which
 * effect. Its own part so the importer stays readable.
 */
import type { DeckEffect, DeckItem } from "@academy/contracts";
import type { Context } from "./context";
import { kid, P } from "./xml";

/**
 * PowerPoint's entrance effects that look like ours: fly in and rise as "rise", zooms and grows as "zoom",
 * the rest fades.
 */
const EFFECTS: Record<string, DeckEffect> = {
  "2": "rise",
  "42": "rise",
  "47": "rise",
  "37": "rise",
  "21": "zoom",
  "23": "zoom",
  "53": "zoom",
  "31": "zoom",
};

/** What the main sequence does to one shape: its entrance and exit click, entrance effect and animated paragraphs. */
interface ShapeClicks {
  appear?: number;
  disappear?: number;
  effect?: DeckEffect;
  paragraphs: number;
}

/**
 * The slide's animations as clicks: each click effect of its main sequence starts a click, effects
 * "with" or "after" the previous one go with it. Entrances make items appear at their click (a text
 * that comes paragraph by paragraph comes line by line), exits make them disappear. Effects before
 * the first click (on entering the slide) leave the item as it is.
 */
export function animate(slide: Document, ctx: Context) {
  const main = [...slide.getElementsByTagNameNS(P, "cTn")].find((c) => c.getAttribute("nodeType") === "mainSeq");
  if (!main) return;
  const seen = clicksOfShapes(main);
  for (const [spid, s] of seen) {
    for (const id of ctx.shapes.get(spid) ?? []) applyClicks(ctx, id, s);
  }
}

/** The main sequence's entrance and exit effects per shape id, counted in clicks. */
function clicksOfShapes(main: Element): Map<string, ShapeClicks> {
  const seen = new Map<string, ShapeClicks>();
  let click = 0;
  for (const effect of main.getElementsByTagNameNS(P, "cTn")) {
    const preset = effect.getAttribute("presetClass");
    if (preset !== "entr" && preset !== "exit") continue;
    if (effect.getAttribute("nodeType") === "clickEffect") click++;
    for (const target of effect.getElementsByTagNameNS(P, "spTgt")) {
      const spid = target.getAttribute("spid");
      if (!spid) continue;
      const s = seen.get(spid) ?? { paragraphs: 0 };
      if (preset === "entr") {
        if (kid(target, P, "txEl")) s.paragraphs++;
        if (s.appear === undefined && click > 0) s.appear = click;
        s.effect ??= EFFECTS[effect.getAttribute("presetID") ?? ""] ?? "fade";
      } else if (click > 0) s.disappear = click;
      seen.set(spid, s);
    }
  }
  return seen;
}

/** Puts a shape's clicks on the deck item `id` made from it (in place in `ctx.items`); one without clicks stays. */
function applyClicks(ctx: Context, id: string, s: ShapeClicks) {
  const at = ctx.items.findIndex((i) => i.id === id);
  const item = ctx.items[at];
  if (!item) return;
  const lines = item.type === "text" && s.paragraphs > 1;
  const appear = s.appear;
  const disappear = s.disappear !== undefined && s.disappear > (appear ?? 0) ? s.disappear : undefined;
  if (appear === undefined && disappear === undefined) return;
  ctx.items[at] = {
    ...item,
    ...(appear !== undefined ? { appear } : {}),
    ...(disappear !== undefined ? { disappear } : {}),
    ...(s.effect ? { effect: s.effect } : {}),
    ...(lines ? { build: "lines" as const } : {}),
  } as DeckItem;
}
