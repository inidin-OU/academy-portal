"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { CourseMaterial, Kit } from "@academy/contracts";
import { Button, Card, ErrorText, Field, Select } from "@/components/ui";
import { money } from "@/components/creative/money";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * The material kit a course needs (ADR 0086), for the trainer's planning: what one kit costs per
 * participant, with shipping. Learners see only the course's price; describe the kit in the course.
 */
export function CourseMaterialCard({
  token,
  courseId,
  priceCents,
  currency,
  onChanged,
}: {
  token: string;
  courseId: string;
  priceCents: number | null;
  currency: string;
  onChanged?: () => void;
}) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [kits, setKits] = useState<Kit[]>([]),
    [material, setMaterial] = useState<CourseMaterial | null>(null);
  const [choice, setChoice] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([api.kits(token).list(), api.kits(token).courseMaterial(courseId)]).then(
      ([k, m]) => {
        if (!live) return;
        setKits(k.kits.filter((x) => !x.archived));
        setMaterial(m.material);
        setChoice(m.material?.kitVersionId ?? "");
      },
      (e) => {
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [token, courseId, errorText]);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      setMaterial((await api.kits(token).setCourseMaterial(courseId, choice || null)).material);
      onChanged?.();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const known = kits.some((k) => k.current.id === choice);
  return (
    <Card className="space-y-3">
      <div>
        <h3 className="font-semibold">{t("author.material.title")}</h3>
        <p className="text-sm text-slate-500">{t("author.material.hint")}</p>
      </div>
      <ErrorText error={error} />
      <Field label={t("author.material.kit")}>
        <Select value={choice} disabled={busy} onChange={(e) => setChoice(e.target.value)}>
          <option value="">{t("author.material.none")}</option>
          {choice && !known && (
            <option value={choice}>
              {material?.title ?? ""} · {t("creative.kits.keptVersion")}
            </option>
          )}
          {kits.map((k) => (
            <option key={k.current.id} value={k.current.id}>
              {k.title} · {t("creative.kits.version", { n: k.current.number })}
              {k.current.totalCents !== null ? " · " + money(k.current.totalCents, k.current.currency, locale) : ""}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={busy || choice === (material?.kitVersionId ?? "")} onClick={() => void save()}>
          {t("author.material.save")}
        </Button>
        <Link href="/material-kits" className="text-sm font-medium text-brand-600">
          {t("author.material.manage")}
        </Link>
      </div>
      {material && material.totalCents !== null && (
        <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800">
          <p>{t("author.material.cost", { amount: money(material.totalCents, material.currency, locale) })}</p>
          {priceCents !== null && material.currency === currency && priceCents < material.totalCents && (
            <p className="mt-1 text-amber-800 dark:text-amber-300">{t("author.material.below")}</p>
          )}
        </div>
      )}
    </Card>
  );
}
