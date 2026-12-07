"use client";
import { useCallback, useEffect, useState } from "react";
import type { CreativeSpace, KitPackageStatus, ProjectKit } from "@academy/contracts";
import { Badge, Button, Card, ErrorText, Field, Textarea } from "@/components/ui";
import { KitItems } from "@/components/kit-items";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { money } from "./money";

/**
 * A project's material kit (ADR 0086): the bill of materials everyone works with ("only this
 * material"), the packing list for the whole class, and each participant's package. A list
 * participants get themselves (ADR 0199) has no packages: everyone sees the shops and reference prices.
 */
export function CreativeProjectKit({
  token,
  space,
  projectId,
}: {
  token: string;
  space: CreativeSpace;
  projectId: string;
}) {
  const { t, locale } = useI18n(),
    errorText = useErrorText(),
    client = api.creative(token);
  const [kit, setKit] = useState<ProjectKit | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0);
  const [problem, setProblem] = useState("");
  const manage = ["owner", "trainer"].includes(space.myRole);
  useEffect(() => {
    let active = true;
    void api
      .creative(token)
      .projectKit(space.id, projectId)
      .then(
        (r) => {
          if (active) setKit(r.kit);
        },
        (e) => {
          if (active) setError(errorText(e));
        },
      );
    return () => {
      active = false;
    };
  }, [token, space.id, projectId, refresh, errorText]);
  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      try {
        await fn();
        setRefresh((n) => n + 1);
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  );
  const status = (memberId: string, next: KitPackageStatus, text = "") =>
    run(() => client.setKitPackage(space.id, projectId, memberId, { status: next, problem: text }));
  const exportCsv = (kind: "packing" | "shipping") =>
    run(async () => saveBlob(await client.kitExport(space.id, projectId, kind, locale), `kit-${kind}.csv`));
  if (!kit) return error ? <ErrorText error={error} /> : null;
  const v = kit.kit,
    mine = kit.packages.find((p) => p.me),
    self = v.delivery === "self";
  const active = space.status === "active";
  return (
    <Card className="space-y-4" aria-label={t("creative.kits.title")}>
      <div>
        <h3 className="font-semibold">
          {t(self ? "creative.kits.selfTitle" : "creative.kits.title")}: {v.title}
        </h3>
        <p className="text-sm text-slate-500">{t(self ? "creative.kits.selfHint" : "creative.kits.onlyThis")}</p>
      </div>
      <ErrorText error={error} />
      <KitItems kit={v} manage={manage} />
      {self && v.totalCents !== null && (
        <p className="text-sm font-medium">
          {t("creative.kits.selfCost", { amount: money(v.totalCents, v.currency, locale) })}
        </p>
      )}
      {v.instructions && (
        <div>
          <h4 className="text-sm font-semibold">{t("creative.kits.instructions")}</h4>
          <p className="whitespace-pre-wrap break-words text-sm">{v.instructions}</p>
        </div>
      )}
      {manage && !self && v.totalCents !== null && (
        <p className="text-sm">
          {t("creative.kits.costPerPerson", { amount: money(v.totalCents, v.currency, locale) })}
          {kit.totalCents !== null &&
            " · " + t("creative.kits.costAll", { amount: money(kit.totalCents, v.currency, locale) })}
        </p>
      )}
      {mine && (
        <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <p className="text-sm">
            {t("creative.kits.myPackage")}: <Badge>{t(`creative.kits.status.${mine.status}`)}</Badge>
          </p>
          {mine.status === "problem" && <p className="text-sm text-amber-800 dark:text-amber-300">{mine.problem}</p>}
          {active && mine.status !== "received" && (
            <Button variant="secondary" disabled={busy} onClick={() => void status(mine.memberId, "received")}>
              {t("creative.kits.received")}
            </Button>
          )}
          {active && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void status(mine.memberId, "problem", problem).then(() => setProblem(""));
              }}
            >
              <Field label={t("creative.kits.problem")}>
                <Textarea
                  maxLength={2000}
                  value={problem}
                  onChange={(e) => setProblem(e.target.value)}
                  disabled={busy}
                />
              </Field>
              <Button variant="ghost" disabled={busy || !problem.trim()}>
                {t("creative.kits.report")}
              </Button>
            </form>
          )}
          <p className="text-xs text-slate-500">{t("creative.kits.addressHint")}</p>
        </div>
      )}
      {manage && !self && (
        <>
          <div>
            <h4 className="text-sm font-semibold">{t("creative.kits.packing")}</h4>
            <ul className="text-sm">
              {kit.packing.map((p, n) => (
                <li key={n}>
                  {p.quantity} {p.unit} {p.name}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => void exportCsv("packing")}>
              {t("creative.kits.exportPacking")}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => void exportCsv("shipping")}>
              {t("creative.kits.exportShipping")}
            </Button>
          </div>
          <p className="text-xs text-slate-500">{t("creative.kits.exportHint")}</p>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {kit.packages.map((p) => (
              <li key={p.memberId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <span className="font-medium">{p.name ?? t("creative.artifacts.formerMember")}</span>{" "}
                  <Badge>{t(`creative.kits.status.${p.status}`)}</Badge>
                  {p.hasAddress === false && <Badge tone="amber">{t("creative.kits.noAddress")}</Badge>}
                  {p.status === "problem" && (
                    <span className="block text-sm text-amber-800 dark:text-amber-300">{p.problem}</span>
                  )}
                </div>
                {active && (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void status(p.memberId, p.status === "open" ? "sent" : "open")}
                  >
                    {t(p.status === "open" ? "creative.kits.markSent" : "creative.kits.markOpen")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
