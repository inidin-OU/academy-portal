"use client";

/** The tools on a creative canvas: their sizes, their start content and the tile that shows each one. */
import { useEffect, useRef, useState } from "react";
import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawEmbeddableElement, NonDeleted } from "@excalidraw/excalidraw/element/types";
import { creativeToolOf, type CreativeTool } from "@academy/contracts";
import { MermaidPreview } from "./mermaid";
import { CodeTile } from "./code-tile";
import { FileTile, NOTE_COLORS, NoteTile, PictureTile, type ToolPlace } from "./canvas-files";
import { DiagramTile } from "./canvas-diagram";
import { mermaidSkeletons } from "./mermaid-shapes";
import { FontTile, SwatchTile, TableTile, TextTile } from "./canvas-tools/tiles";
import { useI18n } from "@/lib/i18n";

/**
 * Tools on the canvas (ADR 0093): each is an embedded element whose link names the tool and whose
 * content lives in the element's customData, so it moves, scales, groups and syncs like a stroke.
 */
type Tile = NonDeleted<ExcalidrawEmbeddableElement>;
/** The size, width and height, a new tile of each tool takes on the canvas. */
export const TOOL_SIZE: Record<CreativeTool, [number, number]> = {
  table: [480, 240],
  mermaid: [480, 360],
  code: [560, 340],
  text: [360, 220],
  swatch: [360, 140],
  font: [480, 260],
  file: [320, 240],
  picture: [480, 360],
  note: [220, 220],
  diagram: [640, 420],
};
/** The content a new tile of each tool starts with. */
export const TOOL_START: Record<CreativeTool, Record<string, unknown>> = {
  table: {
    rows: [
      ["", "", ""],
      ["", "", ""],
      ["", "", ""],
    ],
  },
  mermaid: { source: "flowchart LR\n  Idee --> Skizze --> Entwurf" },
  code: { source: "", language: "" },
  text: { text: "" },
  swatch: { colors: ["#1a3865", "#1fb5b0", "#f59e0b"] },
  font: { family: "Inter", sample: "" },
  file: {},
  picture: {},
  note: { text: "", color: NOTE_COLORS[0] },
  diagram: {},
};
/** How a tile looks on the canvas (ADR 0101): no frame of its own, rounded corners. */
export const TILE_LOOK = { strokeColor: "transparent", roundness: { type: 3 } } as const;
export type { ToolPlace };
/** Tiles that take the size of what they show, with the least height they keep. */
const FITS: Partial<Record<CreativeTool, number>> = { table: 60, mermaid: 120, text: 80, swatch: 80, font: 120 };
const near = (a: number, b: number) => Math.abs(a - b) <= 2;

/** Writes a tile's content back into the scene: a new version of the element, like any edit. */
function save(api: ExcalidrawImperativeAPI | null, id: string, customData: Record<string, unknown>) {
  if (!api) return;
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().map((e) => (e.id === id ? newElementWith(e, { customData }) : e)),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}

/**
 * Gives a tile the size of its content (ADR 0101). The size it was given is kept in `fit`; once
 * someone resizes the tile by hand, its size no longer matches and stays as they chose it.
 */
function fitTile(api: ExcalidrawImperativeAPI, id: string, natural: { w: number | null; h: number }, least: number) {
  const e = api.getSceneElementsIncludingDeleted().find((x) => x.id === id);
  if (!e || e.isDeleted) return;
  const data = (e.customData ?? {}) as Record<string, unknown>;
  const fit = Array.isArray(data.fit) ? (data.fit as number[]) : null;
  if (fit && !(near(e.width, fit[0]!) && near(e.height, fit[1]!))) return;
  const pad = 2 * e.strokeWidth;
  const width = natural.w === null ? e.width : Math.round(Math.min(1600, Math.max(120, natural.w + pad)));
  const height = Math.round(Math.min(1600, Math.max(least, natural.h + pad)));
  if (fit && near(width, e.width) && near(height, e.height)) return;
  api.updateScene({
    elements: api
      .getSceneElementsIncludingDeleted()
      .map((x) =>
        x.id === id ? newElementWith(x, { width, height, customData: { ...data, fit: [width, height] } }) : x,
      ),
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}

/** How a tile is fitted: its least size, and whether it follows its content (until someone sizes it by hand). */
function tileFit(tool: CreativeTool | null, element: Tile, data: Record<string, unknown>) {
  const least = tool ? FITS[tool] : undefined;
  const fit = Array.isArray(data.fit) ? (data.fit as number[]) : null;
  // Fitting to the content until someone gives the tile a size of their own.
  const auto = least !== undefined && (!fit || (near(element.width, fit[0]!) && near(element.height, fit[1]!)));
  return { least, auto };
}

/** A swatch's colours, and its width: as wide as its colours (and the add field), up to six in a row. */
function swatchOf(tool: CreativeTool | null, data: Record<string, unknown>, editable: boolean) {
  const colors = Array.isArray(data.colors) ? (data.colors as string[]).filter((c) => /^#[0-9a-fA-F]{6}$/.test(c)) : [];
  const swatchWidth =
    tool === "swatch" ? Math.min(6, colors.length + (editable && colors.length < 24 ? 1 : 0)) * 72 + 16 : null;
  return { colors, swatchWidth };
}

/** Pictures, notes, files and text fields arrange their own space; the others scroll only when bigger than the tile. */
const arrangesOwnSpace = (tool: CreativeTool | null) =>
  tool === "picture" || tool === "note" || tool === "file" || tool === "text" || tool === "code" || tool === "diagram";

/** What a tile's body is drawn with: the element, the canvas, editing, where it sits, its data, saving, fitting. */
interface PartsOf {
  element: Tile;
  api: ExcalidrawImperativeAPI | null;
  editable: boolean;
  place: ToolPlace | undefined;
  data: Record<string, unknown>;
  write: (next: Record<string, unknown>) => void;
  auto: boolean;
  colors: string[];
}

/** The body of each kind of tile, false for every kind but the tile's own (one slot each, in this order). */
function toolParts(tool: CreativeTool | null, of: PartsOf) {
  return { ...contentParts(tool, of), ...materialParts(tool, of) };
}

/** The bodies of tables, Mermaid diagrams, texts, code and swatches. */
function contentParts(
  tool: CreativeTool | null,
  { element, api, editable, place, data, write, auto, colors }: PartsOf,
) {
  return {
    table: tool === "table" && (
      <TableTile
        rows={Array.isArray(data.rows) ? (data.rows as string[][]) : (TOOL_START.table.rows as string[][])}
        editable={editable}
        write={(rows) => write({ ...data, rows })}
      />
    ),
    mermaid: tool === "mermaid" && (
      <MermaidTile
        source={typeof data.source === "string" ? data.source : ""}
        editable={editable}
        write={(source) => write({ ...data, source })}
        shapes={editable && api ? (source) => mermaidShapes(api, element, source) : undefined}
      />
    ),
    text: tool === "text" && (
      <TextTile
        grow={auto}
        value={typeof data.text === "string" ? data.text : ""}
        editable={editable}
        write={(text) => write({ ...data, text })}
      />
    ),
    code: tool === "code" && <CodeTile data={data} editable={editable} place={place} write={write} />,
    swatch: tool === "swatch" && (
      <SwatchTile colors={colors} editable={editable} write={(c) => write({ ...data, colors: c })} />
    ),
  };
}

/** The bodies of fonts, files, concept maps, pictures and notes. */
function materialParts(tool: CreativeTool | null, { editable, place, data, write }: PartsOf) {
  return {
    font: tool === "font" && (
      <FontTile
        family={typeof data.family === "string" ? data.family : "Inter"}
        sample={typeof data.sample === "string" ? data.sample : ""}
        editable={editable}
        write={(v) => write({ ...data, ...v })}
      />
    ),
    file: tool === "file" && <FileTile data={data} editable={editable} place={place} write={(v) => write(v)} />,
    diagram: tool === "diagram" && <DiagramTile data={data} editable={editable} write={(v) => write(v)} />,
    picture: tool === "picture" && (
      <PictureTile data={data} editable={editable} place={place} write={(v) => write(v)} />
    ),
    note: tool === "note" && (
      <NoteTile
        text={typeof data.text === "string" ? data.text : ""}
        color={typeof data.color === "string" && /^#[0-9a-f]{6}$/i.test(data.color) ? data.color : NOTE_COLORS[0]!}
        editable={editable}
        write={(v) => write({ ...data, ...v })}
      />
    ),
  };
}

/** One tool on the canvas: the tile its element's link names, with its content, fitted to it until resized. */
export function ToolTile({
  element,
  api,
  editable,
  place,
}: {
  element: Tile;
  api: ExcalidrawImperativeAPI | null;
  editable: boolean;
  place?: ToolPlace;
}) {
  const { t } = useI18n();
  const tool = creativeToolOf(element.link);
  const data = (element.customData ?? {}) as Record<string, unknown>;
  // The assistant's work keeps its mark (ADR 0122): once a person changes it, "built with AI".
  const write = (next: Record<string, unknown>) => save(api, element.id, data.ai ? { ...next, ai: "edited" } : next);
  const { least, auto } = tileFit(tool, element, data);
  const content = useRef<HTMLDivElement>(null);
  const { colors, swatchWidth } = swatchOf(tool, data, editable);
  useEffect(() => {
    const el = content.current;
    if (!api || !editable || !auto || least === undefined || !el) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fitTile(api, element.id, { w: swatchWidth, h: el.offsetHeight }, least));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [api, editable, auto, least, element.id, swatchWidth]);
  const own = arrangesOwnSpace(tool);
  const parts = toolParts(tool, { element, api, editable, place, data, write, auto, colors });
  return (
    <div
      className={`creative-tile group relative h-full w-full rounded-lg text-slate-900 ${own || auto ? "overflow-hidden" : "overflow-auto"} ${tool === "note" ? "" : "bg-white"}`}
      onWheel={(e) => e.stopPropagation()}
    >
      {!!data.ai && (
        <span
          className="pointer-events-none absolute right-1 bottom-1 z-10 rounded bg-white/90 px-1 text-[10px] font-medium text-violet-700 shadow-sm"
          title={t(data.ai === "edited" ? "creative.canvasPreview.aiEditedHint" : "creative.canvasPreview.aiMadeHint")}
        >
          ✦ {t(data.ai === "edited" ? "creative.canvasPreview.aiEdited" : "creative.canvasPreview.aiMade")}
        </span>
      )}
      <div ref={content} className={auto ? "" : "h-full"}>
        {parts.table}
        {parts.mermaid}
        {parts.text}
        {parts.code}
        {parts.swatch}
        {parts.font}
        {parts.file}
        {parts.diagram}
        {parts.picture}
        {parts.note}
      </div>
    </div>
  );
}

/**
 * A Mermaid diagram as Excalidraw shapes beside its tile, to draw on (ADR 0111, 0112). Every kind of
 * diagram converts: the sandboxed renderer measures what it drew, and the shapes are rebuilt here.
 */
async function mermaidShapes(
  api: ExcalidrawImperativeAPI,
  tile: Tile,
  source: string,
): Promise<"ok" | "empty" | "syntax" | "unavailable"> {
  const built = await mermaidSkeletons(source);
  if ("error" in built) return built.error;
  const made = convertToExcalidrawElements(built.skeletons as never, { regenerateIds: false });
  // Free texts keep their place in Mermaid's layout, measured anew in the canvas's font.
  const texts = new Map(built.texts.map((p) => [p.id, p]));
  const fitted = made.map((e) => {
    const p = texts.get(e.id);
    if (!p) return e;
    const x = p.align === "center" ? p.x + p.w / 2 - e.width / 2 : p.align === "right" ? p.x + p.w - e.width : p.x;
    return { ...e, x, y: p.y + p.h / 2 - e.height / 2 };
  });
  if (!fitted.length) return "empty";
  const left = Math.min(...fitted.map((e) => e.x)),
    top = Math.min(...fitted.map((e) => e.y));
  const placed = fitted.map((e) => ({ ...e, x: e.x - left + tile.x + tile.width + 80, y: e.y - top + tile.y }));
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...placed],
    appState: { selectedElementIds: Object.fromEntries(placed.map((e) => [e.id, true as const])) },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  return "ok";
}

function MermaidTile({
  source,
  editable,
  write,
  shapes,
}: {
  source: string;
  editable: boolean;
  write: (source: string) => void;
  shapes?: (source: string) => Promise<"ok" | "empty" | "syntax" | "unavailable">;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false),
    [draft, setDraft] = useState(source),
    [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!editing) setDraft(source);
  }, [source, editing]);
  const [converting, setConverting] = useState(false);
  const convert = () => {
    setProblem(null);
    setConverting(true);
    void shapes?.(source)
      .then(
        (r) => {
          if (r !== "ok")
            setProblem(
              t(
                r === "empty"
                  ? "creative.canvasPreview.shapesNot"
                  : r === "syntax"
                    ? "creative.canvasPreview.shapesFailed"
                    : "creative.canvasPreview.shapesUnavailable",
              ),
            );
        },
        () => setProblem(t("creative.canvasPreview.shapesUnavailable")),
      )
      .finally(() => setConverting(false));
  };
  return (
    <div className="flex h-full flex-col gap-1 p-2">
      {editable && (
        <div className="flex flex-wrap gap-1 text-xs">
          <button
            type="button"
            className="rounded border px-2"
            onClick={() => {
              if (editing) write(draft);
              setEditing((v) => !v);
            }}
          >
            {t(editing ? "creative.canvasPreview.done" : "creative.canvasPreview.editDiagram")}
          </button>
          {shapes && !editing && (
            <button
              type="button"
              className="rounded border px-2 disabled:opacity-60"
              disabled={converting}
              onClick={convert}
            >
              {t("creative.canvasPreview.toShapes")}
            </button>
          )}
        </div>
      )}
      {problem && (
        <p role="status" className="text-xs text-amber-800">
          {problem}
        </p>
      )}
      {editing ? (
        <textarea
          className="creative-tile block min-h-0 flex-1 resize-none rounded border p-1 font-mono text-xs"
          rows={Math.max(6, draft.split("\n").length + 1)}
          value={draft}
          maxLength={50000}
          onChange={(e) => setDraft(e.target.value)}
        />
      ) : (
        <div className="creative-tile min-h-0 flex-1 overflow-auto">
          <MermaidPreview source={source} title="" delay={300} />
        </div>
      )}
    </div>
  );
}
