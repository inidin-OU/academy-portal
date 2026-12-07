"use client";

import Link from "next/link";
import type { MentorCitation } from "@academy/contracts";
import { ContentLink } from "@/components/external-link";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { placeLabel } from "@/lib/knowledge-place";
import { formatTime } from "./video-player";
import { AiAnswerIcon, type AiAnswerIconName } from "./ai-answer-icons";

/**
 * The sources of a companion answer as links (ADR 0368): the lesson at its moment, the course, or a
 * document's original with where the passage stands and whether the document was read in part (ADR 0533).
 */

/** Where a citation leads: the lesson (at the moment), the course, or a document's original (null: nowhere to go). */
const citationHref = (c: MentorCitation): string | null =>
  c.kind === "document"
    ? c.link && /^https?:/ //.test(c.link)
      ? c.link
      : null
    : c.learningObjectId
      ? `/learn/${c.courseId}/${c.learningObjectId}${c.startMs !== null ? `?t=${c.startMs}` : ""}`
      : `/courses/${c.courseId}`;

/** A source's kind as a line icon (ADR 0368: controls and labels get icons, not emojis). */
const SOURCE_ICON: Record<MentorCitation["kind"], AiAnswerIconName> = {
  video: "video",
  live_qa: "live",
  document: "document",
  reading: "reading",
  course: "reading",
};

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

/** A source's label: its title, the moment of a video, the place in a document and whether it was read in part (ADR 0533). */
const citationLabel = (c: MentorCitation, t: Translate) => {
  const place = c.kind === "document" ? placeLabel(c.location, t) : null;
  return (
    <span className="inline-flex items-center gap-1">
      <AiAnswerIcon name={SOURCE_ICON[c.kind] ?? "reading"} className="size-3" />
      {c.title}
      {c.startMs !== null ? ` · ${formatTime(c.startMs)}` : ""}
      {place ? ` · ${place}` : ""}
      {c.kind === "document" && c.partial ? (
        <span className="text-amber-700 dark:text-amber-300"> · {t("mentor.sources.partial")}</span>
      ) : null}
    </span>
  );
};

/** Spoken description of a source link: what kind of material it is, and where. */
function citationAria(c: MentorCitation, t: Translate) {
  const at = c.startMs !== null;
  const values = { title: c.title, time: at ? formatTime(c.startMs!) : "" };
  if (c.kind === "video") return t(at ? "mentor.sources.videoAt" : "mentor.sources.video", values);
  if (c.kind === "live_qa") return t(at ? "mentor.sources.liveAt" : "mentor.sources.live", values);
  if (c.kind === "document") {
    const place = placeLabel(c.location, t);
    const said = place ? t("mentor.sources.documentAt", { ...values, place }) : t("mentor.sources.document", values);
    return c.partial ? `${said}. ${t("mentor.sources.partialHint")}` : said;
  }
  return t("mentor.sources.reading", values);
}

/** The tooltip of a document's source: the cited text (or where the original is), and that it was read in part. */
const documentTitle = (c: MentorCitation, t: Translate, fallback: string) =>
  c.partial ? `${fallback}\n\n${t("mentor.sources.partialHint")}` : fallback;

export function Citations({ citations }: { citations: MentorCitation[] }) {
  const { t } = useI18n();
  if (citations.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {citations.map((c, i) => {
        const href = citationHref(c);
        const className =
          "rounded-full border border-brand-100 bg-brand-50 px-2 py-0.5 text-xs text-brand-700 hover:border-brand-500 dark:border-brand-700 dark:bg-brand-700/20 dark:text-brand-100";
        // Originals of documents open in their source (another site); files on a share can only be named.
        if (c.kind === "document") {
          return href ? (
            <ContentLink
              key={i}
              href={href}
              title={documentTitle(c, t, c.citedText)}
              aria-label={citationAria(c, t)}
              className={className}
            >
              {citationLabel(c, t)}
            </ContentLink>
          ) : (
            <span
              key={i}
              title={documentTitle(c, t, c.link ?? c.citedText)}
              aria-label={citationAria(c, t)}
              className={className}
            >
              {citationLabel(c, t)}
            </span>
          );
        }
        return (
          <Link key={i} href={href!} title={c.citedText} aria-label={citationAria(c, t)} className={className}>
            {citationLabel(c, t)}
          </Link>
        );
      })}
    </div>
  );
}
