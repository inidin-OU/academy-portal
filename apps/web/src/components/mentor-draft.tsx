"use client";

import { useState } from "react";
import type { DraftSender, MentorMessage } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { AnswerChecks } from "./mentor-checks";
import { Badge, Button, Input, Select } from "./ui";

/**
 * Drafts from the organisation's knowledge (ADR 0540): the person writes a question as a draft to be
 * sent and chooses its sender in a field; the Academy writes the sender into the draft, the AI never
 * learns it. A draft's sender can be changed afterwards without a new answer. A practice role is text
 * only and gives no rights; it is marked here and not in the copied text.
 */

const KINDS = ["open", "me", "named", "practice"] as const;
type Kind = (typeof KINDS)[number];

/** The last choice, as this browser's default only (the server keeps the sender per message). */
const REMEMBERED = "academy.mentor.draftSender";

/** What the person has typed for a sender; turned into a `DraftSender` once it is complete. */
export interface SenderInput {
  kind: Kind;
  name: string;
  role: string;
}

export const OPEN: SenderInput = { kind: "open", name: "", role: "" };

const trimmed = (s: string) => s.trim() || undefined;

/** The sender to send, or null while a required field is empty (a name, a practice role). */
export function toSender(v: SenderInput): DraftSender | null {
  const name = trimmed(v.name);
  const role = trimmed(v.role);
  if (v.kind === "open") return { kind: "open" };
  if (v.kind === "me") return role ? { kind: "me", role } : { kind: "me" };
  if (v.kind === "named") return name ? { kind: "named", name, ...(role ? { role } : {}) } : null;
  return role ? { kind: "practice", role, ...(name ? { name } : {}) } : null;
}

/** A stored sender back as what the fields show. */
export function fromSender(s: DraftSender): SenderInput {
  if (s.kind === "open") return OPEN;
  if (s.kind === "me") return { kind: "me", name: "", role: s.role ?? "" };
  if (s.kind === "named") return { kind: "named", name: s.name, role: s.role ?? "" };
  return { kind: "practice", name: s.name ?? "", role: s.role };
}

export function rememberedSender(): SenderInput {
  try {
    const raw = window.localStorage.getItem(REMEMBERED);
    const v = raw ? (JSON.parse(raw) as SenderInput) : null;
    return v && KINDS.includes(v.kind) ? { kind: v.kind, name: v.name ?? "", role: v.role ?? "" } : OPEN;
  } catch {
    return OPEN;
  }
}

export function rememberSender(v: SenderInput): void {
  try {
    window.localStorage.setItem(REMEMBERED, JSON.stringify(v));
  } catch {
    // Private windows and blocked storage: the default is just not remembered.
  }
}

/** The sender's fields: who it is from, and the name and role where the choice takes them. */
export function SenderFields({ value, onChange }: { value: SenderInput; onChange: (v: SenderInput) => void }) {
  const { t } = useI18n();
  const withName = value.kind === "named" || value.kind === "practice";
  const withRole = value.kind !== "open";
  return (
    <div className="flex flex-wrap items-end gap-2" data-testid="draft-sender">
      <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
        {t("mentor.draft.sender")}
        <Select value={value.kind} onChange={(e) => onChange({ ...value, kind: e.target.value as Kind })}>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`mentor.draft.kinds.${k}`)}
            </option>
          ))}
        </Select>
      </label>
      {withName && (
        <label className="flex min-w-32 flex-1 flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
          {t("mentor.draft.name")}
          <Input value={value.name} maxLength={80} onChange={(e) => onChange({ ...value, name: e.target.value })} />
        </label>
      )}
      {withRole && (
        <label className="flex min-w-32 flex-1 flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
          {t("mentor.draft.role")}
          <Input value={value.role} maxLength={80} onChange={(e) => onChange({ ...value, role: e.target.value })} />
        </label>
      )}
    </div>
  );
}

/** Above the question: write it as a draft, from this sender. */
export function DraftComposer({
  on,
  onToggle,
  value,
  onChange,
}: {
  on: boolean;
  onToggle: (on: boolean) => void;
  value: SenderInput;
  onChange: (v: SenderInput) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-2 border-t border-slate-200 px-2 pt-2 dark:border-slate-800" data-testid="draft-composer">
      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} />
        {t("mentor.draft.toggle")}
      </label>
      {on && (
        <>
          <SenderFields value={value} onChange={onChange} />
          <p className="text-xs text-slate-500 dark:text-slate-400">{t("mentor.draft.hint")}</p>
        </>
      )}
    </div>
  );
}

/** Under a draft: what it is, its sender changed without a new answer, and its text copied. */
export function DraftActions({
  message,
  token,
  onChanged,
}: {
  message: MentorMessage & { draft: { sender: DraftSender } };
  token: string;
  onChanged: (m: MentorMessage) => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<SenderInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const practice = message.draft.sender.kind === "practice";
  const sender = editing ? toSender(editing) : null;

  async function apply() {
    if (!sender) return;
    setBusy(true);
    setFailed(false);
    try {
      const { message: changed } = await api.changeDraftSender(token, message.id, sender);
      rememberSender(editing!);
      onChanged(changed);
      setEditing(null);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(message.text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="mt-1.5 space-y-2" data-testid="draft-actions">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge tone={practice ? "amber" : "slate"}>
          {practice ? t("mentor.draft.practiceLabel") : t("mentor.draft.label")}
        </Badge>
        <button
          type="button"
          className="font-medium text-brand-700 underline hover:no-underline dark:text-brand-100"
          onClick={() => setEditing(editing ? null : fromSender(message.draft.sender))}
          aria-expanded={editing !== null}
        >
          {t("mentor.draft.change")}
        </button>
        <button
          type="button"
          className="font-medium text-brand-700 underline hover:no-underline dark:text-brand-100"
          onClick={() => void copy()}
        >
          {copied ? t("common.copied") : t("common.copy")}
        </button>
      </div>
      {editing && (
        <div className="space-y-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700">
          <SenderFields value={editing} onChange={setEditing} />
          <div className="flex gap-2">
            <Button type="button" onClick={() => void apply()} disabled={!sender || busy}>
              {t("mentor.draft.apply")}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
              {t("common.cancel")}
            </Button>
          </div>
          {failed && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-400">
              {t("mentor.draft.failed")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The draft mode of a conversation about the knowledge, for the companion's panel: the fields above
 * the question, what goes with a typed question, and whether sending waits for a required field.
 */
export function useDraftMode(offered: boolean) {
  const [on, setOn] = useState(false);
  // The last choice of this browser; the fields show only once the mode is on, so no server markup differs.
  const [value, setValue] = useState<SenderInput>(() => (typeof window === "undefined" ? OPEN : rememberedSender()));
  const active = offered && on;
  const sender = active ? toSender(value) : null;
  return {
    composer: offered ? <DraftComposer on={on} onToggle={setOn} value={value} onChange={setValue} /> : null,
    /** Whether a typed question can go: not empty, no answer coming in, and a draft's required field filled. */
    canSend(text: string, busy: boolean): boolean {
      return Boolean(text.trim()) && !busy && !(active && !sender);
    },
    /** What a typed question carries: a draft only in text, never with a planning answer or the voice. */
    request(answer: unknown, voice: unknown): { draft?: { sender: DraftSender } } {
      if (!sender || answer || voice) return {};
      rememberSender(value);
      return { draft: { sender } };
    },
  };
}

/**
 * Under an answer from the knowledge: its draft's label and actions, or the note on a replaced sender; and
 * its calculations and figures without ground (ADR 0542).
 */
export function MessageSender({
  message,
  token,
  setMessages,
}: {
  message: MentorMessage;
  token: string | undefined;
  setMessages: (update: (ms: MentorMessage[]) => MentorMessage[]) => void;
}) {
  return (
    <>
      {message.draft && token ? (
        <DraftActions
          message={{ ...message, draft: message.draft }}
          token={token}
          onChanged={(c) => setMessages((ms) => ms.map((x) => (x.id === c.id ? c : x)))}
        />
      ) : (
        message.senderChecked && <SenderNote />
      )}
      {/* How the system calculated and figures without ground (ADR 0542). */}
      <AnswerChecks message={message} />
    </>
  );
}

/** How an answer's text is set: a draft keeps its lines (the signature's name and role), as it will be sent. */
export const answerClass = (m: MentorMessage) =>
  `min-w-0 space-y-2 break-words text-slate-800 dark:text-slate-200${m.draft ? " whitespace-pre-line" : ""}`;

/** Under an answer whose sender the server replaced: what happened, and what to do. */
export function SenderNote() {
  const { t } = useI18n();
  return (
    <p className="mt-1.5 text-xs text-amber-800 dark:text-amber-300" role="note" data-testid="sender-note">
      {t("mentor.draft.senderChecked")}
    </p>
  );
}
