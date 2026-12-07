"use client";

import type { MyRightsView, RecipientView } from "@academy/contracts";
import { Badge } from "@/components/ui";
import { Fold } from "@/components/fold";
import { useI18n } from "@/lib/i18n";

function detailOf(x: RecipientView, t: ReturnType<typeof useI18n>["t"]): string | null {
  if (x.kind === "organisation")
    return x.detail === "learner"
      ? t("consents.recipients.organisation.learner")
      : t("consents.recipients.organisation.member");
  if (x.kind === "automation") return t("consents.recipients.automations", { count: Number(x.detail ?? 0) });
  if (x.kind === "ai_service")
    return x.detail === "platform" ? t("consents.recipients.ai.platform") : t("consents.recipients.ai.organisation");
  return null;
}

/** Who received my data, and whom the Academy told of a change (Art. 19 GDPR), folded with the number. */
export function RecipientsFold({ view }: { view: MyRightsView }) {
  const { t, date } = useI18n();
  return (
    <Fold
      testId="my-recipients"
      title={t("consents.recipients.title")}
      count={view.recipients.length}
      meta={`${t("consents.recipients.foldCount", { count: view.recipients.length })} · ${t("consents.recipients.foldNotices", { count: view.notices.length })}`}
    >
      <p className="text-sm text-slate-500">{t("consents.recipients.hint")}</p>
      {view.recipients.length === 0 ? (
        <p className="text-sm text-slate-500">{t("consents.recipients.none")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {view.recipients.map((x, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1">
                <span className="font-medium">
                  {t(`consents.recipients.kinds.${x.kind}`, { organisation: x.organisation ?? "", name: x.name })}
                </span>
                {detailOf(x, t) && <span className="block text-xs text-slate-500">{detailOf(x, t)}</span>}
              </span>
              <Badge tone={x.notified === "not_automatic" ? "slate" : "green"}>
                {t(`consents.recipients.notified.${x.notified}`)}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {view.recipients.some((x) => x.notified === "not_automatic") && (
        <p className="text-xs text-slate-500">{t("consents.recipients.notAutomaticHint")}</p>
      )}
      {view.notices.length > 0 && (
        <div>
          <h3 className="text-sm font-medium">{t("consents.recipients.notices")}</h3>
          <ul className="mt-1 space-y-0.5 text-xs text-slate-500">
            {view.notices.map((n, i) => (
              <li key={i}>
                {t("consents.recipients.noticeLine", {
                  change: t(`consents.recipients.changes.${n.change}`),
                  organisation: n.organisation ?? t("consents.recipients.platform"),
                  date: date(n.at),
                })}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Fold>
  );
}
