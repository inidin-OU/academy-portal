"use client";

/** Shows the precise recurring orders that an administrator is agreeing to end with a plan change. */
import { addonEndsBy, addonFitsPlans, type OrganisationPlanView, type PricingPlanKey } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { useState } from "react";
import type { Choice, Change } from "../organisation-plan-prices";

/** Which add-ons would still run on the chosen date, using the same eligibility rules as the API. */
export function blockingAddons(
  view: Pick<OrganisationPlanView, "recurringAddons" | "catalogue">,
  plan: PricingPlanKey,
  at: string,
) {
  return view.recurringAddons.filter((row) => {
    if (addonEndsBy(row.status, row.endsAt, at)) return false;
    const addon = view.catalogue.find((a) => a.key === row.addon);
    return !addonFitsPlans(row.plans ?? addon?.plans ?? [], plan);
  });
}

/** Keep the displayed date, submit guard and confirmed cancellation payload on the same selection. */
export function useChangeConsent({ view, plan, interval, packs }: Choice, initial: Change) {
  const [confirmed, setConfirmed] = useState("");
  const [openedAt] = useState(() => new Date().toISOString());
  const at = view.subscription?.periodEnd;
  const rows = at && !initial.same ? blockingAddons(view, plan, initial.timing === "period_end" ? at : openedAt) : [];
  const signature = JSON.stringify([plan, interval, packs, at, rows.map((r) => [r.id, r.endsAt])]);
  const consent = rows.length > 0 && confirmed === signature;
  return {
    at,
    rows,
    consent,
    setConsent: (value: boolean) => setConfirmed(value ? signature : ""),
    change: consent ? { ...initial, timing: "period_end" as const, surcharge: null } : initial,
    ready: initial.ready && (!rows.length || consent),
    payload: consent && at ? { atPeriodEnd: true, cancelAddons: blockingAddons(view, plan, at).map((r) => r.id) } : {},
  };
}

/** The confirmation binds to the displayed rows, proposed plan and date. Changing one requires fresh consent. */
export function PlanChangeAddons({
  rows,
  at,
  checked,
  onChange,
  busy,
}: {
  rows: OrganisationPlanView["recurringAddons"];
  at: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  busy: boolean;
}) {
  const { t, date } = useI18n();
  if (!rows.length) return null;
  const later = rows.some((r) => r.endsAt && Date.parse(r.endsAt) > Date.parse(at));
  return (
    <section className="space-y-2" data-testid="plan-change-blockers">
      <h3 className="text-sm font-semibold">{t("admin.plan.dialog.blockingAddons")}</h3>
      <ul className="list-disc ps-5 text-sm">
        {rows.map((r) => (
          <li key={r.id}>
            {t("admin.plan.dialog.addonUntil", {
              addon: t(`admin.addons.names.${r.addon}`),
              date: date(r.endsAt ?? at, "long"),
            })}
          </li>
        ))}
      </ul>
      {!later && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={checked}
            disabled={busy}
            onChange={(e) => onChange(e.target.checked)}
          />
          {t("admin.plan.dialog.cancelWithChange", { date: date(at, "long") })}
        </label>
      )}
    </section>
  );
}
