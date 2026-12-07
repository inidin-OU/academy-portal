"use client";

/** The logo card on the organisation's page part: the logo or its initials, with upload, replace and remove. */
import type { RefObject } from "react";
import type { OrganisationProfile } from "@academy/contracts";
import { Button, Card } from "@/components/ui";
import { initials } from "@/components/avatar";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** The organisation's logo; the form owns the file input's ref and runs the upload and the removal. */
export function LogoCard({
  org,
  busy,
  logoInput,
  onPick,
  onRemove,
}: {
  org: OrganisationProfile;
  /** A logo upload or removal is running. */
  busy: boolean;
  logoInput: RefObject<HTMLInputElement | null>;
  onPick: (file: File | undefined) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("admin.organisation.logo.pageTitle")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("admin.organisation.logo.hint")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        {org.logoUrl ? (
          <img
            src={apiUrl(org.logoUrl)}
            alt=""
            className="h-20 max-w-56 rounded-lg border border-slate-200 bg-white object-contain p-2 dark:border-slate-700"
          />
        ) : (
          <span
            aria-hidden
            className="grid size-20 place-items-center rounded-lg bg-teal-100 text-2xl font-bold text-teal-700 dark:bg-brand-700/30 dark:text-brand-100"
          >
            {initials(org.name) || "?"}
          </span>
        )}
        <div className="flex flex-wrap gap-2">
          <input
            ref={logoInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              onPick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <Button variant="secondary" disabled={busy} onClick={() => logoInput.current?.click()}>
            {busy
              ? t("admin.organisation.logo.uploading")
              : org.logoUrl
                ? t("admin.organisation.logo.replace")
                : t("admin.organisation.logo.upload")}
          </Button>
          {org.logoUrl && (
            <Button variant="ghost" disabled={busy} onClick={() => onRemove()}>
              {t("admin.organisation.logo.remove")}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
