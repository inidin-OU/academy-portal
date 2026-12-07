/**
 * The mascot (ADR 0365): an operator setting with slots. The operator uploads a set in the admin
 * console; the portal hands it to signed-in people at GET /v1/mascot. Without a set, or in an
 * organisation that chose the neutral figure, the view is null and the web app shows its neutral
 * figures. The learning app reads the same view.
 */

/**
 * An organisation's choice: the operator's mascot, its own (ADR 0370; on plans with the feature
 * `own_mascot`), or the neutral figure.
 */
export const organisationMascots = ["operator", "own", "neutral"] as const;
export type OrganisationMascot = (typeof organisationMascots)[number];

/** A still picture of one slot (e.g. "emoji.smile", "pose.hello", "portrait", "role.courses.portrait"). */
export interface MascotStill {
  /** The largest size, relative to the API (signed in only). */
  url: string;
  /** Its alt text in the person's language, English when there is none; use it where the picture carries meaning. */
  alt: string;
  /** Every size the set has, by its edge in pixels ("64", "256"), relative to the API. */
  sizes: Record<string, string>;
}

/** A speech loop: a WebM with alpha (Chrome, Edge, Firefox) and the same frames as one sprite (WebKit). */
export interface MascotSpeechLoop {
  variant: string;
  /** Edge of a frame in pixels. */
  size: number;
  /** Relative to the API (signed in only). */
  webm: string;
  sprite: string;
  /** The sprite's grid; frames run left to right, then top to bottom. */
  columns: number;
  rows: number;
  /** Each frame's duration in milliseconds and its mouth (1 closed, 2 half open, 3 open). */
  frames: [number, number][];
}

export interface MascotView {
  /** Whose set it is: the operator's, or the person's organisation's own (ADR 0370). */
  owner: "operator" | "organisation";
  /** The name as written. */
  name: string;
  /** How voices should say it: give this to text-to-speech, show `name`. */
  spokenName: string;
  /** Changes with every new set; part of every file's address. */
  version: string;
  /** How much of its square a still fills (0.9): stills and speech loops match. */
  stillScale: number;
  /** By slot. A slot that isn't here falls back on a related one, then on the neutral figure. */
  stills: Record<string, MascotStill>;
  speech: MascotSpeechLoop[];
}

/** GET /v1/mascot. */
export interface MascotResponse {
  /** Null: show the neutral figure (no set uploaded, or the organisation chose it). */
  mascot: MascotView | null;
}

/**
 * The moods an AI answer may carry (ADR 0368): the model picks one per answer from this list, the
 * API checks it (anything else is "smile"), the web shows the slot `emoji.<mood>`. The model never
 * names a picture or a file. Faces react to the content and the learner's progress, never to press
 * anyone; sad and tired are not in the list, they are only for illustration in course content.
 */
export const answerMoods = [
  "smile",
  "laugh",
  "wink",
  "excited",
  "thanks",
  "aha",
  "amazed",
  "pondering",
  "curious",
  "encouraging",
  "thumbs-up",
  "cheer",
  "neutral",
  "oops",
] as const;
export type AnswerMood = (typeof answerMoods)[number];

/** A mood from the list, else "smile". */
export function answerMood(value: unknown): AnswerMood {
  const v = typeof value === "string" ? value.trim().toLowerCase() : "";
  return (answerMoods as readonly string[]).includes(v) ? (v as AnswerMood) : "smile";
}

/**
 * The emoji slots course content may show inline as `:mascot-<name>:` (ADR 0368), e.g. in a language
 * dialogue `:mascot-sad:`. All emoji slots, sad and tired included: illustration, not pressure.
 */
export const mascotEmojis = [
  "smile",
  "laugh",
  "wink",
  "excited",
  "thanks",
  "pondering",
  "aha",
  "amazed",
  "sceptical",
  "sad",
  "tired",
  "cheer",
  "listening",
  "oops",
  "neutral",
  "curious",
  "encouraging",
  "thumbs-up",
  "applause",
  "focused",
  "confused",
  "notice",
  "asleep",
  "angry",
  "scared",
  "embarrassed",
  "bored",
  "nervous",
  "proud",
  "relieved",
  "disgusted",
] as const;
export type MascotEmoji = (typeof mascotEmojis)[number];

/** The poses (ADR 0365): `pose.<name>`. */
export const mascotPoses = [
  "hello",
  "explaining",
  "learning",
  "thinking",
  "idea",
  "done",
  "pointing-left",
  "pointing-right",
  "oops",
  "listening",
  "magnifier",
  "notes",
  "empty-box",
  "sleeping",
  "medal",
  "compass",
  "laptop",
  "thumbs-up",
] as const;
/** The areas with a role variant (ADR 0365): `role.<area>.portrait` and `role.<area>.pose`. */
export const mascotRoles = [
  "courses",
  "plan",
  "languages",
  "knowledge",
  "creative",
  "slides",
  "course-studio",
  "lab",
  "live",
  "help",
] as const;
/** Every slot of a set, in the order the settings pages show them. The console and the portal's own uploads know exactly these. */
export const mascotSlots: readonly string[] = [
  ...mascotEmojis.map((e) => `emoji.${e}`),
  ...mascotPoses.map((p) => `pose.${p}`),
  ...mascotRoles.flatMap((r) => [`role.${r}.portrait`, `role.${r}.pose`]),
  "portrait",
  "symbol.colour",
  "symbol.white",
];
/** The speech loops a set may have. */
export const mascotSpeechVariants = ["left-right", "nod", "tilt", "natural"] as const;

/** The groups of slots on the settings pages. */
export type MascotSlotGroup = "emoji" | "pose" | "role" | "portrait" | "symbol";

/**
 * Where each language's text about the figure or alt text came from (ADR 0376): written in the
 * reference language, then by DeepL or by hand; `from` is a fingerprint of the reference text it
 * was made from, so a text the reference has moved on from shows as outdated.
 */
export interface MascotTextOrigin {
  reference: string;
  languages: Record<string, { by: "deepl" | "hand"; from?: string }>;
}

/** A text in the reference language into others by the organisation's DeepL (ADR 0376); nothing is stored. */
export interface MascotTranslateRequest {
  kind: "about" | "alt";
  from: string;
  text: string;
  to: string[];
}
export interface MascotTranslateResponse {
  texts: Record<string, string>;
  skipped: { language: string; reason: "unsupported" }[];
  failed: { language: string; message: string }[];
}

/**
 * Manage → Organisation → Mascot (ADR 0370): the organisation's choice, what its people see, and its
 * own set. Org administrators read it; only its global administrators change the own set.
 */
export interface OrganisationMascotView {
  choice: OrganisationMascot;
  /** What its people see now: "operator" also when "own" can't be shown. */
  shown: "operator" | "own" | "neutral";
  /** Why "own" isn't shown: the plan doesn't include it, no set is live yet, or the platform blocked the set (ADR 0375). */
  fallback: "plan" | "no_set" | "blocked" | null;
  /** Whether the organisation's plan includes its own mascot. */
  feature: boolean;
  /** Whether this person may change the own set and choose it. */
  canEdit: boolean;
  /** The own set's names; null before the first save. */
  set: { name: string; spokenName: string; updatedAt: string; rightsAt: string | null } | null;
  live: {
    version: string;
    slots: string[];
    speech: string[];
    bytes: number;
    files: number;
    /** Each slot's alt texts by language. */
    alt: Record<string, Record<string, string>>;
    /** Where each slot's alt texts came from, for slots that keep it (ADR 0376). */
    altOrigin: Record<string, MascotTextOrigin>;
    /** The text about the figure, by language. */
    about: Record<string, string>;
    /** Where each language's text about the figure came from; null before it was kept. */
    aboutOrigin: MascotTextOrigin | null;
    /** The set as its people get it (GET /v1/mascot), for the preview with the same pictures and fallbacks. */
    preview: MascotView;
  } | null;
  /** A folder being uploaded (a draft), if any. */
  pending: { version: string; slots: string[]; speech: string[] } | null;
  /** The platform's blocks in force on the set (ADR 0375): hidden from its people, nothing removed. */
  blocks: OrganisationMascotBlock[];
  /**
   * The blocked pictures (by slot) and speech loops (by variant, their WebM) for the organisation's
   * global administrators only, from GET /v1/admin/organisation/mascot/blocked-files/…; null for
   * everyone else and without a block. Nobody else of the organisation gets these files.
   */
  blockedPreview: { stills: Record<string, string>; speech: Record<string, string> } | null;
  limits: { about: number; alt: number; upload: number; set: number; webm: number; sprite: number };
  /** `languages`: every language the platform has for content (`preparedLocales`). */
  registry: {
    slots: { key: string; group: MascotSlotGroup; fallbacks: string[] }[];
    speech: string[];
    languages: string[];
  };
  /** Whether the organisation connected DeepL (Admin → Integrations): its texts are translated with its own account (ADR 0266, 0376). */
  deepl: boolean;
}

/**
 * A block the platform put on an organisation's own mascot (ADR 0375): the whole set, one picture
 * (slot) or one speech loop, hidden from the organisation's people until the platform lifts it.
 */
export interface OrganisationMascotBlock {
  part: "set" | "slot" | "speech";
  /** The slot or the speech loop; null for the whole set. */
  key: string | null;
  since: string;
  /** The statement of reasons' facts, ground and provision (DSA Art. 17). */
  facts: string;
  ground: "law" | "terms";
  rule: string;
  /** The statement's number, as its mail gives it. */
  statement: number | null;
}

/** The wording the organisation's global administrator confirms with every upload (ADR 0370). */
export const MASCOT_RIGHTS_CONFIRMATION = "We hold the rights to these pictures.";
