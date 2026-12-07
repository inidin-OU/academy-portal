"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { VoucherField } from "@/components/vouchers";
import {
  ContentWaiverBoxes,
  NO_CONTENT_WAIVER,
  contentWaiverGiven,
  type ContentWaiver,
} from "@/components/withdrawal-waiver";
import Link from "next/link";
import type { CourseOffer, CourseOfferPurchase, CreateCourseOffer, PriceVat } from "@academy/contracts";
import { VatNote } from "@/components/vat-note";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { ListToolbar, matches } from "@/components/summary-list";
import { PillTabs } from "@/components/tabs";
import { Explain } from "@/components/steps";
import { OfferPurchaseRow } from "@/components/purchases/offer-purchase-row";
import { OfferContents, OfferFolds, SoldRows } from "@/components/sales/offer-rows";

export function AdminCourseOffers({ token }: { token: string }) {
  const { t } = useI18n(),
    errorText = useErrorText();
  const [data, setData] = useState<Awaited<ReturnType<typeof api.courseOffers.admin>> | null>(null);
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const [form, setForm] = useState<CreateCourseOffer>({
    title: "",
    summary: "",
    amountCents: 0,
    currency: "eur",
    interval: "once",
    courseIds: [],
  });
  const load = useCallback(async () => {
    setData(await api.courseOffers.admin(token));
  }, [token]);
  useEffect(() => {
    void load().catch((e) => setError(errorText(e)));
  }, [load, errorText]);
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const [part, setPart] = useState<"offers" | "sold">("offers");
  const creating = useDialog();
  const [courseSearch, setCourseSearch] = useState("");
  function create(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await api.courseOffers.create(token, form);
      setForm({ ...form, title: "", summary: "", courseIds: [] });
      creating.hide();
    });
  }
  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">{t("offers.title")}</h2>
          <Explain text={t("offers.adminIntro")} className="mt-1 max-w-2xl" />
        </div>
        {data && <Button onClick={() => creating.show()}>{t("offers.new")}</Button>}
      </div>
      {!creating.open && <ErrorText error={error} />}
      {!data ? (
        <p>{t("common.loading")}</p>
      ) : (
        <>
          <PillTabs
            tabs={[
              { id: "offers" as const, label: t("offers.title"), count: data.offers.length },
              { id: "sold" as const, label: t("offers.sales"), count: data.purchases.length },
            ]}
            value={part}
            onChange={setPart}
          />
          {/* A new offer is put together in a window; the course list there can be searched. */}
          <FormDialog
            {...creating.props}
            size="lg"
            title={t("offers.new")}
            dirty={!!form.title || form.courseIds.length > 0}
          >
            <ErrorText error={error} />
            <form className="space-y-3" onSubmit={create}>
              <Field label={t("offers.name")}>
                <Input
                  required
                  maxLength={180}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                />
              </Field>
              <Field label={t("offers.summary")}>
                <Textarea
                  maxLength={2000}
                  value={form.summary}
                  onChange={(e) => setForm({ ...form, summary: e.target.value })}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={t("offers.price")}>
                  <Input
                    required
                    type="number"
                    min="0.50"
                    max="100000"
                    step="0.01"
                    value={form.amountCents / 100}
                    onChange={(e) => setForm({ ...form, amountCents: Math.round(Number(e.target.value) * 100) })}
                  />
                </Field>
                <Field label={t("offers.currency")}>
                  <Select
                    value={form.currency}
                    onChange={(e) => setForm({ ...form, currency: e.target.value as CreateCourseOffer["currency"] })}
                  >
                    {["eur", "chf", "gbp", "usd"].map((x) => (
                      <option key={x} value={x}>
                        {x.toUpperCase()}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t("offers.billing")}>
                  <Select
                    value={form.interval}
                    onChange={(e) => setForm({ ...form, interval: e.target.value as CreateCourseOffer["interval"] })}
                  >
                    {(["once", "month", "year"] as const).map((x) => (
                      <option key={x} value={x}>
                        {t(`offers.interval.${x}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <fieldset className="space-y-2 rounded-xl border p-3">
                <legend className="px-1 text-sm font-medium">
                  {t("offers.courses")} ({form.courseIds.length})
                </legend>
                {data.courses.length === 0 && <p className="text-sm">{t("offers.noCourses")}</p>}
                {data.courses.length > 8 && <ListToolbar search={courseSearch} onSearch={setCourseSearch} />}
                {data.courses
                  .filter((c) => form.courseIds.includes(c.id) || matches(courseSearch, c.title))
                  .map((c) => (
                    <label className="flex items-center gap-2 text-sm" key={c.id}>
                      <input
                        type="checkbox"
                        checked={form.courseIds.includes(c.id)}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            courseIds: e.target.checked
                              ? [...form.courseIds, c.id]
                              : form.courseIds.filter((id) => id !== c.id),
                          })
                        }
                      />
                      {c.title}
                    </label>
                  ))}
              </fieldset>
              <Button disabled={busy || form.courseIds.length === 0 || form.courseIds.length > 50}>
                {t("offers.create")}
              </Button>
            </form>
          </FormDialog>
          {part === "offers" && (
            <OfferFolds
              offers={data.offers}
              busy={busy}
              onToggle={(o) =>
                void run(() =>
                  api.courseOffers.status(token, o.id, o.status === "published" ? "archived" : "published"),
                )
              }
            />
          )}
          {part === "sold" && <SoldRows purchases={data.purchases} />}
        </>
      )}
    </Card>
  );
}
export function PublicCourseOffers({ slug }: { slug: string }) {
  const { t } = useI18n(),
    { session, signIn } = useAuth(),
    errorText = useErrorText();
  const [offers, setOffers] = useState<CourseOffer[]>([]),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<Record<string, string>>({});
  // Digital content: access starts at once and the right of withdrawal ends with it (ADR 0254),
  // in two separate boxes where the organisation's seat or choice asks for them (ADR 0285).
  const [terms, setTerms] = useState<{ seller: string; twoStep: boolean; vat?: PriceVat }>({
    seller: "",
    twoStep: true,
  });
  const [waived, setWaived] = useState<Record<string, ContentWaiver>>({});
  const waiverOf = (id: string) => waived[id] ?? NO_CONTENT_WAIVER;
  const token = session?.token ?? null;
  useEffect(() => {
    // Signed in, like the page around it (ADR 0337).
    if (!token) return;
    void api.courseOffers.public(token, slug).then(
      (x) => {
        setOffers(x.offers);
        setTerms({ seller: x.seller, twoStep: x.waiverConfirmations, vat: x.vat });
      },
      (e) => setError(errorText(e)),
    );
  }, [slug, errorText, token]);
  async function buy(offer: CourseOffer) {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      // The existing public-catalog join preserves company-only and account-scope rules.
      const joined = await api.joinOrganisation(session.token, slug);
      signIn(joined);
      const w = waiverOf(offer.id);
      const checkout = await api.courseOffers.checkout(
        joined.token,
        offer.id,
        codes[offer.id] || undefined,
        w.waiver,
        terms.twoStep ? w.acknowledged : undefined,
      );
      window.location.assign(checkout.checkoutUrl);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  if (!offers.length && !error) return null;
  return (
    <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6" aria-label={t("offers.title")}>
      <h2 className="mb-3 text-2xl font-bold text-brand-600">{t("offers.title")}</h2>
      <p className="mb-5 text-sm text-slate-600">{t("offers.publicIntro")}</p>
      <ErrorText error={error} />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {offers.map((o) => (
          <Card className="space-y-4" key={o.id}>
            <OfferContents offer={o} />
            {o.interval !== "once" && <p className="text-sm">{t("offers.renewalTerms")}</p>}
            {session && (
              <VoucherField
                value={codes[o.id] ?? ""}
                onChange={(v) => setCodes({ ...codes, [o.id]: v })}
                items={[{ item: { kind: "offer", id: o.id } }]}
              />
            )}
            {session && (
              <ContentWaiverBoxes
                twoStep={terms.twoStep}
                seller={terms.seller}
                value={waiverOf(o.id)}
                onChange={(v) => setWaived({ ...waived, [o.id]: v })}
              />
            )}
            {session ? (
              <Button disabled={busy || !contentWaiverGiven(terms.twoStep, waiverOf(o.id))} onClick={() => void buy(o)}>
                {t("offers.checkout")}
              </Button>
            ) : (
              <Link
                className="font-semibold text-brand-600 underline"
                href={`/login?next=${encodeURIComponent("/o/" + slug)}`}
              >
                {t("offers.signIn")}
              </Link>
            )}
            <VatNote vat={terms.vat} />
          </Card>
        ))}
      </div>
    </section>
  );
}
/** `onCount` tells the page how many there are (Purchases shows them in a tab with that count). */
export function MyCourseOffers({ token, onCount }: { token: string; onCount?: (count: number) => void }) {
  const { t } = useI18n(),
    errorText = useErrorText();
  const [purchases, setPurchases] = useState<CourseOfferPurchase[]>([]),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setPurchases((await api.courseOffers.mine(token)).purchases);
  }, [token]);
  useEffect(() => onCount?.(purchases.length), [purchases.length, onCount]);
  useEffect(() => {
    let alive = true;
    const start = async () => {
      // Returning from Checkout is only a request to reconcile, never proof of payment.
      const id = new URLSearchParams(window.location.search).get("offer");
      if (id && /^[0-9a-f-]{36}$/i.test(id)) await api.courseOffers.action(token, id, "refresh");
      if (alive) await load();
    };
    void start().catch((e) => {
      if (alive) {
        setError(errorText(e));
        void load();
      }
    });
    return () => {
      alive = false;
    };
  }, [token, load, errorText]);
  async function action(p: CourseOfferPurchase, op: "refresh" | "cancel" | "billing") {
    if (op === "cancel" && !(await askConfirm(t("offers.cancelConfirm")))) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.courseOffers.action(token, p.id, op);
      if (op === "billing" && result.url) window.location.assign(result.url);
      else await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function redeem(p: CourseOfferPurchase, code: string) {
    setBusy(true);
    setError(null);
    try {
      setPurchases((await api.courseOffers.voucher(token, p.id, code)).purchases);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      {!onCount && <h2 className="text-xl font-semibold">{t("offers.title")}</h2>}
      <ErrorText error={error} />
      {!purchases.length && <p className="text-sm text-slate-500">{t("offers.noPurchases")}</p>}
      {purchases.map((p) => (
        <OfferPurchaseRow
          key={p.id}
          p={p}
          busy={busy}
          onAction={(op) => void action(p, op)}
          onRedeem={(code) => void redeem(p, code)}
        />
      ))}
    </div>
  );
}
