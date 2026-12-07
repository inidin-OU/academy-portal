/**
 * The mascot's slots (the portal's ADR 0365): every slot key the portal knows, its group, the sizes
 * and the scale its files are stored in, and default alt texts per language. The portal's own list
 * (apps/web/src/lib/mascot.ts there) decides the fallbacks; the copy of them here only says on the
 * Mascot page what an empty slot shows instead. The manifest format stays the contract: what this
 * module makes is exactly what the site's build script (`--profile portal`) makes.
 *
 * Alt texts carry `{name}` where the figure's name goes; this repository never names a figure. Their limit and
 * how the name goes in are in the alt module beside this one.
 *
 * The admin console keeps this file as an exact copy (its apps/api/src/mascot-slots.ts; its copies.json, checked
 * by its scripts/copy-check.mjs in every lint), so a set an organisation uploads has the operator's shape. So it
 * imports only its own parts (the alt texts, in the mascot-slot-alts folder beside it, copied the same way); after a
 * change in the portal, take them over in the console with `node scripts/copy-check.mjs --from <portal checkout>`.
 */
import { EMOJI_ALT } from "./mascot-slot-alts/emoji.js";
import { POSE_ALT } from "./mascot-slot-alts/poses.js";
import { BRAND_ALT, ROLE_WITH } from "./mascot-slot-alts/roles.js";

/** A text per language code. */
export type Alt = Record<string, string>;
/** The kind of picture a slot holds, as the Mascot page groups them. */
export type SlotGroup = "emoji" | "pose" | "role" | "portrait" | "symbol";

/** One slot: its key, group, stored sizes and scale, PNG copies and default alt texts. */
export interface SlotSpec {
  key: string;
  group: SlotGroup;
  /** Edges of the WebP files, in pixels. */
  sizes: number[];
  /** How much of its square the figure fills; the rest is transparent. */
  scale: number;
  /** Edges of PNG copies (the portrait's, for mails). */
  png: number[];
  alt: Alt;
}

/** The languages the default alt texts come in. */
export const ALT_LANGUAGES = ["en", "de", "fr", "es", "it", "et"] as const;
/** The scale of stills and speech loops, so nothing jumps when they take turns. */
export const STILL_SCALE = 0.9;
/** Edge of a speech loop's frames. */
export const SPEECH_SIZE = 192;
// The stills' texts in the page's order: the emoji, then the poses.
const STILL_ALT: Record<string, Alt> = { ...EMOJI_ALT, ...POSE_ALT };
/** The head movements a speech loop may come in. */
export const SPEECH_VARIANTS = ["left-right", "nod", "tilt", "natural"] as const;

const still = (key: string, group: SlotGroup, alt: Alt): SlotSpec => ({
  key,
  group,
  sizes: [256],
  scale: STILL_SCALE,
  png: [],
  alt,
});
const brand = (key: string, png: number[] = []): SlotSpec => ({
  key,
  group: key === "portrait" ? "portrait" : "symbol",
  sizes: [64, 256],
  scale: 1,
  png,
  alt: BRAND_ALT,
});
const withName = (w: Alt): Alt => Object.fromEntries(Object.entries(w).map(([l, s]) => [l, `{name} ${s}`]));

/** Every slot, in the order the Mascot page shows them. */
export const SLOTS: readonly SlotSpec[] = [
  ...Object.entries(STILL_ALT).map(([key, alt]) => still(key, key.startsWith("pose.") ? "pose" : "emoji", alt)),
  ...Object.entries(ROLE_WITH).flatMap(([role, w]) => [
    still(`role.${role}.portrait`, "role", withName(w)),
    still(`role.${role}.pose`, "role", withName(w)),
  ]),
  brand("portrait", [96, 192]),
  brand("symbol.colour"),
  brand("symbol.white"),
];

const BY_KEY = new Map(SLOTS.map((s) => [s.key, s]));
/** The slot with this key, or undefined when the catalogue has none. */
export const slotSpec = (key: string): SlotSpec | undefined => BY_KEY.get(key);
/** Whether a speech loop's variant is one of SPEECH_VARIANTS. */
export const isSpeechVariant = (v: string): boolean => (SPEECH_VARIANTS as readonly string[]).includes(v);

/** The file names of a slot: `<slot>.<size>.webp`, and `<slot>.<size>.png` for the PNG copies. */
export function slotFileNames(spec: SlotSpec): { files: Record<string, string>; png: Record<string, string> } {
  return {
    files: Object.fromEntries(spec.sizes.map((s) => [String(s), `${spec.key}.${s}.webp`])),
    png: Object.fromEntries(spec.png.map((s) => [String(s), `${spec.key}.${s}.png`])),
  };
}

// The portal's fallbacks (its apps/web/src/lib/mascot.ts), for the page's "falls back to".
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

function family(slot: string): "emoji" | "pose" | "portrait" | "symbol" {
  if (slot === "portrait" || /^role\.[a-z0-9-]+\.portrait$/.test(slot)) return "portrait";
  if (slot.startsWith("symbol.")) return "symbol";
  if (slot.startsWith("pose.") || /^role\.[a-z0-9-]+\.pose$/.test(slot)) return "pose";
  return "emoji";
}
const BASE = { emoji: "emoji.smile", pose: "pose.hello", portrait: "portrait", symbol: "symbol.colour" } as const;

/** The slots the portal tries after `slot` when the set doesn't have it; after them, the neutral figure. */
export function fallbacks(slot: string): string[] {
  const chain: string[] = [];
  const add = (s: string) => {
    if (chain.includes(s)) return;
    chain.push(s);
    for (const r of RELATED[s] ?? []) add(r);
  };
  add(slot);
  const role = /^role\.[a-z0-9-]+\.(portrait|pose)$/.exec(slot);
  if (role) add(role[1] === "portrait" ? "portrait" : "pose.hello");
  add(BASE[family(slot)]);
  return chain.slice(1);
}
