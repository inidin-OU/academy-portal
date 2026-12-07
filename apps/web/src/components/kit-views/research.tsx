"use client";

/** A topic's research: the questions, their answers and sources, and letting a source in. */
import { useState, type ReactNode } from "react";
import { Badge, Input, Select } from "@/components/ui";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { SubHeading, Facts, Fact, Prose, Fold } from "./basics";

// ── The research ──

export type ResearchItem = {
  question: string;
  why?: string;
  answer: string | null;
  sources: ({ url: string; quote?: string; register?: string | null } | string)[];
  stage?: string;
  createdAt?: string;
  /** Every block is approved: the answer and the quotes are deleted (ADR 0228). */
  pruned?: boolean;
};
/** Lets a person let a source in from the research (ADR 0228): the form, and what to do when done. */
export type ApproveSlot = (url: string, done: () => void) => ReactNode;

export const hostOf = (url: string) => {
  try {
    const u = new URL(url);
    return { host: u.hostname.replace(/^www\./, ""), path: `${u.pathname}${u.search}`.replace(/\/$/, "") };
  } catch {
    return { host: url, path: "" };
  }
};

export function ResearchEntry({ r, grouped, approve }: { r: ResearchItem; grouped: boolean; approve?: ApproveSlot }) {
  const { t } = useI18n();
  const [approving, setApproving] = useState<string | null>(null);
  return (
    <Fold
      testId="kit-research-item"
      title={r.question}
      meta={[
        !grouped && r.stage && t(`kits.stages.${r.stage}` as MessageKey),
        t("kits.research.sources", { count: r.sources.length }),
      ]
        .filter(Boolean)
        .join(" · ")}
      aside={
        r.pruned ? (
          <Badge>{t("kits.research.pruned")}</Badge>
        ) : (
          <Badge tone={r.answer ? "green" : "amber"}>
            {t(r.answer ? "kits.research.answered" : "kits.research.open")}
          </Badge>
        )
      }
    >
      <Facts>
        {r.why && (
          <Fact label={t("kits.research.why")}>
            <Prose text={r.why} />
          </Fact>
        )}
        <Fact label={t("kits.research.answer")}>
          {r.answer ? (
            <Prose text={r.answer} />
          ) : r.pruned ? (
            <span className="text-slate-500">{t("kits.research.prunedText")}</span>
          ) : (
            <span className="text-amber-700 dark:text-amber-400">{t("kits.research.unanswered")}</span>
          )}
        </Fact>
        <Fact label={t("kits.research.sourcesLabel")}>
          {r.sources.length === 0 ? (
            "–"
          ) : (
            <ul className="space-y-2">
              {r.sources.map((s, j) => {
                const url = typeof s === "string" ? s : s.url;
                const quote = typeof s === "string" ? undefined : s.quote;
                const register = typeof s === "string" ? undefined : s.register;
                const usable = register === "ok" || register === "changed";
                const { host, path } = hostOf(url);
                return (
                  <li key={j} className="min-w-0">
                    <div className="flex flex-wrap items-start gap-2">
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="group/link block min-w-0 flex-1 hover:underline"
                      >
                        <span className="font-medium text-brand-700 dark:text-brand-300">{host}</span>
                        {path && <span className="block truncate text-xs text-slate-500">{path}</span>}
                      </a>
                      {register !== undefined && (
                        <Badge tone={usable ? "green" : "amber"}>
                          {t(
                            usable
                              ? "kits.research.inRegister"
                              : register === "pending"
                                ? "kits.sources.status.pending"
                                : "kits.research.notInRegister",
                          )}
                        </Badge>
                      )}
                      {register !== undefined && !usable && approve && approving !== url && (
                        <button
                          type="button"
                          className="text-xs font-medium text-brand-700 hover:underline dark:text-brand-300"
                          onClick={() => setApproving(url)}
                        >
                          {t("kits.research.approve")}
                        </button>
                      )}
                    </div>
                    {approving === url && approve && (
                      <div className="mt-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                        {approve(url, () => setApproving(null))}
                      </div>
                    )}
                    {quote && (
                      <blockquote className="mt-1 border-l-2 border-slate-200 pl-3 text-xs italic leading-relaxed text-slate-600 dark:border-slate-700 dark:text-slate-400">
                        {quote.slice(0, 400)}
                      </blockquote>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Fact>
      </Facts>
    </Fold>
  );
}

/** What the research agent found: searchable, by the step that asked, each question opened on its own. */
export function ResearchView({
  items,
  grouped = true,
  approve,
}: {
  items: ResearchItem[];
  grouped?: boolean;
  approve?: ApproveSlot;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [show, setShow] = useState<"all" | "answered" | "open">("all");
  const found = items.filter(
    (r) =>
      (show === "all" || (show === "answered") === !!r.answer) &&
      (!q.trim() || `${r.question} ${r.answer ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())),
  );
  const groups = new Map<string, ResearchItem[]>();
  for (const r of found)
    groups.set(grouped ? (r.stage ?? "") : "", [...(groups.get(grouped ? (r.stage ?? "") : "") ?? []), r]);
  const open = items.filter((r) => !r.answer).length;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600 dark:text-slate-400">
        {t("kits.research.summary", { count: items.length, open })}
      </p>
      {items.length > 6 && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("kits.research.search")}
            aria-label={t("kits.research.search")}
            className="max-w-xs"
          />
          <Select
            value={show}
            onChange={(e) => setShow(e.target.value as typeof show)}
            aria-label={t("kits.research.filter")}
            className="w-auto"
          >
            <option value="all">{t("kits.research.all")}</option>
            <option value="answered">{t("kits.research.answered")}</option>
            <option value="open">{t("kits.research.open")}</option>
          </Select>
        </div>
      )}
      {[...groups.entries()].map(([stage, list]) => (
        <div key={stage} className="space-y-2">
          {grouped && stage && (
            <SubHeading aside={<span className="text-xs text-slate-500">{list.length}</span>}>
              {t(`kits.stages.${stage}` as MessageKey)}
            </SubHeading>
          )}
          {list.map((r, i) => (
            <ResearchEntry key={`${r.question}-${i}`} r={r} grouped={grouped} approve={approve} />
          ))}
        </div>
      ))}
      {found.length === 0 && <p className="text-sm text-slate-500">{t("kits.research.nothing")}</p>}
    </div>
  );
}
