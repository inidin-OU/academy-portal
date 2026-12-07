"use client";

import { useState } from "react";
import type { AccountInfo, MyRightsView } from "@academy/contracts";
import { Button, Card, ErrorText } from "@/components/ui";
import { Fold, Folds } from "@/components/fold";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { PrivacyChoicesCard } from "@/components/privacy-choices-card";
import { ROWS, SettingRow } from "@/components/account/setting-row";
import { MyRights } from "@/components/account/my-rights";
import { MyDataRequest } from "@/components/account/my-data-request";
import { DeleteAccount } from "@/components/account/delete-account";

/** The rights fold's second line: how many consents are given, restriction and objection. */
function rightsState(v: MyRightsView, t: ReturnType<typeof useI18n>["t"], date: (d: string) => string) {
  return [
    t("account.dataParts.consentsGiven", {
      given: v.consents.filter((c) => c.given).length,
      total: v.consents.length,
    }),
    v.restriction
      ? t("account.dataParts.restricted", { date: date(v.restriction.since) })
      : t("account.dataParts.notRestricted"),
    v.profilingObjected
      ? t("account.dataParts.profilingObjected", { date: date(v.profilingObjected.since) })
      : t("account.dataParts.profilingNot"),
  ].join(" · ");
}

/**
 * My account → My data: the download as a row, then each right a fold whose summary line says
 * where it stands. Restricting, the data request and deleting the account open in windows from a
 * button in their fold; their words and order are those of the flows before (ADR 0293, 0249).
 */
export function AccountData({
  token,
  account,
  name,
  email,
}: {
  token: string;
  account: AccountInfo;
  name: string;
  email: string;
}) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [rights, setRights] = useState<MyRightsView | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [deletesAt, setDeletesAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      saveBlob(await api.exportMe(token), "academy-my-data.json");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const deleteMeta = !account.deletion.allowed
    ? t("account.dataParts.deleteNotHere")
    : deletesAt
      ? t("account.dataParts.deleteScheduled", { date: date(deletesAt) })
      : t("account.dataParts.deleteNone");

  return (
    <div className="space-y-6">
      {/* Also in the account's own session: a free learner's companion memory is the platform's (ADR 0352). */}
      <Card className={ROWS}>
        <SettingRow
          label={t("account.yourData")}
          value={t("account.yourDataHint")}
          action={
            <Button variant="secondary" disabled={busy} onClick={() => void download()}>
              {t("account.download")}
            </Button>
          }
        />
        <ErrorText error={error} />
      </Card>
      <Folds>
        <Fold
          id="rights"
          title={t("account.dataParts.rights")}
          meta={
            <>
              {t("account.dataParts.rightsMeta")}
              {rights && <span className="block">{rightsState(rights, t, date)}</span>}
            </>
          }
        >
          <MyRights token={token} onView={setRights} />
        </Fold>
        <Fold
          id="request"
          title={t("account.dataParts.request")}
          meta={requestId ? t("account.dataParts.requestSent", { id: requestId }) : t("account.dataParts.requestMeta")}
          lazy
        >
          <MyDataRequest token={token} name={name} email={email} onSent={setRequestId} />
        </Fold>
        <Fold id="choices" title={t("account.dataParts.choices")} meta={t("account.dataParts.choicesMeta")} lazy>
          <PrivacyChoicesCard />
        </Fold>
        <Fold id="delete" title={t("account.dataParts.delete")} meta={deleteMeta} tone="danger" lazy>
          <DeleteAccount token={token} account={account} onScheduled={setDeletesAt} />
        </Fold>
      </Folds>
    </div>
  );
}
