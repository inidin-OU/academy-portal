"use client";

/** One block of a topic's catalogue: what it teaches, its place in a course, its material and its basis. */

import type { KitCatalogEntryView } from "@academy/contracts";
import { Badge } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { Bullets, Fact, Facts, Fold, SubHeading } from "../kit-views";
import { day, SourceLink } from "./common";

/** A catalogue entry, folded: what each statement rests on and when a model statement is searched again. */
export function CatalogEntry({ e }: { e: KitCatalogEntryView }) {
  const { t, formatAt } = useI18n();
  const count = (f: (b: KitCatalogEntryView["basis"][number]) => boolean) => e.basis.filter(f).length;
  const review = count((b) => b.status === "review");
  return (
    <Fold
      testId="kit-catalog-entry"
      title={e.title}
      meta={[
        e.moduleTitle,
        t("kits.sources.basisCounts", {
          source: count((b) => b.basis === "source"),
          model: count((b) => b.basis === "model"),
        }),
      ]
        .filter(Boolean)
        .join(" · ")}
      aside={review > 0 ? <Badge tone="amber">{t("kits.sources.toReview", { count: review })}</Badge> : undefined}
    >
      <Facts>
        <Fact label={t("kits.sources.teaches")}>
          <Bullets items={e.teaches.split("\n").filter(Boolean)} />
        </Fact>
        {/* The entry as a piece of a course (ADR 0247). */}
        {e.profile && e.profile.competencies.length > 0 && (
          <Fact label={t("kits.sources.profile.competencies")}>
            <Bullets
              items={e.profile.competencies.map(
                (c) => `${c.title} (${t(`kits.sources.profile.roles.${c.role}`)}, ${c.level})`,
              )}
            />
          </Fact>
        )}
        {e.profile && e.profile.requires.length > 0 && (
          <Fact label={t("kits.sources.profile.requires")}>{e.profile.requires.map((r) => r.title).join(", ")}</Fact>
        )}
        {e.profile && (
          <Fact label={t("kits.sources.profile.practice")}>
            {[
              t("kits.sources.profile.minutes", { count: e.profile.minutes }),
              t("kits.sources.profile.line", {
                examples: e.profile.practice.examples,
                exercises: e.profile.practice.exercises,
                questions: e.profile.practice.choice + e.profile.practice.scenario,
                flashcards: e.profile.practice.flashcards,
              }),
              e.profile.practice.runs && e.profile.practice.labLanguage
                ? t("kits.sources.profile.runs", { language: e.profile.practice.labLanguage })
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Fact>
        )}
        {e.material.length > 0 && (
          <Fact label={t("kits.sources.material")}>
            <ul className="space-y-2">
              {e.material.map((m) => (
                <li key={m.url} className="min-w-0">
                  <SourceLink url={m.url} />
                  <span className="text-xs text-slate-500">{t(`kits.sources.took.${m.use}`)}</span>
                  {(m.allows === "facts" || m.allows === "share_alike") && (
                    <span className="ml-2 text-xs text-amber-700 dark:text-amber-400">
                      {t("kits.sources.materialWarn")}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Fact>
        )}
      </Facts>
      {e.basis.length > 0 && (
        <div className="mt-3 space-y-2">
          <SubHeading>{t("kits.sources.basisHeading")}</SubHeading>
          <ul className="space-y-2">
            {e.basis.map((b) => (
              <li key={b.claimKey} className="rounded-lg border border-slate-200 p-2 text-sm dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={b.basis === "source" ? "green" : "slate"}>
                    {t(b.basis === "source" ? "kits.sources.basisSource" : "kits.sources.basisModel")}
                  </Badge>
                  {b.status === "review" && <Badge tone="amber">{t("kits.sources.basisReview")}</Badge>}
                  <span className="min-w-0 flex-1">{b.sentence ?? b.claimKey}</span>
                </div>
                {b.url && (
                  <div className="mt-1">
                    <SourceLink url={b.url} />
                  </div>
                )}
                {b.note && <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{b.note}</p>}
                {b.basis === "model" && b.nextCheckAt && (
                  <p className="mt-1 text-xs text-slate-500">
                    {t("kits.sources.nextSearch", { date: day(formatAt, b.nextCheckAt) })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Fold>
  );
}
