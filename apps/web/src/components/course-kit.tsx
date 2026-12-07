"use client";
// A course's material kit (ADR 0191, 0199): its items, one's own package, and for trainers packing and shipping.
import { useCallback, useEffect, useState } from "react";
import type { CourseKit, KitPackageStatus } from "@academy/contracts";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { Fold } from "@/components/fold";
import { KitProblemButton } from "@/components/course/kit-problem";
import { KitItems } from "@/components/kit-items";
import { money } from "@/components/creative/money";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * A course's material kit (ADR 0191), the way a room project shows it: what is in it and how to
 * use it; for the learner their own package, for trainers ("shipping") the packing list, the
 * shipping list and every participant's package. A list participants get themselves (ADR 0199)
 * has no packages: everyone sees the shops and reference prices. Shows nothing while the course has no kit.
 */
export function CourseKitCard({
  token,
  courseId,
  shipping = false,
  onChanged,
}: {
  token: string;
  courseId: string;
  shipping?: boolean;
  onChanged?: () => void;
}) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const client = api.kits(token);
  const [kit, setKit] = useState<CourseKit | null>(null),
    [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let live = true;
    void api
      .kits(token)
      .courseKit(courseId)
      .then(
        (r) => {
          if (live) setKit(r.kit);
        },
        (e) => {
          if (live) setError(errorText(e));
        },
      );
    return () => {
      live = false;
    };
  }, [token, courseId, refresh, errorText]);
  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      try {
        await fn();
        setRefresh((n) => n + 1);
        onChanged?.();
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [errorText, onChanged],
  );
  const status = (userId: string, next: KitPackageStatus, text = "") =>
    run(() => client.setCoursePackage(courseId, userId, { status: next, problem: text }));
  const exportCsv = (kind: "packing" | "shipping") =>
    run(async () => saveBlob(await client.courseExport(courseId, kind, locale), `kit-${kind}.csv`));
  if (!kit) return error ? <ErrorText error={error} /> : null;
  const v = kit.kit,
    manage = shipping && kit.manages,
    mine = kit.packages.find((p) => p.me),
    self = v.delivery === "self";
  return (
    <Card className="space-y-4" aria-label={t("creative.kits.title")}>
      <div>
        <h3 className="font-semibold">
          {t(self ? "creative.kits.selfTitle" : "creative.kits.title")}: {v.title}
        </h3>
        {hintElement(t, self, manage)}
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
      {mine && !manage && (
        <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <p className="text-sm">
            {t("creative.kits.myPackage")}: <Badge>{t(`creative.kits.status.${mine.status}`)}</Badge>
          </p>
          {mine.status === "problem" && <p className="text-sm text-amber-800 dark:text-amber-300">{mine.problem}</p>}
          {mine.status !== "received" && (
            <Button variant="secondary" disabled={busy} onClick={() => void status(mine.userId, "received")}>
              {t("creative.kits.received")}
            </Button>
          )}
          <KitProblemButton
            disabled={busy}
            onReport={async (text) => {
              try {
                await client.setCoursePackage(courseId, mine.userId, { status: "problem", problem: text });
                setRefresh((n) => n + 1);
                onChanged?.();
                return null;
              } catch (e) {
                return errorText(e);
              }
            }}
          />
          <p className="text-xs text-slate-500">{t("creative.kits.addressHint")}</p>
        </div>
      )}
      {manage && !self && (
        <>
          {v.totalCents !== null && costElement(t, kit, v.totalCents, locale)}
          <div>
            <h4 className="text-sm font-semibold">{t("creative.kits.packingCourse")}</h4>
            {packingElement(t, kit)}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={busy || !kit.packages.length}
              onClick={() => void exportCsv("packing")}
            >
              {t("creative.kits.exportPacking")}
            </Button>
            {kit.addresses && (
              <Button
                variant="secondary"
                disabled={busy || !kit.packages.length}
                onClick={() => void exportCsv("shipping")}
              >
                {t("creative.kits.exportShipping")}
              </Button>
            )}
          </div>
          <p className="text-xs text-slate-500">{t("creative.kits.exportHint")}</p>
          <KitPackages kit={kit} busy={busy} onStatus={(userId, next) => void status(userId, next)} />
        </>
      )}
    </Card>
  );
}

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];

/** The hint under the title: get it yourself, or (for participants) the course's kit comes to you. */
function hintElement(t: T, self: boolean, manage: boolean) {
  return self ? (
    <p className="text-sm text-slate-500">{t("creative.kits.selfHint")}</p>
  ) : (
    !manage && <p className="text-sm text-slate-500">{t("creative.kits.courseHint")}</p>
  );
}

/** What the kit costs per person, and for everyone where that is known. */
function costElement(t: T, kit: CourseKit, perPerson: number, locale: string) {
  const v = kit.kit;
  return (
    <p className="text-sm">
      {t("creative.kits.costPerPerson", { amount: money(perPerson, v.currency, locale) })}
      {kit.totalCents !== null &&
        " · " + t("creative.kits.costAll", { amount: money(kit.totalCents, v.currency, locale) })}
    </p>
  );
}

/** The course's packing list, or the note that nobody takes part yet. */
function packingElement(t: T, kit: CourseKit) {
  return kit.packages.length ? (
    <ul className="text-sm">
      {kit.packing.map((p, n) => (
        <li key={n}>
          {p.quantity} {p.unit} {p.name}
        </li>
      ))}
    </ul>
  ) : (
    <p className="text-sm text-slate-500">{t("creative.kits.noParticipants")}</p>
  );
}

/** Every participant's package, folded with the counts in its summary line. */
function KitPackages({
  kit,
  busy,
  onStatus,
}: {
  kit: CourseKit;
  busy: boolean;
  onStatus: (userId: string, next: KitPackageStatus) => void;
}) {
  const { t } = useI18n();
  if (!kit.packages.length) return null;
  const count = (s: KitPackageStatus) => kit.packages.filter((p) => p.status === s).length;
  return (
    <Fold
      title={t("creative.kits.packagesTitle")}
      count={kit.packages.length}
      meta={t("creative.kits.placeCounts", {
        people: kit.packages.length,
        open: count("open"),
        sent: count("sent"),
        received: count("received"),
        problem: count("problem"),
      })}
      testId="kit-packages"
    >
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {kit.packages.map((p) => (
          <li key={p.userId} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <span className="font-medium">{p.name ?? t("creative.artifacts.formerMember")}</span>{" "}
              <Badge>{t(`creative.kits.status.${p.status}`)}</Badge>
              {p.hasAddress === false && <Badge tone="amber">{t("creative.kits.noAddress")}</Badge>}
              {p.status === "problem" && (
                <span className="block text-sm text-amber-800 dark:text-amber-300">{p.problem}</span>
              )}
            </div>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => onStatus(p.userId, p.status === "open" ? "sent" : "open")}
            >
              {t(p.status === "open" ? "creative.kits.markSent" : "creative.kits.markOpen")}
            </Button>
          </li>
        ))}
      </ul>
    </Fold>
  );
}
