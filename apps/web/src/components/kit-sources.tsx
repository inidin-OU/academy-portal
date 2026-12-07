"use client";

/**
 * A topic's sources from the source register and its catalogue (ADR 0228): who let each source in
 * and why, what it allows and asks in return, its state at the monthly check; what the approved
 * blocks teach and what each statement rests on. Nothing of a source's text is kept, only its rules.
 */

import { useState, type FormEvent } from "react";
import type { KitSourceView, KitTopicSourcesView } from "@academy/contracts";
import { askConfirm } from "@/components/dialogs";
import { Badge, Button, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Bullets, Fact, Facts, Fold, Prose, SubHeading, type Tone } from "./kit-views";
import { CatalogEntry } from "./kit-sources/catalog-entry";
import { day, hostPath, SourceLink } from "./kit-sources/common";

const STATUS_TONE: Record<KitSourceView["status"], Tone> = {
  pending: "slate",
  ok: "green",
  changed: "amber",
  withdrawn: "amber",
  gone: "amber",
};

function SourceEntry({
  s,
  canWrite,
  onWithdraw,
}: {
  s: KitSourceView;
  canWrite: boolean;
  onWithdraw: (s: KitSourceView) => void;
}) {
  const { t, formatAt } = useI18n();
  return (
    <Fold
      testId="kit-source"
      title={s.title ?? hostPath(s.url).host}
      meta={[
        s.title && hostPath(s.url).host,
        s.status !== "pending" && t(`kits.sources.use.${s.use}`),
        t("kits.sources.statements", { count: s.statements }),
      ]
        .filter(Boolean)
        .join(" · ")}
      aside={<Badge tone={STATUS_TONE[s.status]}>{t(`kits.sources.status.${s.status}`)}</Badge>}
    >
      <Facts>
        <Fact label={t("kits.sources.address")}>
          <SourceLink url={s.url} />
        </Fact>
        {s.summary && (
          <Fact label={t("kits.sources.offers")}>
            <Prose text={s.summary} />
          </Fact>
        )}
        <Fact label={t("kits.sources.license")}>
          {s.status === "pending"
            ? t("kits.sources.pendingHint")
            : `${t(`kits.sources.licenses.${s.license}` as never)} · ${t(`kits.sources.use.${s.use}`)}`}
        </Fact>
        <Fact label={t("kits.sources.approvedBy")}>
          {s.approval ? t(`kits.sources.approval.${s.approval}`) : "–"}
          {s.approvedBy && ` (${s.approvedBy})`}
          {s.approvedAt && `, ${day(formatAt, s.approvedAt)}`}
        </Fact>
        {s.basis && (
          <Fact label={t("kits.sources.basis")}>
            <Prose text={s.basis} />
          </Fact>
        )}
        {s.rights && (
          <Fact label={t("kits.sources.rights")}>
            <Prose text={s.rights} />
          </Fact>
        )}
        {s.duties.length > 0 && (
          <Fact label={t("kits.sources.duties")}>
            <Bullets items={s.duties} />
          </Fact>
        )}
        {s.cautions && (
          <Fact label={t("kits.sources.cautions")}>
            <Prose text={s.cautions} />
          </Fact>
        )}
        {s.termsUrl && (
          <Fact label={t("kits.sources.terms")}>
            <SourceLink url={s.termsUrl} />
          </Fact>
        )}
        <Fact label={t("kits.sources.checked")}>
          {day(formatAt, s.checkedAt)} · {t("kits.sources.next", { date: day(formatAt, s.nextCheckAt) })}
          {s.changedAt && ` · ${t("kits.sources.changedAt", { date: day(formatAt, s.changedAt) })}`}
        </Fact>
        {s.note && (
          <Fact label={t("kits.sources.note")}>
            <span className="text-amber-700 dark:text-amber-400">{s.note}</span>
          </Fact>
        )}
        {s.questions.length > 0 && (
          <Fact label={t("kits.sources.questions")}>
            <Bullets items={s.questions} />
          </Fact>
        )}
      </Facts>
      {canWrite && (s.status === "ok" || s.status === "changed") && (
        <div className="mt-3">
          <Button
            type="button"
            variant="ghost"
            className="text-red-700 dark:text-red-400"
            onClick={() => onWithdraw(s)}
          >
            {t("kits.sources.withdraw")}
          </Button>
        </div>
      )}
    </Fold>
  );
}

/** A person lets a source in on their word: no check, the confirmation and their words are kept. */
export function ApproveSource({ token, url: given, onDone }: { token: string; url?: string; onDone: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [url, setUrl] = useState(given ?? "");
  const [basis, setBasis] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.topicKits.approveSource(token, { url: url.trim(), basis: basis.trim(), confirm: true });
      setBasis("");
      setConfirmed(false);
      if (!given) setUrl("");
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3" data-testid="kit-approve-source">
      <p className="text-sm text-slate-600 dark:text-slate-400">{t("kits.sources.approveHint")}</p>
      {!given && (
        <Field label={t("kits.sources.address")}>
          <Input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
        </Field>
      )}
      <Field label={t("kits.sources.approveBasis")}>
        <Textarea required rows={2} value={basis} onChange={(e) => setBasis(e.target.value)} />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        <span>{t("kits.sources.approveConfirm")}</span>
      </label>
      <ErrorText error={error} />
      <Button type="submit" disabled={busy || !confirmed || !basis.trim() || !url.trim()}>
        {t("kits.sources.approveButton")}
      </Button>
    </form>
  );
}

/**
 * What a person gives the topic to build the course from (ADR 0230): pages or sections, let in on
 * their word without a check, and whether the course is built only from them.
 */
function GivenSources({
  token,
  topicId,
  data,
  canWrite,
  onChanged,
}: {
  token: string;
  topicId: string;
  data: KitTopicSourcesView;
  canWrite: boolean;
  onChanged: () => void;
}) {
  const { t, formatAt } = useI18n();
  const errorText = useErrorText();
  const [url, setUrl] = useState("");
  const [scope, setScope] = useState<"page" | "section">("section");
  const [basis, setBasis] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(f: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await f();
      onChanged();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (
      await act(() =>
        api.topicKits.giveSource(token, topicId, { url: url.trim(), scope, basis: basis.trim(), confirm: true }),
      )
    ) {
      setUrl("");
      setBasis("");
      setConfirmed(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="kit-given-sources">
      <SubHeading>{t("kits.sources.givenHeading")}</SubHeading>
      <p className="text-sm text-slate-600 dark:text-slate-400">{t("kits.sources.givenIntro")}</p>
      {data.given.length > 0 && (
        <ul className="space-y-2">
          {data.given.map((g) => (
            <li
              key={g.sourceId}
              className="flex flex-wrap items-start gap-2 rounded-lg border border-slate-200 p-2 text-sm dark:border-slate-800"
            >
              <div className="min-w-0 flex-1">
                <SourceLink url={g.url} />
                <span className="text-xs text-slate-500">
                  {[
                    g.scope === "section"
                      ? t("kits.sources.sectionPages", { count: g.pages })
                      : t("kits.sources.scope.page"),
                    g.addedBy,
                    day(formatAt, g.addedAt),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
              {canWrite && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => act(() => api.topicKits.removeGiven(token, topicId, g.sourceId))}
                >
                  {t("kits.sources.givenRemove")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canWrite && data.given.length > 0 && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={data.sourcesOnly}
            disabled={busy}
            onChange={(e) => act(() => api.topicKits.update(token, topicId, { sourcesOnly: e.target.checked }))}
          />
          <span>{t("kits.sources.sourcesOnly")}</span>
        </label>
      )}
      {!canWrite && data.sourcesOnly && <p className="text-sm">{t("kits.sources.sourcesOnly")}</p>}
      <ErrorText error={error} />
      {canWrite && (
        <form onSubmit={submit} className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <Field label={t("kits.sources.address")}>
              <Input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
            </Field>
            <Field label={t("kits.sources.scopeLabel")}>
              <Select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
                <option value="section">{t("kits.sources.scope.section")}</option>
                <option value="page">{t("kits.sources.scope.page")}</option>
              </Select>
            </Field>
          </div>
          <Field label={t("kits.sources.approveBasis")}>
            <Textarea required rows={2} value={basis} onChange={(e) => setBasis(e.target.value)} />
          </Field>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>{t("kits.sources.approveConfirm")}</span>
          </label>
          <Button type="submit" disabled={busy || !confirmed || !basis.trim() || !url.trim()}>
            {t("kits.sources.givenAdd")}
          </Button>
        </form>
      )}
    </div>
  );
}

/** The sources tab of a topic: scouting, the given sources, the source register and the catalogue. */
export function SourcesView({
  token,
  topicId,
  data,
  canWrite,
  onChanged,
}: {
  token: string;
  topicId: string;
  data: KitTopicSourcesView;
  canWrite: boolean;
  onChanged: () => void;
}) {
  const { t, formatAt } = useI18n();
  const errorText = useErrorText();
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [scouting, setScouting] = useState(false);
  const attention =
    data.sources.filter((s) => s.status !== "ok").length +
    data.catalog.reduce((n, e) => n + e.basis.filter((b) => b.status === "review").length, 0);
  const found = data.sources.filter(
    (s) => !q.trim() || `${s.url} ${s.title ?? ""} ${s.license}`.toLowerCase().includes(q.trim().toLowerCase()),
  );

  async function scout() {
    if (!(await askConfirm(t("kits.sources.scoutConfirm")))) return;
    setScouting(true);
    setError(null);
    try {
      await api.topicKits.scout(token, topicId);
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setScouting(false);
    }
  }

  async function withdraw(s: KitSourceView) {
    if (!(await askConfirm(t("kits.sources.withdrawConfirm", { url: s.url })))) return;
    setError(null);
    try {
      await api.topicKits.withdrawSource(token, s.id);
      onChanged();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600 dark:text-slate-400">{t("kits.sources.intro")}</p>
      {canWrite && !data.sourcesOnly && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" disabled={scouting} onClick={scout}>
            {t("kits.sources.scout")}
          </Button>
          <span className="text-xs text-slate-500">
            {data.scoutedAt
              ? t("kits.sources.scoutedAt", { date: day(formatAt, data.scoutedAt) })
              : t("kits.sources.neverScouted")}
          </span>
        </div>
      )}
      <GivenSources token={token} topicId={topicId} data={data} canWrite={canWrite} onChanged={onChanged} />
      <ErrorText error={error} />
      {data.sources.length === 0 ? (
        <p className="text-sm text-slate-500">{t("kits.sources.empty")}</p>
      ) : (
        <div className="space-y-2">
          <SubHeading
            aside={
              <span className="text-xs text-slate-500">
                {t("kits.sources.summary", { count: data.sources.length, attention })}
              </span>
            }
          >
            {t("kits.sources.registerHeading")}
          </SubHeading>
          {data.sources.length > 6 && (
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("kits.sources.search")}
              aria-label={t("kits.sources.search")}
              className="max-w-xs"
            />
          )}
          {found.map((s) => (
            <SourceEntry key={s.id} s={s} canWrite={canWrite} onWithdraw={withdraw} />
          ))}
        </div>
      )}
      <div className="space-y-2">
        <SubHeading>{t("kits.sources.catalogHeading")}</SubHeading>
        {data.catalog.length === 0 ? (
          <p className="text-sm text-slate-500">{t("kits.sources.catalogEmpty")}</p>
        ) : (
          data.catalog.map((e) => <CatalogEntry key={e.id} e={e} />)
        )}
      </div>
      {canWrite && (
        <Fold title={t("kits.sources.approveTitle")}>
          <ApproveSource token={token} onDone={onChanged} />
        </Fold>
      )}
    </div>
  );
}
