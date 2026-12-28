/** Displays project AI calls, content excerpts, token usage and cost. */
"use client";

import { useCallback, useEffect, useState } from "react";
import type { LabModelCallView, LabModelLogView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Fold } from "@/components/fold";
import { Badge, Button, ErrorText } from "../ui";
import { WorkplaceAiNotice } from "./workplace-ai-notice";
import { mergeNewest, useLiveRefresh } from "./live-refresh";

type Message = { role?: string; content?: unknown; tool_calls?: ToolCall[]; tool_call_id?: string };
type ToolCall = { function?: { name?: string; arguments?: string } };
type Completion = { choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[]; error?: string };

/** A message's text, its text parts put together; a picture as a mark. */
function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((p: { type?: string; text?: string }) => (p.type === "text" ? (p.text ?? "") : "[picture]"))
    .join("");
}

/** What this call added to the conversation: the messages after the model's last turn. */
function newMessages(request: unknown): Message[] {
  const messages = ((request as { messages?: Message[] } | null)?.messages ?? []).filter(Boolean);
  const lastAnswer = messages.map((m) => m.role).lastIndexOf("assistant");
  return messages.slice(lastAnswer + 1).filter((m) => m.role !== "system" && m.role !== "developer");
}

const callText = (c: ToolCall) => `${c.function?.name ?? "?"}(${c.function?.arguments ?? ""})`;

const Pre = ({ text }: { text: string }) => (
  <pre className="max-h-60 overflow-auto rounded-lg bg-slate-100 p-2 text-xs break-words whitespace-pre-wrap dark:bg-slate-900">
    {text}
  </pre>
);

/** One call: what went to the model, what came back, and what it cost. */
function CallEntry({ call }: { call: LabModelCallView }) {
  const { t, dateTime, number } = useI18n();
  const sent = newMessages(call.request);
  const summary = call.request as { truncated?: boolean; dropped?: number } | null;
  const shortened = summary?.truncated === true || (summary?.dropped ?? 0) > 0;
  const answer = (call.response as Completion | null)?.choices?.[0]?.message;
  const responseSummary = call.response as { truncated?: boolean; preview?: string } | null;
  const cost = number(call.costEur, { style: "currency", currency: "EUR", maximumFractionDigits: 4 });
  return (
    <li className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
      <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>{dateTime(call.at)}</span>
        <Badge>{t(`lab.aiLog.role.${call.role}`)}</Badge>
        <span className="break-all">{call.model}</span>
        <span>{t("lab.aiLog.tokens", { input: call.inputTokens, output: call.outputTokens })}</span>
        <span>{call.costEstimated ? t("lab.aiLog.costEstimated", { cost }) : cost}</span>
      </p>
      {call.unreadable && <p className="text-xs text-amber-700 dark:text-amber-300">{t("lab.aiLog.unreadable")}</p>}
      {shortened && <p className="text-xs text-slate-500">{t("lab.aiLog.shortened")}</p>}
      {sent.map((m, i) => (
        <div key={i} className="space-y-1">
          <p className="text-xs font-medium">{m.role === "tool" ? t("lab.aiLog.toolResult") : t("lab.aiLog.sent")}</p>
          <Pre text={textOf(m.content)} />
        </div>
      ))}
      {call.status === "error" ? (
        <p className="text-xs text-red-600 dark:text-red-400">
          {t("lab.aiLog.failed", { code: call.errorCode ?? "?" })}
        </p>
      ) : (
        <>
          {responseSummary?.truncated === true && typeof responseSummary.preview === "string" && (
            <div className="space-y-1">
              <p className="text-xs font-medium">{t("lab.aiLog.answer")}</p>
              <Pre text={responseSummary.preview} />
            </div>
          )}
          {answer?.tool_calls?.map((c, i) => (
            <div key={i} className="space-y-1">
              <p className="text-xs font-medium">{t("lab.aiLog.toolCall")}</p>
              <Pre text={callText(c)} />
            </div>
          ))}
          {answer?.content && (
            <div className="space-y-1">
              <p className="text-xs font-medium">{t("lab.aiLog.answer")}</p>
              <Pre text={answer.content} />
            </div>
          )}
        </>
      )}
    </li>
  );
}

/**
 * The agent log of a workplace lab project (ADR 0550): each call of the session's agent to its model,
 * newest first, read-only. Shown to the project's owner and editors and to the class's trainers; a
 * project without calls shows nothing. While it is open it reads again now and then, so a running
 * session's calls show without reloading the page.
 */
export function LabModelLog({
  token,
  projectId,
  embedded = false,
  active = true,
  bridge = false,
}: {
  token: string;
  projectId: string;
  /** Inside a tab of its own (the learner's records): without the fold, and saying so when it is empty. */
  embedded?: boolean;
  /** Embedded: whether the part around it is open (only then it reads again). */
  active?: boolean;
  /** The project's environment has the model bridge: while it has no calls yet, look again for the first. */
  bridge?: boolean;
}) {
  const { t, number } = useI18n();
  const errorText = useErrorText();
  const [log, setLog] = useState<LabModelLogView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [foldOpen, setFoldOpen] = useState(false);

  // Older calls, after the ones shown.
  async function more(before: number) {
    try {
      const page = await api.labModelCalls(token, projectId, before);
      setLog((prev) => (prev ? { ...page, calls: [...prev.calls, ...page.calls] } : page));
    } catch (e) {
      setError(errorText(e));
    }
  }
  // The newest page, in front of what is shown (older pages the reader loaded stay).
  const load = useCallback(
    () =>
      api.labModelCalls(token, projectId).then(
        (page) => {
          setLog((prev) => mergeNewest(prev, page));
          setError(null);
        },
        (e) => setError(errorText(e)),
      ),
    [token, projectId, errorText],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const empty = !log?.total.calls;
  useLiveRefresh(() => void load(), embedded ? active : foldOpen || (bridge && empty));

  if (!log || empty) {
    if (error) return <ErrorText error={error} />;
    return embedded && log ? <p className="text-xs text-slate-500">{t("lab.aiLog.empty")}</p> : null;
  }
  const next = log.next;
  // Below a euro with up to four places: a lab's calls cost fractions of a cent.
  const places = log.total.costEur < 1 ? 4 : 2;
  const total = number(log.total.costEur, { style: "currency", currency: "EUR", maximumFractionDigits: places });
  const summary = t("lab.aiLog.summary", { calls: log.total.calls, cost: total });
  const body = (
    <div className="space-y-3">
      {embedded && <p className="text-xs text-slate-500">{summary}</p>}
      <WorkplaceAiNotice />
      <ul className="space-y-2">
        {log.calls.map((c) => (
          <CallEntry key={c.id} call={c} />
        ))}
      </ul>
      {next && (
        <Button type="button" variant="secondary" onClick={() => void more(next)}>
          {t("lab.aiLog.more")}
        </Button>
      )}
      <ErrorText error={error} />
    </div>
  );
  if (embedded) return body;
  return (
    <Fold
      title={t("lab.aiLog.title")}
      meta={summary}
      testId="lab-ai-log"
      onToggle={(open) => {
        setFoldOpen(open);
        if (open) void load();
      }}
    >
      {body}
    </Fold>
  );
}
