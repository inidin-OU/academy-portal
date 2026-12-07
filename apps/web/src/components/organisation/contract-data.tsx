"use client";
import { useEffect, useState } from "react";
import type { OrganisationContractsView, OrganisationExportView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Field, Input } from "@/components/ui";
import { Fold, Folds } from "@/components/fold";
import { addMonthsToDay } from "@/lib/time-zone";

type CardProps = {
  token: string;
  view: OrganisationContractsView;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  onChange: (v: OrganisationContractsView) => void;
};

/**
 * Admin → Organisation → Contracts → Data export & switching: two folded parts, each with its state
 * in the summary line (the latest export; the switch's start).
 */
export function ContractDataPart(props: CardProps & { onPoll: (v: OrganisationContractsView) => void }) {
  const { t, dateTime, date } = useI18n();
  const latest = props.view.exports[0];
  const s = props.view.switching;
  return (
    <Folds>
      <Fold
        id="export"
        title={t("admin.contracts.export.title")}
        meta={
          latest
            ? t("admin.contracts.export.latest", {
                date: dateTime(latest.requestedAt),
                status: t(`admin.contracts.export.status.${latest.status}`),
              })
            : t("admin.contracts.export.none")
        }
      >
        <ExportBody {...props} />
      </Fold>
      <Fold
        id="switching"
        title={t("admin.contracts.switching.title")}
        meta={
          s ? t("admin.contracts.switching.planned", { date: date(s.switchAt) }) : t("admin.contracts.switching.none")
        }
        aside={s ? <Badge tone="amber">{t("admin.contracts.switching.open")}</Badge> : undefined}
      >
        <SwitchBody {...props} />
      </Fold>
    </Folds>
  );
}

/** All the organisation's data as one package (Terms § 11, Annex E). */
function ExportBody({
  token,
  view,
  busy,
  run,
  onChange,
  onPoll,
}: CardProps & { onPoll: (v: OrganisationContractsView) => void }) {
  const { t, dateTime } = useI18n();
  const running = view.exports.some((e) => e.status === "pending" || e.status === "running");
  // While one is being made, look again now and then (onPoll keeps contract details being typed).
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void api.organisationContracts(token).then(onPoll, () => undefined), 15_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onPoll is the page's refresh(), a new function each render that only calls state setters (functional ones), so re-arming the 15 s timer for it would only delay the next look.
  }, [running, token]);
  const size = (b: number | null) =>
    b === null
      ? ""
      : b > 1024 * 1024
        ? `${(b / 1024 / 1024).toFixed(1)} MB`
        : `${Math.max(1, Math.round(b / 1024))} KB`;
  const usable = (e: OrganisationExportView) =>
    e.status === "ready" && (!e.expiresAt || Date.parse(e.expiresAt) > Date.now());
  return (
    <div className="space-y-3" data-testid="contract-export">
      <p className="text-sm text-slate-500">{t("admin.contracts.export.hint")}</p>
      {view.exports.length > 0 && (
        <ul className="space-y-2 text-sm">
          {view.exports.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3">
              <span>{dateTime(e.requestedAt)}</span>
              <Badge tone={e.status === "ready" ? "green" : e.status === "failed" ? "amber" : "slate"}>
                {t(`admin.contracts.export.status.${usable(e) || e.status !== "ready" ? e.status : "expired"}`)}
              </Badge>
              {e.status === "ready" && (
                <span className="text-slate-500">
                  {size(e.bytes)}
                  {e.filesLeft ? ` · ${t("admin.contracts.export.filesLeft", { count: e.filesLeft })}` : ""}
                </span>
              )}
              {usable(e) && view.canAccept && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      api.downloadOrganisationExport(
                        token,
                        e.id,
                        `organisation-export-${e.requestedAt.slice(0, 10)}.zip`,
                      ),
                    )
                  }
                >
                  {t("admin.contracts.export.download", { date: dateTime(e.expiresAt!) })}
                </Button>
              )}
              {usable(e) && view.canAccept && e.leftFiles.length > 0 && (
                <ul className="w-full space-y-1 pl-4 text-xs" data-testid="export-left-files">
                  {e.leftFiles.map((f) => (
                    <li key={f.key}>
                      <button
                        type="button"
                        className="text-brand-600 underline disabled:opacity-50"
                        disabled={busy}
                        onClick={() => void run(() => api.downloadOrganisationExportFile(token, e.id, f.key))}
                      >
                        {t("admin.contracts.export.leftFile", {
                          name: f.key.split("/").pop() ?? f.key,
                          size: size(f.bytes),
                        })}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {view.canAccept ? (
        <Button
          disabled={busy || running}
          onClick={() => void run(async () => onChange(await api.exportOrganisation(token)))}
        >
          {t(running ? "admin.contracts.export.running" : "admin.contracts.export.start")}
        </Button>
      ) : (
        <p className="text-sm text-slate-500">{t("admin.contracts.export.onlyGlobalAdmin")}</p>
      )}
    </div>
  );
}

/** Switching to another provider (Terms § 11, Data Act Art. 25): notice, transition, time to retrieve, then erasure. */
function SwitchBody({ token, view, busy, run, onChange }: CardProps) {
  const { t, date, today: todayIn } = useI18n();
  const today = todayIn();
  const latest = addMonthsToDay(today, 2);
  const [switchAt, setSwitchAt] = useState(today);
  const [days, setDays] = useState(30);
  const s = view.switching;
  return (
    <div className="space-y-3" data-testid="contract-switching">
      <p className="text-sm text-slate-500">{t("admin.contracts.switching.hint")}</p>
      {s ? (
        <>
          <p className="text-sm">
            {t("admin.contracts.switching.dates", {
              switchAt: date(s.switchAt),
              transition: date(s.transitionUntil),
              retrieve: date(s.retrieveUntil),
            })}
          </p>
          {view.canAccept && (
            <div className="flex flex-wrap items-end gap-3">
              {!s.extended && (
                <>
                  <Field label={t("admin.contracts.switching.extendDays")}>
                    <Input
                      type="number"
                      min={1}
                      max={365}
                      value={days}
                      onChange={(e) => setDays(Math.max(1, Math.min(365, Number(e.target.value) || 1)))}
                      className="w-28"
                    />
                  </Field>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void run(async () => onChange(await api.extendSwitch(token, days)))}
                  >
                    {t("admin.contracts.switching.extend")}
                  </Button>
                </>
              )}
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => void run(async () => onChange(await api.withdrawSwitch(token)))}
              >
                {t("admin.contracts.switching.withdraw")}
              </Button>
            </div>
          )}
        </>
      ) : view.canAccept ? (
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t("admin.contracts.switching.from")}>
            <Input
              type="date"
              min={today}
              max={latest}
              value={switchAt}
              onChange={(e) => setSwitchAt(e.target.value)}
            />
          </Field>
          <Button
            variant="secondary"
            disabled={busy || !switchAt}
            onClick={() => void run(async () => onChange(await api.startSwitch(token, switchAt)))}
          >
            {t("admin.contracts.switching.start")}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-slate-500">{t("admin.contracts.export.onlyGlobalAdmin")}</p>
      )}
    </div>
  );
}
