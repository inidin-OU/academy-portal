"use client";

import { useCallback, useEffect, useState } from "react";
import type { MyRightsView } from "@academy/contracts";
import { Button, ErrorText } from "@/components/ui";
import { Folds } from "@/components/fold";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ROWS, SettingRow } from "@/components/account/setting-row";
import { ConsentsFold } from "@/components/account/rights-consents";
import { RestrictionRow } from "@/components/account/rights-restriction";
import { RecipientsFold } from "@/components/account/rights-recipients";

/** Objecting to profiling (Art. 21 GDPR) as one row: since when, and the one button. */
function ProfilingRow({
  view,
  busy,
  onSet,
}: {
  view: MyRightsView;
  busy: boolean;
  onSet: (objected: boolean) => void;
}) {
  const { t, date } = useI18n();
  const objected = view.profilingObjected;
  return (
    <SettingRow
      testId="my-profiling"
      label={t("consents.profiling.title")}
      value={
        <>
          <span className="block font-medium">
            {objected
              ? t("consents.profiling.since", { date: date(objected.since) })
              : t("account.dataParts.profilingNot")}
          </span>
          <span className="mt-0.5 block text-xs text-slate-500">{t("consents.profiling.hint")}</span>
        </>
      }
      action={
        <Button variant="secondary" disabled={busy} onClick={() => onSet(!objected)}>
          {objected ? t("consents.profiling.resume") : t("consents.profiling.object")}
        </Button>
      }
    />
  );
}

/**
 * My account → Data: my rights over my data (ADR 0293). I give and withdraw my consents with their
 * words (Art. 7), restrict the processing (Art. 18) or object to profiling (Art. 21), and see who
 * received my data and whom the Academy told of a change (Art. 19). Only I change it. A restriction
 * names the purposes it covers (ADR 0297); my organisation (or, for a platform account, the
 * platform) reviews it, and I see its exceptions and an announced lifting here. `onView` hands the
 * state to the fold's summary line.
 */
export function MyRights({ token, onView }: { token: string; onView?: (v: MyRightsView) => void }) {
  const errorText = useErrorText();
  const [view, setView] = useState<MyRightsView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (view) onView?.(view);
  }, [view, onView]);
  const load = useCallback(() => {
    api.myRights(token).then(setView, (e) => setError(errorText(e)));
  }, [token, errorText]);
  useEffect(load, [load]);

  const act = useCallback(
    async (key: string, fn: () => Promise<MyRightsView>) => {
      setBusy(key);
      setError(null);
      try {
        setView(await fn());
        return true;
      } catch (e) {
        setError(errorText(e));
        return false;
      } finally {
        setBusy(null);
      }
    },
    [errorText],
  );

  if (!view) return error ? <ErrorText error={error} /> : null;
  return (
    <div className="space-y-3" data-testid="my-rights">
      <ErrorText error={error} />
      <Folds>
        <ConsentsFold view={view} token={token} busy={busy} act={act} />
      </Folds>
      <div className={ROWS}>
        <RestrictionRow view={view} token={token} busy={busy === "restriction"} error={error} act={act} />
        <ProfilingRow
          view={view}
          busy={busy === "profiling"}
          onSet={(objected) => void act("profiling", () => api.setProfilingObjection(token, objected))}
        />
      </div>
      <Folds>
        <RecipientsFold view={view} />
      </Folds>
    </div>
  );
}
