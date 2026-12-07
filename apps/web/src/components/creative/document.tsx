"use client";
import { useEffect, useRef, useState } from "react";
import { Button, Field, Input } from "@/components/ui";
import { CodeEditor } from "@/components/collab/text-editor";
import { CreativeTextProvider, type CreativeTextState } from "@/lib/creative-text";
import { saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export function CreativeDocument({
  token,
  spaceId,
  artifactId,
  title,
  busy,
  onDirty,
  onPending,
  onMeta,
  onSaveTitle,
}: {
  token: string;
  spaceId: string;
  artifactId: string;
  title: string;
  busy: boolean;
  onDirty: (dirty: boolean) => void;
  onPending: (pending: boolean) => void;
  onMeta: (revision: number, editable: boolean, title: string) => void;
  onSaveTitle: (title: string) => Promise<void>;
}) {
  const { t } = useI18n(),
    [provider, setProvider] = useState<CreativeTextProvider | null>(null),
    [state, setState] = useState<CreativeTextState | null>(null);
  const [name, setName] = useState(title);
  const previousTitle = useRef(title);
  const latest = useRef({ token, onMeta, onPending });
  latest.current = { token, onMeta, onPending };
  useEffect(() => {
    const p = new CreativeTextProvider(latest.current.token, spaceId, artifactId, (s) => {
      setState(s);
      latest.current.onPending(s.pending);
      if (s.ready) latest.current.onMeta(s.revision, s.editable, s.title);
    });
    setProvider(p);
    return () => {
      p.destroy();
    };
  }, [spaceId, artifactId]);
  useEffect(() => {
    provider?.setToken(token);
  }, [provider, token]);
  useEffect(() => {
    const previous = previousTitle.current;
    setName((old) => (old === previous ? title : old));
    previousTitle.current = title;
  }, [title]);
  useEffect(() => onDirty(name !== title), [name, title, onDirty]);
  const writable = !!state?.ready && state.editable && !["blocked", "invalid"].includes(state.status);
  return (
    <div className="space-y-3">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void onSaveTitle(name);
        }}
      >
        <Field label={t("creative.artifacts.name")}>
          <Input
            required
            maxLength={200}
            value={name}
            disabled={!writable || busy}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        {writable && <Button disabled={busy || !name.trim() || name === title}>{t("creative.text.saveTitle")}</Button>}
      </form>
      <div role="status" aria-live="polite" className="text-sm text-slate-500" data-testid="creative-text-status">
        {t(
          `creative.text.${!state ? "connecting" : state.status === "live" ? (state.pending ? "saving" : "saved") : state.status}`,
        )}
      </div>
      <p className="text-xs text-slate-500">{t("creative.text.hint")}</p>
      {provider &&
        state?.ready &&
        (state.fallback !== null ? (
          <pre className="min-h-64 whitespace-pre-wrap break-words rounded-xl border p-4">{state.fallback}</pre>
        ) : (
          <CodeEditor
            language="markdown"
            ytext={provider.text}
            awareness={provider.awareness}
            readOnly={!writable}
            label={t("creative.artifacts.text")}
            className="h-80 min-w-0 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700"
          />
        ))}
      {!!state?.members.length && (
        <p className="break-words text-xs text-slate-500">
          {t("creative.text.present")}: {state.members.map((m) => m.name).join(", ")}
        </p>
      )}
      {state?.pending && (
        <Button
          variant="secondary"
          onClick={() => {
            if (provider)
              saveBlob(
                new Blob([provider.value], { type: "text/plain;charset=utf-8" }),
                "creative-" + artifactId + ".txt",
              );
          }}
        >
          {t("creative.text.download")}
        </Button>
      )}
    </div>
  );
}
