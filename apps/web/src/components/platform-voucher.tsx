"use client";

import { useState } from "react";
import type { SubscriptionVoucher } from "@academy/contracts";
import { Button, Input } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { VoucherCheck, type VoucherCheckItem } from "@/components/vouchers";

/** A voucher's code as typed: capitals, digits and dashes only. */
const clean = (v: string) =>
  v
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, 32);

/** The voucher field at checkout (ADR 0222): optional, checked when buying; with `items`, also before (ADR 0286). */
export function VoucherInput({
  value,
  onChange,
  items = [],
}: {
  value: string;
  onChange: (code: string) => void;
  items?: VoucherCheckItem[];
}) {
  const { t } = useI18n();
  const field = (
    <label className="block max-w-xs text-sm">
      <span className="mb-1 block text-slate-600 dark:text-slate-300">{t("vouchers.platform.field")}</span>
      <Input
        value={value}
        onChange={(e) => onChange(clean(e.target.value))}
        placeholder={t("vouchers.platform.placeholder")}
        autoComplete="off"
        spellCheck={false}
        data-testid="voucher-code"
      />
    </label>
  );
  if (!items.length) return field;
  return (
    <div className="space-y-2">
      {field}
      <VoucherCheck code={value} items={items} />
    </div>
  );
}

/** A voucher entered on a running subscription: it works from the next payment on. */
export function RedeemVoucher({ busy, onRedeem }: { busy: boolean; onRedeem: (code: string) => void }) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length >= 4) onRedeem(code);
      }}
    >
      <VoucherInput value={code} onChange={setCode} />
      <Button type="submit" variant="secondary" disabled={busy || code.length < 4}>
        {t("vouchers.platform.redeem")}
      </Button>
      <p className="w-full text-xs text-slate-500">{t("vouchers.platform.redeemHint")}</p>
    </form>
  );
}

/** What a subscription's voucher takes off, and for how long. */
export function VoucherLine({ voucher }: { voucher: SubscriptionVoucher }) {
  const { t, number, date } = useI18n();
  const off =
    voucher.percentOff !== null
      ? `${voucher.percentOff} %`
      : number(voucher.amountOffCents! / 100, {
          style: "currency",
          currency: (voucher.currency ?? "eur").toUpperCase(),
        });
  return (
    <p className="text-sm text-teal-700 dark:text-teal-300" data-testid="subscription-voucher">
      {voucher.duration === "months"
        ? t("vouchers.platform.runsMonths", {
            code: voucher.code,
            off,
            months: voucher.months ?? 0,
            ...(voucher.until ? { date: date(voucher.until) } : { date: "" }),
          })
        : t("vouchers.platform.runsOnce", { code: voucher.code, off })}
    </p>
  );
}
