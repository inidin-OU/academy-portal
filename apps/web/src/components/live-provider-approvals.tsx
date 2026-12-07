"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { LiveBlock, LivePairView } from "@academy/contracts";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { LiveApprovalDialog } from "@/components/ai/live-approval-dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

function PairRow({
  token,
  pair,
  onChange,
}: {
  token: string;
  pair: LivePairView;
  onChange: (pairs: LivePairView[], notice: string) => void;
}) {
  const { t, date, today, day } = useI18n();
  const errorText = useErrorText();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const a = pair.approval;

  async function remove() {
    if (!(await askConfirm(t("liveProviders.removeConfirm"), { confirm: t("liveProviders.remove") }))) return;
    setBusy(true);
    setError(null);
    try {
      const { pairs } = await api.removeLiveApproval(token, pair.provider, pair.mode);
      onChange(pairs, t("liveProviders.removed"));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const due = a?.reviewOn && a.reviewOn <= today();
  return (
    <li
      className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700"
      data-testid={`live-approval-${pair.mode}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            {t(`liveProviders.modes.${pair.mode}`)}{" "}
            <span className="text-sm font-normal text-slate-500">
              · {t(`liveProviders.providers.${pair.provider}`)}
            </span>
          </p>
          <p className="text-xs text-slate-500">{t(`liveProviders.modeHints.${pair.mode}`)}</p>
        </div>
        <div className="flex gap-1.5">
          {due && <Badge tone="amber">{t("liveProviders.reviewDue")}</Badge>}
          <Badge tone={a ? "green" : "slate"}>{a ? t("liveProviders.approved") : t("liveProviders.blocked")}</Badge>
        </div>
      </div>
      {a && (
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[12rem_minmax(0,1fr)]">
          <dt className="text-slate-500">{t("liveProviders.legalBasis")}</dt>
          <dd className="whitespace-pre-line">{a.legalBasis}</dd>
          <dt className="text-slate-500">{t("liveProviders.dpaReference")}</dt>
          <dd className="whitespace-pre-line">{a.dpaReference}</dd>
          <dt className="text-slate-500">{t("liveProviders.transferBasis")}</dt>
          <dd>
            {t(`liveProviders.transferBases.${a.transferBasis}`)}
            <span className="block whitespace-pre-line text-slate-600 dark:text-slate-300">{a.transferDetails}</span>
          </dd>
          <dt className="text-slate-500">{t("liveProviders.dataFlows")}</dt>
          <dd className="whitespace-pre-line">{a.dataFlows}</dd>
        </dl>
      )}
      {a && (
        <p className="text-xs text-slate-500">
          {a.recordedBy
            ? t("liveProviders.recordedBy", { name: a.recordedBy, date: date(a.recordedAt) })
            : t("liveProviders.recordedOn", { date: date(a.recordedAt) })}
          {a.updatedAt !== a.recordedAt &&
            ` · ${a.updatedBy ? t("liveProviders.updatedBy", { name: a.updatedBy, date: date(a.updatedAt) }) : t("liveProviders.updatedOn", { date: date(a.updatedAt) })}`}
          {a.reviewOn && ` · ${t("liveProviders.reviewOnValue", { date: day(a.reviewOn) })}`}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="button" variant="secondary" className="px-2 py-1 text-xs" onClick={() => setEditing(true)}>
          {a ? t("liveProviders.edit") : t("liveProviders.record")}
        </Button>
        {a && (
          <Button
            type="button"
            variant="ghost"
            className="px-2 py-1 text-xs"
            disabled={busy}
            onClick={() => void remove()}
          >
            {t("liveProviders.remove")}
          </Button>
        )}
      </div>
      {editing && (
        <LiveApprovalDialog
          token={token}
          pair={pair}
          onClose={() => setEditing(false)}
          onSaved={(pairs) => onChange(pairs, t("liveProviders.saved"))}
        />
      )}
      <ErrorText error={error} />
    </li>
  );
}

/**
 * Manage → Integrations → AI: the organisation's approval of each live provider and mode (ADR 0311).
 * A live mode on the organisation's own provider opens once its entry is recorded here.
 */
export function LiveProviderApprovals({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [pairs, setPairs] = useState<LivePairView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    api.liveApprovals(token).then(
      (r) => setPairs(r.pairs),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);

  return (
    <Card className="space-y-4" data-testid="live-provider-approvals">
      <div>
        <h3 className="font-semibold" id="live-providers">
          {t("liveProviders.title")}
        </h3>
        <p className="mt-0.5 max-w-3xl text-sm text-slate-500">{t("liveProviders.intro")}</p>
        <p className="mt-1 max-w-3xl text-xs text-slate-500">{t("liveProviders.platformNote")}</p>
      </div>
      <ErrorText error={error} />
      {notice && (
        <p className="text-sm text-green-700 dark:text-green-400" role="status">
          {notice}
        </p>
      )}
      {pairs && (
        <ul className="space-y-2">
          {pairs.map((p) => (
            <PairRow
              key={`${p.provider}:${p.mode}`}
              token={token}
              pair={p}
              onChange={(next, n) => (setPairs(next), setNotice(n))}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Where a live mode is closed for want of its provider's approval: a short note, and for those who can record it, where. */
export function LiveBlockedNote({
  block,
  mode,
  className = "",
}: {
  block: LiveBlock;
  mode?: LiveBlock["mode"];
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <p className={`text-xs text-slate-500 ${className}`} data-testid="live-blocked">
      {/* `mode`: the mode shown, when the block is another one's (a live avatar's voice: the live conversation, ADR 0335). */}
      {t(`liveProviders.closed.${mode ?? block.mode}`)}
      {block.recordIn === "portal" && (
        <>
          {" "}
          <Link href="/admin/integrations#ai" className="underline">
            {t("liveProviders.recordInPortal")}
          </Link>
        </>
      )}
      {block.recordIn === "console" && <> {t("liveProviders.recordInConsole")}</>}
    </p>
  );
}
