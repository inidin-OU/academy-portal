"use client";

/** Pictures and notes on a board: a picture with its marks, its buttons, and a note. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ImageMarks } from "./image-marks";
import { useI18n } from "@/lib/i18n";
import { ToolPlace, useBoardFile, useBox } from "./canvas-file-base";

// ── Pictures and notes ───────────────────────────────────────────────────

export interface PictureMark {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A picture as a tile; marks of areas are drawn with Annotorious and kept in the picture's proportions. */
export function PictureTile({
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
  const assetId = typeof data.assetId === "string" ? data.assetId : null,
    name = typeof data.name === "string" ? data.name : "";
  const marks = (Array.isArray(data.marks) ? data.marks : []).filter(
    (m): m is PictureMark => !!m && typeof (m as PictureMark).x === "number",
  );
  const { file, failed } = useBoardFile(place, assetId, name);
  const [box, { width, height }] = useBox(),
    [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [marking, setMarking] = useState(false);
  useEffect(() => {
    if (!file) return;
    const img = new Image();
    img.onload = () => setNatural({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = file.url;
  }, [file]);
  const scale = natural && width && height ? Math.min(width / natural.w, height / natural.h) : 0;
  return (
    <div ref={box} className="relative flex h-full w-full items-center justify-center bg-white">
      {failed && <p className="p-3 text-sm text-red-600">{t("creative.canvasPreview.fileFailed")}</p>}
      {!failed && !file && <p className="p-3 text-sm text-slate-500">{t("common.loading")}</p>}
      {file && natural && scale > 0 && (
        <ImageMarks
          src={file.url}
          alt={name}
          canDraw={editable && marking}
          imgStyle={{ width: natural.w * scale, height: natural.h * scale }}
          marks={marks.map((m) => ({ ...m, state: "draft" as const }))}
          onDraw={(m) => write({ ...data, marks: [...marks, { id: crypto.randomUUID(), ...m }].slice(-200) })}
        />
      )}
      {editable && file && (
        <div
          className={`absolute top-1 right-1 flex gap-1 text-xs ${marking ? "" : "opacity-0 group-hover:opacity-100"}`}
        >
          <TileButton active={marking} onClick={() => setMarking((v) => !v)}>
            {t(marking ? "creative.canvasPreview.done" : "creative.canvasPreview.mark")}
          </TileButton>
          {marks.length > 0 && (
            <TileButton onClick={() => write({ ...data, marks: [] })}>
              {t("creative.canvasPreview.clearMarks")}
            </TileButton>
          )}
        </div>
      )}
    </div>
  );
}

export function TileButton({
  active = false,
  onClick,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`rounded border px-2 py-0.5 shadow-sm ${active ? "border-blue-500 bg-blue-600 text-white" : "border-slate-200 bg-white/90 text-slate-700 hover:bg-white"}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export const NOTE_COLORS = ["#ffec99", "#ffc9c9", "#b2f2bb", "#a5d8ff", "#e5dbff"];

/** A sticky note as a tile, written where it stands. */
export function NoteTile({
  text,
  color,
  editable,
  write,
}: {
  text: string;
  color: string;
  editable: boolean;
  write: (v: { text?: string; color?: string }) => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(text);
  const last = useRef(text);
  useEffect(() => {
    if (text !== last.current) {
      last.current = text;
      setDraft(text);
    }
  }, [text]);
  return (
    <div className="flex h-full flex-col shadow-sm" style={{ background: color }}>
      <textarea
        className="creative-tile min-h-0 flex-1 resize-none bg-transparent p-3 text-xl leading-snug text-slate-900 outline-none placeholder:text-slate-900/40"
        style={{ fontFamily: "Excalifont, Virgil, 'Comic Sans MS', cursive", background: "transparent" }}
        value={draft}
        readOnly={!editable}
        maxLength={5000}
        placeholder={t("creative.canvasPreview.noteText")}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== last.current) {
            last.current = draft;
            write({ text: draft });
          }
        }}
      />
      {editable && (
        <div className="flex gap-1 p-1.5 opacity-0 group-hover:opacity-100">
          {NOTE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={c}
              className={`h-4 w-4 rounded-full border ${c === color ? "border-slate-700" : "border-black/20"}`}
              style={{ background: c }}
              onClick={() => write({ color: c })}
            />
          ))}
        </div>
      )}
    </div>
  );
}
