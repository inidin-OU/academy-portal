/**
 * A course's presentations under its design (ADR 0595): a deck put under a design, the decks a course shows with
 * whether they show its design and how many other courses show them too, and the request that puts them under it.
 */
import { z } from "zod";
import type { CanvasDeck } from "./presentations";
import { applyDesign, type SlideDesign } from "./slide-designs";

/** The deck under a design: slides of the path without a role become the title slide (the first) and content slides. */
export function deckWithDesign(base: CanvasDeck, design: SlideDesign): CanvasDeck {
  const first = base.path[0];
  const roled: CanvasDeck = {
    ...base,
    items: base.items.map((i) =>
      i.type === "frame" && !i.role && i.shape === "rect" && base.path.includes(i.id)
        ? { ...i, role: i.id === first ? "title" : "content" }
        : i,
    ),
  };
  return applyDesign(roled, design);
}

/** Whether a deck's design is the course's, as it is now: the same design with the same colours, fonts and masters. */
export function showsDesign(deck: Pick<CanvasDeck, "design">, design: SlideDesign): boolean {
  if (!deck.design || deck.design.id !== design.id) return false;
  const { page: _deck, ...a } = deck.design;
  const { page: _course, ...b } = design;
  return JSON.stringify(a) === JSON.stringify(b);
}

/** A canvas presentation a lesson of the course shows. */
export interface CourseDeck {
  id: string;
  title: string;
  /** The design the deck shows now, or null. */
  designId: string | null;
  /** It shows the course's design as it is now. */
  matches: boolean;
  /** How many other courses show it too: putting it under this course's design changes it there as well. */
  otherCourses: number;
}

/** Puts these of the course's presentations under the course's design. */
export const ApplyCourseDesignRequest = z.object({ presentationIds: z.array(z.uuid()).min(1).max(200) });
export type ApplyCourseDesignRequest = z.infer<typeof ApplyCourseDesignRequest>;
