"use client";
/**
 * What a question shows above its words (ADR 0594): a lesson picture with its description, a code example highlighted
 * as in lesson texts, or a diagram of the organisation, framed in the course design.
 */
import type { QuestionMedia } from "@academy/contracts";
import { CodeBlock } from "@/components/code-block";
import { DiagramView } from "@/components/diagram/diagram-view";
import { ProxiedImage } from "@/components/signed-in-media";
import { API_URL } from "@/lib/api-base";

/** The question's picture, code or diagram. */
export function QuestionMediaView({ media }: { media: QuestionMedia }) {
  if (media.kind === "code") return <CodeBlock code={media.code} language={media.language || undefined} />;
  if (media.kind === "diagram")
    return (
      <div className="h-72 overflow-hidden rounded-course border border-course-line sm:h-96">
        <DiagramView diagramId={media.diagramId} className="size-full" />
      </div>
    );
  return (
    <ProxiedImage
      src={`${API_URL}${media.url}`}
      alt={media.alt}
      markAi
      className="mx-auto max-h-80 max-w-full rounded-course border border-course-line object-contain"
    />
  );
}
