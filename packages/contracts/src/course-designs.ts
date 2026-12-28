/**
 * Course designs (ADR 0590): a course takes one design for all its lessons — the slide design its presentations
 * use, with the page part (`page-style.ts`) its reading texts, quizzes and the lesson room use. This file derives a
 * page part for designs that have none, turns a page part into the CSS variables the lesson room draws with, and
 * holds the requests that choose a course's design and an organisation's default.
 */
import { z } from "zod";
import { brandPalette, contrast, inkOn, mix } from "./branding";
import { codeLook } from "./code-schemes";
import { PAGE_CONTRAST, PAGE_FONTS, PageStyle, type PageBackdrop, type PageStyleInput } from "./page-style";
import { academyDesign, DEFAULT_SLIDE_DESIGN, type SlideDesign } from "./slide-designs";

/** `hex`, moved toward `to` step by step until it reaches `ratio` against `bg` (or as far as it goes). */
function reach(hex: string, bg: string, ratio: number, to: string): string {
  let c = hex;
  for (let i = 0; contrast(c, bg) < ratio && i < 40; i++) c = mix(c, to, 0.92);
  return c;
}

/** The first of `colours` that reads on `bg`, else the ink that does. */
const readable = (bg: string, ...colours: string[]) =>
  colours.find((c) => contrast(c, bg) >= PAGE_CONTRAST) ?? inkOn(bg);

/**
 * A page part for a design that has none (older and imported designs), from its content slides: their ground as the
 * cards, their text and heading where they read on it, the title slide's colour (often the brand's) as the primary.
 */
export function derivedPage(design: SlideDesign): PageStyle {
  const surface = design.content.fill;
  const text = readable(surface, design.content.text);
  const heading = readable(surface, design.content.heading, text);
  const page: PageStyleInput = {
    ground: mix(text, surface, 0.04),
    surface,
    text,
    heading,
    line: mix(text, surface, 0.12),
    primary:
      [design.title.fill, heading, text, design.accent].find(
        (c) => contrast(c, surface) >= PAGE_CONTRAST && contrast(c, "#ffffff") >= PAGE_CONTRAST,
      ) ?? "#1a3865",
    accent: design.accent,
  };
  const checked = PageStyle.safeParse(page);
  // A design whose colours can't be made to read keeps its accent on the Academy's own pages.
  return checked.success
    ? checked.data
    : PageStyle.parse({ ...academyDesign(DEFAULT_SLIDE_DESIGN).page, accent: "#1fb5b0" });
}

/** A design's page part: its own, or the one derived from its slides. */
export const pageOf = (design: SlideDesign): PageStyle => design.page ?? derivedPage(design);

/** A design with its page part filled in, as courses keep and show it. */
export const withPage = (design: SlideDesign): SlideDesign => ({ ...design, page: pageOf(design) });

const RADIUS = { square: "4px", soft: "12px", round: "20px" } as const;

/** `hex` as rgb() with an alpha, for veils and patterns. */
function rgba(hex: string, alpha: number): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r} ${g} ${b} / ${alpha})`;
}

/** What is drawn behind the room: a pattern in the accent, or the picture under a veil of the ground. */
function backdropOf(b: PageBackdrop, page: PageStyle, apiUrl: string): { image: string; size: string } | null {
  if (b.kind === "plain") return null;
  if (b.kind === "picture") {
    const veil = rgba(page.ground, b.veil);
    return { image: `linear-gradient(${veil}, ${veil}), url("${apiUrl}${b.url}")`, size: "cover" };
  }
  const soft = rgba(page.accent, 0.14);
  const faint = rgba(page.accent, 0.08);
  switch (b.pattern) {
    case "circles":
      return {
        image: `radial-gradient(circle at 100% 0, ${soft} 0 18%, transparent 18.2%), radial-gradient(circle at 0 100%, ${faint} 0 24%, transparent 24.2%)`,
        size: "cover",
      };
    case "dots":
      return { image: `radial-gradient(${soft} 1.5px, transparent 1.6px)`, size: "22px 22px" };
    case "grid":
      return {
        image: `linear-gradient(${faint} 1px, transparent 1px), linear-gradient(90deg, ${faint} 1px, transparent 1px)`,
        size: "32px 32px",
      };
    case "diagonal":
      return {
        image: `repeating-linear-gradient(135deg, ${faint} 0 2px, transparent 2px 18px)`,
        size: "auto",
      };
  }
}

/** The lesson's header: on the cards' colours, or (`band`) on a band in the heading colour with text that reads. */
function headOf(page: PageStyle): Record<string, string> {
  if (!page.band)
    return {
      "--course-head": page.surface,
      "--course-head-fg": page.text,
      "--course-head-muted": reach(mix(page.text, page.surface, 0.66), page.surface, PAGE_CONTRAST, page.text),
      "--course-head-line": page.line,
    };
  const fg = inkOn(page.heading);
  return {
    "--course-head": page.heading,
    "--course-head-fg": fg,
    "--course-head-muted": reach(mix(fg, page.heading, 0.78), page.heading, PAGE_CONTRAST, fg),
    "--course-head-line": page.heading,
  };
}

/** How quiz answers stand (ADR 0594): one column of cards, tiles side by side, or a tight list. */
const ANSWERS: Record<PageStyle["answers"], Record<string, string>> = {
  cards: {
    "--course-answer-columns": "minmax(0, 1fr)",
    "--course-answer-gap": "0.5rem",
    "--course-answer-radius": "0.75rem",
  },
  tiles: {
    "--course-answer-columns": "repeat(auto-fill, minmax(min(100%, 14rem), 1fr))",
    "--course-answer-gap": "0.75rem",
    "--course-answer-radius": "0.75rem",
  },
  list: {
    "--course-answer-columns": "minmax(0, 1fr)",
    "--course-answer-gap": "0.25rem",
    "--course-answer-radius": "0.375rem",
  },
};

/**
 * The CSS variables a lesson room in this design gets (the tokens of globals.css): the page's colours and the
 * shades derived from them, the brand and turquoise scales from its primary and accent (so buttons and highlights
 * follow), fonts, corners, cards and what is behind the room. Picture addresses are the API's (`apiUrl`).
 */
export function pageLook(page: PageStyle, apiUrl = ""): Record<string, string> {
  const { surface, text } = page;
  const vars: Record<string, string> = {
    ...brandPalette({
      enabled: true,
      primaryColor: page.primary,
      accentColor: page.accent,
      navColor: null,
      headerColor: null,
    }),
    "--course-ground": page.ground,
    "--course-surface": surface,
    "--course-line": page.line,
    "--course-card-line": page.cards === "flat" ? "transparent" : page.line,
    "--course-text": text,
    "--course-text-soft": reach(mix(text, surface, 0.82), surface, PAGE_CONTRAST, text),
    "--course-muted": reach(mix(text, surface, 0.66), surface, PAGE_CONTRAST, text),
    "--course-faint": mix(text, surface, 0.4),
    "--course-heading": page.heading,
    "--course-on-heading": inkOn(page.heading),
    "--course-soft": mix(page.primary, surface, 0.07),
    "--course-soft-hover": mix(page.primary, surface, 0.15),
    "--course-on-accent": inkOn(page.accent),
    ...headOf(page),
    "--course-radius": RADIUS[page.corners],
    "--course-font": PAGE_FONTS[page.font],
    "--course-heading-font": PAGE_FONTS[page.headingFont],
    // Quiz answers as cards, tiles side by side or a plain list (ADR 0594).
    ...ANSWERS[page.answers],
    // Code blocks in the design's scheme (ADR 0592).
    ...codeLook(page.code),
  };
  if (page.cards !== "shadow") for (const s of ["", "-panel", "-bar"]) vars[`--course-shadow${s}`] = "none";
  const backdrop = backdropOf(page.backdrop, page, apiUrl);
  if (backdrop) Object.assign(vars, { "--course-backdrop": backdrop.image, "--course-backdrop-size": backdrop.size });
  return vars;
}

/** Where a course's design comes from: its own choice, the organisation's default, or the Academy's default. */
export type CourseDesignSource = "course" | "organisation" | "academy";

/** The design a course shows, with where it comes from; its page part is always filled in. */
export interface CourseDesignView {
  design: SlideDesign;
  /**
   * The lesson pages' look, worked out (ADR 0600): colours, fonts, corners, backdrop. For clients that draw lessons
   * themselves, such as the learning app, so they need not know how a design holds it.
   */
  page: PageStyle;
  from: CourseDesignSource;
  /** The design the course chose (an id), or null when it follows the organisation. */
  choice: string | null;
  /** The organisation set one design for all its courses: a course's own choice is not used. */
  locked: boolean;
  /** The chosen design changed since the course took its copy (only for the course's own choice). */
  stale?: boolean;
}

/** A course's design: a design's id, or null to follow the organisation's default. */
export const SetCourseDesignRequest = z.object({ design: z.string().min(1).max(64).nullable() });
export type SetCourseDesignRequest = z.infer<typeof SetCourseDesignRequest>;

/** The organisation's default design for courses, and whether every course must use it. */
export const SetOrganisationCourseDesignRequest = z.object({
  design: z.string().min(1).max(64).nullable(),
  locked: z.boolean().default(false),
});
export type SetOrganisationCourseDesignRequest = z.input<typeof SetOrganisationCourseDesignRequest>;

/** The organisation's course design setting, as administrators see it. */
export interface OrganisationCourseDesign {
  design: string | null;
  locked: boolean;
}
