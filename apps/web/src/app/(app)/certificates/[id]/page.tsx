"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import type { TrainingCertificate } from "@academy/contracts";
import { api, saveBlob } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, ErrorText } from "@/components/ui";
import { MascotStill } from "@/components/mascot";

/** The certificate of one completed round of a required training, ready to print or save as PDF. */
export default function CertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { session } = useAuth();
  const { t, date, number, locale } = useI18n();
  const errorText = useErrorText();
  const [cert, setCert] = useState<TrainingCertificate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const token = session?.token;
  useEffect(() => {
    if (!token) return;
    api.certificate(token, id).then(
      (r) => setCert(r.certificate),
      (e) => setError(errorText(e)),
    );
  }, [token, id, errorText]);

  if (error) return <ErrorText error={error} />;
  if (!cert) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  // The day of completion in the learner's zone at completion, as the certificate itself names it (ADR 0535, W7).
  const certificateDate = (value: string) =>
    cert.timeZone
      ? new Date(value).toLocaleDateString(locale, { dateStyle: "long", timeZone: cert.timeZone })
      : cert.evidenceKind === "external" || cert.evidenceKind === "import"
        ? new Date(value).toLocaleDateString(locale, { dateStyle: "long", timeZone: "UTC" })
        : date(value, "long");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
        {/* Beside the certificate, never on it (ADR 0368). */}
        <MascotStill slot="pose.medal" size={56} className="mr-auto" />
        {cert.badgeId && (
          <Link href={`/badges/${cert.badgeId}`} className="text-sm font-medium text-brand-600 hover:underline">
            {t("badges.certificate.verify")}
          </Link>
        )}
        <Button
          variant="secondary"
          onClick={() =>
            token &&
            api.certificatePdf(token, id).then(
              (b) => saveBlob(b, "certificate.pdf"),
              (e) => setError(errorText(e)),
            )
          }
        >
          {t("badges.certificate.pdf")}
        </Button>
        <Button variant="secondary" onClick={() => window.print()}>
          {t("badges.certificate.print")}
        </Button>
      </div>
      <article
        className="mx-auto max-w-3xl rounded-2xl border-4 border-double border-brand-600 bg-white px-8 py-12 text-center text-slate-900 shadow-sm print:border-2 print:shadow-none sm:px-14"
        data-testid="certificate"
      >
        <p className="text-sm font-semibold uppercase tracking-[0.3em] text-brand-600">
          {t("badges.certificate.title")}
        </p>
        <p className="mt-8 text-sm text-slate-500">{t("badges.certificate.certifies")}</p>
        <h1 className="mt-2 text-3xl font-bold">{cert.person}</h1>
        <p className="mt-6 text-sm text-slate-500">{t("badges.certificate.completed")}</p>
        <h2 className="mt-2 text-2xl font-semibold text-brand-700">{cert.course.title}</h2>
        {(cert.evidenceKind === "external" || cert.evidenceKind === "import") && (
          <p className="mt-3 text-sm">{t(`evidence.certificate.${cert.evidenceKind}`)}</p>
        )}
        <dl className="mx-auto mt-10 grid max-w-md grid-cols-2 gap-x-6 gap-y-3 text-left text-sm">
          <dt className="text-slate-500">{t("badges.certificate.completedOn")}</dt>
          <dd className="font-medium">{certificateDate(cert.completedAt)}</dd>
          {cert.validUntil && (
            <>
              <dt className="text-slate-500">{t("badges.certificate.validUntil")}</dt>
              <dd className="font-medium">{certificateDate(cert.validUntil)}</dd>
            </>
          )}
          {cert.score !== null && (
            <>
              <dt className="text-slate-500">{t("badges.certificate.result")}</dt>
              <dd className="font-medium">{number(cert.score, { style: "percent", maximumFractionDigits: 0 })}</dd>
            </>
          )}
          <dt className="text-slate-500">{t("badges.certificate.team")}</dt>
          <dd className="font-medium">{cert.team}</dd>
        </dl>
        <p className="mt-12 text-lg font-semibold">{cert.organisation}</p>
        {cert.verifyUrl && (
          <p className="mt-6 break-all text-[10px] text-slate-400">
            {t("badges.certificate.verifyAt", { url: cert.verifyUrl })}
          </p>
        )}
      </article>
    </div>
  );
}
