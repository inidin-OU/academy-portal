import { z } from "zod";
import type { LiveAvatarSessionView, LiveBlock } from "./live-providers";
import { SlideDesign, slideRoles } from "./slide-designs";

/**
 * Presentations: an uploaded PDF shown page by page (PowerPoint is exported to PDF first), or a
 * canvas deck in the manner of Prezi: frames, text, pictures and shapes placed freely on a large
 * canvas, and a path of frames the presentation flies through with zoom, pan and rotation.
 */
export const presentationKinds = ["pdf", "canvas"] as const;
export const PresentationKind = z.enum(presentationKinds);
export type PresentationKind = z.infer<typeof PresentationKind>;

const coord = z.number().finite().min(-1_000_000).max(1_000_000);
const size = z.number().finite().min(1).max(1_000_000);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "a colour like #0d9488");
const itemId = z.string().min(1).max(64);

/** How an item comes and goes when its click is reached. */
export const deckEffects = ["fade", "rise", "zoom"] as const;
export type DeckEffect = (typeof deckEffects)[number];
/** Clicks on one slide: an item appears or disappears at the n-th click before the next slide. */
const click = z.number().int().min(1).max(99);

const placed = {
  id: itemId,
  x: coord,
  y: coord,
  w: size,
  h: size,
  /** Degrees, clockwise. */
  rotation: z.number().finite().min(-360).max(360).default(0),
  /** Presenting: a click on this item flies to that frame. */
  link: itemId.optional(),
  /** The slide (frame) it belongs to: it moves, resizes and turns with it, and its clicks are that slide's. */
  parent: itemId.optional(),
  /** Presenting: hidden until this click on its slide. */
  appear: click.optional(),
  /** Presenting: hidden again from this click on its slide. */
  disappear: click.optional(),
  effect: z.enum(deckEffects).optional(),
};

/** How AI took part in a slide: it made the slide, or changed one a person made. */
export const slideAiMarks = ["made", "edited"] as const;
export type SlideAiMark = (typeof slideAiMarks)[number];

/** A frame is one stop of the presentation: the view zooms to fit it. */
export const DeckFrame = z.object({
  ...placed,
  type: z.literal("frame"),
  title: z.string().max(200).default(""),
  /** Speaker notes, shown to the presenter only. */
  notes: z.string().max(5000).default(""),
  /** What the deck's presenter (a talking avatar) says on this slide. Unlike the notes, viewers may see it. */
  script: z.string().max(5000).optional(),
  fill: color.nullable().default(null),
  /** Rectangle, or a circle as in mind maps. */
  shape: z.enum(["rect", "circle"]).default("rect"),
  /** Under a design: a title or a content slide, drawn with that master of the design. */
  role: z.enum(slideRoles).optional(),
  /** Made (or changed) by AI: marked on the slide for good, wherever it is shown. */
  ai: z.enum(slideAiMarks).optional(),
});

/** Rich text as the editor stores it (ProseMirror JSON), limited to these nodes and marks. */
export const richNodeTypes = [
  "doc",
  "paragraph",
  "text",
  "heading",
  "bulletList",
  "orderedList",
  "listItem",
  "blockquote",
  "hardBreak",
  "horizontalRule",
  "codeBlock",
] as const;
export const richMarkTypes = ["bold", "italic", "underline", "strike", "code", "link", "textStyle"] as const;

const richAttrs = z.record(z.string().max(40), z.union([z.string().max(500), z.number(), z.boolean(), z.null()]));
export interface RichNode {
  type: (typeof richNodeTypes)[number];
  attrs?: Record<string, string | number | boolean | null>;
  content?: RichNode[];
  text?: string;
  marks?: { type: (typeof richMarkTypes)[number]; attrs?: Record<string, string | number | boolean | null> }[];
}
export const RichNode: z.ZodType<RichNode> = z.lazy(() =>
  z.object({
    type: z.enum(richNodeTypes),
    attrs: richAttrs.optional(),
    content: z.array(RichNode).max(500).optional(),
    text: z.string().max(10_000).optional(),
    marks: z
      .array(z.object({ type: z.enum(richMarkTypes), attrs: richAttrs.optional() }))
      .max(10)
      .optional(),
  }),
);
export const RichDoc = RichNode.refine((d) => d.type === "doc", { message: "must be a document" }).refine(
  (d) => JSON.stringify(d).length <= 100_000,
  {
    message: "text is too long",
  },
);

/** A rich document from plain text: a paragraph per line (empty lines kept as breaks between paragraphs). */
export function richDocFromText(text: string): RichNode {
  const paragraphs = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line): RichNode =>
      line.trim() ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" },
    );
  return { type: "doc", content: paragraphs.length ? paragraphs : [{ type: "paragraph" }] };
}

/** Plain text of a rich document: blocks on their own lines. */
export function richText(node: RichNode): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  const inner = (node.content ?? []).map(richText);
  return ["doc", "bulletList", "orderedList", "listItem", "blockquote"].includes(node.type)
    ? inner.join("\n")
    : inner.join("");
}

export const DeckText = z.object({
  ...placed,
  type: z.literal("text"),
  /** Plain text (older decks: Markdown); kept with rich text for search. */
  text: z.string().max(10_000).default(""),
  /** Rich text from the editor; shown instead of `text` when present. */
  doc: RichDoc.optional(),
  fontSize: z.number().min(4).max(2000).default(48),
  color: color.default("#0f172a"),
  align: z.enum(["left", "center", "right"]).default("left"),
  /** Presenting: its lines (paragraphs, headings, bullet points) come one click after another, from `appear` (or the first click) on. */
  build: z.enum(["lines"]).optional(),
});

export const DeckImage = z.object({
  ...placed,
  type: z.literal("image"),
  /** File name returned by the image upload (`<random>.<ext>`). */
  image: z.string().regex(/^[A-Za-z0-9_-]{16,}\.(jpg|png|webp)$/),
  /** Fills its box and is cut to it (a picture put into a layout's placeholder), instead of fitting inside. */
  cover: z.boolean().optional(),
  /** What the picture shows, for those who can't see it. */
  alt: z.string().max(300).optional(),
  /** Made by a model: its uploader said so, or its Content Credentials do (ADR 0317). Stays with the picture. */
  ai: z.boolean().optional(),
});

export const DeckShape = z.object({
  ...placed,
  type: z.literal("shape"),
  shape: z.enum(["rect", "ellipse", "line"]),
  fill: color.nullable().default(null),
  stroke: color.default("#0d9488"),
  /** Lines run from the top-left to the bottom-right corner of their box, or (flipped) bottom-left to top-right. */
  flip: z.boolean().default(false),
  /** A connector: a line between these two frames that follows them when they move (its box is worked out from them). */
  from: itemId.optional(),
  to: itemId.optional(),
});

/** File name returned by the media upload: a sound or a film, played when its slide (and click) is reached. */
export const deckMediaFile = /^[A-Za-z0-9_-]{16,}\.(mp3|m4a|ogg|wav|mp4|webm)$/;
export const DeckMedia = z.object({
  ...placed,
  type: z.literal("media"),
  kind: z.enum(["audio", "video"]),
  /** An uploaded file of the deck (sounds, and films from before the Studio took them), or … */
  file: z.string().regex(deckMediaFile).optional(),
  /** Made by a model (a narrator's voice, an uploaded AI sound or film; ADR 0317). Stays with the file. */
  ai: z.boolean().optional(),
  /** … a recording of the Studio, played as a stream like any Studio video, or … */
  asset: z.uuid().optional(),
  /** … a video on YouTube or Vimeo, played in their own player straight from there (nothing is copied). */
  embed: z
    .object({
      provider: z.enum(["youtube", "vimeo"]),
      id: z.string().regex(/^[A-Za-z0-9_-]{6,32}$/),
      /** Vimeo: the key of an unlisted video. */
      hash: z
        .string()
        .regex(/^[0-9a-f]{6,32}$/)
        .optional(),
    })
    .optional(),
  /** Starts by itself when its slide (and its click) is reached, and stops when the slide is left. */
  autoplay: z.boolean().default(true),
  loop: z.boolean().default(false),
});

/** A placeholder of a slide layout: shown while editing (click to fill it), never while presenting. */
export const DeckSlot = z.object({
  ...placed,
  type: z.literal("slot"),
  accept: z.enum(["image", "media"]),
});

/**
 * A whiteboard or diagram of the organisation on a slide: shown as a picture taken of it (`image`,
 * an uploaded picture of the deck), taken again after it was changed.
 */
export const DeckBoard = z.object({
  ...placed,
  type: z.literal("board"),
  source: z.enum(["whiteboard", "diagram"]),
  ref: z.uuid(),
  title: z.string().max(200).default(""),
  image: z.string().regex(/^[A-Za-z0-9_-]{16,}\.(jpg|png|webp)$/),
});

export const MAX_TABLE_ROWS = 50;
export const MAX_TABLE_COLUMNS = 20;

/** A table: rows of cells of plain text (line breaks kept), in a box it fills. */
export const DeckTable = z.object({
  ...placed,
  type: z.literal("table"),
  /** Row by row; rows shorter than the longest are shown with empty cells. */
  rows: z
    .array(z.array(z.string().max(2000)).min(1).max(MAX_TABLE_COLUMNS))
    .min(1)
    .max(MAX_TABLE_ROWS),
  /** Shares of the width per column (a PowerPoint table's grid); equal columns when missing. */
  widths: z.array(z.number().finite().positive().max(1_000_000)).max(MAX_TABLE_COLUMNS).optional(),
  /** The first row is the heading row: set off in the accent colour, and always shown when rows come one by one. */
  header: z.boolean().default(true),
  /** Every other row lightly shaded. */
  stripes: z.boolean().default(true),
  fontSize: z.number().min(4).max(2000).default(28),
  color: color.default("#0f172a"),
  accent: color.default("#0ea5e9"),
  /** Presenting: its rows (after the heading row) come one click after another, from `appear` (or the first click) on. */
  build: z.enum(["lines"]).optional(),
});

/** Where the deck's presenter shows on a slide: its live picture plays here while the slide is shown. */
export const DeckAvatar = z.object({
  ...placed,
  type: z.literal("avatar"),
  shape: z.enum(["circle", "rounded"]).default("circle"),
});

export const DeckItem = z.discriminatedUnion("type", [
  DeckFrame,
  DeckText,
  DeckImage,
  DeckShape,
  DeckMedia,
  DeckSlot,
  DeckBoard,
  DeckTable,
  DeckAvatar,
]);
export type DeckItem = z.infer<typeof DeckItem>;
export type DeckFrame = z.infer<typeof DeckFrame>;
export type DeckTable = z.infer<typeof DeckTable>;

/** Plain text of a table: a line per row, cells apart by " | ". */
export const tableText = (t: Pick<DeckTable, "rows">) =>
  t.rows.map((r) => r.map((c) => c.replace(/\s+/g, " ").trim()).join(" | ")).join("\n");

/**
 * The deck's presenter: a talking avatar of HeyGen LiveAvatar, run with the organisation's own key.
 * While presenting it says each slide's script; between slides it answers questions from the slides
 * (never from the speaker notes). Minutes are limited per session and per person and day.
 */
export const DeckPresenter = z.object({
  provider: z.enum(["liveavatar"]).default("liveavatar"),
  avatarId: z.string().trim().min(1).max(200),
  avatarName: z.string().max(200).default(""),
  /** The provider's preview picture, for the editor only: viewers' browsers never load it. */
  previewUrl: z
    .string()
    .max(1000)
    .regex(/^https:\/\/\S+$/)
    .optional(),
  /** The avatar's own voice when null. */
  voiceId: z.string().trim().max(200).nullable().default(null),
  /** Language the presenter speaks and listens in (en, de, …). */
  language: z.string().trim().min(2).max(8).default("en"),
  /** Once a slide's script is said, the presentation moves on by itself (slides without a script wait). */
  autoAdvance: z.boolean().default(true),
  /** Viewers may ask questions, held to talk or typed. */
  questions: z.boolean().default(true),
  maxSessionMinutes: z.number().int().min(1).max(30).default(15),
  /** Per person and day, for this presentation. */
  dailyMinutes: z.number().int().min(1).max(240).default(30),
});
export type DeckPresenter = z.infer<typeof DeckPresenter>;

/** Room for large imported PowerPoint decks: many slides, each with many boxes. */
export const MAX_DECK_ITEMS = 10_000;
export const MAX_DECK_STOPS = 1000;

export const CanvasDeck = z
  .object({
    version: z.literal(1).default(1),
    background: color.default("#ffffff"),
    /** The slide design (template), copied in so the deck looks the same wherever it is shown. */
    design: SlideDesign.optional(),
    /** A talking avatar that presents the slides. */
    presenter: DeckPresenter.optional(),
    /** The slides' read-aloud sounds (the course factory's narration) stay quiet while presenting; they are kept. */
    narrationMuted: z.boolean().optional(),
    /** Drawn in this order: later items are on top. */
    items: z.array(DeckItem).max(MAX_DECK_ITEMS),
    /** The frames the presentation visits, in order; a frame may appear more than once. */
    path: z.array(itemId).max(MAX_DECK_STOPS),
  })
  .refine((d) => new Set(d.items.map((i) => i.id)).size === d.items.length, {
    message: "item ids must be unique",
    path: ["items"],
  })
  .refine((d) => d.path.every((id) => d.items.some((i) => i.id === id && i.type === "frame")), {
    message: "the path may only contain frames of this deck",
    path: ["path"],
  })
  .refine(
    (d) => {
      const frames = new Set(d.items.filter((i) => i.type === "frame").map((i) => i.id));
      return d.items.every(
        (i) =>
          (!i.link || frames.has(i.link)) &&
          (i.type !== "shape" || ((!i.from || frames.has(i.from)) && (!i.to || frames.has(i.to)))),
      );
    },
    { message: "links and connectors must point at frames of this deck", path: ["items"] },
  )
  .refine(
    (d) => {
      const frames = new Set(d.items.filter((i) => i.type === "frame").map((i) => i.id));
      return d.items.every((i) => !i.parent || (i.parent !== i.id && frames.has(i.parent)));
    },
    { message: "an item belongs only to another frame of this deck", path: ["items"] },
  )
  .refine((d) => d.items.every((i) => !i.appear || !i.disappear || i.disappear > i.appear), {
    message: "an item disappears only after it appeared",
    path: ["items"],
  })
  .refine((d) => d.items.every((i) => i.type !== "media" || [i.file, i.asset, i.embed].filter(Boolean).length === 1), {
    message: "a sound or film is a file of the deck, a Studio recording or a video on YouTube or Vimeo",
    path: ["items"],
  })
  .refine(
    (d) => {
      const avatars = d.items.filter((i) => i.type === "avatar");
      return new Set(avatars.map((i) => i.parent ?? i.id)).size === avatars.length;
    },
    { message: "a slide shows the presenter at most once", path: ["items"] },
  );
export type CanvasDeck = z.infer<typeof CanvasDeck>;

/** Text of each PDF page, read in the browser on upload, so search and the AI mentor can use it. */
export const PdfPage = z.object({ text: z.string().max(20_000) });

export const CreatePresentationRequest = z.object({
  kind: PresentationKind,
  title: z.string().trim().min(1).max(200),
  deck: CanvasDeck.optional(),
});
export type CreatePresentationRequest = z.input<typeof CreatePresentationRequest>;

export const UpdatePresentationRequest = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  deck: CanvasDeck.optional(),
  /** PDF only: page count and the text of each page. */
  pages: z.array(PdfPage).max(2000).optional(),
});
export type UpdatePresentationRequest = z.input<typeof UpdatePresentationRequest>;

export interface PresentationUse {
  learningObjectId: string;
  title: string;
  courseId: string;
  courseTitle: string;
}

export interface PresentationSummary {
  id: string;
  kind: PresentationKind;
  title: string;
  /** PDF pages, or frames on the path of a canvas deck. */
  slideCount: number;
  /** A PDF presentation has its file. */
  hasFile: boolean;
  /** The uploaded PDF was made by a model: its uploader said so, or its Content Credentials do (ADR 0362). */
  aiGenerated?: boolean;
  createdBy: string | null;
  updatedAt: string;
  usedIn: PresentationUse[];
  /** What it has, for the icons in the overview. */
  features: PresentationFeatures;
}

// ── What a presentation has (the icons in the overview and the editor) ──

/** What a slide can have. */
export const slideFeatures = ["narration", "script", "notes", "avatar", "media", "clicks", "boards", "ai"] as const;
export type SlideFeature = (typeof slideFeatures)[number];

/** Counts are slides of the path that have it (a frame shown twice counts once). */
export interface PresentationFeatures {
  /** Slides read aloud (the course factory's narration). */
  narration: number;
  narrationMuted: boolean;
  /** A talking avatar presents it live. */
  presenter: boolean;
  script: number;
  notes: number;
  /** Slides with the presenter's place. */
  avatar: number;
  /** Slides with films or sounds of their own (not the narration). */
  media: number;
  clicks: number;
  boards: number;
  /** Slides made or changed by AI. */
  ai: number;
  design: boolean;
  /** Finished avatar videos made from it (Studio jobs). */
  videos: number;
}

/** A read-aloud sound the course factory put on a slide. */
export const isNarration = (i: DeckItem) => i.type === "media" && i.id.startsWith("narration-");

/** What one slide (a frame) of a deck has. */
export function featuresOfSlide(deck: CanvasDeck, frameId: string): SlideFeature[] {
  const f = deck.items.find((i) => i.id === frameId);
  if (!f || f.type !== "frame") return [];
  const on = deck.items.filter((i) => i.parent === frameId);
  const has: Record<SlideFeature, boolean> = {
    narration: on.some(isNarration),
    script: Boolean(f.script?.trim()),
    notes: Boolean(f.notes.trim()),
    avatar: on.some((i) => i.type === "avatar"),
    media: on.some((i) => i.type === "media" && !isNarration(i)),
    clicks: on.some((i) => i.appear || i.disappear || ((i.type === "text" || i.type === "table") && i.build)),
    boards: on.some((i) => i.type === "board"),
    ai: Boolean(f.ai),
  };
  return slideFeatures.filter((k) => has[k]);
}

/** What a presentation has, counted over the slides of its path; `videos` is the avatar videos made from it. */
export function featuresOf(kind: PresentationKind, deck: CanvasDeck | null, videos = 0): PresentationFeatures {
  const counts = Object.fromEntries(slideFeatures.map((k) => [k, 0])) as Record<SlideFeature, number>;
  if (kind === "canvas" && deck)
    for (const id of new Set(deck.path)) for (const k of featuresOfSlide(deck, id)) counts[k] += 1;
  return {
    ...counts,
    narrationMuted: Boolean(deck?.narrationMuted),
    presenter: Boolean(deck?.presenter),
    design: Boolean(deck?.design),
    videos,
  };
}

export interface Presentation extends PresentationSummary {
  deck: CanvasDeck | null;
  pages: { text: string }[];
  /** Signed and short-lived, relative to the API. */
  fileUrl: string | null;
  /** Prefix for the deck's pictures and media: `${imageBase}${item.image}`, `${imageBase}${item.file}`. */
  imageBase: string;
  /** The Studio recordings on its slides, by id: their stream (signed and short-lived) once ready. */
  videos: Record<string, DeckVideo>;
}

// ── The presenter, live (HeyGen LiveAvatar) ─────────────────────────────

/** Whether the viewer can start the presenter now, and for how long. */
export interface PresenterState {
  /** LiveAvatar is connected for the organisation. */
  connected: boolean;
  available: boolean;
  remainingSeconds: number;
  maxSessionSeconds: number;
  /** Set up, but LiveAvatar isn't approved for the presenter yet (ADR 0311): closed, and why. */
  blocked?: LiveBlock | null;
  /** The platform hasn't set up the media server or a relay node yet (PlatformNotSetUp). */
  platformMissing?: boolean;
}

/** Our LiveKit room and relay node for this one session (ADR 0335). */
export type PresenterSession = LiveAvatarSessionView;

export interface DeckVideo {
  title: string | null;
  /** "ready" once it can be played; before, it is still being prepared (or failed). */
  status: string;
  /** While it is prepared: how far (0–100) and the step it is at (e.g. "transcode", "transcript"). */
  progress: number | null;
  step: string | null;
  playbackUrl: string | null;
  posterUrl: string | null;
}

/** The lines of a rich text that come one by one: its paragraphs and headings, and each point of its lists. */
export function richLines(doc: RichNode): number {
  return (doc.content ?? []).reduce(
    (n, b) => n + (b.type === "bulletList" || b.type === "orderedList" ? Math.max(1, b.content?.length ?? 0) : 1),
    0,
  );
}

/** Content of a presentation item in a course. */
export const PresentationContent = z.object({ presentationId: z.uuid() });
export type PresentationContent = z.infer<typeof PresentationContent>;

/**
 * All text of a presentation, for search and the AI mentor. Speaker notes are for trainers: they
 * are only included when asked for (e.g. drafting a video script), never in what learners' AI knows.
 */
/** The deck without speaker notes, for learners. */
export const withoutNotes = (deck: CanvasDeck): CanvasDeck => ({
  ...deck,
  items: deck.items.map((i) => (i.type === "frame" && i.notes ? { ...i, notes: "" } : i)),
});

export function presentationText(
  p: { kind: PresentationKind; deck: CanvasDeck | null; pages: { text: string }[] },
  opts: { notes?: boolean } = {},
): string[] {
  if (p.kind === "pdf") return p.pages.map((x) => x.text.trim()).filter(Boolean);
  if (!p.deck) return [];
  const frames = new Map(p.deck.items.filter((i): i is DeckFrame => i.type === "frame").map((f) => [f.id, f]));
  const out: string[] = [];
  for (const id of new Set(p.deck.path)) {
    const f = frames.get(id);
    if (f) out.push([f.title, f.script ?? "", opts.notes ? f.notes : ""].filter((s) => s.trim()).join("\n"));
  }
  for (const item of p.deck.items) {
    if (item.type !== "text" && item.type !== "table") continue;
    const text = (item.type === "table" ? tableText(item) : item.doc ? richText(item.doc) : item.text).trim();
    if (text) out.push(text);
  }
  return out.filter(Boolean);
}
