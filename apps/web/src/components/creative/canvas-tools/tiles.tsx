"use client";

/** The plain tiles of the canvas tools: a table, a text, a colour swatch and a font sample, each written in place. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";

/** The fonts a font tile offers, in the order of its list. */
const FONTS = [
  "Inter",
  "Georgia",
  "Times New Roman",
  "Garamond",
  "Arial",
  "Helvetica",
  "Verdana",
  "Trebuchet MS",
  "Courier New",
  "Comic Sans MS",
];

/** A table of text cells; a cell is kept when it is left, and rows and columns can be added. */
export function TableTile({
  rows,
  editable,
  write,
}: {
  rows: string[][];
  editable: boolean;
  write: (rows: string[][]) => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(rows);
  const last = useRef(JSON.stringify(rows));
  // Someone else's change arrives while nothing is being typed here.
  useEffect(() => {
    const s = JSON.stringify(rows);
    if (s !== last.current) {
      last.current = s;
      setDraft(rows);
    }
  }, [rows]);
  const commit = (next: string[][]) => {
    last.current = JSON.stringify(next);
    write(next);
  };
  const cols = Math.max(1, ...draft.map((r) => r.length));
  return (
    <div className="space-y-1 p-2">
      <table className="w-full border-collapse text-sm">
        <tbody>
          {draft.map((r, i) => (
            <tr key={i}>
              {Array.from({ length: cols }, (_, j) => (
                <td key={j} className="border border-slate-300 p-0">
                  <input
                    className="w-full min-w-16 bg-transparent px-1 py-0.5 outline-none focus:bg-amber-50"
                    value={r[j] ?? ""}
                    readOnly={!editable}
                    aria-label={`${i + 1}/${j + 1}`}
                    onChange={(e) =>
                      setDraft((d) =>
                        d.map((row, x) =>
                          x === i
                            ? Array.from({ length: cols }, (_, y) => (y === j ? e.target.value : (row[y] ?? "")))
                            : row,
                        ),
                      )
                    }
                    onBlur={() => commit(draft)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {editable && (
        <div className="flex gap-1 text-xs">
          <button
            type="button"
            className="rounded border px-2"
            onClick={() => {
              const next = [...draft, Array(cols).fill("")];
              setDraft(next);
              commit(next);
            }}
          >
            {t("creative.canvasPreview.addRow")}
          </button>
          <button
            type="button"
            className="rounded border px-2"
            onClick={() => {
              const next = draft.map((r) => [...r, ""]);
              setDraft(next);
              commit(next);
            }}
          >
            {t("creative.canvasPreview.addColumn")}
          </button>
        </div>
      )}
    </div>
  );
}

/** Text and code: written where they stand, kept when the field is left; while fitting, the field grows with its text. */
export function TextTile({
  value,
  editable,
  write,
  mono = false,
  grow,
}: {
  value: string;
  editable: boolean;
  write: (v: string) => void;
  mono?: boolean;
  grow: boolean;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(value);
  const last = useRef(value),
    field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setDraft(value);
    }
  }, [value]);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    if (!grow) {
      el.style.height = "";
      return;
    }
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }, [draft, grow]);
  // The page's own form styles give fields a white background; the tile decides it here.
  return (
    <textarea
      ref={field}
      rows={3}
      className={`creative-tile block w-full resize-none p-3 outline-none ${grow ? "overflow-hidden" : "h-full"} ${mono ? "font-mono text-xs text-slate-100" : "text-base"}`}
      // Excalidraw keeps text fields on one line inside its area; text tiles wrap (code keeps its lines).
      style={{
        background: mono ? "#020617" : "transparent",
        whiteSpace: mono ? "pre" : "pre-wrap",
        overflowWrap: mono ? "normal" : "anywhere",
      }}
      value={draft}
      readOnly={!editable}
      maxLength={20000}
      spellCheck={!mono}
      placeholder={t(mono ? "creative.canvasPreview.codeHint" : "creative.canvasPreview.textHint")}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== last.current) {
          last.current = draft;
          write(draft);
        }
      }}
    />
  );
}

/** A row of colours, each picked with the browser's colour field; up to 24. */
export function SwatchTile({
  colors,
  editable,
  write,
}: {
  colors: string[];
  editable: boolean;
  write: (c: string[]) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap content-start gap-2 p-2">
      {colors.map((c, i) => (
        <div key={i} className="flex w-16 flex-col items-center gap-1">
          <label
            className="block h-12 w-16 cursor-pointer rounded-lg border border-slate-200"
            style={{ background: c }}
          >
            {editable && (
              <input
                type="color"
                className="sr-only"
                value={c}
                onChange={(e) => write(colors.map((x, j) => (j === i ? e.target.value : x)))}
              />
            )}
          </label>
          <span className="font-mono text-[10px] text-slate-600">{c}</span>
          {editable && (
            <button
              type="button"
              className="text-[10px] leading-none text-slate-500"
              onClick={() => write(colors.filter((_, j) => j !== i))}
            >
              ×
            </button>
          )}
        </div>
      ))}
      {editable && colors.length < 24 && (
        <button
          type="button"
          className="h-12 w-16 rounded-lg border border-dashed border-slate-300 text-slate-500"
          aria-label={t("creative.canvasPreview.addColour")}
          onClick={() => write([...colors, "#888888"])}
        >
          +
        </button>
      )}
    </div>
  );
}

/** A font shown at four sizes with a sample text the person can change. */
export function FontTile({
  family,
  sample,
  editable,
  write,
}: {
  family: string;
  sample: string;
  editable: boolean;
  write: (v: { family?: string; sample?: string }) => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(sample);
  useEffect(() => setDraft(sample), [sample]);
  const text = draft || t("creative.canvasPreview.fontSample");
  return (
    <div className="flex h-full flex-col gap-1 p-3">
      {editable && (
        <div className="flex gap-1 text-xs">
          <select className="rounded border px-1" value={family} onChange={(e) => write({ family: e.target.value })}>
            {FONTS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
          <input
            className="min-w-0 flex-1 rounded border px-1"
            value={draft}
            maxLength={200}
            placeholder={t("creative.canvasPreview.fontSample")}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => write({ sample: draft })}
          />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-hidden" style={{ fontFamily: family }}>
        {[12, 18, 28, 44].map((size) => (
          <p key={size} className="truncate leading-tight" style={{ fontSize: size }}>
            <span className="mr-2 font-mono text-[10px] text-slate-400">{size}</span>
            {text}
          </p>
        ))}
      </div>
    </div>
  );
}
