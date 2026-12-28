// The words a new deck starts with: its topic on the title slide, slide names and the layouts' placeholders.
import type { I18n } from "@/lib/i18n";

/** The labels `templateDeck` fills a new deck with, in the reader's language. */
export function deckLabels(t: I18n["t"], topic: string) {
  return {
    topic,
    branch: (n: number) => t("studio.presentations.create.branch", { n }),
    slide: (n: number) => t("studio.presentations.path.untitled", { n }),
    layout: {
      title: topic,
      subtitle: t("studio.presentations.layouts.subtitlePlaceholder"),
      text: t("studio.presentations.layouts.textPlaceholder"),
      caption: t("studio.presentations.layouts.captionPlaceholder"),
      quote: t("studio.presentations.layouts.quotePlaceholder"),
    },
  };
}
