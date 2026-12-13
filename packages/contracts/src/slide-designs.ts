// Slide designs (ADR 0136): the Academy's and organisations' looks for presentations, and for courses (ADR 0590).
import { z } from "zod";
import type { CanvasDeck } from "./presentations";
import { PageStyle, type PageStyleInput } from "./page-style";

/**
 * Slide designs (templates): what a design draws behind a slide's own content (a ground, bands,
 * shapes, the logo, a footer) and where the layouts put titles and text, in which colours. A deck
 * keeps a copy of its design, so it looks the same wherever it is shown. Slides with a role (title
 * or content slide) get it; other frames (mind maps, older decks) are drawn as before.
 *
 * Places and sizes are shares of the slide (0..1, a little beyond to bleed off the edge), so a
 * design fits any slide size.
 */
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "a colour like #0d9488");
const share = z.number().finite().min(-2).max(3);
const extent = z.number().finite().min(0).max(4);
const area = { x: share, y: share, w: extent, h: extent };
export const DesignArea = z.object(area);
export type DesignArea = z.infer<typeof DesignArea>;

const corner = z.number().min(0).max(1);

export const DesignShape = z.discriminatedUnion("type", [
  /** A rectangle; a corner of 1 rounds it fully (a quarter ellipse filling the box). Order: top left, top right, bottom right, bottom left. */
  z.object({
    type: z.literal("rect"),
    ...area,
    fill: color,
    corners: z.tuple([corner, corner, corner, corner]).optional(),
  }),
  /** An ellipse, filled or as a ring; `line` is the ring's width as a share of the slide's height. */
  z.object({
    type: z.literal("ellipse"),
    ...area,
    fill: color.nullable(),
    stroke: color.nullable(),
    line: z.number().min(0).max(1).default(0),
  }),
  /** The design's logo, fitted into the box; on a plate of colour where the ground would hide it. */
  z.object({
    type: z.literal("logo"),
    ...area,
    align: z.enum(["left", "center", "right"]).default("left"),
    plate: color.nullable().default(null),
  }),
  /** A line of text filled in on each slide: the design's footer, the presentation's title or the slide's number. */
  z.object({
    type: z.literal("text"),
    ...area,
    text: z.enum(["footer", "deck", "number"]),
    /** Font size as a share of the slide's height. */
    size: z.number().min(0.005).max(0.3),
    color,
    bold: z.boolean().default(false),
    align: z.enum(["left", "center", "right"]).default("left"),
  }),
]);
export type DesignShape = z.infer<typeof DesignShape>;

export const DesignMaster = z.object({
  fill: color,
  shapes: z.array(DesignShape).max(40),
  /** Colour of titles, and of other text. */
  heading: color,
  text: color,
  /** Titles and subtitles of title slides: centred or flush left. */
  align: z.enum(["left", "center"]).default("center"),
  /** Where the layouts put their boxes. */
  body: DesignArea,
  /** Where the title of a content slide goes, when the design has a place of its own for it (a band); else it heads the body. */
  title: DesignArea.optional(),
});
export type DesignMaster = z.infer<typeof DesignMaster>;

/** The logos a design can show: the Academy's, or one an organisation stored for its designs. */
export const DESIGN_LOGO = /^(academy|\/v1\/slide-design-logos\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{16,}\.(jpg|png|webp))$/;

export const slideRoles = ["title", "content"] as const;
export type SlideRole = (typeof slideRoles)[number];

/** A design: its slide masters, colours, logo and footer, and the page part courses show (ADR 0590). */
export const SlideDesign = z.object({
  /** A built-in design's name, or the id of an organisation's own one. */
  id: z.string().min(1).max(64),
  name: z.string().max(100).default(""),
  /** "academy": the Academy's logo; an organisation's own as the address it was stored at; null: none. */
  logo: z.string().regex(DESIGN_LOGO).nullable().default(null),
  footer: z.string().max(200).default(""),
  /** Accent of tables and highlights. */
  accent: color,
  title: DesignMaster,
  content: DesignMaster,
  /** How a course in this design looks beyond its slides (ADR 0590); without it, one is derived from the slides. */
  page: PageStyle.optional(),
});
export type SlideDesign = z.infer<typeof SlideDesign>;
export type SlideDesignInput = z.input<typeof SlideDesign>;

// ── The Academy's own designs ───────────────────────────────────────────

const NAVY = "#1a3865";
const NAVY_MID = "#2f5f9e";
const TURQUOISE = "#1fb5b0";
const MINT = "#c9efec";
const ICE = "#dbe5f3";
const GROUND = "#f6f9fc";
const INK = "#1b2a44";
const GREY = "#5a6a84";
/** The built-in designs' footer: {product} and {website} are the operator's (ADR 0269), filled in where a slide is drawn. */
const FOOTER = "{product} · {website}";

/** Logo, presentation title and slide number along the bottom of a content slide. */
const footerLine = (numberColor: string): DesignShape[] => [
  { type: "logo", x: 0.056, y: 0.918, w: 0.14, h: 0.05, align: "left", plate: null },
  {
    type: "text",
    x: 0.25,
    y: 0.928,
    w: 0.5,
    h: 0.04,
    text: "deck",
    size: 0.021,
    color: GREY,
    bold: false,
    align: "center",
  },
  {
    type: "text",
    x: 0.8,
    y: 0.928,
    w: 0.144,
    h: 0.04,
    text: "number",
    size: 0.022,
    color: numberColor,
    bold: true,
    align: "right",
  },
];

/** Navy's pages: the platform's own look, white cards on a light ground. */
const NAVY_PAGE: PageStyleInput = {
  ground: "#f4f7fb",
  surface: "#ffffff",
  text: "#142c50",
  heading: NAVY,
  line: "#e1e8f3",
  primary: NAVY,
  accent: TURQUOISE,
};
/** Clear's pages: white throughout, cards marked by a line, softer corners. */
const CLEAR_PAGE: PageStyleInput = {
  ground: "#ffffff",
  surface: "#ffffff",
  text: INK,
  heading: NAVY,
  line: "#e2e9f2",
  primary: NAVY,
  accent: TURQUOISE,
  corners: "soft",
  cards: "line",
};
/** Light's pages: the light ground with turquoise circles, and the lesson's title on a navy band. */
const LIGHT_PAGE: PageStyleInput = {
  ground: GROUND,
  surface: "#ffffff",
  text: INK,
  heading: NAVY,
  line: ICE,
  primary: NAVY,
  accent: TURQUOISE,
  backdrop: { kind: "pattern", pattern: "circles" },
  band: true,
};

export const academyDesignIds = ["academy-navy", "academy-clear", "academy-light"] as const;
export type AcademyDesignId = (typeof academyDesignIds)[number];
/** The design new presentations get when neither the person nor the organisation chose one. */
export const DEFAULT_SLIDE_DESIGN: AcademyDesignId = "academy-navy";

const academy: Record<AcademyDesignId, SlideDesignInput> = {
  // B: a navy title slide with turquoise circles, content slides under a navy band.
  "academy-navy": {
    id: "academy-navy",
    page: NAVY_PAGE,
    name: "Navy",
    logo: "academy",
    footer: FOOTER,
    accent: TURQUOISE,
    title: {
      fill: NAVY,
      shapes: [
        { type: "ellipse", x: 0.8, y: -0.17, w: 0.406, h: 0.722, fill: null, stroke: TURQUOISE, line: 0.062 },
        { type: "ellipse", x: 0.8, y: 0.75, w: 0.172, h: 0.305, fill: NAVY_MID, stroke: null },
        { type: "logo", x: 0.056, y: 0.078, w: 0.2, h: 0.1, align: "left", plate: "#ffffff" },
        {
          type: "text",
          x: 0.056,
          y: 0.86,
          w: 0.62,
          h: 0.05,
          text: "footer",
          size: 0.024,
          color: "#b9cbe6",
          align: "left",
        },
      ],
      heading: "#ffffff",
      text: ICE,
      align: "left",
      body: { x: 0.056, y: 0.2, w: 0.66, h: 0.62 },
    },
    content: {
      fill: GROUND,
      shapes: [{ type: "rect", x: 0, y: 0, w: 1, h: 0.178, fill: NAVY }, ...footerLine(NAVY)],
      heading: "#ffffff",
      text: INK,
      body: { x: 0.056, y: 0.22, w: 0.888, h: 0.67 },
      title: { x: 0.056, y: 0.035, w: 0.72, h: 0.11 },
    },
  },
  // A: white slides, a navy footer band on the title slide, a turquoise stroke under titles.
  "academy-clear": {
    id: "academy-clear",
    page: CLEAR_PAGE,
    name: "Clear",
    logo: "academy",
    footer: FOOTER,
    accent: TURQUOISE,
    title: {
      fill: "#ffffff",
      shapes: [
        { type: "logo", x: 0.056, y: 0.067, w: 0.22, h: 0.085, align: "left", plate: null },
        { type: "rect", x: 0.056, y: 0.548, w: 0.075, h: 0.009, fill: TURQUOISE, corners: [1, 1, 1, 1] },
        { type: "rect", x: 0, y: 0.9, w: 1, h: 0.1, fill: NAVY },
        {
          type: "text",
          x: 0.056,
          y: 0.927,
          w: 0.888,
          h: 0.05,
          text: "footer",
          size: 0.022,
          color: ICE,
          align: "right",
        },
      ],
      heading: NAVY,
      text: "#475670",
      align: "left",
      body: { x: 0.056, y: 0.2, w: 0.8, h: 0.65 },
    },
    content: {
      fill: "#ffffff",
      shapes: [
        { type: "rect", x: 0.056, y: 0.212, w: 0.056, h: 0.007, fill: TURQUOISE, corners: [1, 1, 1, 1] },
        { type: "rect", x: 0.056, y: 0.9, w: 0.888, h: 0.0015, fill: "#e2e9f2" },
        ...footerLine(NAVY),
      ],
      heading: NAVY,
      text: INK,
      body: { x: 0.056, y: 0.25, w: 0.888, h: 0.62 },
      title: { x: 0.056, y: 0.07, w: 0.76, h: 0.13 },
    },
  },
  // C: a light ground, a pattern of quarter circles on the title slide and a turquoise corner on content slides.
  "academy-light": {
    id: "academy-light",
    page: LIGHT_PAGE,
    name: "Light",
    logo: "academy",
    footer: FOOTER,
    accent: TURQUOISE,
    title: {
      fill: GROUND,
      shapes: [
        { type: "rect", x: 0.641, y: 0, w: 0.18, h: 0.334, fill: TURQUOISE, corners: [0, 0, 0, 1] },
        { type: "rect", x: 0.82, y: 0, w: 0.18, h: 0.334, fill: NAVY },
        { type: "rect", x: 0.641, y: 0.333, w: 0.18, h: 0.334, fill: NAVY, corners: [0, 1, 0, 0] },
        { type: "rect", x: 0.82, y: 0.333, w: 0.18, h: 0.334, fill: MINT, corners: [1, 0, 0, 0] },
        { type: "rect", x: 0.641, y: 0.666, w: 0.18, h: 0.334, fill: ICE, corners: [1, 0, 0, 1] },
        { type: "rect", x: 0.82, y: 0.666, w: 0.18, h: 0.334, fill: TURQUOISE, corners: [1, 0, 0, 0] },
        { type: "logo", x: 0.056, y: 0.078, w: 0.22, h: 0.085, align: "left", plate: null },
        { type: "text", x: 0.056, y: 0.88, w: 0.55, h: 0.045, text: "footer", size: 0.022, color: GREY, align: "left" },
      ],
      heading: NAVY,
      text: "#475670",
      align: "left",
      body: { x: 0.056, y: 0.2, w: 0.53, h: 0.62 },
    },
    content: {
      fill: GROUND,
      shapes: [
        { type: "rect", x: 0.906, y: 0, w: 0.094, h: 0.167, fill: TURQUOISE, corners: [0, 0, 0, 1] },
        ...footerLine(NAVY),
      ],
      heading: NAVY,
      text: INK,
      body: { x: 0.056, y: 0.25, w: 0.888, h: 0.62 },
      title: { x: 0.056, y: 0.07, w: 0.8, h: 0.13 },
    },
  },
};

export const isAcademyDesign = (id: string): id is AcademyDesignId =>
  (academyDesignIds as readonly string[]).includes(id);

/** One of the Academy's designs, complete. */
export const academyDesign = (id: AcademyDesignId): SlideDesign => SlideDesign.parse(academy[id]);

// ── Placing boxes under a design ────────────────────────────────────────

/** The part of a slide where content-slide layouts put their text and pictures, when the design has a place of its own for the title. */
const BODY_FROM = { x: 0.05, y: 0.26, w: 0.9, h: 0.68 };

/**
 * Where a box given as shares of a whole slide goes under a design's master: a content slide's
 * title into the title place (if the design has one), everything else into the body, scaled.
 */
export function placeUnder(master: DesignMaster, box: DesignArea, isTitle: boolean): DesignArea {
  if (master.title && isTitle) return master.title;
  const from = master.title ? BODY_FROM : { x: 0, y: 0, w: 1, h: 1 };
  const to = master.body;
  const x = to.x + ((box.x - from.x) / from.w) * to.w;
  const y = to.y + ((box.y - from.y) / from.h) * to.h;
  const h = (box.h / from.h) * to.h;
  // Nothing reaches up into the title's place: a box that would starts at the body's top.
  const top = Math.max(y, to.y);
  return { x, y: top, w: (box.w / from.w) * to.w, h: Math.max(0.02, y + h - top) };
}

// ── Choosing a design ───────────────────────────────────────────────────

/** The designs someone can pick for new presentations, and which one new ones get. */
export interface SlideDesignChoices {
  /** The Academy's designs, then the organisation's own (`isAcademyDesign` tells them apart). */
  designs: SlideDesign[];
  /** What new presentations get: the person's choice, else the organisation's, else the Academy's default. */
  current: string;
  mine: string | null;
  organisation: string | null;
  /** May set the organisation's default and make, change and delete its own designs. */
  canManage: boolean;
}

/** An organisation's own design, new or changed (its id comes from the address, or is given on creation). */
export const SaveSlideDesignRequest = z.object({
  design: SlideDesign.extend({ name: z.string().trim().min(1).max(100) }),
});
export type SaveSlideDesignRequest = z.input<typeof SaveSlideDesignRequest>;

/** A default design: an id from the choices, or null to follow the next one up. */
export const SetSlideDesignRequest = z.object({ design: z.string().min(1).max(64).nullable() });
export type SetSlideDesignRequest = z.infer<typeof SetSlideDesignRequest>;

/**
 * Puts a deck under another design: the design is copied in, slides with a role take the design's
 * ground again, and text in the old design's colours takes the new design's colours.
 */
export function applyDesign(deck: CanvasDeck, design: SlideDesign): CanvasDeck {
  const old = deck.design;
  const roles = new Map(deck.items.flatMap((i) => (i.type === "frame" && i.role ? [[i.id, i.role] as const] : [])));
  const items = deck.items.map((i) => {
    if (i.type === "frame") return i.role ? { ...i, fill: null } : i;
    const role = i.parent ? roles.get(i.parent) : undefined;
    if (!old || !role) return i;
    if (i.type === "text")
      return {
        ...i,
        color:
          i.color === old[role].heading
            ? design[role].heading
            : i.color === old[role].text
              ? design[role].text
              : i.color,
      };
    if (i.type === "table")
      return {
        ...i,
        accent: i.accent === old.accent ? design.accent : i.accent,
        color: i.color === old[role].text ? design[role].text : i.color,
      };
    return i;
  });
  return { ...deck, design, items };
}
