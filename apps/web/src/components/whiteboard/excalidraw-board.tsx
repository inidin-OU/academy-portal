"use client";

import { AiFileBadge } from "@/components/ai-upload";
import "@excalidraw/excalidraw/index.css";
import "./whiteboard.css";
import { useMemo, useRef } from "react";
import { Excalidraw, MainMenu, WelcomeScreen, hashElementsVersion } from "@excalidraw/excalidraw";
import type { AppState, BinaryFiles, ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement, OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { WhiteboardScene } from "@academy/contracts";
import { useI18n, type Locale } from "@/lib/i18n";
import { useFullscreen, usePageFill, ViewModeButtons } from "@/components/view-modes";

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string | string[];
  }
}
// Fonts come from our own server (scripts/copy-excalidraw.mjs), not from a CDN.
window.EXCALIDRAW_ASSET_PATH = "/excalidraw/";

const LANG: Record<Locale, string> = { en: "en", de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT", et: "et-EE" };

/** The parts of the view a board keeps; the rest (zoom, selection, open menus) is per visit. */
const keptState = (s: AppState) => ({
  viewBackgroundColor: s.viewBackgroundColor,
  gridModeEnabled: s.gridModeEnabled,
  gridSize: s.gridSize,
  gridStep: s.gridStep,
  theme: s.theme,
});

const fingerprint = (elements: readonly ExcalidrawElement[], appState: Record<string, unknown>, files: object) =>
  `${hashElementsVersion(elements)}|${JSON.stringify(appState)}|${Object.keys(files).length}`;

/**
 * Excalidraw on a board of ours. Reports the scene whenever its content changes (not on every
 * pointer move); saving is up to the page. `readOnly` shows the board to learners: they can move
 * around and zoom, not change it. Everything that talks to excalidraw.com stays off: no
 * collaboration, no AI, no web embeds, no library browser (whiteboard.css).
 */
export default function ExcalidrawBoard({
  scene,
  name,
  onSceneChange,
  readOnly = false,
}: {
  scene: WhiteboardScene;
  name: string;
  onSceneChange?: (scene: WhiteboardScene) => void;
  readOnly?: boolean;
}) {
  const { t, locale } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const [fullscreen, toggleFullscreen] = useFullscreen(box);
  const [filled, togglePageFill] = usePageFill();
  const initialData = useMemo<ExcalidrawInitialDataState>(
    () => ({
      elements: scene.elements as unknown as ExcalidrawElement[],
      appState: scene.appState as Partial<AppState>,
      files: scene.files as unknown as BinaryFiles,
      scrollToContent: true,
    }),
    // The scene the board opened with; later changes come from Excalidraw itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Excalidraw reads initialData only when it mounts; the scene the parent passes back after each edit must not rebuild it.
    [],
  );
  // Excalidraw reports the opened scene once (with its defaults filled in): that is the baseline, not a change.
  const last = useRef<string | null>(null);

  const change = (elements: readonly OrderedExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
    if (readOnly || !onSceneChange) return;
    const live = elements.filter((e) => !e.isDeleted);
    const used = new Set<string>(live.flatMap((e) => (e.type === "image" && e.fileId ? [e.fileId] : [])));
    const keptFiles = Object.fromEntries(Object.entries(files).filter(([id]) => used.has(id)));
    const kept = keptState(appState);
    const now = fingerprint(live, kept, keptFiles);
    const first = last.current === null;
    if (now === last.current) return;
    last.current = now;
    if (first) return;
    onSceneChange({
      elements: live as unknown as Record<string, unknown>[],
      appState: kept,
      files: keptFiles as unknown as WhiteboardScene["files"],
    });
  };

  return (
    <div ref={box} className={`@container bg-white ${filled ? "fixed inset-0 z-50" : "relative h-full w-full"}`}>
      {/* A picture a model made stays marked on its board, wherever the board is shown (ADR 0320). */}
      {Object.values(scene.files).some((f) => f.ai === true) && (
        <AiFileBadge
          ai
          label={t("common.aiUpload.holdsPictures")}
          className="absolute bottom-2 left-1/2 z-10 -translate-x-1/2"
        />
      )}
      <Excalidraw
        initialData={initialData}
        onChange={change}
        name={name}
        langCode={LANG[locale]}
        viewModeEnabled={readOnly}
        aiEnabled={false}
        validateEmbeddable={false}
        UIOptions={{
          canvasActions: readOnly
            ? {
                saveToActiveFile: false,
                loadScene: false,
                export: false,
                clearCanvas: false,
                changeViewBackgroundColor: false,
                saveAsImage: true,
                toggleTheme: true,
              }
            : {
                saveToActiveFile: false,
                loadScene: true,
                export: { saveFileToDisk: true },
                saveAsImage: true,
                toggleTheme: true,
              },
        }}
      >
        {readOnly ? (
          <MainMenu>
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.ToggleTheme />
          </MainMenu>
        ) : (
          <MainMenu>
            <MainMenu.DefaultItems.LoadScene />
            <MainMenu.DefaultItems.Export />
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.SearchMenu />
            <MainMenu.DefaultItems.ClearCanvas />
            <MainMenu.Separator />
            <MainMenu.DefaultItems.ToggleTheme />
            <MainMenu.DefaultItems.ChangeCanvasBackground />
          </MainMenu>
        )}
        {!readOnly && (
          <WelcomeScreen>
            <WelcomeScreen.Hints.MenuHint />
            <WelcomeScreen.Hints.ToolbarHint />
            <WelcomeScreen.Center>
              <WelcomeScreen.Center.Heading>{t("whiteboard.editor.welcome")}</WelcomeScreen.Center.Heading>
            </WelcomeScreen.Center>
          </WelcomeScreen>
        )}
      </Excalidraw>
      {/* Over the canvas, top right: Excalidraw leaves that corner free (its library button is hidden).
          On narrow boards its toolbar takes the whole top, so they sit above its bottom bar. */}
      <div className="absolute top-3 right-3 z-10 flex gap-1.5 @max-[32rem]:top-auto @max-[32rem]:bottom-[4.5rem]">
        <ViewModeButtons
          filled={filled}
          fullscreen={fullscreen}
          toggleFill={togglePageFill}
          toggleFullscreen={toggleFullscreen}
        />
      </div>
    </div>
  );
}
