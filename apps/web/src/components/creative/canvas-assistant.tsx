"use client";
// The canvas assistant (ADR 0120, 0122): what it reads of the canvas, and its panel with preview and corrections.
import dynamic from "next/dynamic";
import { useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { creativeToolOf, type CanvasAssistantAnswer, type CreativeBoardScene } from "@academy/contracts";
import { ErrorText } from "@/components/ui";
import { api as client } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ReadAloudButton } from "../read-aloud";
import { joinDictation, MicButton } from "../dictation";
import { MascotStill } from "../mascot";
import { selectionOf } from "./canvas-copy";
import { TEMPLATES } from "./canvas-templates";

type Element = ReturnType<typeof selectionOf>[number];
const LIMIT = 12000;
const Canvas = dynamic(() => import("./board-canvas"), { ssr: false });

/** What the assistant reads (ADR 0120): the selection, else the whole canvas, as plain text by sheet; files by name only. */
export function canvasContext(canvas: ExcalidrawImperativeAPI): { text: string; count: number; selected: boolean } {
  const chosen = selectionOf(canvas),
    selected = chosen.length > 0;
  const all = canvas.getSceneElements() as unknown as Element[];
  const parts = selected ? chosen : all;
  const sheets = new Map(
    all.filter((e) => e.type === "frame").map((f) => [f.id, String((f as { name?: string | null }).name ?? "")]),
  );
  const lines: string[] = [];
  for (const e of parts) {
    const where = typeof e.frameId === "string" && sheets.has(e.frameId) ? `[${sheets.get(e.frameId)}] ` : "";
    const data = (e.customData ?? {}) as Record<string, unknown>;
    if (e.type === "frame") lines.push(`Sheet: ${sheets.get(e.id)}`);
    else if (e.type === "text" && str(e.text)) lines.push(`${where}Text: ${str(e.text)}`);
    else if (e.type === "embeddable") {
      const line = embedLine(where, e.link as string | null, data);
      if (line !== null) lines.push(line);
    }
  }
  return { text: lines.join("\n").slice(0, LIMIT), count: chosen.length, selected };
}

/** A text value, trimmed; anything else as nothing. */
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** What an embedded tile (note, text, table, Mermaid, code, file, diagram, swatch) adds to the context, if anything. */
function embedLine(where: string, link: string | null, data: Record<string, unknown>): string | null {
  const tool = creativeToolOf(link);
  if ((tool === "note" || tool === "text") && str(data.text))
    return `${where}${tool === "note" ? "Note" : "Text"}: ${str(data.text)}`;
  else if (tool === "table" && Array.isArray(data.rows))
    return `${where}Table:\n${(data.rows as string[][]).map((r) => r.join(" | ")).join("\n")}`;
  else if (tool === "mermaid" && str(data.source)) return `${where}Mermaid:\n${str(data.source)}`;
  else if (tool === "code" && str(data.source)) return `${where}Code:\n${str(data.source).slice(0, 1500)}`;
  else if ((tool === "file" || tool === "picture") && str(data.name)) return `${where}File: ${str(data.name)}`;
  else if (tool === "diagram" && str(data.title)) return `${where}Diagram: ${str(data.title)}`;
  else if (tool === "swatch" && Array.isArray(data.colors))
    return `${where}Colours: ${(data.colors as string[]).join(", ")}`;
  return null;
}

const CATALOGUE = TEMPLATES.map((tpl) => `${tpl.id}: ${tpl.name.en}: ${tpl.steps.map((s) => s.h.en).join(" → ")}`).join(
  "\n",
);

/**
 * The canvas assistant's panel (ADR 0120, 0122): a request in plain words; the answer comes first
 * as a preview, which can be corrected in words (the assistant changes its plan) and is placed on
 * the canvas only when accepted, in one step to undo.
 */
export function CanvasAssistant({
  token,
  spaceId,
  artifactId,
  canvas,
  build,
  place,
  close,
}: {
  token: string;
  spaceId: string;
  artifactId: string;
  canvas: ExcalidrawImperativeAPI;
  build: (answer: CanvasAssistantAnswer, instruction: string) => Promise<readonly Record<string, unknown>[]>;
  place: (elements: readonly { x: number; y: number }[]) => Promise<void>;
  close: () => void;
}) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [instruction, setInstruction] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    answer: CanvasAssistantAnswer;
    instruction: string;
    elements: readonly Record<string, unknown>[];
    n: number;
  } | null>(null);
  const [placed, setPlaced] = useState<string | null>(null);
  const context = canvasContext(canvas);
  /** A request, or a correction of the plan in the preview. */
  const ask = async (said?: string) => {
    const text = (said ?? instruction).trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    setPlaced(null);
    try {
      const fresh = canvasContext(canvas);
      const answer = await client.creative(token).askAssistant(spaceId, artifactId, {
        instruction: text,
        context: fresh.text,
        catalogue: CATALOGUE,
        language: locale,
        ...(preview ? { previous: JSON.stringify(preview.answer.plan) } : {}),
      });
      const heading = preview?.instruction ?? text;
      setPreview({ answer, instruction: heading, elements: await build(answer, heading), n: (preview?.n ?? 0) + 1 });
      setInstruction("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const accept = async () => {
    if (!preview) return;
    await place(preview.elements as never);
    setPlaced(preview.answer.plan.reply);
    setPreview(null);
  };
  const field =
    "block w-full resize-none rounded border border-slate-300 bg-white p-2 text-[13px] dark:border-slate-600 dark:bg-slate-900";
  return (
    <div
      className={`${preview ? "w-[34rem]" : "w-96"} space-y-2 rounded-md border border-[#ececf4] bg-[#f6f6f9] p-3 text-[13px] shadow-lg dark:border-[#2e2d39] dark:bg-[#232329]`}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") close();
      }}
      onPaste={(e) => e.stopPropagation()}
    >
      {/* The mascot with the creative area's accessory beside the AI mark, never in its place (ADR 0373). */}
      <p className="flex items-center gap-1 font-medium">
        <MascotStill slot="role.creative.portrait" size={24} className="mr-0.5 rounded-full" />
        <span className="text-violet-600">✦</span>
        {t("creative.canvasPreview.assistant")}
      </p>
      {!preview && <p className="text-xs text-slate-500">{t("creative.canvasPreview.assistantHint")}</p>}
      {placed && (
        <p role="status" className="rounded bg-emerald-50 p-2 text-xs text-emerald-900">
          {placed} {t("creative.canvasPreview.assistantUndo")} <ReadAloudButton text={placed} />
        </p>
      )}
      {preview && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
            {t("creative.canvasPreview.assistantPreview")}
          </p>
          <p className="rounded bg-white p-2 text-xs dark:bg-slate-900">
            {preview.answer.plan.reply} <ReadAloudButton text={preview.answer.plan.reply} />
          </p>
          <Canvas
            key={preview.n}
            scene={{ elements: preview.elements, files: {} } as unknown as CreativeBoardScene}
            editable={false}
            tools
            name=""
            className="h-72"
            onApi={(view) =>
              setTimeout(
                () => view.scrollToContent(view.getSceneElements(), { fitToViewport: true, viewportZoomFactor: 0.95 }),
                50,
              )
            }
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void accept()}
              className="rounded-md bg-violet-600 px-3 py-1 text-xs text-white disabled:opacity-60"
            >
              {t("creative.canvasPreview.assistantPlace")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setPreview(null)}
              className="text-xs text-slate-500 underline"
            >
              {t("creative.canvasPreview.assistantDiscard")}
            </button>
          </div>
        </div>
      )}
      <ErrorText error={error} />
      <textarea
        autoFocus
        rows={preview ? 2 : 3}
        maxLength={2000}
        value={instruction}
        disabled={busy}
        placeholder={t(
          preview ? "creative.canvasPreview.assistantCorrection" : "creative.canvasPreview.assistantPlaceholder",
        )}
        onChange={(e) => setInstruction(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void ask();
          }
        }}
        className={field}
      />
      {!preview && (
        <p className="text-[11px] text-slate-500">
          {context.selected
            ? t("creative.canvasPreview.assistantSelection", { n: context.count })
            : t("creative.canvasPreview.assistantWhole")}
        </p>
      )}
      <div className="flex items-center gap-2">
        <MicButton
          onText={(said) => setInstruction((v) => joinDictation(v, said))}
          onSend={(said) => void ask(joinDictation(instruction, said))}
          disabled={busy}
        />
        <button
          type="button"
          disabled={busy || !instruction.trim()}
          onClick={() => void ask()}
          className={`rounded-md px-3 py-1 text-xs disabled:opacity-60 ${preview ? "border border-violet-600 text-violet-700" : "bg-violet-600 text-white"}`}
        >
          {busy
            ? t("creative.canvasPreview.assistantWorking")
            : t(preview ? "creative.canvasPreview.assistantAdjust" : "creative.canvasPreview.assistantSend")}
        </button>
        <span className="flex-1" />
        <button type="button" className="text-xs text-slate-500 underline" onClick={close}>
          {t("creative.canvasPreview.cancel")}
        </button>
      </div>
    </div>
  );
}
