"use client";

import { useCallback, useEffect, useState } from "react";
import type { OrganisationPlanView } from "@academy/contracts";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { OrganisationAddons } from "@/components/organisation-addons";
import { OrganisationPlanDialog } from "@/components/organisation-plan-dialog";
import { Folds } from "@/components/fold";
import { PlanMeters } from "@/components/plan/plan-meters";
import { PlanFolds } from "@/components/plan/plan-folds";
import { SubscriptionFold } from "@/components/plan/subscription-fold";

/**
 * Administration → Plan and usage (ADR 0098): the organisation's plan, what it used this month
 * against its quotas, and buying, changing or cancelling a plan (net prices, paid in Stripe).
 */
export function OrganisationPlanPanel({ token }: { token: string }) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [view, setView] = useState<OrganisationPlanView | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(false);
  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      try {
        await action();
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  );
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const back = query.has("checkout"),
      addon = query.has("addon");
    // Back from Stripe: the plan, or an add-on bought once (ADR 0413), is read back at once.
    void run(async () =>
      setView(
        back
          ? await api.organisationPlan.sync(token)
          : addon
            ? await api.organisationPlan.addonSync(token)
            : await api.organisationPlan.get(token),
      ),
    );
    if (back || addon) window.history.replaceState(null, "", "/admin/plan");
  }, [token, run]);
  if (!view)
    return (
      <>
        <ErrorText error={error} />
        {!error && <p>{t("common.loading")}</p>}
      </>
    );
  const q = view.quotas,
    sub = view.subscription;
  const go = (load: () => Promise<{ url: string | null }>) =>
    run(async () => {
      const { url } = await load();
      if (url) window.location.assign(url);
    });
  return (
    <div className="max-w-4xl space-y-4">
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">{t(`admin.plan.names.${view.plan}`)}</h2>
          <Badge>{view.beta ? t("admin.plan.beta.badge") : t(`admin.plan.source.${view.source}`)}</Badge>
          {view.until && (
            <span className="text-sm text-slate-500">{t("admin.plan.until", { date: date(view.until) })}</span>
          )}
          {/* Booking and changing happen in a dialog (ADR 0419): plans, interval, packs, add-ons and what it all costs. */}
          {view.canBuy && (
            <Button
              className="ml-auto"
              disabled={busy}
              onClick={() => {
                setError(null);
                setDialog(true);
              }}
              data-testid="plan-open-dialog"
            >
              {t(sub ? "admin.plan.dialog.changeOpen" : "admin.plan.dialog.upgrade")}
            </Button>
          )}
        </div>
        {/* A plan from a beta code (ADR 0408): once its end is set, the organisation chooses its own below. */}
        {view.beta && (
          <p className="text-sm" data-testid="plan-beta">
            {view.until
              ? t("admin.plan.beta.ends", { plan: t(`admin.plan.names.${view.plan}`), date: date(view.until, "long") })
              : t("admin.plan.beta.open", { plan: t(`admin.plan.names.${view.plan}`) })}
          </p>
        )}
        {!view.enforced && <p className="text-sm text-slate-500">{t("admin.plan.notEnforced")}</p>}
        <PlanMeters view={view} />
        <p className="text-xs text-slate-500">
          {t("admin.plan.rules", { room: q.liveRoomSize })} {t("admin.plan.labRule")}
        </p>
      </Card>
      {!dialog && <ErrorText error={error} />}
      {dialog && (
        <OrganisationPlanDialog
          token={token}
          view={view}
          error={error}
          busy={busy}
          run={run}
          go={go}
          onView={setView}
          onClose={() => {
            setDialog(false);
            setError(null);
          }}
        />
      )}
      {sub && <SubscriptionFold token={token} sub={sub} busy={busy} run={run} go={go} onView={setView} />}
      {!view.canBuy && !sub && view.source !== "manual" && (
        <Card>
          <p className="text-sm text-slate-500">{t("admin.plan.noOffers")}</p>
        </Card>
      )}
      <OrganisationAddons token={token} view={view} busy={busy} run={run} go={go} onView={setView} />
      <Folds>
        <PlanFolds token={token} view={view} />
      </Folds>
    </div>
  );
}
