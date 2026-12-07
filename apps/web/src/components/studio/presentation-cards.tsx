"use client";

import Link from "next/link";
import { useState } from "react";
import type { PresentationSummary } from "@academy/contracts";
import { AiFileBadge } from "@/components/ai-upload";
import { FeatureIcons } from "@/components/presentations/presentation-features";
import { ListToolbar, matches } from "@/components/summary-list";
import { Badge, Button, buttonClass, Card } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

const SMALL = "px-2 py-1 text-xs";

/** The organisation's presentations as cards, with a search above them. */
export function PresentationCards({
  items,
  onPresent,
  onRemove,
}: {
  items: PresentationSummary[] | null;
  onPresent: (id: string) => void;
  onRemove: (p: PresentationSummary) => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  if (!items) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  if (items.length === 0)
    return (
      <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-700">
        {t("studio.presentations.empty")}
      </p>
    );
  const shown = items.filter((p) => matches(search, p.title, p.createdBy, t(`studio.presentations.kinds.${p.kind}`)));
  return (
    <div className="space-y-4">
      <ListToolbar
        search={search}
        onSearch={setSearch}
        searchLabel={t("studio.presentations.search")}
        count={items.length}
        shown={shown.length}
      />
      {shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-sm text-slate-500 dark:border-slate-800">
          {t("studio.presentations.noMatch")}
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((p) => (
            <li key={p.id}>
              <Card className="flex h-full flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="brand">{t(`studio.presentations.kinds.${p.kind}`)}</Badge>
                  <span className="text-xs text-slate-500">
                    {t("studio.presentations.slides", { count: p.slideCount })}
                  </span>
                </div>
                <p className="font-medium break-words">{p.title}</p>
                <p className="text-xs text-slate-500">
                  {t("studio.presentations.usedIn", { count: p.usedIn.length })}
                  {p.createdBy && <> · {t("studio.by", { name: p.createdBy })}</>}
                </p>
                {p.kind === "canvas" && <FeatureIcons features={p.features} slides={p.slideCount} className="pt-1" />}
                <AiFileBadge ai={p.aiGenerated} />
                <div className="mt-auto flex flex-wrap gap-1">
                  <Link href={`/presentations/${p.id}`} className={buttonClass("ghost", SMALL)}>
                    {t("studio.presentations.open")}
                  </Link>
                  <Button
                    variant="ghost"
                    className={SMALL}
                    disabled={p.slideCount === 0 || (p.kind === "pdf" && !p.hasFile)}
                    onClick={() => onPresent(p.id)}
                  >
                    {t("studio.presentations.editor.present")}
                  </Button>
                  <Button
                    variant="ghost"
                    className={`${SMALL} text-red-600`}
                    disabled={p.usedIn.length > 0}
                    title={p.usedIn.length ? t("studio.inUse") : undefined}
                    onClick={() => onRemove(p)}
                  >
                    {t("studio.actions.delete")}
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
