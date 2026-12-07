"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { MentoringPackage, MentoringPackageRequest, MentoringPurchase, PriceVat } from "@academy/contracts";
import { api } from "@/lib/api";
import { PayOnInvoice, usePaymentOptions } from "@/components/pay-on-invoice";
import { PayWithKlarna } from "@/components/pay-with-klarna";
import { VoucherField } from "@/components/vouchers";
import { WithdrawalWaiverBox } from "@/components/withdrawal-waiver";
import { VatNote } from "@/components/vat-note";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, Card, ErrorText, Field, Input, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { useInternalAudience } from "@/lib/organisation-audience";
import { usePackageFilter } from "./package-filter";

/** "€450" in the reader's language, or "Free". */
export function usePrice() {
  const { t, number } = useI18n();
  return (p: Pick<MentoringPackage, "priceCents" | "currency">) =>
    p.priceCents === null
      ? t("mentoring.packages.free")
      : number(p.priceCents / 100, { style: "currency", currency: p.currency.toUpperCase() });
}

/** Takes a free package (straight into the workspace) or opens the checkout for a paid one. */
export function useBuyPackage(onError: (e: string) => void) {
  const { session } = useAuth();
  const errorText = useErrorText();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const buy = async (p: MentoringPackage, voucher?: string, waiver?: boolean) => {
    if (!session) return;
    setBusy(p.id);
    try {
      if (p.priceCents === null) {
        const { workspaceId } = await api.takePackage(session.token, p.id);
        router.push(`/mentoring/${workspaceId}`);
      } else {
        const { checkoutUrl } = await api.packageCheckout(session.token, p.id, voucher?.trim() || undefined, waiver);
        window.location.assign(checkoutUrl);
      }
    } catch (e) {
      onError(errorText(e));
      setBusy(null);
    }
  };
  return { buy, busy };
}

/** A mentor's packages as offers: what's in it, the price and a button, and what the prices say about VAT (ADR 0287). */
export function PackageOffers({
  packages,
  vat,
  onError,
}: {
  packages: MentoringPackage[];
  vat: PriceVat | undefined;
  onError: (e: string) => void;
}) {
  const { t } = useI18n();
  const price = usePrice();
  const { buy, busy } = useBuyPackage(onError);
  // A voucher code from the organisation (ADR 0023), for a paid package; payment on invoice when offered.
  const [voucher, setVoucher] = useState("");
  // A service: the mentee asks for it to start within the withdrawal period (ADR 0254).
  const [waiver, setWaiver] = useState(false);
  const { session } = useAuth();
  const payOptions = usePaymentOptions(session?.token);
  if (!packages.length) return null;
  const paidPackages = packages.filter((p) => p.priceCents !== null);
  const anyPaid = paidPackages.length > 0;
  return (
    <div className="space-y-2">
      {anyPaid && (
        <VoucherField
          value={voucher}
          onChange={setVoucher}
          items={paidPackages.map((p) => ({
            item: { kind: "mentoring" as const, id: p.id },
            ...(paidPackages.length > 1 ? { label: p.title } : {}),
          }))}
        />
      )}
      {anyPaid && <WithdrawalWaiverBox kind="service" checked={waiver} onChange={setWaiver} />}
      <ul className="space-y-2">
        {packages.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-[#e1e8f3] bg-white p-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{p.title}</p>
              <p className="text-xs text-[#5b6b84]">
                {t("mentoring.packages.sessions", { count: p.sessions })}
                {p.validDays ? ` · ${t("mentoring.packages.validDays", { days: p.validDays })}` : ""}
              </p>
              {p.description && <p className="mt-1 text-sm text-[#5b6b84]">{p.description}</p>}
            </div>
            <span className="font-semibold tabular-nums">{price(p)}</span>
            <Button
              disabled={busy !== null || (p.priceCents !== null && !waiver)}
              onClick={() => void buy(p, voucher, p.priceCents !== null ? waiver : undefined)}
            >
              {p.priceCents === null ? t("mentoring.packages.take") : t("mentoring.packages.buy")}
            </Button>
            {p.priceCents !== null && session && (
              <div className="w-full">
                <PayOnInvoice
                  token={session.token}
                  kind="mentoring"
                  id={p.id}
                  options={payOptions}
                  voucher={voucher}
                  waiver={waiver}
                />
                <PayWithKlarna
                  token={session.token}
                  kind="mentoring"
                  id={p.id}
                  options={payOptions}
                  voucher={voucher}
                  waiver={waiver}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      {anyPaid && <VatNote vat={vat} />}
    </div>
  );
}

/** What the workspace holds from packages. */
export function PurchaseList({ purchases }: { purchases: MentoringPurchase[] }) {
  const { t, date } = useI18n();
  if (!purchases.length) return null;
  return (
    <ul className="divide-y divide-[#e1e8f3] text-sm">
      {purchases.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="font-medium">{p.title}</span>
          <span className="text-[#5b6b84] tabular-nums">
            {p.status === "refunded"
              ? t("mentoring.packages.refunded")
              : t("mentoring.packages.used", { used: p.sessionsUsed, total: p.sessionsTotal }) +
                (p.validUntil ? ` · ${t("mentoring.packages.until", { date: date(p.validUntil) })}` : "")}
          </span>
        </li>
      ))}
    </ul>
  );
}

type Draft = {
  title: string;
  description: string;
  sessions: string;
  price: string;
  currency: string;
  validDays: string;
  active: boolean;
};
const toDraft = (p?: MentoringPackage): Draft => ({
  title: p?.title ?? "",
  description: p?.description ?? "",
  sessions: String(p?.sessions ?? 3),
  price: p?.priceCents != null ? (p.priceCents / 100).toFixed(2) : "",
  currency: p?.currency ?? "eur",
  validDays: p?.validDays ? String(p.validDays) : "",
  active: p?.active ?? true,
});

function PackageForm({
  initial,
  canPrice,
  onSave,
  onCancel,
}: {
  initial?: MentoringPackage;
  canPrice: boolean;
  onSave: (body: MentoringPackageRequest) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const { t } = useI18n();
  const [d, setD] = useState<Draft>(toDraft(initial));
  const set = (k: keyof Draft, v: string | boolean) => setD((x) => ({ ...x, [k]: v }));
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const price = d.price.trim() ? Math.round(Number(d.price.replace(",", ".")) * 100) : null;
        const ok = await onSave({
          title: d.title.trim(),
          description: d.description.trim(),
          sessions: Number(d.sessions),
          priceCents: canPrice ? price : (initial?.priceCents ?? null),
          currency: d.currency,
          validDays: d.validDays ? Number(d.validDays) : null,
          active: d.active,
        });
        if (ok && !initial) setD(toDraft());
      }}
    >
      <div className="flex flex-wrap gap-2">
        <div className="min-w-48 flex-1">
          <Field label={t("mentoring.packages.title")}>
            <Input
              value={d.title}
              required
              maxLength={200}
              onChange={(e) => set("title", e.target.value)}
              placeholder={t("mentoring.packages.titlePlaceholder")}
            />
          </Field>
        </div>
        <Field label={t("mentoring.packages.sessionsLabel")}>
          <Input
            type="number"
            min={1}
            max={50}
            required
            value={d.sessions}
            onChange={(e) => set("sessions", e.target.value)}
            className="w-24"
          />
        </Field>
        <Field label={t("mentoring.packages.validLabel")} hint={t("mentoring.packages.validHint")}>
          <Input
            type="number"
            min={1}
            max={730}
            value={d.validDays}
            onChange={(e) => set("validDays", e.target.value)}
            className="w-28"
          />
        </Field>
      </div>
      <Field label={t("mentoring.packages.descriptionLabel")}>
        <Textarea
          rows={2}
          maxLength={2000}
          value={d.description}
          onChange={(e) => set("description", e.target.value)}
        />
      </Field>
      {canPrice ? (
        <div className="flex flex-wrap gap-2">
          <Field label={t("mentoring.packages.priceLabel")} hint={t("mentoring.packages.priceHint")}>
            <Input
              inputMode="decimal"
              value={d.price}
              onChange={(e) => set("price", e.target.value)}
              className="w-32"
            />
          </Field>
          <Field label={t("mentoring.packages.currency")}>
            <select
              value={d.currency}
              onChange={(e) => set("currency", e.target.value)}
              className="min-h-10 rounded-lg border border-[#e1e8f3] bg-white px-2 text-sm"
            >
              {["eur", "chf", "usd", "gbp"].map((c) => (
                <option key={c} value={c}>
                  {c.toUpperCase()}
                </option>
              ))}
            </select>
          </Field>
        </div>
      ) : (
        <p className="text-xs text-slate-500">{t("mentoring.packages.priceByAdmin")}</p>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={d.active}
          onChange={(e) => set("active", e.target.checked)}
          className="accent-brand-600"
        />
        {t("mentoring.packages.active")}
      </label>
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        )}
        <Button type="submit" disabled={!d.title.trim()}>
          {initial ? t("common.save") : t("mentoring.packages.add")}
        </Button>
      </div>
    </form>
  );
}

/**
 * Packages: the mentor's own (under "Offer my time"), or every mentor's for admins, who alone set
 * prices. Packages someone took can only be switched off.
 */
export function PackageManager({ scope }: { scope: "mine" | "all" }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const price = usePrice();
  const [list, setList] = useState<(MentoringPackage & { mentorName?: string })[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = session?.token;
  // Prices are for outsiders: an internal organisation's packages are free (ADR 0485).
  const internal = useInternalAudience();
  const canPrice = can(session?.user, "manageFinance") && !internal;

  const load = useCallback(() => {
    if (!token) return;
    (scope === "all" ? api.adminMentoringPackages(token) : api.myPackages(token)).then(
      (r) => setList(r.packages),
      (e) => setError(errorText(e)),
    );
  }, [token, scope, errorText]);
  useEffect(load, [load]);
  const filter = usePackageFilter(list, scope === "all");
  if (!session || !token) return null;

  const save = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      load();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };

  const editingPackage = editing ? list?.find((p) => p.id === editing) : undefined;
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-medium">
            {scope === "all" ? t("mentoring.packages.adminTitle") : t("mentoring.packages.mineTitle")}
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            {scope === "all" ? t("mentoring.packages.adminHint") : t("mentoring.packages.mineHint")}
          </p>
        </div>
        {scope === "mine" && <Button onClick={() => setCreating(true)}>{t("mentoring.packages.new")}</Button>}
      </div>
      {!editing && !creating && <ErrorText error={error} />}
      {filter.toolbar}
      {list === null ? (
        <p className="text-sm text-slate-500">{t("common.loading")}</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-slate-500">{t("mentoring.packages.none")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800" data-testid="mentoring-packages">
          {filter.shown.length === 0 && (
            <li className="py-3 text-sm text-slate-500">{t("mentoring.packages.filter.none")}</li>
          )}
          {filter.shown.map((p) => (
            <li key={p.id} className="space-y-2 py-3">
              {
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {p.title}
                      {p.mentorName ? <span className="font-normal text-slate-500"> · {p.mentorName}</span> : null}
                    </p>
                    <p className="text-xs text-slate-500">
                      {t("mentoring.packages.sessions", { count: p.sessions })}
                      {p.validDays ? ` · ${t("mentoring.packages.validDays", { days: p.validDays })}` : ""}
                    </p>
                  </div>
                  {!p.active && <Badge>{t("mentoring.packages.inactive")}</Badge>}
                  <Badge tone={p.priceCents === null ? "slate" : "green"}>{price(p)}</Badge>
                  <Button variant="secondary" onClick={() => setEditing(p.id)}>
                    {t("mentoring.workspace.edit")}
                  </Button>
                  <Button variant="ghost" onClick={() => void save(() => api.deletePackage(token, p.id))}>
                    {t("common.remove")}
                  </Button>
                </div>
              }
            </li>
          ))}
        </ul>
      )}
      {/* Creating and editing a package happen in a window. */}
      {editingPackage && (
        <FormDialog open onClose={() => setEditing(null)} size="lg" title={editingPackage.title}>
          <ErrorText error={error} />
          <PackageForm
            initial={editingPackage}
            canPrice={canPrice}
            onCancel={() => setEditing(null)}
            onSave={(body) =>
              save(() => api.updatePackage(token, editingPackage.id, body)).then((ok) => (ok && setEditing(null), ok))
            }
          />
        </FormDialog>
      )}
      {scope === "mine" && (
        <FormDialog open={creating} onClose={() => setCreating(false)} size="lg" title={t("mentoring.packages.new")}>
          <ErrorText error={error} />
          <PackageForm
            canPrice={canPrice}
            onCancel={() => setCreating(false)}
            onSave={(body) => save(() => api.createPackage(token, body)).then((ok) => (ok && setCreating(false), ok))}
          />
        </FormDialog>
      )}
    </Card>
  );
}
