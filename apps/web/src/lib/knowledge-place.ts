import type { KnowledgeLocation } from "@academy/contracts";
import type { MessageKey } from "@/lib/i18n";

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

/**
 * Where a passage stands in its original, in the reader's language (ADR 0533): "p. 4", "pp. 1–5",
 * "slide 3", "sheet “Prices”, rows 2–7". Null where the format says nothing.
 */
export function placeLabel(at: KnowledgeLocation | null | undefined, t: Translate): string | null {
  if (!at) return null;
  if (at.pages)
    return at.pages[0] === at.pages[1]
      ? t("mentor.sources.page", { n: at.pages[0] })
      : t("mentor.sources.pages", { from: at.pages[0], to: at.pages[1] });
  if (at.slide) return t("mentor.sources.slide", { n: at.slide });
  if (at.sheet !== undefined) {
    const sheet = t("mentor.sources.sheet", { sheet: at.sheet });
    if (!at.rows) return sheet;
    const rows =
      at.rows[0] === at.rows[1]
        ? t("mentor.sources.row", { n: at.rows[0] })
        : t("mentor.sources.rows", { from: at.rows[0], to: at.rows[1] });
    return `${sheet}, ${rows}`;
  }
  return null;
}
