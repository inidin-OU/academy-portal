"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { MyKitOrderView } from "@academy/contracts";
import { Fold } from "@/components/fold";
import { FormDialog } from "@/components/form-dialog";
import { Badge, Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { CONTENT_LANGUAGES, languageLabel, useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const SIZES = ["short", "medium", "long"] as const;
const LANGUAGES = CONTENT_LANGUAGES;

/**
 * Courses on request in the person's organisation (ADR 0161, 0251): ordering one for themselves, when
 * the organisation offers it, from its course factory, and following the orders.
 */
export function MemberCourseRequests() {
  const { t, locale } = useI18n();
  const { session } = useAuth();
  const errorText = useErrorText();
  const [available, setAvailable] = useState(false);
  const [orders, setOrders] = useState<MyKitOrderView[]>([]);
  const [form, setForm] = useState({
    title: "",
    size: "medium" as (typeof SIZES)[number],
    language: ((LANGUAGES as readonly string[]).includes(locale) ? locale : "de") as (typeof LANGUAGES)[number],
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ordering, setOrdering] = useState(false);

  const load = useCallback(() => {
    if (!session) return;
    api.myCourseRequests(session.token).then(
      (r) => setAvailable(r.available),
      () => setAvailable(false),
    );
    // The course factory's orders (ADR 0251): the ones under way and the ten newest done.
    api.myKitOrders(session.token).then(
      (r) =>
        setOrders(
          r.orders.filter((o) => o.status !== "done").concat(r.orders.filter((o) => o.status === "done").slice(0, 10)),
        ),
      () => setOrders([]),
    );
  }, [session]);
  useEffect(load, [load]);

  // While an order is under way, look again every 20 seconds.
  const going = orders.some((o) => o.status === "queued" || o.status === "running");
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(load, 20_000);
    return () => clearInterval(timer);
  }, [going, load]);

  if (!session || (!available && !orders.length)) return null;

  /** False keeps the window open with the error in it. */
  const order = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.orderMemberCourse(session.token, {
        title: form.title,
        size: form.size,
        language: form.language,
      });
      setForm((f) => ({ ...f, title: "" }));
      load();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3" data-testid="member-course-requests">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">{t("commons.org.order.title")}</h2>
          <p className="text-sm text-slate-500">{t("commons.org.order.hint")}</p>
        </div>
        {available && (
          <Button type="button" onClick={() => (setError(null), setOrdering(true))} data-testid="order-course-open">
            {t("commons.org.order.submit")}
          </Button>
        )}
      </div>
      {/* The requests fold away; open while one is being made (no stacked page). */}
      {orders.length > 0 && (
        <Fold title={t("commons.org.order.orders")} count={orders.length} defaultOpen={going} testId="member-orders">
          <div className="space-y-2">
            {orders.map((o) => (
              <MemberOrder key={o.id} order={o} onChange={load} />
            ))}
          </div>
        </Fold>
      )}
      {/* Requesting happens in a window; saving or closing returns to the list. */}
      <FormDialog
        open={ordering}
        onClose={() => setOrdering(false)}
        title={t("commons.org.order.title")}
        intro={t("commons.org.order.hint")}
        onSubmit={order}
        submitLabel={t("commons.org.order.submit")}
        submitDisabled={form.title.trim().length < 3}
        busy={busy}
        error={error}
        dirty={!!form.title.trim()}
        testId="order-course-dialog"
      >
        <div className="space-y-3">
          <Field label={t("commons.org.order.topic")}>
            <Input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder={t("commons.org.order.topicPlaceholder")}
              maxLength={200}
              autoFocus
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("commons.runs.course.size")}>
              <Select
                value={form.size}
                onChange={(e) => setForm({ ...form, size: e.target.value as (typeof SIZES)[number] })}
              >
                {SIZES.map((s) => (
                  <option key={s} value={s}>
                    {t(`commons.runs.course.sizes.${s}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("commons.org.order.language")}>
              <Select
                value={form.language}
                onChange={(e) => setForm({ ...form, language: e.target.value as (typeof LANGUAGES)[number] })}
              >
                {LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {languageLabel(l)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </div>
      </FormDialog>
    </section>
  );
}

/** One of the person's orders at the course factory (ADR 0251): how far it is, and the course once made. */
function MemberOrder({ order, onChange }: { order: MyKitOrderView; onChange: () => void }) {
  const { t } = useI18n();
  const { session } = useAuth();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  if (!session) return null;
  const going = ["queued", "running", "waiting"].includes(order.status);
  const cancel = async () => {
    setError(null);
    try {
      await api.cancelMyKitOrder(session.token, order.id);
      onChange();
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Card className="space-y-2 p-4" data-testid="member-order">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{order.title}</span>
        <Badge tone={order.status === "failed" ? "amber" : order.status === "done" ? "green" : "brand"}>
          {t(`commons.runStatus.${order.status}`)}
        </Badge>
        {going && order.step && (
          <span className="text-sm text-slate-500">{t(`commons.org.order.steps.${order.step}`)}</span>
        )}
      </div>
      {order.status === "failed" && <p className="text-sm text-slate-500">{t("commons.org.order.failed")}</p>}
      <div className="flex flex-wrap gap-2">
        {order.courseId && (
          <Link href={`/courses/${order.courseId}`} className="text-sm text-brand-600 hover:underline">
            {t("commons.org.runs.open")}
          </Link>
        )}
        {going && (
          <Button type="button" variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => void cancel()}>
            {t("commons.org.runs.cancel")}
          </Button>
        )}
      </div>
      <ErrorText error={error} />
    </Card>
  );
}
