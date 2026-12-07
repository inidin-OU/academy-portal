"use client";
// A course kit's design checks (ADR 0224): each check's rounds, findings, history and what the revisions did.
import type { KitJobView, KitPlanCheck, KitPlanCheckEvent } from "@academy/contracts";
import { Badge } from "@/components/ui";
import { useI18n, type FormatAt, type MessageKey } from "@/lib/i18n";
import { Bullets, Fact, Facts, Fold, Prose } from "./kit-views";

/**
 * What a design job was asked and how its checks went (ADR 0224, 0226): the brief, each check with
 * every round, revision and decision, and whether the revisions made it better. For designs from
 * before the checks kept their history, the critique's rounds are read from the job's log.
 */

type T = ReturnType<typeof useI18n>["t"];

/** How often a check sends its stage back before a person decides (ADR 0221, 0224). */
export const MAX_REVISIONS = 3;
const CHECK_MARK: Record<KitPlanCheck["status"], string> = {
  pending: "○",
  passed: "✓",
  failed: "✗",
  decide: "?",
  accepted: "✓",
};
const CHECK_TONE: Record<KitPlanCheck["status"], "green" | "amber" | "slate"> = {
  pending: "slate",
  passed: "green",
  failed: "amber",
  decide: "amber",
  accepted: "slate",
};
export const scoreTone = (score: number) => (score >= 75 ? "green" : score >= 50 ? "slate" : "amber");
const euro = (n: number) => `${n.toFixed(2)} €`;
const when = (f: FormatAt, iso: string) =>
  f(iso, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const clock = (f: FormatAt, iso: string) => f(iso, { hour: "2-digit", minute: "2-digit" });

export function checkLabel(t: T, c: KitPlanCheck, checks: KitPlanCheck[]): string {
  if (!c.key.startsWith("module:")) return t(`kits.checks.label.${c.key}` as MessageKey);
  const n = checks.filter((x) => x.key.startsWith("module:")).indexOf(c) + 1;
  return t("kits.checks.label.module", { n, title: c.title ?? c.key.slice("module:".length) });
}

/** What a series of results says: better, a little better, about the same, worse. */
export function trendOf(first: number, last: number): "better" | "slightly" | "same" | "worse" {
  const d = last - first;
  return d >= 10 ? "better" : d >= 3 ? "slightly" : d > -3 ? "same" : "worse";
}
const TREND_TONE = { better: "green", slightly: "green", same: "slate", worse: "amber" } as const;

/** A row of scores, oldest first, with the step between them. */
function Scores({ scores }: { scores: number[] }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs tabular-nums">
      {scores.map((s, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          {i > 0 && <span className="text-slate-400">→</span>}
          <span className={i === scores.length - 1 ? "font-semibold" : "text-slate-500"}>{s}</span>
        </span>
      ))}
    </span>
  );
}

// ── The brief ──

/** What the design was asked, how it runs and what it cost so far. */
export function JobBrief({ job }: { job: KitJobView }) {
  const { t, formatAt } = useI18n();
  const b = job.brief;
  const minutes = job.finishedAt
    ? Math.max(1, Math.round((Date.parse(job.finishedAt) - Date.parse(job.createdAt)) / 60_000))
    : null;
  return (
    <Facts>
      {b && (
        <>
          <Fact label={t("kits.plan.goal")}>
            <Prose text={b.goal} />
          </Fact>
          <Fact label={t("kits.plan.audience")}>
            <Prose text={b.audience} />
          </Fact>
          <Fact label={t("kits.brief.levelAndTime")}>
            {t("kits.brief.levelTime", { level: t(`kits.levels.${b.targetLevel}`), hours: b.hours })}
          </Fact>
          {b.notes && (
            <Fact label={t("kits.plan.notes")}>
              <Prose text={b.notes} />
            </Fact>
          )}
        </>
      )}
      <Fact label={t("kits.brief.mode")}>{t(job.stepwise ? "kits.brief.stepwise" : "kits.brief.through")}</Fact>
      <Fact label={t("kits.brief.cost")}>
        {t("kits.brief.costOf", { spent: euro(job.costEur), cap: euro(job.costCap) })}
      </Fact>
      <Fact label={t("kits.brief.time")}>
        {t("kits.brief.started", { time: when(formatAt, job.createdAt) })}
        {job.finishedAt &&
          ` · ${t("kits.brief.finished", { time: when(formatAt, job.finishedAt), minutes: minutes! })}`}
      </Fact>
    </Facts>
  );
}

// ── The checks with their history ──

function EventLine({ e, t }: { e: KitPlanCheckEvent; t: T }) {
  switch (e.kind) {
    case "checked":
      return (
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{t("kits.history.round", { round: e.round })}</span>
          <Badge tone={e.status === "passed" ? "green" : "amber"}>
            {t(e.status === "passed" ? "kits.history.passed" : "kits.history.found")}
          </Badge>
          <Badge tone={scoreTone(e.score)}>{t("kits.design.score", { score: e.score })}</Badge>
          <span className="text-xs text-slate-500">
            {t("kits.history.counts", { high: e.high, low: e.low, rules: e.rules })}
            {e.fixed > 0 && ` · ${t("kits.history.fixedCount", { count: e.fixed })}`}
            {` · ${e.by}`}
          </span>
        </span>
      );
    case "revised":
      return (
        <span className="text-slate-600 dark:text-slate-400">
          {t("kits.history.revised", { n: e.revision, max: MAX_REVISIONS })}
        </span>
      );
    case "decide":
      return (
        <span className="font-medium text-amber-800 dark:text-amber-300">
          {t("kits.history.decide", { count: e.revisions })}
        </span>
      );
    case "accepted":
      return <span className="text-slate-600 dark:text-slate-400">{t("kits.history.accepted")}</span>;
    case "returned":
      return <span className="text-slate-600 dark:text-slate-400">{t("kits.history.returned")}</span>;
    case "reset":
      return (
        <span className="text-slate-600 dark:text-slate-400">
          {t("kits.history.reset", { stage: t(`kits.stages.${e.from}` as MessageKey) })}
        </span>
      );
  }
}

/** Whether a check's revisions helped: its score and serious findings from the first round to the last. */
export function CheckEffect({ history }: { history: KitPlanCheckEvent[] }) {
  const { t } = useI18n();
  const rounds = history.filter((e): e is Extract<KitPlanCheckEvent, { kind: "checked" }> => e.kind === "checked");
  if (rounds.length < 2) return null;
  const first = rounds[0]!;
  const last = rounds.at(-1)!;
  const trend = trendOf(first.score, last.score);
  return (
    <p className="text-sm" data-testid="kit-check-effect">
      <Badge tone={TREND_TONE[trend]}>{t(`kits.history.trend.${trend}`)}</Badge>{" "}
      {t("kits.history.effect", {
        rounds: rounds.length,
        from: first.score,
        to: last.score,
        highFrom: first.high,
        highTo: last.high,
      })}
    </p>
  );
}

/** The check mark's colour: green when passed or accepted, grey while pending, else amber. */
const markTone = (status: KitPlanCheck["status"]) =>
  status === "passed" || status === "accepted"
    ? "text-green-600"
    : status === "pending"
      ? "text-slate-400"
      : "text-amber-600";

/** A design's checks in order (ADR 0224): where it stands, each check's rounds and what the revisions did. */
export function CheckList({ checks }: { checks: KitPlanCheck[] }) {
  const { t, formatAt } = useI18n();
  const here = checks.findIndex((c) => c.status !== "passed" && c.status !== "accepted");
  const done = checks.filter((c) => c.status === "passed" || c.status === "accepted").length;
  const rounds = checks.reduce((n, c) => n + c.rounds, 0);
  const revisions = checks.reduce((n, c) => n + (c.history ?? []).filter((e) => e.kind === "revised").length, 0);
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600 dark:text-slate-400">
        {t("kits.checks.overview", { done, all: checks.length, rounds, revisions })}{" "}
        {t("kits.checks.hint", { max: MAX_REVISIONS })}
      </p>
      <ol className="space-y-2" data-testid="kit-plan-checks">
        {checks.map((c, i) => {
          const high = c.issues.filter((x) => x.severity === "high").length;
          const history = c.history ?? [];
          const scores = history.flatMap((e) => (e.kind === "checked" ? [e.score] : []));
          return (
            <li key={c.key} aria-current={i === here ? "step" : undefined}>
              <Fold
                title={
                  <span className="flex items-center gap-2">
                    <span aria-hidden className={`w-4 text-center ${markTone(c.status)}`}>
                      {CHECK_MARK[c.status]}
                    </span>
                    {checkLabel(t, c, checks)}
                  </span>
                }
                meta={
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {c.rounds > 0 && <span>{t("kits.checks.rounds", { count: c.rounds })}</span>}
                    {c.revisions > 0 && (
                      <span>{t("kits.checks.revisions", { count: c.revisions, max: MAX_REVISIONS })}</span>
                    )}
                    {c.issues.length > 0 && <span>{t("kits.checks.open", { high, low: c.issues.length - high })}</span>}
                    {scores.length > 1 && <Scores scores={scores} />}
                    {i === here && (
                      <span className="font-medium text-brand-700 dark:text-brand-300">← {t("kits.checks.here")}</span>
                    )}
                  </span>
                }
                aside={
                  <>
                    {c.score !== undefined && (
                      <Badge tone={scoreTone(c.score)}>{t("kits.design.score", { score: c.score })}</Badge>
                    )}
                    <Badge tone={CHECK_TONE[c.status]}>{t(`kits.checks.status.${c.status}`)}</Badge>
                  </>
                }
              >
                {c.rounds === 0 && history.length === 0 ? (
                  <p className="text-sm text-slate-500">{t("kits.checks.notYet")}</p>
                ) : (
                  <>
                    <CheckEffect history={history} />
                    <Facts>
                      {c.summary && (
                        <Fact label={t("kits.checks.verdict")}>
                          <Prose text={c.summary} />
                          {c.by && <span className="mt-1 block text-xs text-slate-500">{c.by}</span>}
                        </Fact>
                      )}
                      {c.strengths.length > 0 && (
                        <Fact label={t("kits.checks.strengths")}>
                          <Bullets items={c.strengths} />
                        </Fact>
                      )}
                      {c.fixed.length > 0 && (
                        <Fact label={t("kits.checks.fixed")}>
                          <Bullets items={c.fixed} />
                        </Fact>
                      )}
                      {c.problems.length > 0 && (
                        <Fact label={t("kits.step.problems")}>
                          <Bullets items={c.problems} />
                        </Fact>
                      )}
                      {c.issues.length > 0 && (
                        <Fact label={t("kits.checks.openFindings")}>
                          <IssueList issues={c.issues} />
                        </Fact>
                      )}
                    </Facts>
                    {history.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-medium text-slate-500">{t("kits.history.heading")}</div>
                        <ol
                          className="space-y-1.5 border-l-2 border-slate-200 pl-3 text-sm dark:border-slate-800"
                          data-testid="kit-check-history"
                        >
                          {history.map((e, j) => (
                            <li key={j} className="flex gap-3">
                              <span className="w-12 shrink-0 text-xs tabular-nums text-slate-400">
                                {clock(formatAt, e.at)}
                              </span>
                              <EventLine e={e} t={t} />
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </>
                )}
              </Fold>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export type ShownIssue = {
  severity: "high" | "low";
  where?: string;
  part?: string;
  scope?: string;
  problem: string;
  fix: string;
};

/** Findings: how serious, where, what is wrong and what to do. */
export function IssueList({ issues }: { issues: ShownIssue[] }) {
  const { t } = useI18n();
  const sorted = [...issues].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "high" ? -1 : 1));
  return (
    <ul className="space-y-2">
      {sorted.map((i, n) => (
        <li key={n} className="rounded-md border border-slate-200 p-2.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={i.severity === "high" ? "amber" : "slate"}>{t(`kits.step.severity.${i.severity}`)}</Badge>
            {(i.where ?? i.part) && <span className="text-xs font-medium text-slate-500">{i.where ?? i.part}</span>}
          </div>
          <p className="mt-1 text-sm leading-relaxed">{i.problem}</p>
          <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            <span className="font-medium">{t("kits.checks.fix")}:</span> {i.fix}
          </p>
        </li>
      ))}
    </ul>
  );
}

// ── The critique before ADR 0224, from the log ──

export interface LegacyRound {
  modules: Record<string, { score: number; high: number; low: number }>;
  whole: { score: number; high: number; passed: boolean } | null;
  /** What the revision after this round rewrote. */
  revised: string | null;
}

const MODULE_NOTE = /^module \d+ of \d+, ([\w.-]+): (\d+)\/100, (\d+) serious, (\d+) minor/;
const WHOLE_NOTE = /: (passed|(\d+) serious issue\(s\)[^;]*); the whole (\d+)\/100/;
const REVISION_NOTE = /^revision \d+: .*?revised (.+?)(?:;|$)/;

/** The critique's rounds as an older design job logged them: each module's verdict, the whole's, and what each revision rewrote. */
export function legacyRounds(log: KitJobView["log"]): { rounds: LegacyRound[]; modules: string[] } {
  const rounds: LegacyRound[] = [];
  const modules: string[] = [];
  let open: LegacyRound | null = null;
  for (const l of log) {
    if (l.stage === "critique") {
      const m = MODULE_NOTE.exec(l.note);
      if (m) {
        open ??= { modules: {}, whole: null, revised: null };
        open.modules[m[1]!] = { score: Number(m[2]), high: Number(m[3]), low: Number(m[4]) };
        if (!modules.includes(m[1]!)) modules.push(m[1]!);
        continue;
      }
      const w = WHOLE_NOTE.exec(l.note);
      if (w) {
        open ??= { modules: {}, whole: null, revised: null };
        open.whole = { score: Number(w[3]), high: w[1] === "passed" ? 0 : Number(w[2]), passed: w[1] === "passed" };
        rounds.push(open);
        open = null;
      }
    } else if (l.stage === "revise") {
      const r = REVISION_NOTE.exec(l.note);
      if (r && rounds.length) rounds.at(-1)!.revised = r[1]!;
    }
  }
  if (open) rounds.push(open);
  return { rounds, modules };
}

/** An older design's critique, round by round: did the revisions make it better? */
export function LegacyCritique({ log, titles = {} }: { log: KitJobView["log"]; titles?: Record<string, string> }) {
  const { t } = useI18n();
  const { rounds, modules } = legacyRounds(log);
  if (!rounds.length) return null;
  const wholes = rounds.flatMap((r) => (r.whole ? [r.whole] : []));
  const trend = wholes.length > 1 ? trendOf(wholes[0]!.score, wholes.at(-1)!.score) : null;
  // A module not judged again in a round kept its verdict (it was unchanged).
  const cell = (key: string, n: number) => {
    for (let i = n; i >= 0; i--) {
      const v = rounds[i]!.modules[key];
      if (v) return { ...v, kept: i !== n };
    }
    return null;
  };
  return (
    <div className="space-y-3" data-testid="kit-legacy-critique">
      <p className="text-sm text-slate-600 dark:text-slate-400">{t("kits.legacy.intro")}</p>
      {trend && (
        <p className="text-sm">
          <Badge tone={TREND_TONE[trend]}>{t(`kits.history.trend.${trend}`)}</Badge>{" "}
          {t("kits.legacy.effect", {
            rounds: wholes.length,
            from: wholes[0]!.score,
            to: wholes.at(-1)!.score,
            highFrom: wholes[0]!.high,
            highTo: wholes.at(-1)!.high,
          })}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="py-1.5 pr-4 font-medium">{t("kits.legacy.part")}</th>
              {rounds.map((_, i) => (
                <th key={i} className="py-1.5 pr-4 font-medium tabular-nums">
                  {t("kits.history.round", { round: i + 1 })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {modules.map((key) => (
              <tr key={key}>
                <td className="py-1.5 pr-4 font-medium">{titles[key] ?? key}</td>
                {rounds.map((_, n) => {
                  const c = cell(key, n);
                  return (
                    <td
                      key={n}
                      className={`py-1.5 pr-4 tabular-nums ${c?.kept ? "text-slate-400" : ""}`}
                      title={c?.kept ? t("kits.legacy.kept") : undefined}
                    >
                      {c ? (
                        <>
                          {c.score}
                          <span className="ml-1 text-xs text-slate-500">
                            ({t("kits.legacy.high", { count: c.high })})
                          </span>
                        </>
                      ) : (
                        "–"
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="py-1.5 pr-4">{t("kits.legacy.whole")}</td>
              {rounds.map((r, n) => (
                <td key={n} className="py-1.5 pr-4 tabular-nums">
                  {r.whole ? (
                    <>
                      {r.whole.score}
                      <span className="ml-1 text-xs font-normal text-slate-500">
                        ({r.whole.passed ? t("kits.history.passed") : t("kits.legacy.high", { count: r.whole.high })})
                      </span>
                    </>
                  ) : (
                    "–"
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      {rounds.some((r) => r.revised) && (
        <Bullets
          items={rounds.flatMap((r, n) =>
            r.revised
              ? [
                  t("kits.legacy.revisedAfter", {
                    round: n + 1,
                    what:
                      r.revised === "the frame only"
                        ? t("kits.legacy.frameOnly")
                        : r.revised
                            .split(", ")
                            .map((k) => titles[k] ?? k)
                            .join(", "),
                  }),
                ]
              : [],
          )}
        />
      )}
    </div>
  );
}
