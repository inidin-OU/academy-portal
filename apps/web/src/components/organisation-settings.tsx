"use client";

/** Admin → Organisation → Profile: the form's state and saving; its cards are parts in organisation-settings/. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { REQUIRED_FOR_SALES, type OrganisationProfileView } from "@academy/contracts";
import { Button, Card, ErrorText } from "@/components/ui";
import { Notice } from "@/components/auth-card";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { TrainerPicker } from "@/components/organisation/trainer-picker";
import { OwnPart } from "@/components/organisation/profile-parts";
import { PublishCard, profileParts } from "@/components/organisation/publish-card";
import { PillTabs, useSubTab } from "@/components/tabs";
import { bodyOf, draftOf, eligibleTrainerIds, type Draft } from "./organisation-settings/common";
import { LegalCard, WithdrawalCard } from "./organisation-settings/legal-cards";
import { LogoCard } from "./organisation-settings/logo-card";
import { ContactCard, ProfileCard } from "./organisation-settings/page-cards";

/** The profile's parts, one at a time (#profile/legal …); the public page and the legal texts share one draft. */
const PARTS = ["general", "page", "legal", "branding", "domain", "minors"] as const;
type Part = (typeof PARTS)[number];

/** Admin → Organisation: the public profile (name, logo, texts, contact, trainers) and whether it is online. */
export function OrganisationSettings({ token }: { token: string }) {
  const { t } = useI18n();
  const [part, setPart] = useSubTab<Part>(PARTS, "profile");
  const errorText = useErrorText();
  const [view, setView] = useState<OrganisationProfileView | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<"save" | "logo" | "publish" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);

  const apply = (v: OrganisationProfileView, resetDraft = false) => {
    setView(v);
    setDraft((current) => {
      const draft = resetDraft ? draftOf(v.organisation) : current;
      return draft && { ...draft, trainerIds: eligibleTrainerIds(draft.trainerIds, v.trainerOptions) };
    });
  };

  useEffect(() => {
    api.organisationProfile(token).then(
      (v) => apply(v, true),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);

  const act = async (kind: "save" | "logo" | "publish", run: () => Promise<string | null>) => {
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      setNotice(await run());
      window.dispatchEvent(new Event("academy-branding"));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  if (!view || !draft) {
    return (
      <Card>
        <ErrorText error={error} />
      </Card>
    );
  }
  const org = view.organisation;
  const dirty = JSON.stringify(bodyOf(draft)) !== JSON.stringify(bodyOf(draftOf(org)));
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });

  const save = (e: FormEvent) => {
    e.preventDefault();
    void act("save", async () => {
      apply(await api.updateOrganisation(token, bodyOf(draft)), true);
      return t("admin.organisation.saved");
    });
  };

  const publish = (published: boolean) =>
    act("publish", async () => {
      apply(await api.updateOrganisation(token, { published }));
      return published ? t("admin.organisation.publish.on") : t("admin.organisation.publish.off");
    });

  const pickLogo = (file: File | undefined) => {
    if (!file) return;
    void act("logo", async () => {
      apply(await api.uploadOrganisationLogo(token, file));
      return t("admin.organisation.logo.saved");
    });
  };

  // Selling publicly to consumers needs these (ADR 0250); new pages and prices wait for them (ADR 0485).
  const missingForSales = org.published && org.sellsPublicly ? REQUIRED_FOR_SALES.filter((d) => !org.legal[d]) : [];

  return (
    <div className="space-y-6">
      <PillTabs
        tabs={profileParts(PARTS, view.audience).map((id) => ({ id, label: t(`admin.organisation.parts.${id}`) }))}
        value={part}
        onChange={setPart}
        label={t("admin.sections.profile")}
      />
      {notice && <Notice>{notice}</Notice>}
      <ErrorText error={error} />

      <OwnPart part={part} token={token} org={org} />

      {part === "page" && (
        <>
          <PublishCard org={org} busy={busy === "publish"} onPublish={(on) => void publish(on)} />

          <LogoCard
            org={org}
            busy={busy === "logo"}
            logoInput={logoInput}
            onPick={pickLogo}
            onRemove={() =>
              act("logo", async () => {
                apply(await api.removeOrganisationLogo(token));
                return null;
              })
            }
          />
        </>
      )}

      {(part === "page" || part === "legal") && (
        <form onSubmit={save} className="space-y-6">
          {part === "page" && (
            <>
              <ProfileCard view={view} draft={draft} set={set} />

              <ContactCard draft={draft} set={set} />
              <TrainerPicker
                options={view.trainerOptions}
                value={draft.trainerIds}
                onChange={(trainerIds) => set({ trainerIds })}
              />
            </>
          )}

          {part === "legal" && (
            <>
              <LegalCard org={org} draft={draft} set={set} missingForSales={missingForSales} />

              <WithdrawalCard draft={draft} set={set} />
            </>
          )}

          {/* One draft for the public page and the legal texts: its save bar stays in view on both. */}
          <div
            className={`flex items-center gap-3 ${dirty ? "sticky bottom-0 z-10 -mx-1 rounded-xl border border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/95" : ""}`}
          >
            <Button type="submit" disabled={busy === "save" || !dirty || !draft.name.trim()}>
              {busy === "save" ? t("common.saving") : t("common.save")}
            </Button>
            {dirty && (
              <>
                <span className="text-sm text-slate-500">{t("admin.organisation.unsaved")}</span>
                <Button type="button" variant="ghost" onClick={() => setDraft(draftOf(org))}>
                  {t("common.layout.discard")}
                </Button>
              </>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
