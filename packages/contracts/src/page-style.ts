/**
 * The page part of a design (course designs, ADR 0590): how a course's lesson pages look — the room's ground, the
 * cards lessons sit on, text and headings, the primary colour of buttons and links, the accent, fonts, corners, a
 * pattern or picture behind the room, the title band, quiz answers and code. A slide design that has it styles a
 * course from its first lesson to its last; one without it gets one derived from its slides (`course-designs.ts`).
 */
import { z } from "zod";
import { contrast, inkOn } from "./branding";

const color = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "a colour like #0d9488")
  .transform((v) => v.toLowerCase());

/** Fonts a page may use: stacks of fonts the device already has, or the portal's own Inter, so nothing is fetched. */
export const pageFonts = ["sans", "serif", "rounded", "system", "mono"] as const;
/** One of the fonts a page may use. */
export type PageFont = (typeof pageFonts)[number];
/** The CSS font stack behind each page font. */
export const PAGE_FONTS: Record<PageFont, string> = {
  sans: '"Inter Variable", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif',
  serif: 'Charter, "Bitstream Charter", "Sitka Text", Cambria, Georgia, "Times New Roman", serif',
  rounded: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Quicksand, Nunito, "Segoe UI", sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  mono: 'ui-monospace, "Cascadia Code", "Source Code Pro", Menlo, Consolas, "DejaVu Sans Mono", monospace',
};

/** Patterns drawn behind the room, in the accent's colour. */
export const pagePatterns = ["circles", "dots", "grid", "diagonal"] as const;
/** One of the patterns drawn behind the room. */
export type PagePattern = (typeof pagePatterns)[number];

/** A picture the design stored (as its logos are stored): served to anyone, like organisation logos. */
export const DESIGN_PICTURE = /^\/v1\/slide-design-logos\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{16,}\.(jpg|png|webp)$/;

/**
 * What is behind the room's cards: nothing but the ground, a pattern, or a picture under a veil of the ground's
 * colour (`veil`, its share), so the room stays calm and text never stands on the picture itself.
 */
export const PageBackdrop = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("plain") }),
  z.object({ kind: z.literal("pattern"), pattern: z.enum(pagePatterns) }),
  z.object({
    kind: z.literal("picture"),
    url: z.string().regex(DESIGN_PICTURE),
    veil: z.number().min(0.5).max(0.95).default(0.82),
  }),
]);
export type PageBackdrop = z.infer<typeof PageBackdrop>;

/** Text must reach this against what it stands on (WCAG AA, as the organisation's own look, ADR 0403). */
export const PAGE_CONTRAST = 4.5;

const PageFields = z.object({
  /** The room behind the cards. */
  ground: color,
  /** The cards lessons, quizzes and panels sit on. */
  surface: color,
  /** Text, headings, and the thin lines between parts. */
  text: color,
  heading: color,
  line: color,
  /** Buttons, links, the chosen answer. */
  primary: color,
  /** Progress, highlights, the active tab: the design's accent. */
  accent: color,
  font: z.enum(pageFonts).default("sans"),
  headingFont: z.enum(pageFonts).default("sans"),
  corners: z.enum(["square", "soft", "round"]).default("round"),
  /** Cards: flat (no line, no shadow), with a line, or with a line and a soft shadow. */
  cards: z.enum(["flat", "line", "shadow"]).default("shadow"),
  backdrop: PageBackdrop.default({ kind: "plain" }),
  /** The lesson's header as a band in the heading colour. */
  band: z.boolean().default(false),
  /** Quiz answers: cards in a column, tiles side by side, or a plain list. */
  answers: z.enum(["cards", "tiles", "list"]).default("cards"),
  /** Code blocks: dark or light. */
  code: z.enum(["dark", "light"]).default("dark"),
});

/** What a page style fails: the field, a code naming the pair that doesn't read, and a message (empty: it reads). */
export function pageProblems(p: Pick<PageStyle, "ground" | "surface" | "text" | "heading" | "primary" | "accent">) {
  const problems: { path: string; code: string; message: string }[] = [];
  const need = (path: string, code: string, a: string, b: string, what: string) => {
    if (contrast(a, b) < PAGE_CONTRAST)
      problems.push({
        path,
        code,
        message: `${what} must reach ${PAGE_CONTRAST}:1 (now ${contrast(a, b).toFixed(1)}:1)`,
      });
  };
  need("text", "text", p.text, p.surface, "text on the cards");
  need("text", "textOnGround", p.text, p.ground, "text on the ground");
  need("heading", "heading", p.heading, p.surface, "headings on the cards");
  need("primary", "primary", p.primary, p.surface, "links on the cards");
  // Buttons carry white text everywhere in the portal (as the organisation's primary colour must, ADR 0403).
  need("primary", "button", "#ffffff", p.primary, "white button text on the primary colour");
  need("accent", "accent", inkOn(p.accent), p.accent, "text on the accent");
  return problems;
}

/** A design's page part; its colours are checked so text stays readable everywhere it stands. */
export const PageStyle = PageFields.superRefine((p, ctx) => {
  for (const { path, message } of pageProblems(p)) ctx.addIssue({ code: "custom", path: [path], message });
});
export type PageStyle = z.infer<typeof PageStyle>;
/** A page part as it is sent, before its defaults are filled in. */
export type PageStyleInput = z.input<typeof PageStyle>;
