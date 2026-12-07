"use client";

import type { ConsentView, MyRightsView } from "@academy/contracts";
import { Badge, Button } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { Fold } from "@/components/fold";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { RightsAct } from "@/components/account/rights-restriction";

/**
 * My consents with their words (Art. 7 GDPR), folded with how many are given; each is given or
 * withdrawn with one click inside, as easily as the other. It opens by itself when one waits for
 * a new version to be confirmed. The history is a fold of its own.
 */
export function ConsentsFold({
  view,
  token,
  busy,
  act,
}: {
  view: MyRightsView;
  token: string;
  busy: string | null;
  act: RightsAct;
}) {
  const { t, date, locale } = useI18n();
  const consentLine = (c: ConsentView) =>
    c.suspendedAt
      ? t("consents.suspended", { date: date(c.suspendedAt) })
      : c.given && c.version !== c.currentVersion
        ? t("consents.newVersion")
        : null;
  const given = view.consents.filter((c) => c.given).length;
  return (
    <Fold
      testId="my-consents"
      title={t("consents.title")}
      count={view.consents.length}
      meta={t("consents.foldMeta", { given, open: view.consents.length - given })}
      defaultOpen={view.consents.some((c) => !!consentLine(c))}
    >
      <p className="text-sm text-slate-500">{t("consents.hint")}</p>
      {view.consents.length === 0 && <p className="text-sm text-slate-500">{t("consents.none")}</p>}
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {view.consents.map((c) => {
          const key = `${c.kind}:${c.membershipId}`;
          const note = consentLine(c);
          return (
            <li key={key} className="space-y-2 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{t(`consents.kinds.${c.kind}`)}</p>
                <span className="text-xs text-slate-500">{c.organisation}</span>
                <Badge tone={c.given ? "green" : "slate"}>
                  {c.given && c.givenAt ? t("consents.given", { date: date(c.givenAt) }) : t("consents.notGiven")}
                </Badge>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {t(`consents.texts.${c.kind}`, { organisation: c.organisation })}
              </p>
              {note && <p className="text-xs text-amber-700 dark:text-amber-300">{note}</p>}
              <div className="flex flex-wrap gap-2">
                {(!c.given || (note && !c.suspendedAt)) && (
                  <Button
                    variant="secondary"
                    disabled={busy === key}
                    onClick={() => act(key, () => api.setConsent(token, c.kind, true, c.membershipId, locale))}
                  >
                    {c.given ? t("consents.confirmCurrent") : t("consents.give")}
                  </Button>
                )}
                {c.given && (
                  <Button
                    variant="ghost"
                    disabled={busy === key}
                    onClick={async () =>
                      (await askConfirm(t("consents.withdrawConfirm"))) &&
                      act(key, () => api.setConsent(token, c.kind, false, c.membershipId))
                    }
                  >
                    {t("consents.withdraw")}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {view.history.length > 0 && <ConsentHistory history={view.history} />}
    </Fold>
  );
}

function ConsentHistory({ history }: { history: MyRightsView["history"] }) {
  const { t, date } = useI18n();
  return (
    <Fold title={t("consents.history")} count={history.length} tone="muted">
      <ul className="space-y-1 text-xs text-slate-500">
        {history.map((h, i) => (
          <li key={i}>
            {t("consents.historyLine", {
              kind: t(`consents.kinds.${h.kind}`),
              organisation: h.organisation,
              given: date(h.givenAt),
              via: t(`consents.via.${h.givenVia}`),
              version: h.version,
            })}
            {h.withdrawnAt &&
              `, ${t(h.withdrawnVia === "unproven" ? "consents.historyUnproven" : h.withdrawnVia === "unsubscribe_link" ? "consents.historyUnsubscribed" : "consents.historyWithdrawn", { date: date(h.withdrawnAt) })}`}
          </li>
        ))}
      </ul>
    </Fold>
  );
}
