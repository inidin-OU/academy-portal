"use client";

import { useState } from "react";
import {
  RESTRICTION_GROUNDS,
  RESTRICTION_PURPOSES,
  type MyRightsView,
  type RestrictionGround,
  type RestrictionPurpose,
} from "@academy/contracts";
import { Button, Field, Select } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { FormDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { SettingRow } from "@/components/account/setting-row";

export type RightsAct = (key: string, fn: () => Promise<MyRightsView>) => Promise<boolean>;

/** Which purposes a restriction covers, each with its explanation. */
function PurposeChoice({
  purposes,
  onChange,
}: {
  purposes: RestrictionPurpose[];
  onChange: (p: RestrictionPurpose[]) => void;
}) {
  const { t } = useI18n();
  const toggle = (p: RestrictionPurpose, on: boolean) =>
    onChange(RESTRICTION_PURPOSES.filter((x) => (x === p ? on : purposes.includes(x))));
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{t("consents.restriction.purposesLabel")}</legend>
      {RESTRICTION_PURPOSES.map((p) => (
        <label key={p} className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={purposes.includes(p)}
            onChange={(e) => toggle(p, e.target.checked)}
            data-testid={`restrict-${p}`}
          />
          <span>
            <span className="font-medium">{t(`consents.restriction.purposes.${p}.title`)}</span>
            <span className="block text-slate-500">{t(`consents.restriction.purposes.${p}.hint`)}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** What a restriction in force says: who reviews it, its exceptions, an announced lifting. */
function RestrictionState({ r }: { r: NonNullable<MyRightsView["restriction"]> }) {
  const { t, date } = useI18n();
  const organisations = r.reviewers.filter((x): x is string => x !== null);
  return (
    <div className="space-y-2 pb-3">
      {organisations.length > 0 && (
        <p className="text-sm">
          {t("consents.restriction.reviewOrganisation", { organisations: organisations.join(", ") })}
        </p>
      )}
      {r.reviewers.includes(null) && <p className="text-sm">{t("consents.restriction.reviewPlatform")}</p>}
      {r.exceptions.length > 0 && (
        <div>
          <h3 className="text-sm font-medium">{t("consents.restriction.exceptions")}</h3>
          <ul className="mt-1 space-y-1 text-sm text-slate-600 dark:text-slate-300">
            {r.exceptions.map((e) => (
              <li key={e.id}>
                {t("consents.restriction.exceptionLine", {
                  who: e.organisation ?? t("consents.recipients.platform"),
                  purpose: t(`consents.restriction.purposes.${e.purpose}.title`),
                  basis: t(`consents.restriction.bases.${e.basis}`),
                  date: date(e.since),
                })}
                <span className="block text-xs text-slate-500">{e.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {r.lifts.map((l) => (
        <p key={l.id} className="text-sm text-amber-700 dark:text-amber-300">
          {t(l.effective ? "consents.restriction.liftedBy" : "consents.restriction.liftAnnounced", {
            who: l.organisation ?? t("consents.recipients.platform"),
            date: date(l.effectiveAt),
          })}
          <span className="block text-xs text-slate-500">{l.reason}</span>
        </p>
      ))}
    </div>
  );
}

/**
 * Restricting the processing (Art. 18 GDPR, ADR 0297) as a row: its state, and the request in a
 * window with the same fields, texts and confirmation as before (ground, purposes, then the note on
 * who is told). Lifting it stays a button on the row, with its confirmation.
 */
export function RestrictionRow({
  view,
  token,
  busy,
  error,
  act,
}: {
  view: MyRightsView;
  token: string;
  busy: boolean;
  error: string | null;
  act: RightsAct;
}) {
  const { t, date } = useI18n();
  const r = view.restriction;
  const [open, setOpen] = useState(false);
  const [ground, setGround] = useState<RestrictionGround>("accuracy");
  const [purposes, setPurposes] = useState<RestrictionPurpose[]>([...RESTRICTION_PURPOSES]);
  const changed = !!r && (purposes.length !== r.purposes.length || purposes.some((p) => !r.purposes.includes(p)));
  const start = () => {
    setPurposes(r ? [...r.purposes] : [...RESTRICTION_PURPOSES]);
    setOpen(true);
  };
  const submit = async () => {
    if (r) return act("restriction", () => api.setRestriction(token, true, r.ground, purposes));
    if (!(await askConfirm(t("consents.restriction.confirm")))) return false;
    return act("restriction", () => api.setRestriction(token, true, ground, purposes));
  };

  return (
    <div data-testid="my-restriction">
      <SettingRow
        id="restriction"
        label={t("consents.restriction.title")}
        value={
          <>
            {r ? (
              <span className="block font-medium text-amber-700 dark:text-amber-300">
                {t("consents.restriction.since", {
                  date: date(r.since),
                  ground: t(`consents.restriction.grounds.${r.ground}`),
                })}
              </span>
            ) : (
              <span className="block">{t("account.dataParts.notRestricted")}</span>
            )}
            <span className="mt-0.5 block text-xs text-slate-500">{t("consents.restriction.hint")}</span>
          </>
        }
        action={
          <>
            <Button variant="secondary" disabled={busy} onClick={start}>
              {r ? t("consents.restriction.change") : t("consents.restriction.restrict")}
            </Button>
            {r && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={async () =>
                  (await askConfirm(t("consents.restriction.liftConfirm"))) &&
                  act("restriction", () => api.setRestriction(token, false))
                }
              >
                {t("consents.restriction.lift")}
              </Button>
            )}
          </>
        }
      />
      {r && <RestrictionState r={r} />}
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title={t("consents.restriction.title")}
        intro={t("consents.restriction.hint")}
        onSubmit={submit}
        submitLabel={r ? t("consents.restriction.save") : t("consents.restriction.restrict")}
        submitDisabled={busy || purposes.length === 0 || (!!r && !changed)}
        busy={busy}
        error={error}
      >
        <p className="text-sm text-slate-500">{t("consents.restriction.notCovered")}</p>
        {!r && (
          <Field label={t("consents.restriction.ground")}>
            <Select value={ground} onChange={(e) => setGround(e.target.value as RestrictionGround)}>
              {RESTRICTION_GROUNDS.map((g) => (
                <option key={g} value={g}>
                  {t(`consents.restriction.grounds.${g}`)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <PurposeChoice purposes={purposes} onChange={setPurposes} />
        <p className="text-xs text-slate-500">{t("consents.restriction.told")}</p>
      </FormDialog>
    </div>
  );
}
