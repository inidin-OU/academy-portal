"use client";
import "@excalidraw/excalidraw/index.css";
import "../whiteboard/whiteboard.css";
import { useEffect, useRef, useState } from "react";
import { CaptureUpdateAction, Excalidraw, MainMenu } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState, BinaryFileData } from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import {
  boardCanonical,
  creativeToolOf,
  type CreativeBoardChange,
  type CreativeBoardElement,
  type CreativeBoardScene,
} from "@academy/contracts";
import { ToolTile, type ToolPlace } from "./canvas-tools";
import { useI18n, type Locale } from "@/lib/i18n";
window.EXCALIDRAW_ASSET_PATH = "/excalidraw/";
const LANG: Record<Locale, string> = { en: "en", de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT", et: "et-EE" };
/** tall: the board being worked on takes the height of the window; previews stay compact. */
/** tools: the canvas (ADR 0093) draws its tool tiles and hands its API to the palette around it; onFiles takes pasted files, onElements pasted parts it wants to copy itself. */
export default function CreativeBoardCanvas({
  scene,
  editable,
  name,
  onChange,
  tall = false,
  tools = false,
  onApi,
  onFiles,
  onElements,
  className,
  place,
}: {
  scene: CreativeBoardScene;
  editable: boolean;
  name: string;
  onChange?: (e: CreativeBoardElement[], f: CreativeBoardChange["files"]) => void;
  tall?: boolean;
  tools?: boolean;
  onApi?: (api: ExcalidrawImperativeAPI) => void;
  className?: string;
  place?: ToolPlace;
  onFiles?: (files: File[]) => void;
  onElements?: (elements: Record<string, unknown>[]) => boolean;
}) {
  const { locale } = useI18n(),
    [canvas, setCanvas] = useState<ExcalidrawImperativeAPI | null>(null);
  const initial = useRef<ExcalidrawInitialDataState>({
    elements: scene.elements as unknown as OrderedExcalidrawElement[],
    files: scene.files as unknown as ExcalidrawInitialDataState["files"],
    appState: { viewBackgroundColor: "#ffffff" },
    scrollToContent: true,
  });
  const active = useRef(false),
    applying = useRef(false),
    latest = useRef(scene),
    last = useRef(boardCanonical(scene.elements)),
    change = useRef(onChange);
  const known = useRef(new Map(scene.elements.map((e) => [e.id, boardCanonical(e)])));
  const shownFiles = useRef(new Set(Object.keys(scene.files)));
  useEffect(() => {
    if (canvas) onApi?.(canvas);
  }, [canvas, onApi]);
  change.current = onChange;
  latest.current = scene;
  const apply = () => {
    if (!canvas || active.current || canvas.getAppState().editingTextElement || canvas.getAppState().resizingElement)
      return;
    const next = latest.current,
      signature = boardCanonical(next.elements);
    // Pictures fetched later (files of the draft) are handed to the canvas as they arrive.
    const fresh = Object.values(next.files).filter((f) => !shownFiles.current.has(f.id));
    if (fresh.length) {
      fresh.forEach((f) => shownFiles.current.add(f.id));
      canvas.addFiles(fresh as unknown as BinaryFileData[]);
    }
    if (signature === last.current) return;
    applying.current = true;
    last.current = signature;
    known.current = new Map(next.elements.map((e) => [e.id, boardCanonical(e)]));
    canvas.addFiles(Object.values(next.files) as unknown as BinaryFileData[]);
    canvas.updateScene({
      elements: next.elements as unknown as OrderedExcalidrawElement[],
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    applying.current = false;
  };
  useEffect(() => {
    apply();
  });
  // Hidden room sections keep the board mounted: redraw when it is shown or resized again.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!canvas || !box.current) return;
    const observer = new ResizeObserver(() => canvas.refresh());
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [canvas]);
  return (
    <div
      ref={box}
      className={`${className ?? (tall ? "h-[max(32rem,calc(100dvh-14rem))]" : "h-[520px]")} min-w-0 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 ${tools ? "creative-canvas" : ""}`}
      data-testid="creative-board"
      onPointerDownCapture={() => {
        active.current = true;
      }}
      onPointerUpCapture={() => {
        active.current = false;
        setTimeout(apply, 0);
      }}
      onPointerCancelCapture={() => {
        active.current = false;
        setTimeout(apply, 0);
      }}
    >
      <Excalidraw
        excalidrawAPI={setCanvas}
        initialData={initial.current}
        name={name}
        langCode={LANG[locale]}
        viewModeEnabled={!editable}
        aiEnabled={false}
        // Pasted files go to the canvas's own tiles (ADR 0099) instead of Excalidraw's pictures.
        // Pasted parts of another canvas whose tiles show files are copied by the canvas around (ADR 0103).
        onPaste={
          onFiles || onElements
            ? (data, event) => {
                const files = [...(event?.clipboardData?.files ?? [])];
                if (files.length && onFiles) {
                  onFiles(files);
                  return false;
                }
                if (
                  onElements &&
                  data.elements?.length &&
                  onElements(data.elements as unknown as Record<string, unknown>[])
                )
                  return false;
                return true;
              }
            : undefined
        }
        validateEmbeddable={tools ? (link: string) => !!creativeToolOf(link) : false}
        renderEmbeddable={
          tools
            ? (element) =>
                creativeToolOf(element.link) ? (
                  <ToolTile element={element} api={canvas} editable={editable} place={place} />
                ) : null
            : undefined
        }
        onChange={(elements, _state, files) => {
          const signature = boardCanonical(elements);
          if (signature === last.current) return;
          last.current = signature;
          if (applying.current || !editable) return;
          // Links and outside embeds are not part of the private board format; tools keep their link.
          const safe = elements.map((e) => ({
            ...e,
            link: tools && e.type === "embeddable" && creativeToolOf(e.link) ? e.link : null,
          })) as unknown as CreativeBoardElement[];
          const changed = safe.filter((e) => known.current.get(e.id) !== boardCanonical(e));
          known.current = new Map(safe.map((e) => [e.id, boardCanonical(e)]));
          change.current?.(changed, files as unknown as CreativeBoardChange["files"]);
        }}
        UIOptions={{
          tools: { image: !tools },
          canvasActions: {
            saveToActiveFile: false,
            loadScene: false,
            export: false,
            saveAsImage: true,
            toggleTheme: false,
            changeViewBackgroundColor: false,
          },
        }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.SaveAsImage />
          {editable && <MainMenu.DefaultItems.ClearCanvas />}
        </MainMenu>
      </Excalidraw>
    </div>
  );
}
