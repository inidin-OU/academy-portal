"use client";

import { useEffect, useMemo, useState } from "react";
import type { CurrencyAmount, LearnerDetail, LearnerStats, LearnerSummary } from "@academy/contracts";
import { api } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { Fold, Folds } from "@/components/fold";
import { ListToolbar, SummaryList, SummaryRow, matches } from "@/components/summary-list";
import { PillTabs, TabBar, useTab } from "@/components/tabs";
import { LearnerVouchers } from "@/components/vouchers";
import { BarList, StatTile } from "@/components/charts";

const tones = { paid: "green", pending: "amber", expired: "slate", refunded: "brand", failed: "amber" } as const;

/** Free learners, the organisation's own, or the statistics: the page's tabs (#external, #internal, #stats). */
const KINDS = ["external", "internal", "stats"] as const;
type Kind = (typeof KINDS)[number];

/**
 * Learners (ADR 0023): free learners from the catalog (read-only: their platform account is their
 * own) and the organisation's own learners, with what they booked and paid, what is still open,
 * and their progress here. Mentoring stays between mentor and mentee.
 */
export function LearnersPanel({ token }: { token: string }) {
  const { t, number, date, relative } = useI18n();
  const errorText = useErrorText();
  const [kind, setKind] = useTab<Kind>(KINDS);
  const [learners, setLearners] = useState<LearnerSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    setLearners(null);
    setOpen(null);
    if (kind === "stats") return;
    api.learners(token, kind).then(
      (r) => setLearners(r.learners),
      (e) => setError(errorText(e)),
    );
  }, [token, kind, errorText]);

  const money = (cents: number, currency: string) =>
    number(cents / 100, { style: "currency", currency: currency.toUpperCase() });
  const paid = (l: LearnerSummary) => (l.paid.length ? l.paid.map((p) => money(p.cents, p.currency)).join(" · ") : "–");
  const shown = useMemo(
    () => (learners ?? []).filter((l) => matches(query, l.name, l.email) && (!onlyOpen || l.open > 0)),
    [learners, query, onlyOpen],
  );
  const learner = open ? learners?.find((l) => l.id === open) : undefined;

  function exportCsv() {
    const head = [
      "name",
      "email",
      "since",
      "last_active",
      "courses",
      "bookings",
      "paid",
      "open",
      "refunded",
      "contact_consent",
    ];
    const rows = shown.map((l) => [
      l.name,
      l.email,
      l.since.slice(0, 10),
      l.lastActiveAt?.slice(0, 10) ?? "",
      l.courses,
      l.bookings,
      l.paid.map((p) => `${(p.cents / 100).toFixed(2)} ${p.currency.toUpperCase()}`).join(" + "),
      l.open,
      l.refunded,
      l.contactConsent ? "yes" : "no",
    ]);
    // Quoted and kept from being read as formulas (lib/csv.ts): free learners choose their names themselves.
    const csv = toCsv([head, ...rows.map((r) => r.map(String))]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `learners-${kind}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("admin.learners.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">
          {t(
            kind === "external"
              ? "admin.learners.externalHint"
              : kind === "internal"
                ? "admin.learners.internalHint"
                : "admin.learners.statsHint",
          )}
        </p>
      </div>
      <TabBar
        tabs={KINDS.map((k) => ({ id: k, label: t(`admin.learners.kind.${k}`) }))}
        value={kind}
        onChange={setKind}
        label={t("admin.learners.title")}
      />
      <ErrorText error={error} />
      {kind === "stats" ? (
        <StatsView token={token} money={money} />
      ) : !learners ? (
        !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>
      ) : (
        <>
          <ListToolbar
            search={query}
            onSearch={setQuery}
            searchLabel={t("admin.learners.search")}
            count={learners.length}
            shown={shown.length}
            filters={
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
                {t("admin.learners.onlyOpen")}
              </label>
            }
            actions={
              <Button variant="secondary" onClick={exportCsv} disabled={!shown.length}>
                {t("admin.learners.export")}
              </Button>
            }
          />
          <SummaryList empty={t("admin.learners.none")} testId="learners" label={t("admin.learners.title")}>
            {shown.map((l) => (
              <SummaryRow
                key={l.id}
                title={l.name}
                meta={[
                  l.email,
                  t("admin.learners.since", { date: date(l.since) }),
                  l.lastActiveAt && t("admin.learners.lastActive", { when: relative(l.lastActiveAt) }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                aside={
                  <>
                    <span className="hidden text-xs text-slate-500 sm:inline">
                      {t("admin.learners.courses", { count: l.courses })} ·{" "}
                      {t("admin.learners.bookings", { count: l.bookings })}
                    </span>
                    <span className="text-sm font-medium tabular-nums">{paid(l)}</span>
                    {l.open > 0 && <Badge tone="amber">{t("admin.learners.open", { count: l.open })}</Badge>}
                    {l.contactConsent && <Badge tone="green">{t("admin.learners.contactOk")}</Badge>}
                  </>
                }
                onOpen={() => setOpen(l.id)}
              />
            ))}
          </SummaryList>
        </>
      )}
      {learner && (
        <FormDialog open onClose={() => setOpen(null)} size="lg" title={learner.name} intro={learner.email}>
          <LearnerCard token={token} id={learner.id} money={money} />
        </FormDialog>
      )}
    </Card>
  );
}

type LearnerPart = "orders" | "courses" | "live" | "certificates" | "vouchers";

/** One learner's orders, courses, live sessions, certificates and vouchers, one part at a time. */
function LearnerCard({
  token,
  id,
  money,
}: {
  token: string;
  id: string;
  money: (cents: number, currency: string) => string;
}) {
  const { t, date, dateTime } = useI18n();
  const errorText = useErrorText();
  const [detail, setDetail] = useState<LearnerDetail | null>(null);
  const [part, setPart] = useState<LearnerPart>("orders");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.learner(token, id).then(setDetail, (e) => setError(errorText(e)));
  }, [token, id, errorText]);

  if (error) return <ErrorText error={error} />;
  if (!detail) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const parts: { id: LearnerPart; label: string; count?: number }[] = [
    { id: "orders", label: t("admin.learners.ordersTitle"), count: detail.orders.length },
    { id: "courses", label: t("admin.learners.coursesTitle"), count: detail.courses.length },
    ...(detail.live.length
      ? [{ id: "live" as const, label: t("admin.learners.liveTitle"), count: detail.live.length }]
      : []),
    ...(detail.certificates.length
      ? [
          {
            id: "certificates" as const,
            label: t("admin.learners.certificatesTitle"),
            count: detail.certificates.length,
          },
        ]
      : []),
    { id: "vouchers", label: t("vouchers.title") },
  ];
  return (
    <div className="space-y-4 text-sm" data-testid="learner-detail">
      {!detail.learner.external && <p className="text-xs text-slate-500">{t("admin.learners.editUnderPeople")}</p>}
      <PillTabs tabs={parts} value={part} onChange={setPart} label={detail.learner.name} />

      {part === "orders" &&
        (detail.orders.length === 0 ? (
          <p className="text-slate-500">{t("admin.learners.noOrders")}</p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-700">
            {detail.orders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{o.item.title || t(`learn.purchases.kind.${o.item.kind}`)}</span>
                  <span className="block text-xs text-slate-500">
                    {t(`learn.purchases.kind.${o.item.kind}`)} · {date(o.paidAt ?? o.createdAt)}
                    {o.invoiceNumber && ` · ${t("learn.purchases.invoiceNumber", { number: o.invoiceNumber })}`}
                    {o.discountCents > 0 &&
                      ` · ${t("learn.purchases.discount", { amount: money(o.discountCents, o.currency) })}`}
                    {o.taxCents !== null && ` · ${t("learn.purchases.tax", { amount: money(o.taxCents, o.currency) })}`}
                  </span>
                </span>
                <span className="font-medium tabular-nums">{money(o.amountCents, o.currency)}</span>
                <Badge tone={tones[o.status]}>{t(`admin.sales.status.${o.status}`)}</Badge>
              </li>
            ))}
          </ul>
        ))}

      {part === "courses" &&
        (detail.courses.length === 0 ? (
          <p className="text-slate-500">{t("admin.learners.noCourses")}</p>
        ) : (
          <ul className="space-y-2">
            {detail.courses.map((c) => (
              <li key={c.id} className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <span className="h-2 w-28 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" aria-hidden>
                  <span className="block h-full bg-teal-500" style={{ width: `${Math.round(c.percent)}%` }} />
                </span>
                <span className="w-24 text-right text-xs text-slate-500">
                  {c.state === "done"
                    ? t("learn.everywhere.done")
                    : t("learn.everywhere.percent", { percent: Math.round(c.percent) })}
                </span>
              </li>
            ))}
          </ul>
        ))}

      {part === "live" && (
        <ul className="space-y-1">
          {detail.live.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{s.title}</span>
              <span className="text-xs text-slate-500">{dateTime(s.scheduledStart)}</span>
              {s.attended && <Badge tone="green">{t("admin.learners.attended")}</Badge>}
            </li>
          ))}
        </ul>
      )}

      {part === "vouchers" && <LearnerVouchers token={token} userId={id} />}

      {part === "certificates" && (
        <ul className="space-y-1">
          {detail.certificates.map((b) => (
            <li key={b.courseId} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{b.courseTitle}</span>
              <span className="text-xs text-slate-500">{date(b.issuedAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Admin → Learners → Statistics: what the organisation sold and how its learners do. */
function StatsView({ token, money }: { token: string; money: (cents: number, currency: string) => string }) {
  const { t, number, formatAt } = useI18n();
  const errorText = useErrorText();
  const [stats, setStats] = useState<LearnerStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.learnerStats(token).then(setStats, (e) => setError(errorText(e)));
  }, [token, errorText]);
  if (error) return <ErrorText error={error} />;
  if (!stats) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const amounts = (list: CurrencyAmount[]) =>
    list.length
      ? list.map((a) => money(a.cents, a.currency)).join(" · ")
      : money(0, stats.revenue[0]?.currency ?? "eur");
  // Months and best sellers in the currency that sold most (others show in the tooltip).
  const main = [...stats.revenue].sort((a, b) => b.paidCents - a.paidCents)[0]?.currency ?? "eur";
  const centsIn = (list: CurrencyAmount[]) => list.find((a) => a.currency === main)?.cents ?? 0;
  return (
    <div className="space-y-4" data-testid="learner-stats">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(stats.revenue.length
          ? stats.revenue
          : [{ currency: main, paidCents: 0, taxCents: 0, discountCents: 0, refundedCents: 0 }]
        ).map((r) => (
          <StatTile
            key={r.currency}
            label={t("admin.learners.stats.revenue", { currency: r.currency.toUpperCase() })}
            value={money(r.paidCents, r.currency)}
            note={t("admin.learners.stats.revenueNote", {
              tax: money(r.taxCents, r.currency),
              discount: money(r.discountCents, r.currency),
              refunded: money(r.refundedCents, r.currency),
            })}
          />
        ))}
        <StatTile
          label={t("admin.learners.stats.bookings")}
          value={stats.bookings}
          note={t("admin.learners.stats.buyers", { count: stats.buyers, returning: stats.returningBuyers })}
        />
        <StatTile label={t("admin.learners.stats.active")} value={stats.activeLearners30d} />
        <StatTile
          label={t("admin.learners.stats.abandoned")}
          value={stats.abandoned30d}
          note={t("admin.learners.stats.refunds", { count: stats.refunds })}
        />
        <StatTile label={t("admin.learners.stats.vouchers")} value={stats.voucherRedemptions} />
      </div>
      <Folds>
        <Fold
          defaultOpen
          title={t("admin.learners.stats.byMonth", { currency: main.toUpperCase() })}
          count={stats.months.length}
        >
          <BarList
            rows={stats.months.map((m) => ({
              // The middle of a calendar month: that month in every zone.
              label: formatAt(`${m.month}-15T12:00:00Z`, { month: "short", year: "2-digit" }),
              value: centsIn(m.revenue),
              detail: `${amounts(m.revenue)} · ${t("admin.learners.bookings", { count: m.bookings })} · ${t("admin.learners.stats.newBuyers", { count: m.newBuyers })}`,
            }))}
            format={(v) => money(v, main)}
          />
        </Fold>
        <Fold title={t("admin.learners.stats.products")} count={stats.products.length}>
          <BarList
            rows={stats.products.map((x) => ({
              label: x.title || t(`learn.purchases.kind.${x.kind}`),
              value: x.bookings,
              detail: amounts(x.revenue),
            }))}
            format={(v) => number(v)}
          />
        </Fold>
        <Fold title={t("admin.learners.stats.completion")} count={stats.courses.length}>
          <BarList
            rows={stats.courses.map((c) => ({
              label: c.title,
              value: c.enrolled ? Math.round((c.completed / c.enrolled) * 100) : 0,
              detail: t("admin.learners.stats.completed", { completed: c.completed, enrolled: c.enrolled }),
            }))}
            max={100}
            format={(v) => `${v} %`}
          />
        </Fold>
      </Folds>
    </div>
  );
}
