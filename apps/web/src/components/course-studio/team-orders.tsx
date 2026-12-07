"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { MyKitOrderView } from "@academy/contracts";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { SummaryList, SummaryRow } from "@/components/summary-list";
import { Badge, Button, ErrorText, Field, Input, Select, buttonClass } from "@/components/ui";
import { api } from "@/lib/api";
import { CONTENT_LANGUAGES, languageLabel, useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const SIZES = ["short", "medium", "long"] as const;
const LEVELS = ["beginner", "intermediate", "advanced"] as const;
const LANGUAGES = CONTENT_LANGUAGES;

const isOpen = (o: MyKitOrderView) => ["queued", "running", "waiting"].includes(o.status);

/**
 * The organisation's courses for teams on request (ADR 0252): loaded once for the course studio,
 * which shows how many are under way on its tab. Orders move on by themselves: look again every
 * 20 seconds while one is under way.
 */
export function useTeamOrders(token: string) {
  const errorText = useErrorText();
  const [orders, setOrders] = useState<MyKitOrderView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.teamCourseOrders(token).then(
      (r) => setOrders(r.orders),
      (err) => setError(errorText(err)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);
  const going = orders.some((o) => o.status === "queued" || o.status === "running");
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(load, 20_000);
    return () => clearInterval(timer);
  }, [going, load]);
  return { orders, running: orders.filter(isOpen).length, error, setError, load };
}

/** The orders as lines (title, state, step, open the draft, cancel); "New course" opens the order window. */
export function TeamOrders({ token, state }: { token: string; state: ReturnType<typeof useTeamOrders> }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const { orders, error, setError, load } = state;

  const cancel = async (id: string) => {
    setError(null);
    try {
      await api.cancelTeamCourseOrder(token, id);
      load();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <div className="space-y-3" data-testid="team-orders">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{t("commons.org.studio.tabs.orders")}</h2>
        </div>
        <Button type="button" onClick={() => dialog.show()} data-testid="order-team-course">
          {t("commons.org.studio.form.title")}
        </Button>
      </div>
      <ErrorText error={error} />
      <SummaryList empty={t("commons.org.studio.noOrders")}>
        {orders.map((o) => (
          <SummaryRow
            key={o.id}
            testId="team-order"
            title={o.title}
            meta={isOpen(o) && o.step ? t(`commons.org.order.steps.${o.step}`) : undefined}
            aside={
              <Badge tone={o.status === "failed" ? "amber" : o.status === "done" ? "green" : "brand"}>
                {t(`commons.runStatus.${o.status}`)}
              </Badge>
            }
            actions={
              <>
                {o.courseId && (
                  <Link href={`/author/${o.courseId}`} className={buttonClass("ghost", "px-2 py-1 text-xs")}>
                    {t("commons.org.runs.open")}
                  </Link>
                )}
                {isOpen(o) && (
                  <Button
                    type="button"
                    variant="secondary"
                    className="px-3 py-1.5 text-xs"
                    onClick={() => void cancel(o.id)}
                  >
                    {t("commons.org.runs.cancel")}
                  </Button>
                )}
              </>
            }
          />
        ))}
      </SummaryList>
      {dialog.open && <OrderDialog token={token} onClose={dialog.hide} onOrdered={load} />}
    </div>
  );
}

/**
 * The order of a course for teams, in a window. The hint (what the factory does, on the
 * organisation's AI, within its caps per course) stays above the fields, as it stood above the form.
 */
function OrderDialog({ token, onClose, onOrdered }: { token: string; onClose: () => void; onOrdered: () => void }) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [form, setForm] = useState({
    title: "",
    level: "beginner" as (typeof LEVELS)[number],
    size: "medium" as (typeof SIZES)[number],
    language: ((LANGUAGES as readonly string[]).includes(locale) ? locale : "de") as (typeof LANGUAGES)[number],
  });
  const [error, setError] = useState<string | null>(null);

  // The window closes once the order is in; on an error it stays open with the input.
  const start = async () => {
    setError(null);
    try {
      await api.orderTeamCourse(token, {
        title: form.title,
        level: form.level,
        size: form.size,
        language: form.language,
      });
      onOrdered();
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };

  return (
    <FormDialog
      open
      onClose={onClose}
      testId="team-order-dialog"
      title={t("commons.org.studio.form.title")}
      intro={t("commons.org.studio.form.hint")}
      error={error}
      dirty={form.title.trim() !== ""}
      submitLabel={t("commons.org.studio.form.start")}
      submitDisabled={form.title.trim().length < 3}
      onSubmit={start}
    >
      <Field label={t("commons.runs.course.courseTitle")}>
        <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={200} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("commons.runs.course.level")}>
          <Select
            value={form.level}
            onChange={(e) => setForm({ ...form, level: e.target.value as (typeof LEVELS)[number] })}
          >
            {LEVELS.map((l) => (
              <option key={l} value={l}>
                {t(`commons.runs.course.levels.${l}`)}
              </option>
            ))}
          </Select>
        </Field>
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
    </FormDialog>
  );
}
