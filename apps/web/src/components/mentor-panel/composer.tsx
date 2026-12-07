"use client";

/** Where the person writes or speaks: the language partner's quick requests and the message form. */
import type { Dispatch, FormEvent, ReactNode, RefObject, SetStateAction } from "react";
import { useI18n } from "@/lib/i18n";
import { joinDictation, MicButton } from "../dictation";
import { Button, Textarea } from "../ui";

/** The requests a learner can make of the language partner with one click. */
const PRACTICE_ACTIONS = ["slower", "example", "explain", "repeat"] as const;

/** One click asks the language partner to go slower, give an example, explain or repeat. */
export function PracticeActions({ busy, onSay }: { busy: boolean; onSay: (text: string) => void }) {
  const { t } = useI18n();
  return (
    <div
      className="flex flex-wrap gap-1.5 border-t border-slate-200 px-2 pt-2 dark:border-slate-800"
      data-testid="practice-actions"
    >
      {PRACTICE_ACTIONS.map((k) => (
        <button
          key={k}
          type="button"
          disabled={busy}
          onClick={() => onSay(t(`trainer.actions.${k}Say`))}
          className="rounded-full border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:border-brand-500 hover:text-brand-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
        >
          {t(`trainer.actions.${k}`)}
        </button>
      ))}
    </div>
  );
}

/** What the message form needs from the panel; the panel keeps the text and sends it. */
export interface ComposerProps {
  formRef: RefObject<HTMLFormElement | null>;
  onSubmit: (e: FormEvent) => void;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  /** With the language partner: its own placeholder. */
  talking: boolean;
  /** The conversation mode's headset, where there is one. */
  conversationMode: ReactNode;
  /** The language dictation listens for, if not the portal's. */
  language: string | undefined;
  /** Dictation said "send": the text so far with what was said, sent at once. */
  onDictated: (said: string) => void;
  busy: boolean;
  canSend: boolean;
}

/** The text field (Enter sends, Shift+Enter breaks the line), the headset and microphone, and the send button. */
export function Composer({
  formRef,
  onSubmit,
  input,
  setInput,
  talking,
  conversationMode,
  language,
  onDictated,
  busy,
  canSend,
}: ComposerProps) {
  const { t } = useI18n();
  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="relative flex gap-2 border-t border-slate-200 p-2 dark:border-slate-800"
    >
      <Textarea
        rows={3}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
        }}
        placeholder={t(talking ? "mentor.practice.placeholder" : "mentor.placeholder")}
        aria-label={t("mentor.inputLabel")}
        className="min-w-0"
        maxLength={2000}
      />
      {/* Headset and microphone stacked between the text and the send button. */}
      <div className="flex shrink-0 flex-col justify-between gap-1">
        {conversationMode}
        <MicButton
          language={language}
          onText={(said) => setInput((v) => joinDictation(v, said))}
          onSend={onDictated}
          disabled={busy}
        />
      </div>
      <Button type="submit" className="self-stretch" disabled={!canSend}>
        {t("common.send")}
      </Button>
    </form>
  );
}
