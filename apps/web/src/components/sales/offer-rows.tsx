"use client";

import { useState } from "react";
import type { CourseOffer, CourseOfferPurchase } from "@academy/contracts";
import { Badge, Button, Select } from "@/components/ui";
import { Fold, Folds } from "@/components/fold";
import { ListToolbar, SummaryList, SummaryRow, matches } from "@/components/summary-list";
import { useI18n } from "@/lib/i18n";

/** An offer's name, description, price and the courses in it. */
export function OfferContents({ offer }: { offer: CourseOffer | CourseOfferPurchase["offer"] }) {
  const { t, number } = useI18n();
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">{offer.title}</h3>
      <p className="whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">{offer.summary}</p>
      <p className="font-semibold">
        {number(offer.amountCents / 100, { style: "currency", currency: offer.currency.toUpperCase() })} ·{" "}
        {t(`offers.interval.${offer.interval}`)}
      </p>
      <ul className="list-disc pl-5 text-sm">
        {offer.courses.map((c) => (
          <li key={c.id}>{c.title}</li>
        ))}
      </ul>
    </div>
  );
}

const OFFER_TONE = { draft: "amber", published: "green", archived: "slate" } as const;

/**
 * Sales → Offers → the offers: one folded line each (no open cards), with price,
 * billing, how many courses and the state; opened it shows the contents and publish or archive.
 */
export function OfferFolds({
  offers,
  busy,
  onToggle,
}: {
  offers: CourseOffer[];
  busy: boolean;
  onToggle: (o: CourseOffer) => void;
}) {
  const { t, number } = useI18n();
  if (!offers.length) return <p className="text-sm text-slate-500">{t("offers.none")}</p>;
  return (
    <Folds>
      {offers.map((o) => (
        <Fold
          key={o.id}
          testId="course-offer"
          title={o.title}
          meta={`${number(o.amountCents / 100, { style: "currency", currency: o.currency.toUpperCase() })} · ${t(`offers.interval.${o.interval}`)} · ${t("offers.courseCount", { count: o.courses.length })}`}
          aside={<Badge tone={OFFER_TONE[o.status]}>{t(`offers.status.${o.status}`)}</Badge>}
        >
          <OfferContents offer={o} />
          <Button disabled={busy} variant="secondary" onClick={() => onToggle(o)}>
            {t(o.status === "published" ? "offers.archive" : "offers.publish")}
          </Button>
        </Fold>
      ))}
    </Folds>
  );
}

const SOLD_STATES = ["active", "pending", "cancelled", "expired", "refunded", "failed"] as const;
const SOLD_TONE = {
  active: "green",
  pending: "amber",
  cancelled: "slate",
  expired: "slate",
  refunded: "brand",
  failed: "amber",
} as const;

/** Sales → Offers → the purchases: one row each, with a search by buyer or offer and a filter by state. */
export function SoldRows({ purchases }: { purchases: CourseOfferPurchase[] }) {
  const { t, date } = useI18n();
  const [search, setSearch] = useState("");
  const [state, setState] = useState("");
  if (!purchases.length) return <p className="text-sm text-slate-500">{t("offers.noneSold")}</p>;
  const shown = purchases.filter((p) => (!state || p.status === state) && matches(search, p.offer.title, p.buyer));
  return (
    <div className="space-y-3">
      <ListToolbar
        search={search}
        onSearch={setSearch}
        searchLabel={t("offers.searchSold")}
        count={purchases.length}
        shown={shown.length}
        filters={
          <Select
            value={state}
            onChange={(e) => setState(e.target.value)}
            aria-label={t("offers.stateLabel")}
            className="!w-auto"
          >
            <option value="">{t("offers.allStates")}</option>
            {SOLD_STATES.map((s) => (
              <option key={s} value={s}>
                {t(`offers.status.${s}`)}
              </option>
            ))}
          </Select>
        }
      />
      <SummaryList empty={t("admin.people.noMatch")} label={t("offers.sales")} testId="course-offer-sales">
        {shown.map((p) => (
          <SummaryRow
            key={p.id}
            title={p.offer.title}
            meta={
              <>
                {p.buyer ?? t("offers.erased")} · {date(p.createdAt)}
                {p.cancelAtPeriodEnd && <span className="block">{t("offers.cancellationScheduled")}</span>}
                {p.syncError && <span className="block text-amber-700">{t("offers.syncError")}</span>}
              </>
            }
            aside={<Badge tone={SOLD_TONE[p.status]}>{t(`offers.status.${p.status}`)}</Badge>}
          />
        ))}
      </SummaryList>
    </div>
  );
}
