/** A block version: its content, checks and what a person decides. */
import { askConfirm } from "@/components/dialogs";
import { Markdown } from "@/components/markdown";
import { Badge, Button, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import type { KitVersionGap, KitVersionView } from "@academy/contracts";
import { useEffect, useState } from "react";
import { Bullets, Fact, Facts, Fold, Prose, SubHeading } from "../kit-views";

/** A version's checks, facts and content: explanation, examples, exercises, questions and claims. */
function VersionContent({ v }: { v: KitVersionView }) {
  const { t } = useI18n();
  const b = v.body;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {(["originality", "execution", "review", "claims", "security"] as const).map((k) => {
          const c = v.checks[k];
          return (
            <Badge key={k} tone={!c ? "slate" : !c.current ? "amber" : c.passed ? "green" : "amber"}>
              {t(`kits.version.check.${k}`)}: {!c ? "–" : !c.current ? t("kits.version.stale") : c.passed ? "✓" : "✗"}
            </Badge>
          );
        })}
      </div>
      <Facts>
        {v.author && <Fact label={t("kits.version.writtenBy")}>{`${v.author.provider} ${v.author.model}`}</Fact>}
        {v.approvedBy && <Fact label={t("kits.version.approvedByLabel")}>{v.approvedBy}</Fact>}
        {v.blockedReason && <Fact label={t("kits.version.blockedLabel")}>{v.blockedReason}</Fact>}
        <Fact label={t("kits.version.objectives")}>
          <Bullets items={b.objectives} />
        </Fact>
      </Facts>
      <Fold title={t("kits.version.explanation")} open>
        <div className="prose prose-sm max-w-none dark:prose-invert">
          <Markdown>{b.explanation}</Markdown>
        </div>
      </Fold>
      {b.examples.length > 0 && (
        <Fold title={t("kits.version.examples")} meta={t("kits.version.count", { count: b.examples.length })}>
          {b.examples.map((e) => (
            <div key={e.key} className="space-y-1.5">
              <SubHeading>{e.title}</SubHeading>
              {Object.entries(e.files).map(([name, text]) => (
                <div key={name}>
                  <div className="text-xs font-medium text-slate-500">{name}</div>
                  <pre className="overflow-x-auto rounded bg-slate-900 p-2 text-xs text-slate-100">{text}</pre>
                </div>
              ))}
              {e.expected && (
                <div>
                  <div className="text-xs font-medium text-slate-500">{t("kits.version.expected")}</div>
                  <pre className="overflow-x-auto rounded bg-slate-50 p-2 text-xs dark:bg-slate-900">{e.expected}</pre>
                </div>
              )}
            </div>
          ))}
        </Fold>
      )}
      {b.exercises.length > 0 && (
        <Fold title={t("kits.version.exercises")} meta={t("kits.version.count", { count: b.exercises.length })}>
          <ol className="space-y-2">
            {b.exercises.map((x) => (
              <li key={x.key} className="text-sm">
                <span className="font-medium">{x.title}</span>
                <Prose text={x.task} />
              </li>
            ))}
          </ol>
        </Fold>
      )}
      {b.questions.length > 0 && (
        <Fold title={t("kits.version.questions")} meta={t("kits.version.count", { count: b.questions.length })}>
          <Bullets items={b.questions.map((q) => q.prompt)} ordered />
        </Fold>
      )}
      {b.claims.length > 0 && (
        <Fold
          title={t("kits.version.claims")}
          meta={t("kits.version.claimsMeta", {
            count: b.claims.length,
            proven: b.claims.filter((c) => v.checks.claims?.results.find((x) => x.key === c.key)?.passed).length,
          })}
        >
          <ul className="space-y-2 text-sm">
            {b.claims.map((c) => {
              const r = v.checks.claims?.results.find((x) => x.key === c.key);
              return (
                <li key={c.key} className="flex gap-2">
                  <span aria-hidden className={r ? (r.passed ? "text-green-600" : "text-amber-600") : "text-slate-400"}>
                    {r ? (r.passed ? "✓" : "✗") : "·"}
                  </span>
                  <span className="min-w-0 flex-1">
                    {c.sentence}
                    {r?.note && <span className="block text-xs text-slate-500">{r.note}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </Fold>
      )}
    </>
  );
}

export function VersionDetail({
  token,
  id,
  canReview,
  onChanged,
}: {
  token: string;
  id: string;
  canReview: boolean;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [v, setV] = useState<KitVersionView | null>(null);
  const [reason, setReason] = useState("");
  // Never worse than approved (ADR 0406): a thinner version only with a person's reason.
  const [thinnerReason, setThinnerReason] = useState("");
  const onlyThinner = !!v && v.gaps.length > 0 && v.gaps.every((g) => g === "thinner_than_approved");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.topicKits.version(token, id).then(
      (r) => setV(r.version),
      (e) => setError(errorText(e)),
    );
    // errorText is recreated each render.
  }, [token, id, errorText]);

  async function act(f: () => Promise<{ version: KitVersionView }>) {
    setBusy(true);
    setError(null);
    try {
      setV((await f()).version);
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (!v) return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  return (
    <div className="space-y-4 rounded-lg border border-slate-200 p-3 dark:border-slate-800" data-testid="kit-version">
      <VersionContent v={v} />
      {v.status === "draft" && canReview && (
        <Button
          type="button"
          disabled={busy || v.gaps.length > 0}
          onClick={async () =>
            (await askConfirm(t("kits.version.approveConfirm"))) && act(() => api.topicKits.approveVersion(token, v.id))
          }
        >
          {t("kits.version.approve")}
        </Button>
      )}
      {v.status === "draft" && v.gaps.length > 0 && (
        <p className="text-xs text-slate-500">
          {t("kits.version.notReady", {
            gaps: v.gaps.map((g) => t(`kits.version.gaps.${g as KitVersionGap}`)).join(", "),
          })}
        </p>
      )}
      {v.status === "draft" && v.lostAgainstApproved.length > 0 && (
        <div
          className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-950/40"
          data-testid="kit-thinner"
        >
          <p>{t("kits.version.thinner", { lost: v.lostAgainstApproved.join("; ") })}</p>
          {canReview && onlyThinner && (
            <div className="flex flex-wrap items-end gap-2">
              <Field label={t("kits.version.thinnerReason")}>
                <Input value={thinnerReason} onChange={(e) => setThinnerReason(e.target.value)} maxLength={1000} />
              </Field>
              <Button
                type="button"
                variant="secondary"
                disabled={busy || !thinnerReason.trim()}
                onClick={async () =>
                  (await askConfirm(t("kits.version.approveConfirm"))) &&
                  act(() => api.topicKits.approveVersion(token, v.id, thinnerReason.trim()))
                }
              >
                {t("kits.version.approveThinner")}
              </Button>
            </div>
          )}
        </div>
      )}
      {v.thinnerAccepted && (
        <p className="text-xs text-slate-500">{t("kits.version.thinnerAccepted", { reason: v.thinnerAccepted })}</p>
      )}
      {v.status !== "blocked" && canReview && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t("kits.version.blockReason")}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
          </Field>
          <Button
            type="button"
            variant="secondary"
            disabled={busy || !reason.trim()}
            onClick={async () =>
              (await askConfirm(t("kits.version.blockConfirm"))) &&
              act(() => api.topicKits.blockVersion(token, v.id, reason.trim()))
            }
          >
            {t("kits.version.block")}
          </Button>
        </div>
      )}
      <ErrorText error={error} />
    </div>
  );
}
