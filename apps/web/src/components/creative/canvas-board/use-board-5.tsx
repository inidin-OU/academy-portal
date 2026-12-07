"use client";

import { WorkspaceIcon, type WorkspaceIconName } from "@/components/mentoring/icons";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { saveCanvasVersion } from "../canvas-submit";
import { CanvasStates } from "../canvas-states";
import { CanvasAssistant } from "../canvas-assistant";
import { Sheets } from "./sheets";
import type { Part1 } from "./use-board-1";
import type { Part2 } from "./use-board-2";
import type { Part3 } from "./use-board-3";
import type { Part4 } from "./use-board-4";

/** The board's hooks and actions, part 5 of 5. */
export function useBoardPart5(c: Part1 & Part2 & Part3 & Part4) {
  const {
    token,
    spaceId,
    artifactId,
    own,
    sheetsOpen,
    setSheetsOpen,
    assisting,
    setAssisting,
    keeping,
    statesOpen,
    setStatesOpen,
    keptCount,
    naming,
    setNaming,
    ready,
    writable,
    t,
    buildAnswer,
    placeBuilt,
    assistantOff,
    keep,
  } = c;
  const toggleKeep = () => {
    setNaming((v) => (v === null ? "" : null));
    setStatesOpen(false);
    setSheetsOpen(false);
    setAssisting(false);
  };
  const toggleSheets = () => {
    setSheetsOpen((v) => !v);
    setStatesOpen(false);
    setNaming(null);
    setAssisting(false);
  };
  const toggleAssistant = () => {
    setAssisting((v) => !v);
    setStatesOpen(false);
    setSheetsOpen(false);
    setNaming(null);
  };
  /** A button of the dock: its icon and label, whether it is pressed, its action, and when it is off, why. */
  const dockButton = ({
    icon,
    label,
    pressed,
    onClick,
    disabled = false,
    why,
  }: {
    icon: WorkspaceIconName;
    label: string;
    pressed: boolean;
    onClick: () => void;
    disabled?: boolean;
    why?: string | null;
  }) => (
    <button
      type="button"
      title={why ? `${label}: ${why}` : label}
      aria-label={why ? `${label}: ${why}` : label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`flex size-10 items-center justify-center rounded-xl transition disabled:opacity-50 ${pressed ? "bg-slate-100 text-teal-700 dark:bg-slate-800 dark:text-teal-300" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}
    >
      <WorkspaceIcon name={icon} className="size-[18px]" />
    </button>
  );
  const popovers = (canvas: ExcalidrawImperativeAPI) => (
    <>
      {assisting && !assistantOff && (
        <CanvasAssistant
          token={token}
          spaceId={spaceId}
          artifactId={artifactId}
          canvas={canvas}
          build={buildAnswer}
          place={placeBuilt}
          close={() => setAssisting(false)}
        />
      )}
      {naming !== null && (
        <form
          className="w-72 space-y-2 rounded-md border border-[#ececf4] bg-[#f6f6f9] p-2 text-[13px] shadow-lg dark:border-[#2e2d39] dark:bg-[#232329]"
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") setNaming(null);
          }}
          onSubmit={(e) => {
            e.preventDefault();
            void keep(naming);
          }}
        >
          <label className="block text-xs text-slate-600 dark:text-slate-300">
            {t("creative.canvasPreview.stateName")}
            <input
              autoFocus
              maxLength={200}
              value={naming}
              onChange={(e) => setNaming(e.target.value)}
              placeholder={t("creative.canvasPreview.stateNameHint")}
              className="mt-1 block w-full rounded border border-slate-300 bg-white px-2 py-1 text-[13px] dark:border-slate-600 dark:bg-slate-900"
            />
          </label>
          <p className="text-xs text-slate-500">{t("creative.canvasPreview.keepHint")}</p>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={keeping}
              className="rounded-md bg-teal-600 px-3 py-1 text-xs text-white disabled:opacity-60"
            >
              {t("creative.canvasPreview.keep")}
            </button>
            <button type="button" className="text-xs text-slate-500 underline" onClick={() => setNaming(null)}>
              {t("creative.canvasPreview.cancel")}
            </button>
          </div>
        </form>
      )}
      {statesOpen && (
        <CanvasStates
          key={keptCount}
          token={token}
          spaceId={spaceId}
          artifactId={artifactId}
          canvas={canvas}
          writable={own && writable}
          keep={(label) => saveCanvasVersion(token, spaceId, artifactId, ready, { label })}
          close={() => setStatesOpen(false)}
        />
      )}
      {sheetsOpen && <Sheets api={canvas} close={() => setSheetsOpen(false)} />}
    </>
  );

  return { toggleKeep, toggleSheets, toggleAssistant, dockButton, popovers };
}

export type Part5 = ReturnType<typeof useBoardPart5>;
