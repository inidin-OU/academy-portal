"use client";
import { AiUploadCheck } from "@/components/ai-upload";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { saveBlob } from "@/lib/api";
import { type ToolPlace, MAX_FILE_BYTES, uploadBoardFile, uploadProblem, useBoardFile } from "./canvas-file-base";
import { FileView } from "./canvas-file-views";

export {
  type ToolPlace,
  MAX_FILE_BYTES,
  type BoardFile,
  uploadBoardFile,
  uploadProblem,
  fileKindOf,
  PICTURE_TYPES,
  fileTileSize,
} from "./canvas-file-base";
export { PictureTile, NOTE_COLORS, NoteTile } from "./canvas-picture-tiles";

/**
 * Tiles that hold files of the board (ADR 0099): a file shown as it is, a picture with marks, and
 * a sticky note. Being tiles, they stack with the other tiles in the order the canvas gives them.
 */

// ── A file, shown as it is ───────────────────────────────────────────────

export function FileTile({
  data,
  editable,
  place,
  write,
}: {
  data: Record<string, unknown>;
  editable: boolean;
  place?: ToolPlace;
  write: (v: Record<string, unknown>) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [ai, setAi] = useState(false);
  const assetId = typeof data.assetId === "string" ? data.assetId : null,
    name = typeof data.name === "string" ? data.name : "";
  const { file, failed } = useBoardFile(place, assetId, name);
  const upload = async (picked: File | undefined) => {
    if (!picked || !place) return;
    if (picked.size > MAX_FILE_BYTES) {
      setError(t("creative.canvasPreview.tooLarge", { name: picked.name }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      write({ ...(await uploadBoardFile(place, picked, ai)) });
    } catch (e) {
      setError(uploadProblem(e, picked.name, t));
    } finally {
      setBusy(false);
    }
  };
  const download = () => {
    if (file) saveBlob(file.blob, name || "file");
  };
  if (!assetId)
    return (
      <div className="flex h-full flex-col gap-2 p-3 text-sm">
        {editable ? (
          <label className="flex flex-1 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 text-slate-500">
            <span className="text-3xl">📎</span>
            {busy ? t("creative.canvasPreview.uploading") : t("creative.canvasPreview.pickFile")}
            <input
              type="file"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                void upload(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        ) : (
          <p className="text-slate-500">{t("creative.canvasPreview.noFile")}</p>
        )}
        {editable && <AiUploadCheck checked={ai} onChange={setAi} disabled={busy} />}
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>
    );
  return (
    <div className="flex h-full flex-col text-sm">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-slate-200 bg-slate-50 px-2">
        <span className="min-w-0 flex-1 truncate text-xs font-medium" title={name}>
          {name}
        </span>
        <button
          type="button"
          className="rounded px-1.5 text-xs text-slate-600 hover:bg-slate-200 disabled:opacity-40"
          disabled={!file}
          onClick={download}
        >
          {t("creative.canvasPreview.download")}
        </button>
      </div>
      <div className="creative-tile min-h-0 flex-1 overflow-auto">
        {failed ? (
          <p className="p-3 text-red-600">{t("creative.canvasPreview.fileFailed")}</p>
        ) : !file ? (
          <p className="p-3 text-slate-500">{t("common.loading")}</p>
        ) : (
          <FileView blob={file.blob} url={file.url} name={name} download={download} />
        )}
      </div>
    </div>
  );
}
