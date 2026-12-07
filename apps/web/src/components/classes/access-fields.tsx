"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ClassAccess, CourseSummary } from "@academy/contracts";
import { Button, Field, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/**
 * Who a class is for (ADR 0085): the organisation's own people, also free learners (who join it
 * themselves, or by enrolling in the course it follows), or invited people only.
 */
export function ClassAccessFields({
  token,
  access,
  courseId,
  onChange,
  disabled,
}: {
  token: string;
  access: ClassAccess;
  courseId: string | null;
  onChange: (v: { access: ClassAccess; courseId: string | null }) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  useEffect(() => {
    let live = true;
    if (access === "public")
      void api.listCourses(token).then(
        (r) => {
          if (live) setCourses(r.courses.filter((c) => c.status !== "archived"));
        },
        () => {},
      );
    return () => {
      live = false;
    };
  }, [token, access]);
  return (
    <div className="space-y-3">
      <Field label={t("classes.access.label")}>
        <Select
          value={access}
          disabled={disabled}
          onChange={(e) =>
            onChange({ access: e.target.value as ClassAccess, courseId: e.target.value === "public" ? courseId : null })
          }
        >
          {(["internal", "public", "private"] as const).map((a) => (
            <option key={a} value={a}>
              {t(`classes.access.${a}`)}
            </option>
          ))}
        </Select>
      </Field>
      <p className="text-xs text-slate-500">{t(`classes.access.${access}Hint`)}</p>
      {access === "public" && (
        <Field label={t("classes.access.course")}>
          <Select
            value={courseId ?? ""}
            disabled={disabled}
            onChange={(e) => onChange({ access, courseId: e.target.value || null })}
          >
            <option value="">{t("classes.access.noCourse")}</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </div>
  );
}

/** The class's Creative Space room: open it, or go there. */
export function ClassCreativeRoom({
  token,
  classId,
  spaceId,
  canOpen,
}: {
  token: string;
  classId: string;
  spaceId: string | null;
  canOpen: boolean;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  if (spaceId)
    return (
      <Link href={`/creative/${spaceId}`} className="inline-flex items-center gap-1 text-sm font-medium text-brand-600">
        {t("classes.creative.open")} →
      </Link>
    );
  if (!canOpen) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError(false);
          void api
            .creative(token)
            .openClassRoom(classId)
            .then(
              (r) => window.location.assign(`/creative/${r.space.id}`),
              () => {
                setError(true);
                setBusy(false);
              },
            );
        }}
      >
        {t("classes.creative.create")}
      </Button>
      {error && <span className="text-sm text-red-600">{t("classes.creative.failed")}</span>}
    </span>
  );
}
