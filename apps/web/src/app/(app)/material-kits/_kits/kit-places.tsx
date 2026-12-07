"use client";

/** Where one kit is used and where it can still go; a part of its own as it keeps its own choice and open card. */

import Link from "next/link";
import { useState } from "react";
import { type Kit, type KitPackageCounts, type KitPlace, type KitPlaces } from "@academy/contracts";
import { Badge, Button, Field, Select } from "@/components/ui";
import { CourseKitCard } from "@/components/course-kit";
import { useI18n } from "@/lib/i18n";

const countsText = (t: ReturnType<typeof useI18n>["t"], people: number, c: KitPackageCounts) =>
  t("creative.kits.placeCounts", { people, open: c.open, sent: c.sent, received: c.received, problem: c.problem });

/** Where a kit is used, with its packages, and where it can still go: a course, or a project of a room I teach. */
export function KitPlacesOf({
  kit,
  places,
  busy,
  token,
  reload,
  place,
}: {
  kit: Kit;
  places: KitPlaces;
  busy: boolean;
  token: string;
  reload: () => void;
  place: (attach: boolean, where: KitPlace) => Promise<void>;
}) {
  const { t } = useI18n();
  const [target, setTarget] = useState(""),
    [shipping, setShipping] = useState<string | null>(null);
  const courses = places.courses.filter((c) => c.kitId === kit.id),
    projects = places.projects.filter((p) => p.kitId === kit.id);
  const freeCourses = places.courses.filter((c) => c.kitId !== kit.id),
    freeProjects = places.projects.filter((p) => p.kitId !== kit.id);
  const where = (value: string): KitPlace => {
    const [kind, a, b] = value.split(":");
    return kind === "course" ? { courseId: a } : { spaceId: a, projectId: b };
  };
  const newer = (number: number | null) => number !== null && number !== kit.current.number;
  // A list participants get themselves has no packages to count or send (ADR 0199).
  const self = kit.current.delivery === "self";
  const counts = (people: number, c: KitPackageCounts) =>
    self ? t("creative.kits.selfPlace", { people }) : countsText(t, people, c);
  return (
    <div className="space-y-2 border-t border-slate-100 pt-2 dark:border-slate-800">
      <h3 className="text-sm font-semibold">{t("creative.kits.placesTitle")}</h3>
      {!courses.length && !projects.length && <p className="text-xs text-slate-500">{t("creative.kits.notUsed")}</p>}
      <ul className="space-y-3 text-sm">
        {courses.map((c) => (
          <li key={c.id} className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge>{t("creative.kits.course")}</Badge>
              <Link href={`/author/${c.id}`} className="font-medium text-brand-600">
                {c.title}
              </Link>
              {newer(c.number) && <Badge tone="amber">{t("creative.kits.version", { n: c.number! })}</Badge>}
            </div>
            <p className="text-xs text-slate-500">{counts(c.participants, c.packages)}</p>
            {!kit.archived && (
              <div className="flex flex-wrap gap-2">
                {!self && (
                  <Button variant="secondary" onClick={() => setShipping(shipping === c.id ? null : c.id)}>
                    {t(shipping === c.id ? "creative.kits.hideShipping" : "creative.kits.shippingOpen")}
                  </Button>
                )}
                {newer(c.number) && (
                  <Button variant="ghost" disabled={busy} onClick={() => void place(true, { courseId: c.id })}>
                    {t("creative.kits.useCurrent", { n: kit.current.number })}
                  </Button>
                )}
                <Button variant="ghost" disabled={busy} onClick={() => void place(false, { courseId: c.id })}>
                  {t("creative.kits.detach")}
                </Button>
              </div>
            )}
            {shipping === c.id && <CourseKitCard token={token} courseId={c.id} shipping onChanged={reload} />}
          </li>
        ))}
        {projects.map((p) => (
          <li key={p.projectId} className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge>{t("creative.kits.project")}</Badge>
              <Link href={`/creative/${p.spaceId}`} className="font-medium text-brand-600">
                {p.spaceTitle} · {p.projectTitle}
              </Link>
              {newer(p.number) && <Badge tone="amber">{t("creative.kits.version", { n: p.number! })}</Badge>}
            </div>
            <p className="text-xs text-slate-500">
              {counts(p.participants, p.packages)} · {t("creative.kits.inRoom")}
            </p>
            {!kit.archived && (
              <div className="flex flex-wrap gap-2">
                {newer(p.number) && (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void place(true, { spaceId: p.spaceId, projectId: p.projectId })}
                  >
                    {t("creative.kits.useCurrent", { n: kit.current.number })}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void place(false, { spaceId: p.spaceId, projectId: p.projectId })}
                >
                  {t("creative.kits.detach")}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {!kit.archived && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (target) void place(true, where(target)).then(() => setTarget(""));
          }}
        >
          <Field label={t("creative.kits.attachTo")}>
            <Select value={target} disabled={busy} onChange={(e) => setTarget(e.target.value)}>
              <option value="">{t("creative.kits.choosePlace")}</option>
              {freeCourses.length > 0 && (
                <optgroup label={t("creative.kits.courses")}>
                  {freeCourses.map((c) => (
                    <option key={c.id} value={`course:${c.id}`}>
                      {c.title}
                      {c.kitId ? " · " + t("creative.kits.replaces") : ""}
                    </option>
                  ))}
                </optgroup>
              )}
              {freeProjects.length > 0 && (
                <optgroup label={t("creative.kits.projects")}>
                  {freeProjects.map((p) => (
                    <option key={p.projectId} value={`project:${p.spaceId}:${p.projectId}`}>
                      {p.spaceTitle} · {p.projectTitle}
                      {p.kitId ? " · " + t("creative.kits.replaces") : ""}
                    </option>
                  ))}
                </optgroup>
              )}
            </Select>
          </Field>
          <Button disabled={busy || !target}>{t("creative.kits.attach")}</Button>
        </form>
      )}
    </div>
  );
}
