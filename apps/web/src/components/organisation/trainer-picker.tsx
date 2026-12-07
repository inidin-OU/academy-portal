"use client";
import type { ReactNode } from "react";
import { MAX_FEATURED_TRAINERS, type TrainerOption } from "@academy/contracts";
import { Avatar } from "@/components/avatar";
import { Fold } from "@/components/fold";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { useInternalAudience } from "@/lib/organisation-audience";

/** Which of the trainers who opted in appear on the page, and in what order; an internal organisation has no page (ADR 0485). */
export function TrainerPicker(props: { options: TrainerOption[]; value: string[]; onChange: (ids: string[]) => void }) {
  return useInternalAudience() ? null : <Picker {...props} />;
}

function Picker({
  options,
  value,
  onChange,
}: {
  options: TrainerOption[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const { t } = useI18n();
  const byId = new Map(options.map((o) => [o.id, o]));
  const chosen = value.map((id) => byId.get(id)).filter((o): o is TrainerOption => Boolean(o));
  const rest = options.filter((o) => !value.includes(o.id));
  const move = (i: number, by: -1 | 1) => {
    const next = [...value];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    onChange(next);
  };

  const row = (o: TrainerOption, actions: ReactNode) => (
    <li key={o.id} className="flex items-center gap-3 py-2">
      <Avatar name={o.name} url={o.avatarUrl} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{o.name}</p>
        <p className="truncate text-xs text-slate-500">
          {o.headline || t("admin.organisation.trainers.noHeadline")}
          {!o.avatarPublic && ` · ${t("admin.organisation.trainers.photoPrivate")}`}
        </p>
      </div>
      <div className="flex shrink-0 gap-1">{actions}</div>
    </li>
  );

  return (
    <Fold
      id="trainers"
      title={t("admin.organisation.trainers.title")}
      count={chosen.length}
      meta={
        options.length === 0
          ? t("admin.organisation.trainers.none")
          : t("admin.organisation.trainers.shown", { count: chosen.length })
      }
      testId="trainer-picker"
    >
      <p className="text-sm text-slate-500">{t("admin.organisation.trainers.hint")}</p>
      {options.length === 0 ? (
        <p className="text-sm text-slate-500">{t("admin.organisation.trainers.none")}</p>
      ) : (
        <>
          <div>
            <h3 className="text-sm font-medium">{t("admin.organisation.trainers.shown", { count: chosen.length })}</h3>
            {chosen.length === 0 ? (
              <p className="mt-1 text-sm text-slate-500">{t("admin.organisation.trainers.noneShown")}</p>
            ) : (
              <ol className="divide-y divide-slate-100 dark:divide-slate-800">
                {chosen.map((o, i) =>
                  row(
                    o,
                    <>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={i === 0}
                        aria-label={t("admin.organisation.trainers.up", { name: o.name })}
                        onClick={() => move(i, -1)}
                      >
                        ↑
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={i === chosen.length - 1}
                        aria-label={t("admin.organisation.trainers.down", { name: o.name })}
                        onClick={() => move(i, 1)}
                      >
                        ↓
                      </Button>
                      <Button type="button" variant="ghost" onClick={() => onChange(value.filter((id) => id !== o.id))}>
                        {t("admin.organisation.trainers.hide")}
                      </Button>
                    </>,
                  ),
                )}
              </ol>
            )}
          </div>
          {rest.length > 0 && (
            <div>
              <h3 className="text-sm font-medium">{t("admin.organisation.trainers.available")}</h3>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {rest.map((o) =>
                  row(
                    o,
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={value.length >= MAX_FEATURED_TRAINERS}
                      onClick={() => onChange([...value, o.id])}
                    >
                      {t("admin.organisation.trainers.show")}
                    </Button>,
                  ),
                )}
              </ul>
            </div>
          )}
        </>
      )}
    </Fold>
  );
}
