"use client";
/** Admin → retention: deletion rules with preview and confirmation, legal holds, and the deletion runs. */
import { useEffect, useState } from "react";
import {
  defaultRetention,
  RetentionCategory,
  type RetentionConfig,
  type RetentionPreview,
  type RetentionState,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useFeedback } from "@/components/admin";
import { Button, Card, Field, Input, PageHeading, Select, Textarea } from "@/components/ui";
import { useTab } from "@/components/tabs";
import { FormDialog } from "@/components/form-dialog";
import { RETENTION_PARTS } from "@/lib/retention-parts";
import { holdElement, previewTable, runsTable } from "./_retention-parts";

export default function RetentionPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  if (!session) return null;
  if (!can(session.user, "manageOrg")) return <p>{t("admin.notForYourRoles")}</p>;
  return <Retention key={session.token} token={session.token} />;
}
function Retention({ token }: { token: string }) {
  const { t, dateTime, number } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [state, setState] = useState<RetentionState | null>(null);
  const [config, setConfig] = useState<RetentionConfig>(defaultRetention);
  const [preview, setPreview] = useState<RetentionPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState<RetentionCategory | "">("");
  const [reason, setReason] = useState("");
  const [holding, setHolding] = useState(false);
  const [release, setRelease] = useState("");
  const [runConfirmed, setRunConfirmed] = useState(false);
  const install = (next: RetentionState) => {
    setState(next);
    setConfig(next.config);
    setPreview(null);
    setConfirmed(false);
  };
  const reload = async () => install(await api.retention.state(token));
  useEffect(() => {
    let active = true;
    void quiet(async () => {
      const next = await api.retention.state(token);
      if (active) install(next);
    });
    return () => {
      active = false;
    };
  }, [token, quiet]);
  const perform = (fn: () => Promise<string | void>) => {
    setBusy(true);
    void run(fn).finally(() => setBusy(false));
  };
  const change = (next: RetentionConfig) => {
    setConfig(next);
    setPreview(null);
    setConfirmed(false);
  };
  // One topic at a time, picked in the menu (#rules, #holds, #runs).
  const [part] = useTab(RETENTION_PARTS);
  return (
    <div className="space-y-6">
      <PageHeading eyebrow={t("retention.title")} title={t(`retention.${part}`)} intro={t("retention.intro")} />
      {view}
      {!state ? (
        <p>{t("common.loading")}</p>
      ) : (
        <>
          {part === "rules" && (
            <Card className="space-y-4">
              <p>{state.config.enabled ? t("retention.active") : t("retention.paused")}</p>
              <p className="text-sm text-slate-500">{t("retention.schedule")}</p>
              <fieldset disabled={busy} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  {RetentionCategory.options.map((key) => (
                    <Field key={key} label={t(`retention.categories.${key}`)} hint={t(`retention.hints.${key}`)}>
                      <Input
                        type="number"
                        min={key === "usageLogs" ? 32 : 1}
                        max={36500}
                        placeholder={t("retention.keep")}
                        value={config.days[key] ?? ""}
                        onChange={(e) =>
                          change({
                            ...config,
                            days: { ...config.days, [key]: e.target.value === "" ? null : Number(e.target.value) },
                          })
                        }
                      />
                    </Field>
                  ))}
                </div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.enabled}
                    onChange={(e) => change({ ...config, enabled: e.target.checked })}
                  />
                  {t("retention.enable")}
                </label>
                <div className="flex flex-wrap gap-3">
                  <Button
                    onClick={() =>
                      perform(async () => {
                        setPreview(await api.retention.preview(token, config, state.revision));
                        setConfirmed(false);
                      })
                    }
                  >
                    {t("retention.preview")}
                  </Button>
                  {state.config.enabled && (
                    <Button
                      variant="secondary"
                      onClick={() =>
                        perform(async () => {
                          install(await api.retention.pause(token));
                          return t("retention.saved");
                        })
                      }
                    >
                      {t("retention.pause")}
                    </Button>
                  )}
                </div>
              </fieldset>
              {preview && (
                <div className="space-y-4">
                  <h3 className="font-semibold">{t("retention.preview")}</h3>
                  <p className="text-sm text-slate-500">
                    {t("retention.previewExpires", { date: dateTime(preview.expiresAt) })}
                  </p>
                  {previewTable(t, preview, number)}
                  <p className="text-sm text-slate-500">{t("retention.protectionHint")}</p>
                  <label className="flex items-start gap-2">
                    <input
                      className="mt-1"
                      type="checkbox"
                      checked={confirmed}
                      disabled={busy}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />
                    {t("retention.confirm")}
                  </label>
                  <Button
                    disabled={busy || !confirmed}
                    onClick={() =>
                      perform(async () => {
                        install(await api.retention.save(token, config, state.revision, preview.id));
                        return t("retention.saved");
                      })
                    }
                  >
                    {t("retention.save")}
                  </Button>
                </div>
              )}
            </Card>
          )}
          {part === "rules" && <LiveRecordingPeriod token={token} />}
          {part === "holds" && (
            <Card className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <p className="max-w-2xl text-sm text-slate-500">{t("retention.holdHint")}</p>
                <Button onClick={() => setHolding(true)}>{t("retention.addHold")}</Button>
              </div>
              {!state.holds.length && <p className="text-sm text-slate-500">{t("retention.noHolds")}</p>}
              {/* A new legal hold is set in a window (no forms on top of the list). */}
              <FormDialog
                open={holding}
                onClose={() => setHolding(false)}
                title={t("retention.addHold")}
                dirty={!!reason}
              >
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    perform(async () => {
                      await api.retention.hold(token, category || null, reason);
                      setReason("");
                      setHolding(false);
                      await reload();
                      return t("retention.saved");
                    });
                  }}
                >
                  <fieldset disabled={busy} className="space-y-3">
                    <Field label={t("retention.category")}>
                      <Select value={category} onChange={(e) => setCategory(e.target.value as RetentionCategory | "")}>
                        <option value="">{t("retention.all")}</option>
                        {RetentionCategory.options.map((key) => (
                          <option key={key} value={key}>
                            {t(`retention.categories.${key}`)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label={t("retention.reason")}>
                      <Textarea
                        required
                        minLength={3}
                        maxLength={1000}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </Field>
                    <Button type="submit">{t("retention.addHold")}</Button>
                  </fieldset>
                </form>
              </FormDialog>
              {state.holds.map((h) =>
                holdElement(h, {
                  t,
                  dateTime,
                  busy,
                  release,
                  setRelease,
                  confirmRelease: (id) =>
                    perform(async () => {
                      await api.retention.release(token, id);
                      setRelease("");
                      await reload();
                    }),
                }),
              )}
            </Card>
          )}
          {part === "runs" && (
            <Card className="space-y-4">
              <p>{t("retention.pendingFiles", { count: state.pendingFiles })}</p>
              {state.config.enabled && (
                <div className="space-y-3">
                  <label className="flex items-start gap-2">
                    <input
                      className="mt-1"
                      type="checkbox"
                      checked={runConfirmed}
                      onChange={(e) => setRunConfirmed(e.target.checked)}
                    />
                    {t("retention.runConfirm")}
                  </label>
                  <Button
                    disabled={busy || !runConfirmed}
                    onClick={() =>
                      perform(async () => {
                        await api.retention.run(token);
                        setRunConfirmed(false);
                        await reload();
                        return t("retention.done");
                      })
                    }
                  >
                    {t("retention.run")}
                  </Button>
                </div>
              )}
              {state.runs.length === 0 ? <p>{t("retention.noRuns")}</p> : runsTable(t, state.runs, dateTime, number)}
            </Card>
          )}
        </>
      )}
    </div>
  );
}

/**
 * How long live session recordings are kept (ADR 0309): participants see the period before they
 * agree to be recorded, and the daily cleanup deletes a recording once it has passed, whether or
 * not the rules above are switched on. Sessions planned already keep the period they were given.
 */
function LiveRecordingPeriod({ token }: { token: string }) {
  const { t } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [days, setDays] = useState("");
  useEffect(() => {
    void quiet(async () => setDays(String((await api.retention.liveRecordings(token)).keepDays)));
  }, [token, quiet]);
  return (
    <Card className="space-y-3">
      <h2 className="font-medium">{t("retention.liveRecordings")}</h2>
      <p className="text-sm text-slate-500">{t("retention.liveRecordingsHint")}</p>
      {view}
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t("retention.liveRecordingsDays")}>
          <Input type="number" min={1} max={3650} value={days} onChange={(e) => setDays(e.target.value)} />
        </Field>
        <Button
          disabled={!days}
          onClick={() =>
            void run(async () => {
              setDays(String((await api.retention.saveLiveRecordings(token, Number(days))).keepDays));
              return t("retention.saved");
            })
          }
        >
          {t("retention.liveRecordingsSave")}
        </Button>
      </div>
    </Card>
  );
}
