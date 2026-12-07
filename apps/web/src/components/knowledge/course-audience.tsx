"use client";

import { useEffect, useState } from "react";
import type { CourseKnowledgeAudience } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** Who may take a course drafted from knowledge, by the permissions of its sources (ADR 0020). */
export function AudienceSummary({
  audience,
  preview = false,
}: {
  audience: CourseKnowledgeAudience;
  preview?: boolean;
}) {
  const { t } = useI18n();
  const limits = audience.documents.filter(
    (d) => d.classes.length || d.labels.length || (d.known && !d.readers.some((r) => r.kind === "everyone")),
  );
  return (
    <div
      className={`space-y-1 rounded-lg border px-3 py-2 text-sm ${audience.openToAll ? "border-slate-200 dark:border-slate-700" : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"}`}
      data-testid="course-audience"
    >
      <p className="font-medium">{preview ? t("knowledge.audience.previewTitle") : t("knowledge.audience.title")}</p>
      <p>
        {audience.openToAll
          ? t("knowledge.audience.openToAll")
          : t("knowledge.audience.restricted", { people: audience.people, total: audience.total })}
      </p>
      {limits.length > 0 && (
        <ul className="list-disc pl-5 text-xs">
          {limits.map((d) => (
            <li key={d.title}>
              <span className="font-medium">{d.title}</span>
              {": "}
              {[
                d.known && !d.readers.some((r) => r.kind === "everyone")
                  ? d.readers.map((r) => r.name ?? "—").join(", ")
                  : null,
                d.labels.length ? t("knowledge.audience.labels", { names: d.labels.join(", ") }) : null,
                d.classes.length ? t("knowledge.audience.classes", { names: d.classes.join(", ") }) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The audience of a drafted course, for its editor. */
export function CourseAudience({ token, courseId }: { token: string; courseId: string }) {
  const [audience, setAudience] = useState<CourseKnowledgeAudience | null>(null);
  useEffect(() => {
    let live = true;
    api.companyKnowledge.audience(token, courseId).then(
      (a) => live && setAudience(a),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [token, courseId]);
  if (!audience || !audience.documents.length) return null;
  return <AudienceSummary audience={audience} />;
}
