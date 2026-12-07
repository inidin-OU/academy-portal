"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { PublicTrainerDetail } from "@academy/contracts";
import { Avatar } from "@/components/avatar";
import { ReportButton } from "@/components/report-content";
import { PublicCourseCard, PublicMessage, PublicShell, Spinner, useDocumentTitle } from "@/components/catalog";
import { buttonClass } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { api, ApiRequestError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** A trainer's public profile: photo (if public), headline, bio and the courses they offer. */
export function PublicTrainerPage() {
  const { slug: rawSlug, id } = useParams<{ slug: string; id: string }>();
  const slug = decodeURIComponent(rawSlug);
  const { t } = useI18n();
  const errorText = useErrorText();
  const [trainer, setTrainer] = useState<PublicTrainerDetail | null>(null);
  const [error, setError] = useState<{ notFound: boolean; text: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Signed in (ADR 0337): the page sits behind the sign-in, its data too.
  const token = useAuth().session?.token ?? null;

  useEffect(() => {
    if (!token) return;
    let live = true;
    setError(null);
    api.publicTrainer(token, slug, id).then(
      (tr) => live && setTrainer(tr),
      (err: unknown) =>
        live && setError({ notFound: err instanceof ApiRequestError && err.status === 404, text: errorText(err) }),
    );
    return () => {
      live = false;
    };
    // errorText changes every render; reload only for another trainer or a retry.
  }, [slug, id, attempt, token, errorText]);

  useDocumentTitle(trainer ? `${trainer.name} · ${trainer.organisation.name}` : null);
  const catalogHref = `/o/${encodeURIComponent(slug)}`;

  if (!trainer) {
    return (
      <PublicShell homeHref={catalogHref}>
        {error ? (
          <PublicMessage
            action={
              error.notFound ? (
                <Link href={catalogHref} className={buttonClass("secondary")}>
                  {t("catalog.course.back")}
                </Link>
              ) : (
                <button type="button" className={buttonClass("secondary")} onClick={() => setAttempt((a) => a + 1)}>
                  {t("catalog.tryAgain")}
                </button>
              )
            }
          >
            {error.notFound ? t("catalog.notFound") : error.text}
          </PublicMessage>
        ) : (
          <PublicMessage>
            <Spinner className="text-brand-600" />
            <span className="sr-only">{t("catalog.loading")}</span>
          </PublicMessage>
        )}
      </PublicShell>
    );
  }

  return (
    <PublicShell organisation={trainer.organisation} homeHref={catalogHref}>
      <section className="border-b border-slate-200 bg-gradient-to-b from-brand-50 to-white">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
          <Link
            href={catalogHref}
            className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:underline"
          >
            <span aria-hidden>←</span> {t("catalog.course.back")}
          </Link>
          <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:items-center">
            <Avatar name={trainer.name} url={trainer.avatarUrl} size="xl" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-teal-600">
                {t("catalog.trainers.at", { organisation: trainer.organisation.name })}
              </p>
              <h1 className="mt-1 text-3xl font-bold tracking-tight break-words text-brand-600 sm:text-4xl">
                {trainer.name}
              </h1>
              {trainer.headline && <p className="mt-2 text-lg break-words text-slate-600">{trainer.headline}</p>}
              <div className="mt-2">
                <ReportButton kind="trainer_profile" id={trainer.id} label={trainer.name} />
              </div>
            </div>
          </div>
          {trainer.bio && (
            <p className="mt-8 max-w-3xl leading-relaxed whitespace-pre-line text-slate-700">{trainer.bio}</p>
          )}
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6" aria-labelledby="trainer-courses-title">
        <h2 id="trainer-courses-title" className="mb-6 text-2xl font-bold tracking-tight text-brand-600">
          {t("catalog.trainers.courses", { name: trainer.name })}
        </h2>
        {trainer.courses.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-slate-500">
            {t("catalog.trainers.noCourses")}
          </p>
        ) : (
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {trainer.courses.map((c, i) => (
              <li key={c.id} className="flex min-w-0">
                <PublicCourseCard course={c} href={`${catalogHref}/courses/${c.id}`} index={i} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </PublicShell>
  );
}
