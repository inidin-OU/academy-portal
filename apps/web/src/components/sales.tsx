"use client";

import { useEffect, useMemo, useState } from "react";
import type { OrderView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Card, ErrorText } from "@/components/ui";
import { OrdersList } from "@/components/sales/orders-list";
import { useInternalAudience } from "@/lib/organisation-audience";

/** Course purchases through the public catalog. */
export function SalesPanel({ token }: { token: string }) {
  const { t, number } = useI18n();
  const errorText = useErrorText();
  const [data, setData] = useState<{ orders: OrderView[]; payments: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // An internal organisation sees its earlier sales only: no hint to set up payments (ADR 0485).
  const internal = useInternalAudience();

  useEffect(() => {
    api
      .orders(token)
      .then(setData)
      .catch((e) => setError(errorText(e)));
  }, [token, errorText]);

  const money = (cents: number, currency: string) =>
    number(cents / 100, { style: "currency", currency: currency.toUpperCase() });

  // Paid totals per currency (an organisation may sell in more than one).
  const totals = useMemo(() => {
    const sums = new Map<string, { cents: number; count: number }>();
    for (const o of data?.orders ?? []) {
      if (o.status !== "paid") continue;
      const s = sums.get(o.currency) ?? { cents: 0, count: 0 };
      s.cents += o.amountCents;
      s.count++;
      sums.set(o.currency, s);
    }
    return [...sums.entries()];
  }, [data]);

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("admin.sales.title")}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("admin.sales.subtitle")}</p>
      </div>
      <ErrorText error={error} />
      {data && !data.payments && !internal && (
        <div
          className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
          role="note"
        >
          <p className="font-medium">{t("admin.sales.notSetUp")}</p>
          <p className="mt-1">{t("admin.sales.notSetUpHint")}</p>
        </div>
      )}
      {!data ? (
        !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>
      ) : data.orders.length === 0 ? (
        <p className="text-sm text-slate-500">{t("admin.sales.empty")}</p>
      ) : (
        <>
          <dl className="flex flex-wrap gap-3">
            {(totals.length ? totals : [["eur", { cents: 0, count: 0 }] as const]).map(([currency, s]) => (
              <div key={currency} className="rounded-lg bg-slate-50 px-4 py-3 dark:bg-slate-800/50">
                <dt className="text-xs text-slate-500">{t("admin.sales.totalPaid", { count: s.count })}</dt>
                <dd className="text-xl font-semibold tabular-nums">{money(s.cents, currency)}</dd>
              </div>
            ))}
          </dl>
          <OrdersList orders={data.orders} />
        </>
      )}
    </Card>
  );
}
