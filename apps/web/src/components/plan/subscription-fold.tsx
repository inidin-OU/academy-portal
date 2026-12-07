"use client";

/** Displays the organisation’s subscription terms, upcoming changes and billing actions. */

import type { OrganisationPlanView } from "@academy/contracts";
import { RedeemVoucher, VoucherLine } from "@/components/platform-voucher";
import { Badge, Button } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { askConfirm } from "@/components/dialogs";
import { Fold } from "@/components/fold";

type Subscription = NonNullable<OrganisationPlanView["subscription"]>;

/** The state line of a subscription: payment failed, ends on, or renews on. */
function useSubscriptionState(sub: Subscription) {
  const { t, date } = useI18n();
  if (sub.status === "past_due") return t("admin.plan.pastDue");
  if (sub.cancelAtPeriodEnd && sub.periodEnd) return t("admin.plan.endsOn", { date: date(sub.periodEnd, "long") });
  if (sub.periodEnd) return t("admin.plan.renews", { date: date(sub.periodEnd, "long") });
  return "";
}

/** A smaller plan waits for the end of the paid term (ADR 0412); it can be withdrawn until then. */
function PendingChange({
  token,
  sub,
  busy,
  run,
  onView,
}: {
  token: string;
  sub: Subscription;
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
  onView: (v: OrganisationPlanView) => void;
}) {
  const { t, number, date } = useI18n();
  const change = sub.pendingChange;
  if (!change) return null;
  const eur = (cents: number) => number(cents / 100, { style: "currency", currency: "EUR" });
  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800"
      data-testid="plan-pending"
    >
      {!!change.cancelAddons?.length && (
        <span>
          {t("admin.plan.dialog.endsWithChange", {
            addons: change.cancelAddons.map((a) => t(`admin.addons.names.${a.addon}`)).join(", "),
            date: date(change.from, "long"),
          })}
        </span>
      )}
      <span>
        {t("admin.plan.pending", {
          date: date(change.from, "long"),
          plan: t(`admin.plan.names.${change.plan}`),
          price: eur(change.amountCents + (change.extraCents ?? 0) * change.extraPacks),
          interval: t(`premium.per.${change.interval}`),
        })}
      </span>
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => void run(async () => onView(await api.organisationPlan.withdrawChange(token)))}
      >
        {t("admin.plan.withdrawChange")}
      </Button>
    </div>
  );
}

/**
 * Admin → Plan: the running subscription as a fold. Its line says the plan, price and state
 * (renews, ends, payment failed); inside: packs, a pending change, cancel or keep, Stripe's
 * customer portal and the voucher. It opens by itself when something needs a look.
 */
export function SubscriptionFold({
  token,
  sub,
  busy,
  run,
  go,
  onView,
}: {
  token: string;
  sub: Subscription;
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
  go: (load: () => Promise<{ url: string | null }>) => Promise<void>;
  onView: (v: OrganisationPlanView) => void;
}) {
  const { t, number } = useI18n();
  const eur = (cents: number) => number(cents / 100, { style: "currency", currency: "EUR" });
  const state = useSubscriptionState(sub);
  const pastDue = sub.status === "past_due";
  const set = (load: () => Promise<OrganisationPlanView>) => () => void run(async () => onView(await load()));
  return (
    <Fold
      id="subscription"
      testId="plan-subscription"
      defaultOpen={pastDue || !!sub.pendingChange}
      title={t("admin.plan.subscription", {
        plan: t(`admin.plan.names.${sub.plan}`),
        price: eur(sub.amountCents),
        interval: t(`premium.per.${sub.interval}`),
      })}
      meta={state}
      aside={
        pastDue ? (
          <Badge tone="amber">{t("admin.planParts.paymentFailed")}</Badge>
        ) : sub.pendingChange ? (
          <Badge tone="brand">{t("admin.planParts.changePending")}</Badge>
        ) : undefined
      }
    >
      {sub.extraPacks > 0 && sub.extraCents && (
        <p className="text-sm">{t("admin.plan.packs", { count: sub.extraPacks, price: eur(sub.extraCents) })}</p>
      )}
      {state && <p className="text-sm">{state}</p>}
      <PendingChange token={token} sub={sub} busy={busy} run={run} onView={onView} />
      <div className="flex flex-wrap gap-2">
        {sub.cancelAtPeriodEnd ? (
          <Button disabled={busy} onClick={set(() => api.organisationPlan.resume(token))}>
            {t("admin.plan.resume")}
          </Button>
        ) : (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={async () => {
              if (await askConfirm(t("admin.plan.cancelConfirm"))) set(() => api.organisationPlan.cancel(token))();
            }}
          >
            {t("admin.plan.cancel")}
          </Button>
        )}
        <Button variant="ghost" disabled={busy} onClick={() => void go(() => api.organisationPlan.portal(token))}>
          {t("admin.plan.portal")}
        </Button>
      </div>
      {sub.voucher ? (
        <VoucherLine voucher={sub.voucher} />
      ) : (
        ["trialing", "active", "past_due"].includes(sub.status) &&
        !sub.cancelAtPeriodEnd && (
          <RedeemVoucher
            busy={busy}
            onRedeem={(code) => void run(async () => onView(await api.organisationPlan.voucher(token, code)))}
          />
        )
      )}
    </Fold>
  );
}
