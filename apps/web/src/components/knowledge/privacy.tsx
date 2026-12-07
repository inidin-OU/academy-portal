"use client";

import { useEffect, useState, type FormEvent } from "react";
import type {
  KnowledgeProtectionView,
  KnowledgeReviewConnectionView,
  KnowledgeReviewManagedView,
} from "@academy/contracts";
import { Badge, Button, Card, ErrorText, Field, Input, Textarea } from "@/components/ui";
import { Fold } from "@/components/fold";
import { Steps } from "@/components/steps";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const PROCESS = ["read", "filter", "review", "understand", "check", "state", "tidy"] as const;
const PARTS = ["responsibility", "purposeBasis", "contractFlow", "readiness"] as const;

/**
 * The data protection of knowledge sources (ADR 0482): how a document is checked, the
 * organisation's own review model, and its request for the protection mode.
 */
export function PrivacyPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const [protection, setProtection] = useState<KnowledgeProtectionView | null>(null);
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  // Read here, not in the folded part: the summary and step 3 name the model the platform hosts, where it does (ADR 0486).
  const [review, setReview] = useState<ReviewLoad | undefined>(undefined);
  useEffect(() => {
    api.knowledge.protection(token).then(setProtection, (err) => setError(errorText(err)));
    api.knowledge.reviewConnection(token).then(setReview, (err) => setError(errorText(err)));
  }, [token, errorText]);
  const hosted = Boolean(review?.managed);
  return (
    <div className="space-y-4" data-testid="knowledge-privacy">
      <ErrorText error={error} />
      <Fold title={t("knowledge.privacy.process.title")} meta={t("knowledge.privacy.process.meta")} defaultOpen>
        <Steps
          steps={PROCESS.map((k) => ({
            label: t(`knowledge.privacy.process.${k}.title`),
            text: t(
              k === "review" && hosted
                ? "knowledge.privacy.process.review.textManaged"
                : `knowledge.privacy.process.${k}.text`,
            ),
          }))}
        />
      </Fold>
      <Fold
        title={t("knowledge.privacy.review.title")}
        meta={t(hosted ? "knowledge.privacy.review.metaManaged" : "knowledge.privacy.review.meta")}
        lazy
      >
        {review && <ReviewModel token={token} loaded={review} required={protection?.state === "on"} />}
      </Fold>
      <Fold
        title={t("knowledge.privacy.protection.title")}
        meta={protection ? t(`knowledge.privacy.protection.state.${protection.state}`) : ""}
        lazy
      >
        {protection && <Protection token={token} protection={protection} onChange={setProtection} />}
      </Fold>
    </div>
  );
}

type ReviewLoad = { connection: KnowledgeReviewConnectionView | null; managed: KnowledgeReviewManagedView | null };
type Run = (fn: () => Promise<{ connection: KnowledgeReviewConnectionView | null }>) => Promise<void>;

function ReviewModel({ token, loaded, required }: { token: string; loaded: ReviewLoad; required: boolean }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [c, setC] = useState<KnowledgeReviewConnectionView | null>(loaded.connection);
  const [managed, setManaged] = useState<KnowledgeReviewManagedView | null>(loaded.managed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run: Run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      setC((await fn()).connection);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  // The platform's review model is on: the organisation's own fields are locked, its address and key hidden (ADR 0486).
  const locked = Boolean(managed?.enabled);
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600 dark:text-slate-400">
        {t(required ? "knowledge.privacy.review.required" : "knowledge.privacy.review.optional")}
      </p>
      {managed && (
        <ManagedReview
          managed={managed}
          busy={busy}
          waits={required && !c}
          onSwitch={(enabled) =>
            void run(async () => {
              const r = await api.knowledge.switchManagedReview(token, enabled);
              setManaged(r.managed);
              return r;
            })
          }
        />
      )}
      {c && !locked && <OwnReviewState c={c} />}
      <OwnReviewForm
        key={`${c?.url ?? ""}${locked}`}
        token={token}
        c={c}
        locked={locked ? (managed?.model ?? "") : null}
        busy={busy}
        error={error}
        run={run}
      />
    </div>
  );
}

/** The review model the platform runs for the organisation (ADR 0486): its model, and the organisation's switch. */
function ManagedReview({
  managed,
  busy,
  waits,
  onSwitch,
}: {
  managed: KnowledgeReviewManagedView;
  busy: boolean;
  /** Off while the protection mode needs a review model and none of the organisation's own is set. */
  waits: boolean;
  onSwitch: (enabled: boolean) => void;
}) {
  const { t, dateTime } = useI18n();
  return (
    <Card className="space-y-2 text-sm" data-testid="review-managed">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="slate">{t("knowledge.privacy.review.managed.badge")}</Badge>
        {managed.enabled && (
          <Badge tone={managed.state === "ok" ? "green" : "amber"}>
            {t(`knowledge.privacy.review.managed.state.${managed.state}`)}
          </Badge>
        )}
        <span>{managed.server && t(`knowledge.privacy.review.server.${managed.server}`)}</span>
        <span className="text-slate-500">{managed.model}</span>
      </div>
      <p className="text-slate-600 dark:text-slate-400">{t("knowledge.privacy.review.managed.intro")}</p>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={managed.enabled}
          disabled={busy}
          onChange={(e) => onSwitch(e.target.checked)}
          className="mt-1"
        />
        <span>
          {t("knowledge.privacy.review.managed.use")}
          <span className="block text-xs text-slate-500">
            {t(
              managed.enabled ? "knowledge.privacy.review.managed.onHint" : "knowledge.privacy.review.managed.offHint",
            )}
          </span>
        </span>
      </label>
      {!managed.enabled && waits && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          {t("knowledge.privacy.review.managed.offRequired")}
        </p>
      )}
      <p className="text-xs text-slate-500">
        {t("knowledge.privacy.review.managed.set", { time: dateTime(managed.setAt) })}
        {managed.switchedAt &&
          ` · ${t("knowledge.privacy.review.managed.switched", {
            time: dateTime(managed.switchedAt),
            name: managed.switchedBy ?? "—",
          })}`}
      </p>
    </Card>
  );
}

function OwnReviewState({ c }: { c: KnowledgeReviewConnectionView }) {
  const { t, dateTime } = useI18n();
  return (
    <Card className="space-y-1 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={c.state === "ok" ? "green" : "amber"}>{t(`knowledge.privacy.review.state.${c.state}`)}</Badge>
        <span>{c.server && t(`knowledge.privacy.review.server.${c.server}`)}</span>
        <span className="text-slate-500">{c.model}</span>
      </div>
      <p className="text-xs text-slate-500">
        {t("knowledge.privacy.review.seen", { address: c.address ?? "—", certificate: c.certificate ?? "—" })}
        {c.checkedAt && ` · ${t("knowledge.privacy.review.checked", { time: dateTime(c.checkedAt) })}`}
      </p>
      {c.error && <p className="text-xs text-amber-700 dark:text-amber-400">{c.error}</p>}
    </Card>
  );
}

/**
 * The organisation's own review model. `locked`: the platform's model (its name) while the
 * platform's review model is on; every field is then read-only and says it is configured by the platform.
 */
function OwnReviewForm({
  token,
  c,
  locked,
  busy,
  error,
  run,
}: {
  token: string;
  c: KnowledgeReviewConnectionView | null;
  locked: string | null;
  busy: boolean;
  error: string | null;
  run: Run;
}) {
  const { t } = useI18n();
  const [url, setUrl] = useState(c?.url ?? "");
  const [model, setModel] = useState(c?.model ?? "");
  const [apiKey, setApiKey] = useState("");
  const [declared, setDeclared] = useState(false);
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(() =>
      api.knowledge.saveReviewConnection(token, { url, model, apiKey: apiKey || undefined, declared: true }),
    );
  };
  if (locked !== null) return <LockedReviewForm model={locked} error={error} />;
  return (
    <form className="space-y-3" onSubmit={save}>
      <Field label={t("knowledge.privacy.review.url")} hint={t("knowledge.privacy.review.urlHint")}>
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" required />
      </Field>
      <Field label={t("knowledge.privacy.review.model")} hint={t("knowledge.privacy.review.modelHint")}>
        <Input value={model} onChange={(e) => setModel(e.target.value)} required />
      </Field>
      <Field
        label={t("knowledge.privacy.review.key")}
        hint={c?.hasKey ? t("knowledge.privacy.review.keySet") : undefined}
      >
        <Input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} className="mt-1" />
        <span>{t("knowledge.privacy.review.declaration")}</span>
      </label>
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !declared}>
          {t("knowledge.privacy.review.save")}
        </Button>
        {c && (
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void run(() => api.knowledge.checkReviewConnection(token))}
            >
              {t("knowledge.privacy.review.check")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(async () => (await api.knowledge.removeReviewConnection(token), { connection: null }))
              }
            >
              {t("knowledge.privacy.review.remove")}
            </Button>
          </>
        )}
      </div>
    </form>
  );
}

/**
 * The same fields, read-only and disabled: the address and the key hidden, the platform's model shown (ADR 0486).
 * `error`: a failed switch of the hosted review model, which would otherwise go unseen while the fields are locked.
 */
function LockedReviewForm({ model, error }: { model: string; error: string | null }) {
  const { t } = useI18n();
  const hidden = t("knowledge.privacy.review.managed.hidden");
  return (
    <div className="space-y-3" data-testid="review-locked">
      <p className="rounded border border-slate-200 bg-slate-50 p-2 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
        {t("knowledge.privacy.review.managed.locked")}
      </p>
      <fieldset disabled className="space-y-3">
        <Field label={t("knowledge.privacy.review.url")}>
          <Input value="" placeholder={hidden} readOnly />
        </Field>
        <Field label={t("knowledge.privacy.review.model")}>
          <Input value={model} readOnly />
        </Field>
        <Field label={t("knowledge.privacy.review.key")}>
          <Input type="password" value="" placeholder={hidden} readOnly autoComplete="off" />
        </Field>
      </fieldset>
      <ErrorText error={error} />
    </div>
  );
}

function Protection({
  token,
  protection,
  onChange,
}: {
  token: string;
  protection: KnowledgeProtectionView;
  onChange: (p: KnowledgeProtectionView) => void;
}) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [parts, setParts] = useState<Record<(typeof PARTS)[number], string>>({
    responsibility: "",
    purposeBasis: "",
    contractFlow: "",
    readiness: "",
  });
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const r = protection.request;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onChange(await api.knowledge.requestProtection(token, { ...parts, confirmed: true }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600 dark:text-slate-400">{t("knowledge.privacy.protection.intro")}</p>
      {r && (
        <p className="text-xs text-slate-500">
          {t("knowledge.privacy.protection.requested", { time: dateTime(r.requestedAt) })}
          {r.note && ` · ${r.note}`}
        </p>
      )}
      {(protection.state === "off" || protection.state === "declined") && (
        <form className="space-y-3" onSubmit={submit}>
          {PARTS.map((k) => (
            <Field
              key={k}
              label={t(`knowledge.privacy.protection.${k}`)}
              hint={t(`knowledge.privacy.protection.${k}Hint`)}
            >
              <Textarea
                rows={3}
                value={parts[k]}
                onChange={(e) => setParts({ ...parts, [k]: e.target.value })}
                required
                minLength={20}
              />
            </Field>
          ))}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-1"
            />
            <span>{t("knowledge.privacy.protection.confirm")}</span>
          </label>
          <ErrorText error={error} />
          <Button type="submit" disabled={busy || !confirmed}>
            {t("knowledge.privacy.protection.submit")}
          </Button>
        </form>
      )}
    </div>
  );
}
