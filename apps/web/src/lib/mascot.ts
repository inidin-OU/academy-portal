import { answerMood, mascotEmojis, type MascotEmoji, type MascotStill, type MascotView } from "@academy/contracts";

/**
 * The mascot's slots (ADR 0365): the keys the code knows, how a missing slot falls back on a related
 * one, and which neutral figure stands in when the operator's set has none of them. The AI never
 * names a slot or a file: code picks the slot, at most from a mood in a fixed list.
 */

/** The four kinds of neutral figure, one per slot family. */
export type MascotFamily = "emoji" | "pose" | "portrait" | "symbol";

/** The neutral figure's face for a slot: it shows no character, only a hint of the mood. */
export type NeutralFace = "smile" | "open" | "calm";

/** How much of its square a still fills, like the speech loops (ADR 0365, the site's build.mjs). */
export const STILL_SCALE = 0.9;

/** Related slots, tried in this order before the family's base slot. */
const RELATED: Record<string, readonly string[]> = {
  "emoji.oops": ["emoji.pondering"],
  "emoji.confused": ["emoji.pondering"],
  "emoji.curious": ["emoji.pondering"],
  "emoji.focused": ["emoji.pondering"],
  "emoji.sceptical": ["emoji.pondering"],
  "emoji.aha": ["emoji.amazed"],
  "emoji.cheer": ["emoji.excited"],
  "emoji.applause": ["emoji.cheer"],
  "emoji.laugh": ["emoji.excited"],
  "emoji.thumbs-up": ["emoji.encouraging"],
  "emoji.encouraging": ["emoji.thumbs-up"],
  "emoji.proud": ["emoji.cheer"],
  "emoji.relieved": ["emoji.smile"],
  "emoji.notice": ["emoji.neutral"],
  "emoji.asleep": ["emoji.neutral"],
  "emoji.tired": ["emoji.neutral"],
  "pose.oops": ["pose.thinking"],
  "pose.listening": ["pose.explaining"],
  "pose.pointing-left": ["pose.explaining"],
  "pose.pointing-right": ["pose.explaining"],
  "pose.magnifier": ["pose.thinking"],
  "pose.compass": ["pose.thinking"],
  "pose.notes": ["pose.learning"],
  "pose.laptop": ["pose.learning"],
  "pose.medal": ["pose.done"],
  "pose.thumbs-up": ["pose.done"],
  "pose.idea": ["pose.explaining"],
  "symbol.white": ["symbol.colour"],
  "symbol.colour": ["portrait"],
};

const SLOT = /^[a-z][a-z0-9.-]{0,60}$/;

/** The slot family: a role's portrait is a portrait, its pose a pose. */
export function mascotFamily(slot: string): MascotFamily {
  if (slot === "portrait" || /^role\.[a-z0-9-]+\.portrait$/.test(slot)) return "portrait";
  if (slot.startsWith("symbol.")) return "symbol";
  if (slot.startsWith("pose.") || /^role\.[a-z0-9-]+\.pose$/.test(slot)) return "pose";
  return "emoji";
}

const BASE: Record<MascotFamily, string> = {
  emoji: "emoji.smile",
  pose: "pose.hello",
  portrait: "portrait",
  symbol: "symbol.colour",
};

/**
 * The slots to try for `slot`, in order: itself, its related slots (and theirs), a role's base form,
 * then its family's base slot. After these comes the neutral figure.
 */
export function mascotChain(slot: string): string[] {
  if (!SLOT.test(slot)) return [BASE.emoji];
  const chain: string[] = [];
  const add = (s: string) => {
    if (chain.includes(s)) return;
    chain.push(s);
    for (const r of RELATED[s] ?? []) add(r);
  };
  add(slot);
  const role = /^role\.[a-z0-9-]+\.(portrait|pose)$/.exec(slot);
  if (role) add(role[1] === "portrait" ? "portrait" : "pose.hello");
  add(BASE[mascotFamily(slot)]);
  return chain;
}

/** The operator's picture for `slot`, along the fallbacks; null: the neutral figure. */
export function pickStill(
  view: MascotView | null | undefined,
  slot: string,
): { slot: string; still: MascotStill } | null {
  if (!view) return null;
  for (const s of mascotChain(slot)) {
    const still = view.stills[s];
    if (still) return { slot: s, still };
  }
  return null;
}

/** The smallest file of a still that is sharp at `px` CSS pixels on a screen of twice the density. */
export function stillUrl(still: MascotStill, px: number): string {
  const sizes = Object.keys(still.sizes)
    .map(Number)
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  const fit = sizes.find((n) => n >= px * 2) ?? sizes.at(-1);
  return fit ? still.sizes[String(fit)]! : still.url;
}

const OPEN = new Set([
  "emoji.laugh",
  "emoji.excited",
  "emoji.cheer",
  "emoji.amazed",
  "emoji.aha",
  "emoji.applause",
  "pose.done",
  "pose.hello",
  "pose.idea",
]);
const CALM = new Set([
  "emoji.neutral",
  "emoji.sceptical",
  "emoji.sad",
  "emoji.tired",
  "emoji.asleep",
  "emoji.focused",
  "emoji.notice",
  "emoji.bored",
  "emoji.pondering",
  "emoji.confused",
  "pose.thinking",
  "pose.sleeping",
]);

/** The neutral figure's face for a slot. */
export function neutralFace(slot: string): NeutralFace {
  if (OPEN.has(slot)) return "open";
  if (CALM.has(slot)) return "calm";
  return "smile";
}

/** The face beside an AI answer (ADR 0368): its mood from the fixed list, anything else smile. */
export function moodSlot(mood: unknown): string {
  return `emoji.${answerMood(mood)}`;
}

/** A shortcode course content may use for an inline face (ADR 0368), e.g. `:mascot-sad:`. */
export const MASCOT_SHORTCODE = /:mascot-([a-z][a-z-]{1,20}):/g;

/** A known shortcode's emoji name, or null: unknown codes stay text. */
export function shortcodeEmoji(name: string): MascotEmoji | null {
  return (mascotEmojis as readonly string[]).includes(name) ? (name as MascotEmoji) : null;
}

/** A text cut into plain pieces and the faces its known shortcodes stand for. */
export function splitShortcodes(text: string): (string | { emoji: MascotEmoji })[] {
  const out: (string | { emoji: MascotEmoji })[] = [];
  let at = 0;
  for (const m of text.matchAll(MASCOT_SHORTCODE)) {
    const emoji = shortcodeEmoji(m[1]!);
    if (!emoji) continue;
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push({ emoji });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** The round numbers of days in a row that get a cheer (ADR 0373). */
export const STREAK_MILESTONES: readonly number[] = [7, 30, 100];

/**
 * The face beside "Days in a row" (ADR 0373): a cheer at a new best or a round number, otherwise
 * nothing. Never a sad or tired face, not when a run breaks and not when it is short: a face there
 * would press the learner to come back (ADR 0365 §7).
 */
export function streakSlot(streak: number, best: number): "emoji.cheer" | null {
  if (!Number.isInteger(streak) || streak < 3) return null;
  return STREAK_MILESTONES.includes(streak) || streak > best ? "emoji.cheer" : null;
}
