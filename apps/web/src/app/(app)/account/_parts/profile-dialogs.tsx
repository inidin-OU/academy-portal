"use client";
/**
 * The windows of the account page that change the profile: the name and the trainer profile. Their own part so the
 * page keeps the state, the saving and the security windows; these only show the fields.
 */
import type { Dispatch, SetStateAction } from "react";
import type { AccountInfo } from "@academy/contracts";
import { Field, Input, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import type { useIdentityFields } from "@/components/identity-fields";
import { useI18n } from "@/lib/i18n";

/** The first and last name as typed in the name window. */
type Names = { first: string; last: string };
/** The trainer profile as edited in its window. */
type Trainer = { listed: boolean; headline: string; bio: string };

/** The window to change the name; fields an identity system manages are shown but locked. */
export function NameDialog({
  account,
  identity,
  names,
  setNames,
  open,
  close,
  saveName,
  error,
}: {
  account: AccountInfo;
  identity: ReturnType<typeof useIdentityFields>;
  names: Names;
  setNames: Dispatch<SetStateAction<Names>>;
  open: boolean;
  close: () => void;
  saveName: () => Promise<unknown>;
  error: string | null;
}) {
  const { t } = useI18n();
  return (
    <FormDialog
      open={open}
      onClose={close}
      title={t("account.profile")}
      onSubmit={saveName}
      submitDisabled={
        !names.first.trim() ||
        (names.first.trim() === account.profile.firstName && names.last.trim() === account.profile.lastName)
      }
      error={error}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("account.firstName")} hint={identity.hint("firstName")}>
          <Input
            required
            maxLength={60}
            value={names.first}
            disabled={identity.managed("firstName")}
            onChange={(e) => setNames({ ...names, first: e.target.value })}
            autoComplete="given-name"
          />
        </Field>
        <Field label={t("account.lastName")} hint={identity.hint("lastName")}>
          <Input
            maxLength={60}
            value={names.last}
            disabled={identity.managed("lastName")}
            onChange={(e) => setNames({ ...names, last: e.target.value })}
            autoComplete="family-name"
          />
        </Field>
      </div>
    </FormDialog>
  );
}

/** The window to list oneself as a trainer of the organisation, with a headline and a short biography. */
export function TrainerDialog({
  account,
  trainer,
  setTrainer,
  open,
  close,
  saveTrainer,
  error,
}: {
  account: AccountInfo;
  trainer: Trainer;
  setTrainer: Dispatch<SetStateAction<Trainer>>;
  open: boolean;
  close: () => void;
  saveTrainer: () => Promise<unknown>;
  error: string | null;
}) {
  const { t } = useI18n();
  const pub = account.publicProfile;
  return (
    <FormDialog
      open={open}
      onClose={close}
      size="lg"
      title={t("account.trainer.title")}
      intro={t("account.trainer.hint")}
      onSubmit={saveTrainer}
      submitDisabled={
        trainer.listed === pub.listed && trainer.headline.trim() === pub.headline && trainer.bio.trim() === pub.bio
      }
      error={error}
    >
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-brand-600"
          checked={trainer.listed}
          onChange={(e) => setTrainer({ ...trainer, listed: e.target.checked })}
        />
        <span>
          {t("consents.texts.trainer_listing", { organisation: account.organisation?.name ?? "" })}
          <span className="block text-xs text-slate-500">{t("account.trainer.listedHint")}</span>
        </span>
      </label>
      <Field label={t("account.trainer.headline")} hint={t("account.trainer.headlineHint")}>
        <Input
          maxLength={160}
          value={trainer.headline}
          onChange={(e) => setTrainer({ ...trainer, headline: e.target.value })}
        />
      </Field>
      <Field label={t("account.trainer.bio")}>
        <Textarea
          rows={5}
          maxLength={4000}
          value={trainer.bio}
          onChange={(e) => setTrainer({ ...trainer, bio: e.target.value })}
        />
      </Field>
      {trainer.listed && !pub.avatarPublic && (
        <p className="text-xs text-slate-500">{t("account.trainer.photoPrivate")}</p>
      )}
    </FormDialog>
  );
}
