"use client";

import "@excalidraw/excalidraw/index.css";
import "./whiteboard.css";
import { useEffect, useMemo, useRef } from "react";
import { CaptureUpdateAction, Excalidraw, reconcileElements } from "@excalidraw/excalidraw";
import type {
  AppState,
  BinaryFileData,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement, OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BoardUpdate, WhiteboardScene } from "@academy/contracts";
import { useI18n, type Locale } from "@/lib/i18n";

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string | string[];
  }
}
// Fonts come from our own server (scripts/copy-excalidraw.mjs), not from a CDN.
window.EXCALIDRAW_ASSET_PATH = "/excalidraw/";

const LANG: Record<Locale, string> = { en: "en", de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT", et: "et-EE" };

/** How often strokes go out while drawing: often enough to look live, rarely enough to stay light. */
const SEND_EVERY_MS = 120;

/** The whiteboard's data connection in a live room (data messages through the media server). */
export interface BoardChannel {
  send: (update: BoardUpdate, to?: string[]) => void;
  /** Returns a function that stops listening. */
  subscribe: (onUpdate: (update: BoardUpdate, from: string) => void, onJoined: (userId: string) => void) => () => void;
}

/**
 * A whiteboard drawn on live. Whoever may draw sends what changed (deleted elements too, so
 * erasing travels) and new pictures; everyone merges incoming changes by element version,
 * as Excalidraw's own collaboration does, so simultaneous drawing in a breakout room works.
 * Someone who comes in later gets the whole board from the people drawing.
 * Nothing goes to excalidraw.com.
 */
export default function LiveBoard({
  whiteboardId,
  scene,
  editable,
  name,
  channel,
  onSave,
}: {
  whiteboardId: string;
  scene: WhiteboardScene;
  editable: boolean;
  name: string;
  channel: BoardChannel;
  /** Called with the board as it is now (without deleted elements), for saving. */
  onSave?: (scene: WhiteboardScene) => void;
}) {
  const { locale } = useI18n();
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  /** Version of each element as last sent or received: only newer ones go out. */
  const known = useRef(new Map<string, number>());
  const sentFiles = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editableRef = useRef(editable);
  editableRef.current = editable;

  const initialData = useMemo<ExcalidrawInitialDataState>(
    () => ({
      elements: scene.elements as unknown as ExcalidrawElement[],
      appState: { ...(scene.appState as Partial<AppState>), viewModeEnabled: !editable },
      files: scene.files as unknown as BinaryFiles,
      scrollToContent: true,
    }),
    // The board as it opened; later changes arrive through Excalidraw and the channel.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Excalidraw reads initialData only when it mounts, so a new scene or mode must not rebuild it.
    [],
  );
  useEffect(() => {
    for (const e of scene.elements) known.current.set(String(e.id), Number(e.version ?? 0));
    for (const id of Object.keys(scene.files)) sentFiles.current.add(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only the opening scene counts as known; later elements are recorded as they are sent or received.
  }, []);

  useEffect(() => {
    api.current?.updateScene({ appState: { viewModeEnabled: !editable } });
  }, [editable]);

  const everything = (): BoardUpdate | null => {
    const a = api.current;
    if (!a) return null;
    return {
      whiteboardId,
      elements: a.getSceneElementsIncludingDeleted() as unknown as Record<string, unknown>[],
      files: a.getFiles() as unknown as BoardUpdate["files"],
      full: true,
    };
  };

  // Changes from others; the whole board for those who come in after us.
  useEffect(
    () =>
      channel.subscribe(
        (update) => {
          const a = api.current;
          if (!a || update.whiteboardId !== whiteboardId) return;
          const files = Object.values(update.files) as unknown as BinaryFileData[];
          if (files.length) a.addFiles(files);
          for (const id of Object.keys(update.files)) sentFiles.current.add(id);
          const merged = reconcileElements(
            a.getSceneElementsIncludingDeleted() as OrderedExcalidrawElement[],
            update.elements as unknown as Parameters<typeof reconcileElements>[1],
            a.getAppState(),
          );
          for (const e of update.elements)
            known.current.set(String(e.id), Math.max(known.current.get(String(e.id)) ?? 0, Number(e.version ?? 0)));
          a.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER });
        },
        (userId) => {
          if (!editableRef.current) return;
          const all = everything();
          if (all) channel.send(all, [userId]);
        },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `everything` is new each render but reads only the API ref and `whiteboardId` (listed), so listing it would only unsubscribe and subscribe again on every render.
    [channel, whiteboardId],
  );

  // The drawing surface takes part in the session's recording.
  const markForRecording = () =>
    document.querySelector(`[data-board="${whiteboardId}"] canvas.static`)?.setAttribute("data-stage", "content");
  useEffect(() => {
    const t = setTimeout(markForRecording, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Marks the canvas once after it mounts; every flush marks it again with the current board.
  }, []);

  const flush = () => {
    timer.current = null;
    markForRecording();
    const a = api.current;
    if (!a || !editableRef.current) return;
    const changed = a.getSceneElementsIncludingDeleted().filter((e) => (known.current.get(e.id) ?? -1) < e.version);
    const files = a.getFiles();
    const newFiles = Object.fromEntries(Object.entries(files).filter(([id]) => !sentFiles.current.has(id)));
    if (!changed.length && !Object.keys(newFiles).length) return;
    for (const e of changed) known.current.set(e.id, e.version);
    for (const id of Object.keys(newFiles)) sentFiles.current.add(id);
    channel.send({
      whiteboardId,
      elements: changed as unknown as Record<string, unknown>[],
      files: newFiles as unknown as BoardUpdate["files"],
    });
    if (onSave) {
      const live = a.getSceneElements();
      const used = new Set<string>(live.flatMap((e) => (e.type === "image" && e.fileId ? [e.fileId] : [])));
      onSave({
        elements: live as unknown as Record<string, unknown>[],
        appState: { viewBackgroundColor: a.getAppState().viewBackgroundColor },
        files: Object.fromEntries(
          Object.entries(files).filter(([id]) => used.has(id)),
        ) as unknown as WhiteboardScene["files"],
      });
    }
  };

  return (
    <div className="size-full" data-board={whiteboardId}>
      <Excalidraw
        excalidrawAPI={(a) => (api.current = a)}
        initialData={initialData}
        onChange={() => {
          if (editableRef.current && !timer.current) timer.current = setTimeout(flush, SEND_EVERY_MS);
        }}
        name={name}
        langCode={LANG[locale]}
        aiEnabled={false}
        validateEmbeddable={false}
        UIOptions={{
          canvasActions: {
            saveToActiveFile: false,
            loadScene: false,
            export: false,
            saveAsImage: true,
            toggleTheme: false,
          },
        }}
      />
    </div>
  );
}
