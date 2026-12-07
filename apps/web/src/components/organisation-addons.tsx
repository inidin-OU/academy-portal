"use client";

import { useState } from "react";
import type { AddonOrderView, OrganisationPlanView, PublicAddon, RecurringAddonView } from "@academy/contracts";
import { askConfirm } from "@/components/dialogs";
import { Badge, Button, Card, Field, Input, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/**
 * Administration → Plan and usage: add-ons bought once (onboarding, packs of factory runs) at
 * Stripe Checkout, and add-ons the platform's team quotes (hours, Enterprise onboarding), asked
 * for here (ADR 0413). Prices are net.
 */
export function OrganisationAddons({
  token,
  view,
  busy,
  run,
  go,
  onView,
}: {
  token: string;
  view: OrganisationPlanView;
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
  go: (load: () => Promise<{ url: string | null }>) => Promise<void>;
  onView: (v: OrganisationPlanView) => void;
}) {
  const { t, number, date } = useI18n();
  const eur = (cents: number) => number(cents / 100, { style: "currency", currency: "EUR" });
  const [amount, setAmount] = useState<Record<string, number>>({});
  const [asking, setAsking] = useState<string | null>(null),
    [message, setMessage] = useState(""),
    [sent, setSent] = useState<string | null>(null);
  // Recurring add-ons go on the plan's subscription (ADR 0415): only with a plan the organisation pays for.
  const sub = view.subscription;
  const onPlan = !!sub && ["trialing", "active", "past_due"].includes(sub.status) && !sub.cancelAtPeriodEnd;
  const shown = view.addons.filter((a) => a.kind !== "recurring" || (a.key === "lab_node" && onPlan));
  const nodes = view.recurringAddons;
  if (!shown.length && !view.addonOrders.length && !nodes.length) return null;
  const termPrice = (a: PublicAddon) =>
    sub?.interval === "year" ? (a.yearlyCents ?? (a.monthlyCents ?? 0) * 12) : (a.monthlyCents ?? 0);
  const per = (interval: "month" | "year") => t(`premium.per.${interval}`);
  const order = (a: PublicAddon) =>
    run(async () => {
      if (
        !(await askConfirm(
          t("admin.addons.labNodeConfirm", { price: eur(termPrice(a)), interval: per(sub!.interval) }),
        ))
      )
        return;
      const { addon } = await api.organisationPlan.orderLabNode(token);
      onView({ ...view, recurringAddons: [addon, ...nodes] });
    });
  const change = (r: RecurringAddonView, keep: boolean) =>
    run(async () => {
      if (
        !keep &&
        r.status === "active" &&
        !(await askConfirm(
          t("admin.addons.labNodeCancelConfirm", { date: sub?.periodEnd ? date(sub.periodEnd, "long") : "" }),
        ))
      )
        return;
      const { addon } = keep
        ? await api.organisationPlan.keepRecurring(token, r.id)
        : await api.organisationPlan.cancelRecurring(token, r.id);
      onView({ ...view, recurringAddons: nodes.map((x) => (x.id === addon.id ? addon : x)) });
    });
  const qty = (a: PublicAddon) => Math.max(1, Math.min(a.maxQuantity, amount[a.key] ?? 1));
  const price = (a: PublicAddon) =>
    a.kind === "recurring"
      ? t("admin.addons.recurring", { price: eur(termPrice(a)), interval: per(sub?.interval ?? "month") })
      : a.kind === "one_time"
        ? t("admin.addons.once", { price: eur(a.onceCents ?? 0) })
        : a.onceCents
          ? t("admin.addons.perHour", { price: eur(a.onceCents) })
          : t("admin.addons.onQuote");
  const ask = (a: PublicAddon) =>
    run(async () => {
      const { order } = await api.organisationPlan.addonRequest(token, { addon: a.key, quantity: qty(a), message });
      setSent(order.addon);
      setAsking(null);
      setMessage("");
      onView({ ...view, addonOrders: [order, ...view.addonOrders] });
    });
  return (
    <Card className="space-y-4" data-testid="plan-addons">
      <div>
        <h2 className="font-semibold">{t("admin.addons.title")}</h2>
        <p className="text-sm text-slate-500">{t("admin.addons.hint")}</p>
      </div>
      {shown.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {shown.map((a) => (
            <div key={a.key} className="space-y-2 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <span className="block text-sm font-medium">{t(`admin.addons.names.${a.key}`)}</span>
              <span className="block text-xs text-slate-500">{t(`admin.addons.about.${a.key}`)}</span>
              <span className="block text-sm font-semibold">{price(a)}</span>
              {a.kind !== "recurring" && a.maxQuantity > 1 && (
                <Field label={t(a.kind === "on_request" ? "admin.addons.hours" : "admin.addons.quantity")}>
                  <Input
                    type="number"
                    min={1}
                    max={a.maxQuantity}
                    value={qty(a)}
                    onChange={(e) => setAmount({ ...amount, [a.key]: Number(e.target.value) || 1 })}
                  />
                </Field>
              )}
              {a.kind === "recurring" ? (
                <Button disabled={busy} onClick={() => void order(a)}>
                  {t("admin.addons.order")}
                </Button>
              ) : a.kind === "one_time" ? (
                <Button
                  disabled={busy}
                  onClick={() =>
                    void go(() => api.organisationPlan.addonCheckout(token, { addon: a.key, quantity: qty(a) }))
                  }
                >
                  {t("admin.addons.buy")}
                </Button>
              ) : asking === a.key ? (
                <div className="space-y-2">
                  <Field label={t("admin.addons.askLabel")}>
                    <Textarea
                      rows={4}
                      value={message}
                      maxLength={4000}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder={t("admin.addons.askPlaceholder")}
                    />
                  </Field>
                  <div className="flex gap-2">
                    <Button disabled={busy || message.trim().length < 10} onClick={() => void ask(a)}>
                      {t("admin.addons.send")}
                    </Button>
                    <Button variant="ghost" disabled={busy} onClick={() => setAsking(null)}>
                      {t("common.cancel")}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setAsking(a.key);
                    setSent(null);
                  }}
                >
                  {t("admin.addons.ask")}
                </Button>
              )}
              {sent === a.key && <p className="text-xs text-green-700 dark:text-green-400">{t("admin.addons.sent")}</p>}
            </div>
          ))}
        </div>
      )}
      {nodes.length > 0 && (
        <div className="space-y-1" data-testid="plan-recurring-addons">
          <h3 className="text-sm font-medium">{t("admin.addons.onPlan")}</h3>
          <ul className="space-y-1 text-sm">
            {nodes.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2">
                <span>{t(`admin.addons.names.${r.addon}`)}</span>
                <span className="text-slate-500">
                  {eur(r.unitCents)} {per(r.interval)}
                </span>
                <Badge>
                  {r.status === "active" && r.activeFrom
                    ? t("admin.addons.activeSince", { date: date(r.activeFrom) })
                    : r.status === "ending" && r.endsAt
                      ? t("admin.addons.endsOn", { date: date(r.endsAt) })
                      : t(r.status === "requested" ? "admin.addons.requested" : "admin.addons.ended")}
                </Badge>
                {(r.status === "requested" || r.status === "active") && (
                  <Button variant="ghost" disabled={busy} onClick={() => void change(r, false)}>
                    {t(r.status === "requested" ? "admin.addons.withdraw" : "admin.addons.cancel")}
                  </Button>
                )}
                {r.status === "ending" && (
                  <Button variant="ghost" disabled={busy} onClick={() => void change(r, true)}>
                    {t("admin.addons.keep")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {view.addonOrders.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-sm font-medium">{t("admin.addons.orders")}</h3>
          <ul className="space-y-1 text-sm">
            {view.addonOrders.map((o: AddonOrderView) => (
              <li key={o.id} className="flex flex-wrap items-center gap-2">
                <span>
                  {t(`admin.addons.names.${o.addon}`)}
                  {o.quantity > 1 ? ` × ${o.quantity}` : ""}
                </span>
                {o.amountCents !== null && <span className="text-slate-500">{eur(o.amountCents)}</span>}
                <Badge>{t(`admin.addons.status.${o.status}`)}</Badge>
                <span className="text-xs text-slate-500">{date(o.createdAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
