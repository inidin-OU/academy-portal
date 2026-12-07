"use client";

/** The rounds tab: every round with its period and state, closing an open one and the results of a closed one. */

import type { EvaluationCampaignView } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Card } from "@/components/ui";
import { SummaryList, SummaryRow } from "@/components/summary-list";

/** The list of rounds. The page does the work behind each button; this part shows the rounds and calls it. */
export function RoundList({
  campaigns,
  busy,
  onOpen,
  onResults,
  onClose,
}: {
  campaigns: EvaluationCampaignView[];
  busy: boolean;
  onOpen: () => void;
  onResults: (round: EvaluationCampaignView) => void;
  onClose: (round: EvaluationCampaignView) => Promise<void>;
}) {
  const { t, dateTime } = useI18n();
  return (
    <Card className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={onOpen}>{t("evaluations.openRound")}</Button>
      </div>
      <SummaryList empty={t("evaluations.noRounds")} label={t("evaluations.rounds")}>
        {campaigns.map((c) => (
          <SummaryRow
            key={c.id}
            title={`${c.targetTitle} · ${c.title}`}
            meta={`${t("evaluations.version", { version: c.version })} · ${dateTime(c.openedAt)} – ${c.closedAt ? dateTime(c.closedAt) : t("evaluations.open")}`}
            aside={
              <Badge tone={c.closedAt ? "slate" : "green"}>
                {c.closedAt ? t("evaluations.closed") : t("evaluations.open")}
              </Badge>
            }
            actions={
              c.closedAt ? (
                <Button variant="secondary" className="px-2 py-1" disabled={busy} onClick={() => onResults(c)}>
                  {t("evaluations.results")}
                </Button>
              ) : (
                <Button variant="secondary" className="px-2 py-1" disabled={busy} onClick={() => onClose(c)}>
                  {t("evaluations.close")}
                </Button>
              )
            }
          />
        ))}
      </SummaryList>
    </Card>
  );
}
