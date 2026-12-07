"use client";

import { useCallback, useEffect, useState } from "react";
import {
  EXCEPTION_BASES,
  type ControllerRestrictionView,
  type ExceptionBasis,
  type RestrictionPurpose,
} from "@academy/contracts";
import { Badge, Button, ErrorText, Field, Select, Textarea } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Manage → People → a person: the organisation reviews the person's restriction (Art. 18 GDPR,
 * ADR 0297). It sees the ground and what it covers, and as the controller it may record an
 * exception per purpose with a reason under Art. 18(2), or lift the restriction: the person is
 * emailed first, and it ends after the notice period. It never sets or widens a restriction.
 */
export function RestrictionReview({ token, personId }: { token: string; personId: string }) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [view, setView] = useState<ControllerRestrictionView | null>(null);
  const [purpose, setPurpose] = useState<RestrictionPurpose | "">("");
  const [basis, setBasis] = useState<ExceptionBasis>("consent");
  const [reason, setReason] = useState("");
  const [liftReason, setLiftReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.personRestriction(token, personId).then(setView, (e) => setError(errorText(e)));
  }, [token, personId, errorText]);
  useEffect(load, [load]);

  async function act(fn: () => Promise<ControllerRestrictionView>) {
    setBusy(true);
    setError(null);
    try {
      setView(await fn());
      setReason("");
      setLiftReason("");
      setPurpose("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!view) return error ? <ErrorText error={error} /> : null;
  const r = view.restriction;
  if (!r) return null;
  const open = r.purposes.filter((p) => !view.exceptions.some((e) => e.purpose === p));

  return (
    <section
      className="space-y-3 rounded-md border border-amber-200 p-3 dark:border-amber-800"
      data-testid="restriction-review"
    >
      <div>
        <h3 className="font-medium">{t("admin.people.restriction.title")}</h3>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {t("admin.people.restriction.summary", {
            date: date(r.since),
            ground: t(`consents.restriction.grounds.${r.ground}`),
          })}
        </p>
        <p className="mt-1 text-xs text-slate-500">{t("admin.people.restriction.hint", { days: view.noticeDays })}</p>
      </div>
      <ul className="flex flex-wrap gap-1">
        {r.purposes.map((p) => (
          <li key={p}>
            <Badge tone={r.inEffect.includes(p) ? "amber" : "slate"}>
              {t(`consents.restriction.purposes.${p}.title`)}
              {!r.inEffect.includes(p) && ` · ${t("admin.people.restriction.excepted")}`}
            </Badge>
          </li>
        ))}
      </ul>
      <ErrorText error={error} />

      {view.exceptions.length > 0 && (
        <ul className="space-y-1 text-sm">
          {view.exceptions.map((e) => (
            <li key={e.id} className="flex flex-wrap items-start gap-2">
              <span className="min-w-0 flex-1">
                {t("admin.people.restriction.exceptionLine", {
                  purpose: t(`consents.restriction.purposes.${e.purpose}.title`),
                  basis: t(`admin.people.restriction.bases.${e.basis}`),
                  date: date(e.since),
                })}
                <span className="block text-xs text-slate-500">{e.reason}</span>
              </span>
              <Button
                variant="ghost"
                className="px-2 py-1"
                disabled={busy}
                onClick={() => act(() => api.endRestrictionException(token, personId, e.id))}
              >
                {t("admin.people.restriction.endException")}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {open.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("admin.people.restriction.addException")}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label={t("admin.people.restriction.purpose")}>
              <Select value={purpose} onChange={(e) => setPurpose(e.target.value as RestrictionPurpose)}>
                <option value="">—</option>
                {open.map((p) => (
                  <option key={p} value={p}>
                    {t(`consents.restriction.purposes.${p}.title`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("admin.people.restriction.basis")}>
              <Select value={basis} onChange={(e) => setBasis(e.target.value as ExceptionBasis)}>
                {EXCEPTION_BASES.map((b) => (
                  <option key={b} value={b}>
                    {t(`admin.people.restriction.bases.${b}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label={t("admin.people.restriction.reason")}>
            <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} />
          </Field>
          <Button
            variant="secondary"
            disabled={busy || !purpose || reason.trim().length < 10}
            onClick={() =>
              purpose &&
              act(() => api.grantRestrictionException(token, personId, { purpose, basis, reason: reason.trim() }))
            }
          >
            {t("admin.people.restriction.record")}
          </Button>
        </div>
      )}

      {view.lift ? (
        <div className="space-y-2 text-sm">
          <p className="text-amber-700 dark:text-amber-300">
            {t(view.lift.effective ? "admin.people.restriction.lifted" : "admin.people.restriction.liftAnnounced", {
              date: date(view.lift.effectiveAt),
            })}
          </p>
          <Button variant="ghost" disabled={busy} onClick={() => act(() => api.cancelRestrictionLift(token, personId))}>
            {t("admin.people.restriction.cancelLift")}
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <Field label={t("admin.people.restriction.liftReason")}>
            <Textarea rows={2} value={liftReason} onChange={(e) => setLiftReason(e.target.value)} maxLength={2000} />
          </Field>
          <Button
            variant="ghost"
            disabled={busy || liftReason.trim().length < 10}
            onClick={async () =>
              (await askConfirm(t("admin.people.restriction.liftConfirm", { days: view.noticeDays }))) &&
              act(() => api.liftRestriction(token, personId, liftReason.trim()))
            }
          >
            {t("admin.people.restriction.lift")}
          </Button>
        </div>
      )}
    </section>
  );
}
