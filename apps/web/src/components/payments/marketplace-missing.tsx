"use client";

import { useEffect, useState } from "react";
import type { MarketplaceProvider } from "@academy/contracts";
import { PlatformMissingPanel } from "@/components/platform-not-set-up";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";

/** Each provider's own heading, as its panel shows it. */
const titles: Record<Exclude<MarketplaceProvider, "manual">, MessageKey> = {
  stripe: "marketplaceStripe.title",
  mollie: "mollie.org.title",
  mangopay: "mangopay.org.title",
  adyen: "adyen.org.title",
  viva: "viva.org.title",
};

/**
 * Sales → Payments → Marketplace: the providers the organisation's terms name that the platform
 * hasn't set up yet. Their own panels stay hidden until then; each shows here as "not set up yet",
 * with a ticket that asks the platform for it.
 */
export function MarketplaceMissing({ token }: { token: string }) {
  const { t } = useI18n();
  const [missing, setMissing] = useState<MarketplaceProvider[]>([]);
  useEffect(() => {
    // Only a hint: without the answer the page simply shows no such panel.
    api.marketplaceStripe(token).then(
      (v) => setMissing(v.missingAtPlatform ?? []),
      () => setMissing([]),
    );
  }, [token]);
  return (
    <>
      {missing.map((p) =>
        p === "manual" ? null : (
          <PlatformMissingPanel key={p} id={p} feature={p} title={t(titles[p])} help="marketplace" />
        ),
      )}
    </>
  );
}
