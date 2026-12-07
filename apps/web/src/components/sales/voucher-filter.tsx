"use client";

import { useState } from "react";
import type { VoucherView } from "@academy/contracts";
import { Button, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

export const VOUCHER_STATES = ["active", "usedUp", "revoked", "expired"] as const;
export type VoucherState = (typeof VOUCHER_STATES)[number];

/** Where a voucher stands: revoked, still redeemable, used up, or past its date. */
export function voucherState(v: VoucherView, now = Date.now()): VoucherState {
  if (v.revokedAt) return "revoked";
  if (v.active) return "active";
  if (v.maxRedemptions !== null && v.redeemed >= v.maxRedemptions) return "usedUp";
  if (v.validUntil && new Date(v.validUntil).getTime() < now) return "expired";
  return "usedUp";
}

/** Sales → Vouchers: the filter by state above the list (empty: all). */
export function VoucherStateFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  return (
    <Select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={t("vouchers.stateLabel")}
      className="!w-auto"
      data-testid="voucher-state-filter"
    >
      <option value="">{t("vouchers.states.all")}</option>
      {VOUCHER_STATES.map((s) => (
        <option key={s} value={s}>
          {t(`vouchers.states.${s}`)}
        </option>
      ))}
    </Select>
  );
}

/** The code of a voucher just created, with a button that copies it. */
export function MadeVoucher({ code }: { code: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <p
      role="status"
      className="flex flex-wrap items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
    >
      {t("vouchers.made")}{" "}
      <code className="rounded bg-white px-1.5 py-0.5 font-semibold dark:bg-slate-900">{code}</code>
      <Button
        type="button"
        variant="ghost"
        className="px-2 py-1"
        data-testid="voucher-copy"
        onClick={() =>
          void navigator.clipboard?.writeText(code).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          })
        }
      >
        {copied ? t("vouchers.copied") : t("vouchers.copy")}
      </Button>
    </p>
  );
}
