"use client";

import { useEffect, useState } from "react";
import type { MyPurchase } from "@academy/contracts";
import { Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { MyCourseOffers } from "@/components/course-offers";
import { CourseOrders } from "@/components/course-orders";
import { PurchaseList } from "@/components/purchases/purchase-list";
import { TabBar, useTab } from "@/components/tabs";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

// Three kinds of purchases, each in its own tab (no stacked page). Every purchase keeps
// its withdrawal button right at it (ADR 0281); "course-orders" is the old anchor of the third part.
const TABS = ["purchases", "offers", "course-orders"] as const;

/**
 * Purchases & invoices (ADR 0023): everything the person bought, from every organisation they
 * learn at, with the invoice or receipt each organisation's Stripe issued (for taxes, an employer).
 */
export default function PurchasesPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [purchases, setPurchases] = useState<MyPurchase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useTab(TABS);
  const [offers, setOffers] = useState<number | null>(null);
  const [orders, setOrders] = useState<number | null>(null);
  const token = session?.token;

  useEffect(() => {
    if (!token) return;
    api.myPurchases(token).then(
      (r) => setPurchases(r.purchases),
      (e) => setError(errorText(e)),
    );
    // Back from an offer's checkout: that offer's tab.
    if (new URLSearchParams(window.location.search).get("offer") && !window.location.hash) setTab("offers");
  }, [token, setTab, errorText]);

  if (!session) return null;

  async function openDocument(p: MyPurchase) {
    // Opened before the request, so the browser doesn't block it as a pop-up.
    const tab = window.open("", "_blank");
    setBusy(p.id);
    setError(null);
    try {
      const doc = await api.purchaseDocument(session!.token, p.id);
      if (tab) tab.location.href = doc.url;
      else window.location.assign(doc.url);
    } catch (e) {
      tab?.close();
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t("learn.purchases.title")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("learn.purchases.subtitle")}</p>
      </div>
      <TabBar
        tabs={[
          {
            id: "purchases" as const,
            label: `${t("learn.purchases.tabs.purchases")}${purchases ? ` (${purchases.length})` : ""}`,
          },
          {
            id: "offers" as const,
            label: `${t("learn.purchases.tabs.offers")}${offers !== null ? ` (${offers})` : ""}`,
          },
          {
            id: "course-orders" as const,
            label: `${t("learn.purchases.tabs.orders")}${orders !== null ? ` (${orders})` : ""}`,
          },
        ]}
        value={tab}
        onChange={setTab}
      />
      {/* All three stay mounted, so each tab's count is known and a checkout's return is reconciled. */}
      <div hidden={tab !== "purchases"} className="space-y-4">
        <ErrorText error={error} />
        {!purchases ? (
          !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>
        ) : purchases.length === 0 ? (
          <Card>
            <p className="text-sm text-slate-600 dark:text-slate-300">{t("learn.purchases.empty")}</p>
          </Card>
        ) : (
          <PurchaseList purchases={purchases} busy={busy} onDocument={(p) => void openDocument(p)} />
        )}
        <p className="text-xs text-slate-500">{t("learn.purchases.issuer")}</p>
      </div>
      <div hidden={tab !== "offers"}>
        <MyCourseOffers token={session.token} onCount={setOffers} />
      </div>
      {/* Courses on request and point packs: contracts with the platform itself (ADR 0277). */}
      <div hidden={tab !== "course-orders"}>
        <CourseOrders bought onCount={setOrders} />
      </div>
    </div>
  );
}
