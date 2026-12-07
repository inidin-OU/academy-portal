"use client";

/** The canvas's sheets: jump to one, or see the whole canvas. */
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useI18n } from "@/lib/i18n";

/** The canvas's sheets (frames), to jump to one, and the whole canvas at a glance. */
export function Sheets({ api, close }: { api: ExcalidrawImperativeAPI; close: () => void }) {
  const { t } = useI18n();
  const sheets = api.getSceneElements().filter((e) => e.type === "frame");
  const go = (target?: (typeof sheets)[number]) => {
    api.scrollToContent(target ?? api.getSceneElements(), {
      fitToViewport: true,
      viewportZoomFactor: 0.9,
      animate: true,
    });
    close();
  };
  return (
    <ul className="max-h-72 w-56 overflow-auto rounded-md border border-[#ececf4] bg-[#f6f6f9] p-1 text-[13px] shadow-lg dark:border-[#2e2d39] dark:bg-[#232329]">
      <li>
        <button
          type="button"
          className="w-full rounded px-2 py-1 text-left font-medium hover:bg-[#e0dfff] dark:hover:bg-[#31303b]"
          onClick={() => go()}
        >
          {t("creative.canvasPreview.wholeCanvas")}
        </button>
      </li>
      {!sheets.length && <li className="px-2 py-1 text-slate-500">{t("creative.canvasPreview.noSheets")}</li>}
      {sheets.map((f) => (
        <li key={f.id}>
          <button
            type="button"
            className="w-full truncate rounded px-2 py-1 text-left hover:bg-[#e0dfff] dark:hover:bg-[#31303b]"
            onClick={() => go(f)}
          >
            {(f as { name?: string | null }).name || t("creative.canvasPreview.unnamedSheet")}
          </button>
        </li>
      ))}
    </ul>
  );
}
