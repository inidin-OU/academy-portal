"use client";
/**
 * The account page's profile part for a member of an organisation, without state (`page.tsx` holds it): the
 * profile rows, the photo with its public consent, and the age.
 */
import Link from "next/link";
import type { ReactNode, RefObject } from "react";
import type { AccountInfo, PublicProfileSettings } from "@academy/contracts";
import { MyAgeSection } from "@/components/age";
import { Avatar } from "@/components/avatar";
import { Button, Card } from "@/components/ui";
import { Fold, Folds } from "@/components/fold";
import type { useIdentityFields } from "@/components/identity-fields";
import { ROWS, SettingRow } from "@/components/account/setting-row";
import { AddressRow } from "@/components/account/address-row";
import { api } from "@/lib/api";
import type { useI18n } from "@/lib/i18n";
import type { useRoleNames } from "@/lib/roles";
import { Section } from "./section";

/** What the profile part reads and the page's actions it calls. */
export type ProfileContext = {
  t: ReturnType<typeof useI18n>["t"];
  token: string;
  account: AccountInfo;
  identity: ReturnType<typeof useIdentityFields>;
  roleNames: ReturnType<typeof useRoleNames>;
  /** The learner profile row, the same element the platform's profile tab shows. */
  learningRow: ReactNode;
  photoInput: RefObject<HTMLInputElement | null>;
  busy: string | null;
  open: (dialog: "name" | "trainer") => void;
  setTab: (tab: "security") => void;
  act: (key: string, fn: () => Promise<string | void>) => Promise<boolean>;
  applyPublic: (p: PublicProfileSettings) => void;
  pickPhoto: (file: File | undefined) => void;
};

/** The rows of name, e-mail, organisation, role, trainer profile, learning profile and address. */
function rowsCard(c: ProfileContext): ReactNode {
  const { t, account, identity } = c;
  const pub = account.publicProfile;
  return (
    <Card className={ROWS}>
      <SettingRow
        label={t("account.profile")}
        value={account.user.name}
        action={
          !(identity.managed("firstName") && identity.managed("lastName")) && (
            <Button variant="secondary" onClick={() => c.open("name")}>
              {t("common.edit")}
            </Button>
          )
        }
      />
      <SettingRow
        label={t("account.email")}
        value={
          <>
            {account.user.email}
            {identity.hint("email") && <span className="block text-xs text-slate-500">{identity.hint("email")}</span>}
          </>
        }
        action={
          account.emailChange.allowed && (
            <Button variant="ghost" onClick={() => c.setTab("security")}>
              {t("account.tabs.security")}
            </Button>
          )
        }
      />
      <SettingRow label={t("account.organisation")} value={account.organisation?.name ?? "–"} />
      <SettingRow label={t("account.role")} value={c.roleNames(account.user)} />
      {pub.canList && (
        <SettingRow
          label={t("account.trainer.title")}
          value={
            pub.listed
              ? `${t("account.trainer.listed")}${pub.headline ? ` · ${pub.headline}` : ""}`
              : t("account.trainer.notListed")
          }
          action={
            <span className="flex flex-wrap items-center gap-2">
              {pub.listed && (
                <Link
                  href={`/o/${account.organisation?.slug}/trainer/${account.user.id}`}
                  className="text-sm text-teal-700 underline dark:text-teal-300"
                >
                  {t("account.trainer.view")}
                </Link>
              )}
              <Button variant="secondary" onClick={() => c.open("trainer")}>
                {t("common.edit")}
              </Button>
            </span>
          }
        />
      )}
      {c.learningRow}
      {/* The address as a row with the note on who reads it; the form opens in a window. */}
      <AddressRow token={c.token} />
    </Card>
  );
}

/** The photo: upload, replace or remove it, and whether others may see it. */
function photoSection(c: ProfileContext): ReactNode {
  const { t, account, busy } = c;
  const pub = account.publicProfile;
  return (
    <Section title={t("account.photo.title")} hint={t("account.photo.hint")}>
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={account.user.name} url={pub.avatarUrl} size="lg" />
        <div className="flex flex-wrap gap-2">
          <input
            ref={c.photoInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              c.pickPhoto(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <Button variant="secondary" disabled={busy === "photo"} onClick={() => c.photoInput.current?.click()}>
            {busy === "photo"
              ? t("account.photo.uploading")
              : pub.avatarUrl
                ? t("account.photo.replace")
                : t("account.photo.upload")}
          </Button>
          {pub.avatarUrl && (
            <Button
              variant="ghost"
              disabled={busy === "photo"}
              onClick={() => c.act("photo", async () => c.applyPublic((await api.removeAvatar(c.token)).publicProfile))}
            >
              {t("account.photo.remove")}
            </Button>
          )}
        </div>
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-brand-600"
          checked={pub.avatarPublic}
          disabled={busy === "photoPublic"}
          onChange={(e) => {
            const avatarPublic = e.target.checked;
            void c.act("photoPublic", async () =>
              c.applyPublic((await api.updatePublicProfile(c.token, { avatarPublic })).publicProfile),
            );
          }}
        />
        {/* A consent in its own words (ADR 0293); also under Data, with its record. */}
        <span>{t("consents.texts.photo_public", { organisation: account.organisation?.name ?? "" })}</span>
      </label>
    </Section>
  );
}

/** The profile part of a member of an organisation: rows, photo and age. */
export function profileElement(c: ProfileContext): ReactNode {
  return (
    <div className="space-y-6">
      {rowsCard(c)}

      {photoSection(c)}

      <Folds>
        <Fold id="age" title={c.t("age.fields.age")} lazy>
          <MyAgeSection />
        </Fold>
      </Folds>
    </div>
  );
}
