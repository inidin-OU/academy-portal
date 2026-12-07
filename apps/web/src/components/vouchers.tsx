"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  CreateVoucherRequest,
  MyVoucher,
  VoucherAppliesTo,
  VoucherPreview,
  VoucherPreviewItem,
  VoucherView,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { Fold } from "@/components/fold";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { ListToolbar, matches } from "@/components/summary-list";
import { Explain } from "@/components/steps";
import { MadeVoucher, VoucherStateFilter, voucherState } from "@/components/sales/voucher-filter";

type VoucherTerms = Pick<VoucherView, "percentOff" | "amountOffCents" | "currency" | "appliesTo" | "validUntil"> & {
  itemTitle?: string | null;
};

/** "20 % off courses, until 1 March" in the interface language. */
export function useVoucherText() {
  const { t, number, date } = useI18n();
  return (v: VoucherTerms) => {
    const off =
      v.percentOff !== null
        ? `${v.percentOff} %`
        : number((v.amountOffCents ?? 0) / 100, { style: "currency", currency: (v.currency ?? "eur").toUpperCase() });
    const what = v.itemTitle ?? t(`vouchers.appliesTo.${v.appliesTo}`);
    return [t("vouchers.off", { off, what }), v.validUntil ? t("vouchers.until", { date: date(v.validUntil) }) : null]
      .filter(Boolean)
      .join(" · ");
  };
}

/** What a voucher is checked against before buying, with a name where there are several (a mentor's packages). */
export type VoucherCheckItem = { item: VoucherPreviewItem; label?: string };

/**
 * The check button beside a voucher code (ADR 0286): what the voucher takes off and the new total,
 * from the same checks as the checkout, or the checkout's error text. Shown signed in only; a result
 * belongs to the code it was checked for.
 */
export function VoucherCheck({
  code,
  items,
  onChecked,
}: {
  code: string;
  items: VoucherCheckItem[];
  /** The first item's preview after a check (null when the voucher doesn't apply), for a total shown elsewhere. */
  onChecked?: (code: string, preview: VoucherPreview | null) => void;
}) {
  const { t, number } = useI18n();
  const { session } = useAuth();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState<{
    code: string;
    results: { label?: string; preview: VoucherPreview | null; error: string | null }[];
  } | null>(null);
  const token = session?.token;
  if (!token || !items.length) return null;
  const money = (cents: number, currency: string) =>
    number(cents / 100, { style: "currency", currency: currency.toUpperCase() });
  async function check() {
    if (!token || !code.trim()) return;
    setBusy(true);
    const results = [];
    for (const { item, label } of items.slice(0, 5)) {
      try {
        results.push({ label, preview: await api.previewVoucher(token, { code: code.trim(), item }), error: null });
      } catch (err) {
        results.push({ label, preview: null, error: errorText(err) });
      }
    }
    setChecked({ code, results });
    onChecked?.(code, results[0]?.preview ?? null);
    setBusy(false);
  }
  const shown = checked?.code === code ? checked.results : null;
  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant="secondary"
        disabled={busy || !code.trim()}
        onClick={() => void check()}
        data-testid="voucher-check"
      >
        {busy ? t("vouchers.checking") : t("vouchers.check")}
      </Button>
      {shown?.map((r, i) => (
        <p
          key={i}
          className={`text-sm ${r.preview ? "text-teal-700 dark:text-teal-300" : "text-red-700 dark:text-red-300"}`}
          role={r.preview ? "status" : "alert"}
          data-testid="voucher-preview"
        >
          {r.label ? `${r.label}: ` : ""}
          {r.preview
            ? t("vouchers.preview", {
                off: money(r.preview.discountCents, r.preview.currency),
                total: money(r.preview.totalCents, r.preview.currency),
              })
            : r.error}
        </p>
      ))}
    </div>
  );
}

/** A voucher code field at checkout, folded away until someone has one; with `items`, a button checks the code before buying. */
export function VoucherField({
  value,
  onChange,
  items = [],
  onChecked,
}: {
  value: string;
  onChange: (v: string) => void;
  items?: VoucherCheckItem[];
  onChecked?: (code: string, preview: VoucherPreview | null) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(value !== "");
  if (!open) {
    return (
      <button type="button" className="text-sm text-brand-600 hover:underline" onClick={() => setOpen(true)}>
        {t("vouchers.enter")}
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        placeholder={t("vouchers.code")}
        aria-label={t("vouchers.code")}
        autoFocus
      />
      <VoucherCheck code={value} items={items} onChecked={onChecked} />
    </div>
  );
}

const APPLIES: VoucherAppliesTo[] = ["all", "course", "live", "mentoring", "offer"];

/** Creates a voucher: for anyone with the code, or (with `userId`) for one learner. */
function VoucherForm({
  token,
  userId,
  onCreated,
}: {
  token: string;
  userId?: string;
  onCreated: (v: VoucherView) => void;
}) {
  const { t } = useI18n();
  const [sent, setSent] = useState<string | null>(null);
  const errorText = useErrorText();
  const [kind, setKind] = useState<"percent" | "amount">("percent");
  const [value, setValue] = useState("");
  const [currency, setCurrency] = useState("eur");
  const [appliesTo, setAppliesTo] = useState<VoucherAppliesTo>("all");
  const [code, setCode] = useState("");
  const [until, setUntil] = useState("");
  const [max, setMax] = useState("");
  const [note, setNote] = useState("");
  // On a course subscription (ADR 0223): once, or for a number of months.
  const [duration, setDuration] = useState<"once" | "months">("once");
  const [months, setMonths] = useState("3");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const amount = Number(value.replace(",", "."));
    const body: CreateVoucherRequest = {
      ...(kind === "percent"
        ? { percentOff: Math.round(amount) }
        : { amountOffCents: Math.round(amount * 100), currency }),
      appliesTo,
      note,
      ...(userId ? { userId } : {}),
      ...(code.trim() ? { code: code.trim() } : {}),
      ...(until ? { validUntil: new Date(`${until}T23:59:59`).toISOString() } : {}),
      ...(max ? { maxRedemptions: Number(max) } : {}),
      ...(duration === "months" && (appliesTo === "all" || appliesTo === "offer")
        ? { duration, durationMonths: Number(months) || 1 }
        : {}),
    };
    try {
      const { voucher } = await api.createVoucher(token, body);
      onCreated(voucher);
      // A personal voucher goes out by email only with the learner's consent (ADR 0023).
      if (userId) setSent(t(voucher.emailed ? "vouchers.emailed" : "vouchers.notEmailed"));
      setValue("");
      setCode("");
      setNote("");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" data-testid="voucher-form">
      <Field label={t("vouchers.discount")}>
        <div className="flex gap-2">
          <Select value={kind} onChange={(e) => setKind(e.target.value as "percent" | "amount")} className="w-32">
            <option value="percent">%</option>
            <option value="amount">{t("vouchers.amount")}</option>
          </Select>
          <Input
            required
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="w-28"
          />
          {kind === "amount" && (
            <Input
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toLowerCase())}
              maxLength={3}
              className="w-20"
              aria-label={t("vouchers.currency")}
            />
          )}
        </div>
      </Field>
      <Field label={t("vouchers.for")}>
        <Select value={appliesTo} onChange={(e) => setAppliesTo(e.target.value as VoucherAppliesTo)}>
          {APPLIES.map((a) => (
            <option key={a} value={a}>
              {t(`vouchers.appliesTo.${a}`)}
            </option>
          ))}
        </Select>
      </Field>
      {!userId && (
        <Field label={t("vouchers.codeOptional")}>
          <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="SPRING-20" />
        </Field>
      )}
      {(appliesTo === "all" || appliesTo === "offer") && (
        <Field label={t("vouchers.platform.duration")} hint={t("vouchers.platform.durationHint")}>
          <div className="flex gap-2">
            <Select value={duration} onChange={(e) => setDuration(e.target.value as "once" | "months")}>
              <option value="once">{t("vouchers.platform.once")}</option>
              <option value="months">{t("vouchers.platform.forMonths")}</option>
            </Select>
            {duration === "months" && (
              <Input
                type="number"
                min={1}
                max={36}
                value={months}
                onChange={(e) => setMonths(e.target.value)}
                aria-label={t("vouchers.platform.months")}
                className="w-24"
              />
            )}
          </div>
        </Field>
      )}
      <Field label={t("vouchers.validUntil")}>
        <Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
      </Field>
      {!userId && (
        <Field label={t("vouchers.maxRedemptions")}>
          <Input inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ""))} />
        </Field>
      )}
      <Field label={t("vouchers.note")}>
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
      </Field>
      <div className="flex items-end gap-3 sm:col-span-2">
        <Button type="submit" disabled={busy}>
          {userId ? t("vouchers.give") : t("vouchers.create")}
        </Button>
        <ErrorText error={error} />
        {sent && <span className="text-sm text-slate-500">{sent}</span>}
      </div>
    </form>
  );
}

/** A list of vouchers with their terms, use and a way to revoke them. */
function VoucherList({
  token,
  vouchers,
  onChanged,
  empty,
}: {
  token: string;
  vouchers: VoucherView[];
  onChanged: (v: VoucherView) => void;
  /** Said when the list is empty (a search that finds nothing, say). */
  empty?: string;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const text = useVoucherText();
  const [error, setError] = useState<string | null>(null);
  if (!vouchers.length) return <p className="text-sm text-slate-500">{empty ?? t("vouchers.none")}</p>;
  return (
    <>
      <ErrorText error={error} />
      <ul className="divide-y divide-slate-100 dark:divide-slate-800" data-testid="vouchers">
        {vouchers.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
            <code className="rounded bg-slate-100 px-2 py-0.5 font-mono dark:bg-slate-800">{v.code}</code>
            <span className="min-w-0 flex-1">
              <span className="block">{text({ ...v, itemTitle: v.item?.title })}</span>
              <span className="block text-xs text-slate-500">
                {v.learner ? t("vouchers.personal", { name: v.learner.name }) : t("vouchers.forAnyone")}
                {" · "}
                {v.maxRedemptions !== null
                  ? t("vouchers.redeemedOf", { count: v.redeemed, max: v.maxRedemptions })
                  : t("vouchers.redeemed", { count: v.redeemed })}
                {v.note && ` · ${v.note}`}
              </span>
            </span>
            <Badge tone={v.active ? "green" : "slate"}>
              {t(v.revokedAt ? "vouchers.revoked" : v.active ? "vouchers.active" : "vouchers.inactive")}
            </Badge>
            {!v.revokedAt && (
              <Button
                variant="ghost"
                className="px-2 py-1"
                onClick={async () =>
                  (await askConfirm(t("vouchers.revokeConfirm", { code: v.code }))) &&
                  void api.revokeVoucher(token, v.id).then(
                    (r) => onChanged(r.voucher),
                    (e) => setError(errorText(e)),
                  )
                }
              >
                {t("vouchers.revoke")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Admin → Sales: the organisation's vouchers (ADR 0023). */
export function VouchersPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [vouchers, setVouchers] = useState<VoucherView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () =>
      api.vouchers(token).then(
        (r) => setVouchers(r.vouchers),
        (e) => setError(errorText(e)),
      ),
    [token, errorText],
  );
  useEffect(() => void load(), [load]);
  const replace = (v: VoucherView) => setVouchers((list) => (list ?? []).map((x) => (x.id === v.id ? v : x)));
  const creating = useDialog();
  const [made, setMade] = useState<VoucherView | null>(null);
  const [search, setSearch] = useState("");
  const [state, setState] = useState("");
  const shown = (vouchers ?? []).filter(
    (v) => (!state || voucherState(v) === state) && matches(search, v.code, v.note),
  );
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">{t("vouchers.title")}</h2>
          <Explain text={t("vouchers.hint")} className="mt-0.5 max-w-2xl" />
        </div>
        <Button onClick={() => (setMade(null), creating.show())}>{t("vouchers.new")}</Button>
      </div>
      {made && <MadeVoucher code={made.code} />}
      {/* Creating happens in a window; the new code shows on the page afterwards. */}
      <FormDialog {...creating.props} size="lg" title={t("vouchers.new")}>
        <VoucherForm
          token={token}
          onCreated={(v) => {
            setVouchers((list) => [v, ...(list ?? [])]);
            setMade(v);
            creating.hide();
          }}
        />
      </FormDialog>
      <ErrorText error={error} />
      {vouchers && vouchers.length > 0 && (
        <ListToolbar
          search={search}
          onSearch={setSearch}
          searchLabel={t("vouchers.search")}
          filters={<VoucherStateFilter value={state} onChange={setState} />}
          count={vouchers.length}
          shown={shown.length}
        />
      )}
      {vouchers && (
        <VoucherList
          token={token}
          vouchers={shown}
          onChanged={replace}
          empty={vouchers.length ? t("admin.people.noMatch") : undefined}
        />
      )}
    </Card>
  );
}

/** Admin → Learners: give one learner a voucher, and see theirs. */
export function LearnerVouchers({ token, userId }: { token: string; userId: string }) {
  const { t } = useI18n();
  const [vouchers, setVouchers] = useState<VoucherView[]>([]);
  const [giving, setGiving] = useState(false);
  useEffect(() => {
    api.vouchers(token, userId).then(
      (r) => setVouchers(r.vouchers),
      () => setVouchers([]),
    );
  }, [token, userId]);
  return (
    <div className="space-y-2">
      {vouchers.length > 0 && (
        <VoucherList
          token={token}
          vouchers={vouchers}
          onChanged={(v) => setVouchers((list) => list.map((x) => (x.id === v.id ? v : x)))}
        />
      )}
      {giving ? (
        <VoucherForm
          token={token}
          userId={userId}
          onCreated={(v) => (setVouchers((list) => [v, ...list]), setGiving(false))}
        />
      ) : (
        <Button variant="secondary" onClick={() => setGiving(true)}>
          {t("vouchers.give")}
        </Button>
      )}
    </div>
  );
}

/** My learning: the personal vouchers organisations gave the person. */
export function MyVouchers({ vouchers }: { vouchers: MyVoucher[] }) {
  const { t } = useI18n();
  const text = useVoucherText();
  if (!vouchers.length) return null;
  return (
    // Folded with its count (no waterfall pages).
    <Fold testId="my-vouchers" title={t("vouchers.mine")} count={vouchers.length} meta={t("vouchers.mineHint")}>
      <ul className="space-y-2 text-sm">
        {vouchers.map((v) => (
          <li key={`${v.organisation.slug}:${v.code}`} className="flex flex-wrap items-center gap-2">
            <code className="rounded bg-slate-100 px-2 py-0.5 font-mono dark:bg-slate-800">{v.code}</code>
            <span className="min-w-0 flex-1">
              {text(v)} · {v.organisation.name}
            </span>
          </li>
        ))}
      </ul>
    </Fold>
  );
}
