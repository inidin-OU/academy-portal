"use client";

/** The board's parts: the palette, the notices, the menus and bars over the canvas, and the dock. */
import { createPortal } from "react-dom";
import { SubmitFromCanvas } from "../canvas-submit";
import { CanvasIcon } from "../canvas-icons";
import { TemplatePicker } from "../canvas-template-picker";
import { DRAG, ICON, PALETTE, TEXT_BUTTON } from "./helpers";
import type { CanvasBoardView } from "./use-board";

/** The palette beside the canvas: each tool to drag or click onto it. */
export function BoardPalette({ b }: { b: CanvasBoardView }) {
  const { writable, add, t } = b;
  return (
    <>
      {writable && (
        <aside
          className="thin-scroll flex w-12 shrink-0 flex-col items-center gap-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-950"
          aria-label={t("creative.canvasPreview.palette")}
        >
          {PALETTE.map((item) => (
            <button
              key={item}
              type="button"
              draggable={item !== "image"}
              title={t(`creative.canvasPreview.tools.${item}`)}
              aria-label={t(`creative.canvasPreview.tools.${item}`)}
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG, item);
                e.dataTransfer.effectAllowed = "copy";
              }}
              onClick={() => void add(item)}
              className="flex size-10 shrink-0 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 hover:text-teal-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-teal-300"
            >
              <CanvasIcon name={ICON[item]} className="size-[18px]" />
            </button>
          ))}
        </aside>
      )}
    </>
  );
}

/** Notices over the canvas: blocked or invalid, a notice, a file problem, a live problem. */
export function BoardNotices({ b }: { b: CanvasBoardView }) {
  const { state, setEpoch, fileProblem, notice, t } = b;
  return (
    <>
      {state && ["invalid", "blocked"].includes(state.status) && (
        <div
          role="alert"
          className="absolute inset-x-4 top-4 z-50 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 shadow"
        >
          <span className="min-w-0 flex-1">
            {t(state.status === "blocked" ? "creative.canvasPreview.blocked" : "creative.canvasPreview.invalid")}
            {state.problem ? ` (${state.problem})` : ""}
          </span>
          <button
            type="button"
            className="rounded-lg border border-amber-400 bg-white px-3 py-1 font-medium"
            onClick={() => setEpoch((n) => n + 1)}
          >
            {t("creative.canvasPreview.reload")}
          </button>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="absolute inset-x-4 top-4 z-40 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 shadow"
        >
          {notice}
        </div>
      )}
      {fileProblem && (
        <div
          role="status"
          className="absolute inset-x-4 top-4 z-40 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 shadow"
        >
          {fileProblem}
        </div>
      )}
      {state?.problem && state.status === "live" && (
        <div
          role="status"
          className="absolute inset-x-4 top-4 z-40 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 shadow"
        >
          {t("creative.canvasPreview.pictureFailed")} ({state.problem})
        </div>
      )}
    </>
  );
}

/** The right-click tools, handing in, and the bar for the selected parts. */
export function BoardMenus({ b }: { b: CanvasBoardView }) {
  const {
    token,
    spaceId,
    artifactId,
    targets,
    own,
    api,
    selected,
    submitting,
    setSubmitting,
    menu,
    setMenu,
    copyOpen,
    setCopyOpen,
    setNotice,
    ready,
    writable,
    add,
    t,
    copyTo,
    startSubmit,
  } = b;
  return (
    <>
      {menu && (
        <ul
          role="menu"
          className="absolute z-50 w-56 rounded-md border border-[#ececf4] bg-[#f6f6f9] p-1 text-[13px] text-[#1b1b1f] shadow-[0_8px_24px_rgba(0,0,0,0.12)] dark:border-[#2e2d39] dark:bg-[#232329] dark:text-[#e3e3e8]"
          style={{ left: menu.x, top: menu.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {PALETTE.map((item) => (
            <li key={item}>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-[#e0dfff] dark:hover:bg-[#31303b]"
                onClick={() => {
                  const at = menu.scene;
                  setMenu(null);
                  void add(item, at);
                }}
              >
                <CanvasIcon name={ICON[item]} className="size-4 shrink-0 text-slate-600 dark:text-slate-300" />
                {t(`creative.canvasPreview.tools.${item}`)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {submitting && (
        <SubmitFromCanvas
          token={token}
          spaceId={spaceId}
          artifactId={artifactId}
          elementIds={submitting.elementIds}
          title={submitting.title}
          ready={ready}
          close={() => setSubmitting(null)}
          done={(message) => {
            setSubmitting(null);
            setNotice(message);
          }}
        />
      )}
      {api && selected > 0 && (targets.length > 0 || (own && writable)) && !submitting && (
        <div className="absolute right-2 bottom-24 z-40 flex flex-col items-end gap-1">
          {copyOpen && (
            <ul className="max-h-72 w-64 overflow-auto rounded-md border border-[#ececf4] bg-[#f6f6f9] p-1 text-[13px] shadow-lg dark:border-[#2e2d39] dark:bg-[#232329]">
              {targets.map((target) => (
                <li key={target.id}>
                  <button
                    type="button"
                    className="w-full truncate rounded px-2 py-1 text-left hover:bg-[#e0dfff] dark:hover:bg-[#31303b]"
                    onClick={() => void copyTo(target)}
                  >
                    {target.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-1">
            {own && writable && (
              <button
                type="button"
                className="rounded-md border border-teal-600 bg-teal-600 px-3 py-1 text-xs text-white shadow"
                onClick={startSubmit}
              >
                {t("creative.canvasPreview.submit")}
              </button>
            )}
            {targets.length > 0 && (
              <button
                type="button"
                className="rounded-md border border-[#ececf4] bg-white px-3 py-1 text-xs shadow dark:border-[#2e2d39] dark:bg-[#232329]"
                aria-expanded={copyOpen}
                onClick={() => setCopyOpen((v) => !v)}
              >
                {t("creative.canvasPreview.copyTo")}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** The dock beside the room and its popovers, and the template picker. */
export function BoardDock({ b }: { b: CanvasBoardView }) {
  const {
    own,
    sheetsOpen,
    api,
    assisting,
    picking,
    setPicking,
    keeping,
    statesOpen,
    naming,
    dock,
    writable,
    t,
    placeTemplate,
    assistantOff,
    toggleStates,
    toggleKeep,
    toggleSheets,
    toggleAssistant,
    dockButton,
    popovers,
  } = b;
  return (
    <>
      {api &&
        (dock ? (
          // In the room, states, keeping and sheets sit at the foot of the bar on the right (ADR 0117).
          createPortal(
            <div className="relative flex flex-col gap-1 border-t border-slate-200 pt-1 dark:border-slate-800">
              {writable &&
                dockButton({
                  icon: "sparkle",
                  label: t("creative.canvasPreview.assistant"),
                  pressed: assisting,
                  onClick: toggleAssistant,
                  disabled: !!assistantOff,
                  why: assistantOff,
                })}
              {own &&
                dockButton({
                  icon: "list",
                  label: t("creative.canvasPreview.states"),
                  pressed: statesOpen,
                  onClick: toggleStates,
                })}
              {own &&
                writable &&
                dockButton({
                  icon: "flag",
                  label: t("creative.canvasPreview.keep"),
                  pressed: naming !== null,
                  onClick: toggleKeep,
                  disabled: keeping,
                })}
              {dockButton({
                icon: "gallery",
                label: t("creative.canvasPreview.sheets"),
                pressed: sheetsOpen,
                onClick: toggleSheets,
              })}
              <div className="absolute right-full bottom-0 z-[80] mr-2 flex flex-col items-end gap-1">
                {popovers(api)}
              </div>
            </div>,
            dock,
          )
        ) : (
          <div className="absolute right-2 bottom-12 z-40 flex flex-col items-end gap-1">
            <div className="flex gap-1">
              {writable && (
                <button
                  type="button"
                  className={TEXT_BUTTON + " disabled:opacity-50"}
                  disabled={!!assistantOff}
                  title={assistantOff ?? undefined}
                  aria-expanded={assisting}
                  onClick={toggleAssistant}
                >
                  ✦ {t("creative.canvasPreview.assistant")}
                </button>
              )}
              {own && (
                <button type="button" className={TEXT_BUTTON} aria-expanded={statesOpen} onClick={toggleStates}>
                  {t("creative.canvasPreview.states")}
                </button>
              )}
              {own && writable && (
                <button
                  type="button"
                  disabled={keeping}
                  title={t("creative.canvasPreview.keepHint")}
                  className={TEXT_BUTTON + " disabled:opacity-60"}
                  aria-expanded={naming !== null}
                  onClick={toggleKeep}
                >
                  {t("creative.canvasPreview.keep")}
                </button>
              )}
              <button type="button" className={TEXT_BUTTON} aria-expanded={sheetsOpen} onClick={toggleSheets}>
                {t("creative.canvasPreview.sheets")}
              </button>
            </div>
            {popovers(api)}
          </div>
        ))}
      {picking && (
        <TemplatePicker
          close={() => setPicking(null)}
          choose={(tpl) => {
            const at = picking;
            setPicking(null);
            void placeTemplate(tpl, at);
          }}
        />
      )}
    </>
  );
}
