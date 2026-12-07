"use client";
import { useEffect, useRef, useState } from "react";
import {
  CREATIVE_MERMAID_MAX_SOURCE,
  CREATIVE_MERMAID_RENDERER,
  type CreativeArtifactDetail,
  type CreativeMermaidContent,
} from "@academy/contracts";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { renderMermaid, type MermaidResult } from "@/lib/mermaid-render";
import { useI18n } from "@/lib/i18n";
import { askConfirm } from "@/components/dialogs";

const TEMPLATES = ["flow", "mindmap", "timeline", "sitemap", "sequence"] as const;
const sourceOf = (content: Record<string, unknown>) => (typeof content.source === "string" ? content.source : "");

/** The rendered SVG is shown as an image: scripts, links and outside requests in it never run. */
export function MermaidPreview({ source, title, delay = 500 }: { source: string; title: string; delay?: number }) {
  const { t } = useI18n();
  const [result, setResult] = useState<MermaidResult | null>(null),
    [url, setUrl] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const current = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (current.current) URL.revokeObjectURL(current.current);
    },
    [],
  );
  useEffect(() => {
    if (!source.trim()) {
      setResult(null);
      setBusy(false);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      setBusy(true);
      void renderMermaid(source).then((r) => {
        if (!alive) return;
        setBusy(false);
        setResult(r);
        if ("svg" in r) {
          const next = URL.createObjectURL(new Blob([r.svg], { type: "image/svg+xml" }));
          if (current.current) URL.revokeObjectURL(current.current);
          current.current = next;
          setUrl(next);
        }
      });
    }, delay);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [source, delay]);
  return (
    <div className="min-w-0 space-y-2" data-testid="creative-mermaid-preview">
      {!source.trim() && <p className="text-sm text-slate-500">{t("creative.mermaid.empty")}</p>}
      {busy && (
        <p role="status" className="text-sm text-slate-500">
          {t("creative.mermaid.rendering")}
        </p>
      )}
      {result && "error" in result && (
        <div role="alert" className="space-y-1 text-sm text-amber-700 dark:text-amber-300">
          <p>{t(`creative.mermaid.errors.${result.error}`)}</p>
          {result.error === "syntax" && result.message && (
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-xs">
              {result.message}
            </pre>
          )}
        </div>
      )}
      {url && source.trim() && (
        <div className="overflow-auto rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local blob of the rendered diagram */}
          <img src={url} alt={title} className={`max-w-full ${result && "error" in result ? "opacity-40" : ""}`} />
        </div>
      )}
    </div>
  );
}

export function CreativeMermaid({
  data,
  busy,
  onDirty,
  onSave,
}: {
  data: CreativeArtifactDetail;
  busy: boolean;
  onDirty: (v: boolean) => void;
  onSave: (v: { title: string; content: CreativeMermaidContent }) => Promise<void>;
}) {
  const { t } = useI18n(),
    a = data.artifact,
    saved = sourceOf(data.content);
  const [title, setTitle] = useState(a.title),
    [source, setSource] = useState(saved),
    [template, setTemplate] = useState<(typeof TEMPLATES)[number]>("flow");
  const edit = (nextTitle: string, nextSource: string) => {
    setTitle(nextTitle);
    setSource(nextSource);
    onDirty(nextTitle !== a.title || nextSource !== saved);
  };
  const useTemplate = async () => {
    if (!source.trim() || (await askConfirm(t("creative.mermaid.replace"))))
      edit(title, t(`creative.mermaid.templates.${template}.source`));
  };
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave({ title, content: { format: 1, source, renderer: CREATIVE_MERMAID_RENDERER } });
      }}
    >
      <Field label={t("creative.artifacts.name")}>
        <Input
          required
          value={title}
          maxLength={200}
          disabled={!a.editable || busy}
          onChange={(e) => edit(e.target.value, source)}
        />
      </Field>
      <p className="text-xs text-slate-500">{t("creative.mermaid.hint")}</p>
      {a.editable && (
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t("creative.mermaid.template")}>
            <Select
              value={template}
              disabled={busy}
              onChange={(e) => setTemplate(e.target.value as (typeof TEMPLATES)[number])}
            >
              {TEMPLATES.map((k) => (
                <option key={k} value={k}>
                  {t(`creative.mermaid.templates.${k}.name`)}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="button" variant="secondary" disabled={busy} onClick={useTemplate}>
            {t("creative.mermaid.useTemplate")}
          </Button>
        </div>
      )}
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Field label={t("creative.mermaid.source")}>
          <Textarea
            className="min-h-80 font-mono text-sm"
            spellCheck={false}
            value={source}
            maxLength={CREATIVE_MERMAID_MAX_SOURCE}
            readOnly={!a.editable}
            disabled={busy}
            onChange={(e) => edit(title, e.target.value)}
          />
          <span className="mt-1 block text-xs text-slate-500">
            {source.length.toLocaleString()} / {CREATIVE_MERMAID_MAX_SOURCE.toLocaleString()}
          </span>
        </Field>
        <div className="min-w-0">
          <p className="mb-1 text-sm font-medium">{t("creative.mermaid.preview")}</p>
          <MermaidPreview source={source} title={title} />
        </div>
      </div>
      {a.editable && <Button disabled={busy || !title.trim()}>{t("creative.save")}</Button>}
    </form>
  );
}

export function MermaidVersion({ content, title }: { content: Record<string, unknown>; title: string }) {
  const { t } = useI18n(),
    source = sourceOf(content),
    renderer = typeof content.renderer === "string" ? content.renderer : "?";
  return (
    <div className="space-y-2">
      <MermaidPreview source={source} title={title} delay={0} />
      {renderer !== CREATIVE_MERMAID_RENDERER && (
        <p className="text-xs text-slate-500">
          {t("creative.mermaid.renderer", { saved: renderer, current: CREATIVE_MERMAID_RENDERER })}
        </p>
      )}
      <details>
        <summary className="cursor-pointer text-sm">{t("creative.mermaid.showSource")}</summary>
        <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words font-mono text-xs">{source}</pre>
      </details>
    </div>
  );
}
