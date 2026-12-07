"use client";

/**
 * Administration → Integrations → AI: the register of the people's consent to own avatars and voices, with
 * the consents' list and the deletions at the providers. Also blockedByConsent and useConsentMark, which the
 * avatar and voice pickers use. The recording form is its own part in likeness-consents/.
 */
import { useCallback, useEffect, useState } from "react";
import type { LikenessConsentView, LikenessProvider, LikenessStatus, ProviderDeletionView } from "@academy/contracts";
import { Badge, Button, Card, ErrorText, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { parseDeletionError } from "@/lib/provider-deletion-error";
import { askConfirm } from "@/components/dialogs";
import { FormDialog } from "@/components/form-dialog";
import { Fold } from "@/components/fold";
import { ListToolbar } from "@/components/summary-list";
import { RevokeConsentDialog } from "@/components/ai/revoke-consent-dialog";
import { RecordForm } from "./likeness-consents/record-form";

/** An own avatar or voice whose person's consent is missing or revoked can't be chosen (ADR 0288). */
export const blockedByConsent = (x: { consent?: LikenessStatus | null }) =>
  x.consent === "missing" || x.consent === "revoked";

/** The mark under a blocked avatar, or after a blocked voice's name. */
export function useConsentMark() {
  const { t } = useI18n();
  return (x: { consent?: LikenessStatus | null }) =>
    x.consent === "revoked" ? t("likeness.blockedRevoked") : x.consent === "missing" ? t("likeness.missing") : null;
}

/** Where an avatar or voice of the register can be deleted from the Academy (a recording goes in the library). */
const deletable = (p: LikenessProvider) => p !== "library";

function ConsentRow({
  token,
  consent,
  onChange,
  onNotice,
}: {
  token: string;
  consent: LikenessConsentView;
  onChange: (c: LikenessConsentView, videosHidden?: number) => void;
  onNotice: (text: string) => void;
}) {
  const { t, date, day } = useI18n();
  const errorText = useErrorText();
  const [revoking, setRevoking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function deleteAt(item: LikenessConsentView["items"][number]) {
    const provider = t(`likeness.providers.${item.provider}`);
    if (!(await askConfirm(t("likeness.deleteAtProviderConfirm", { name: item.label || item.externalId, provider }))))
      return;
    setError(null);
    try {
      const { atProviders } = await api.deleteLikenessAtProvider(token, {
        provider: item.provider,
        kind: item.kind,
        externalId: item.externalId,
      });
      const name = PROVIDER_LABELS[item.provider];
      onNotice(
        atProviders.some((p) => p.status === "queued")
          ? t("likeness.deleteAtProviderQueued", { provider: name })
          : t("likeness.deleteAtProviderUnsupported", { provider: name }),
      );
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <li
      className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700"
      data-testid="likeness-consent"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            {consent.subjectName}
            {consent.subjectEmail && (
              <span className="ml-2 text-sm font-normal text-slate-500">{consent.subjectEmail}</span>
            )}
          </p>
          <p className="text-xs text-slate-500">
            {t(`likeness.coversOptions.${consent.covers}`)} ·{" "}
            {t("likeness.givenOnValue", { date: day(consent.givenOn) })} ·{" "}
            {consent.recordedBy
              ? t("likeness.recordedBy", { name: consent.recordedBy, date: date(consent.recordedAt) })
              : t("likeness.recordedOn", { date: date(consent.recordedAt) })}
          </p>
        </div>
        <Badge tone={consent.revokedAt ? "amber" : "green"}>
          {consent.revokedAt ? t("likeness.statusRevoked") : t("likeness.statusGiven")}
        </Badge>
      </div>
      <p className="whitespace-pre-line text-sm">{consent.scope}</p>
      {consent.evidenceNote && <p className="text-xs text-slate-500">{consent.evidenceNote}</p>}
      <ul className="flex flex-wrap gap-1.5 text-xs">
        {consent.items.map((i) => (
          <li key={`${i.provider}:${i.kind}:${i.externalId}`} className="flex items-center gap-1">
            <span
              className={`rounded-full px-2 py-0.5 ring-1 ring-slate-200 dark:ring-slate-700 ${consent.revokedAt ? "line-through opacity-70" : ""}`}
            >
              {t(`likeness.providers.${i.provider}`)} · {t(`likeness.kinds.${i.kind}`)} · {i.label || i.externalId}
            </span>
            {deletable(i.provider) && (
              <button
                type="button"
                className="rounded px-1 text-slate-500 underline-offset-2 hover:underline"
                onClick={() => void deleteAt(i)}
              >
                {t("likeness.deleteAtProvider", { provider: PROVIDER_LABELS[i.provider] })}
              </button>
            )}
          </li>
        ))}
      </ul>
      {consent.revokedAt ? (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          {consent.revokedBy
            ? t("likeness.revokedBy", { name: consent.revokedBy, date: date(consent.revokedAt) })
            : t("likeness.revokedOn", { date: date(consent.revokedAt) })}
          {consent.revokeReason ? ` · ${t("likeness.reasonValue", { reason: consent.revokeReason })}` : ""}
        </p>
      ) : (
        <Button type="button" variant="secondary" className="px-2 py-1 text-xs" onClick={() => setRevoking(true)}>
          {t("likeness.revoke")}
        </Button>
      )}
      {revoking && (
        <RevokeConsentDialog token={token} consent={consent} onClose={() => setRevoking(false)} onRevoked={onChange} />
      )}
      <ErrorText error={error} />
    </li>
  );
}

/** The providers' plain names, for sentences. */
const PROVIDER_LABELS: Record<LikenessProvider, string> = {
  heygen: "HeyGen",
  synthesia: "Synthesia",
  liveavatar: "LiveAvatar",
  mistral: "Mistral",
  library: "",
};

/** What was deleted at the providers with the organisation's key, with failures to try again (ADR 0315). */
function ProviderDeletions({ token, version }: { token: string; version: number }) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [rows, setRows] = useState<ProviderDeletionView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.providerDeletions(token).then(
      (r) => setRows(r.deletions),
      (e) => setError(errorText(e)),
    );
  }, [token, version, errorText]);

  async function retry(id: string) {
    setError(null);
    try {
      setRows((await api.retryProviderDeletion(token, id)).deletions);
    } catch (err) {
      setError(errorText(err));
    }
  }

  const tone = (s: ProviderDeletionView["status"]) => (s === "done" ? "green" : s === "failed" ? "amber" : "slate");
  // Our reason in words; what the provider answered, as it came and marked as theirs.
  const failure = (r: ProviderDeletionView, raw: string) => {
    const provider = PROVIDER_LABELS[r.provider];
    const { code, detail } = parseDeletionError(raw);
    const answer = detail && t("likeness.deletions.errors.detail", { provider, detail });
    return code ? [t(`likeness.deletions.errors.${code}`, { provider }), answer].filter(Boolean).join(" ") : answer;
  };
  return (
    <div className="space-y-2" data-testid="provider-deletions">
      <p className="max-w-3xl text-xs text-slate-500">{t("likeness.deletions.intro")}</p>
      <ErrorText error={error} />
      {rows && rows.length === 0 && <p className="text-sm text-slate-500">{t("likeness.deletions.none")}</p>}
      {rows && rows.length > 0 && (
        <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-700">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 py-1.5">
              <Badge tone={tone(r.status)}>{t(`likeness.deletions.statuses.${r.status}`)}</Badge>
              <span className="font-medium">{PROVIDER_LABELS[r.provider]}</span>
              <span>· {t(`likeness.deletions.kinds.${r.kind}`)}</span>
              <span className="min-w-0 truncate text-slate-500">· {r.label || r.externalId}</span>
              <span className="text-xs text-slate-500">
                · {t(`likeness.deletions.reasons.${r.reason}`)} · {date(r.createdAt)}
              </span>
              {r.status === "failed" && (
                <>
                  {r.error && (
                    <span className="w-full text-xs text-amber-700 dark:text-amber-300">{failure(r, r.error)}</span>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    className="px-2 py-0.5 text-xs"
                    onClick={() => void retry(r.id)}
                  >
                    {t("likeness.deletions.retry")}
                  </Button>
                </>
              )}
              {r.status === "not_supported" && (
                <span className="w-full text-xs text-slate-500">
                  {t("likeness.deletions.notSupportedHint", { provider: PROVIDER_LABELS[r.provider] })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Administration → Integrations → AI: the consent of the people shown as own avatars or cloned voices
 * at HeyGen, Synthesia and LiveAvatar (ADR 0288). Admins record and revoke it here, signed in.
 */
export function LikenessConsents({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [consents, setConsents] = useState<LikenessConsentView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    api.likenessConsents(token).then(
      (r) => setConsents(r.consents),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);

  const [version, setVersion] = useState(0);
  const [recording, setRecording] = useState(false);
  const [state, setState] = useState<"all" | "active" | "revoked">("all");
  const shown = consents?.filter((c) => state === "all" || (state === "revoked") === !!c.revokedAt) ?? [];
  const replace = (next: LikenessConsentView, videosHidden?: number) => {
    setConsents((all) =>
      all
        ? all.some((c) => c.id === next.id)
          ? all.map((c) => (c.id === next.id ? next : c))
          : [next, ...all]
        : [next],
    );
    if (next.revokedAt)
      setNotice(videosHidden ? t("likeness.revokedHidden", { count: videosHidden }) : t("likeness.revoked"));
  };
  const told = (text: string) => {
    setNotice(text);
    setVersion((v) => v + 1);
  };

  return (
    <Card className="space-y-4" data-testid="likeness-consents">
      <div>
        <h3 className="font-semibold">{t("likeness.title")}</h3>
        <p className="mt-0.5 max-w-3xl text-sm text-slate-500">{t("likeness.intro")}</p>
        <p className="mt-1 max-w-3xl text-xs text-slate-500">{t("likeness.howToRevoke")}</p>
      </div>
      <Button onClick={() => setRecording(true)}>{t("likeness.record")}</Button>
      {/* Recording happens in a window (no form open on the page); saving closes it. */}
      <FormDialog open={recording} onClose={() => setRecording(false)} size="lg" title={t("likeness.record")}>
        <RecordForm
          token={token}
          onSaved={(c) => {
            replace(c);
            setNotice(t("likeness.saved"));
            setRecording(false);
          }}
        />
      </FormDialog>
      <div className="space-y-2">
        <h4 className="text-sm font-semibold">{t("likeness.list")}</h4>
        <ErrorText error={error} />
        {notice && (
          <p className="text-sm text-green-700 dark:text-green-400" role="status">
            {notice}
          </p>
        )}
        {consents && consents.length === 0 && <p className="text-sm text-slate-500">{t("likeness.none")}</p>}
        {consents && consents.length > 0 && (
          <ListToolbar
            count={consents.length}
            shown={shown.length}
            filters={
              <Select
                value={state}
                onChange={(e) => setState(e.target.value as typeof state)}
                aria-label={t("likeness.filter.label")}
                className="!w-auto"
                data-testid="likeness-filter"
              >
                <option value="all">{t("likeness.filter.all")}</option>
                <option value="active">{t("likeness.filter.active")}</option>
                <option value="revoked">{t("likeness.filter.revoked")}</option>
              </Select>
            }
          />
        )}
        {consents && consents.length > 0 && shown.length === 0 && (
          <p className="text-sm text-slate-500">{t("likeness.filter.none")}</p>
        )}
        {shown.length > 0 && (
          <ul className="space-y-2">
            {shown.map((c) => (
              <ConsentRow key={c.id} token={token} consent={c} onChange={replace} onNotice={told} />
            ))}
          </ul>
        )}
      </div>
      <Fold title={t("likeness.deletions.title")} lazy>
        <ProviderDeletions token={token} version={version} />
      </Fold>
    </Card>
  );
}
