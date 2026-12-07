"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent } from "react";
import { markColors, type MarkTool } from "@/lib/studio-recorder";

export interface Mark {
  id: number;
  kind: MarkTool;
  color: string;
  points: { x: number; y: number }[];
  text?: string;
  /** Font size of a text mark. */
  size?: number;
  at: number;
}

type Handle = "nw" | "ne" | "sw" | "se" | "start" | "end";

let nextId = 1;
const TEXT_SIZE = 28;

/** Box around a mark, for selection outlines and text hit areas. */
function boxOf(m: Mark) {
  if (m.kind === "text") {
    const p = m.points[0]!;
    const size = m.size ?? TEXT_SIZE;
    const w = Math.max(40, (m.text?.length ?? 0) * size * 0.58);
    return { x: p.x - 6, y: p.y - size, w: w + 12, h: size + 12 };
  }
  const xs = m.points.map((p) => p.x);
  const ys = m.points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x: x - 8, y: y - 8, w: Math.max(...xs) - x + 16, h: Math.max(...ys) - y + 16 };
}

/** Where a selected mark can be grabbed to change its size or shape. */
function handlesOf(m: Mark): { handle: Handle; x: number; y: number }[] {
  if (m.kind === "arrow") {
    const [a, b] = [m.points[0]!, m.points.at(-1)!];
    return [
      { handle: "start", ...a },
      { handle: "end", ...b },
    ];
  }
  if (m.kind === "rect") {
    const [a, b] = [m.points[0]!, m.points.at(-1)!];
    const [x1, x2, y1, y2] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)];
    return [
      { handle: "nw", x: x1, y: y1 },
      { handle: "ne", x: x2, y: y1 },
      { handle: "sw", x: x1, y: y2 },
      { handle: "se", x: x2, y: y2 },
    ];
  }
  const b = boxOf(m);
  return [{ handle: "se", x: b.x + b.w, y: b.y + b.h }];
}

/** The mark as it is while its handle is dragged to `p` (`from`: where the drag began). */
function reshape(orig: Mark, handle: Handle, p: { x: number; y: number }, from: { x: number; y: number }): Mark {
  if (orig.kind === "arrow") {
    const points = [...orig.points];
    if (handle === "start") points[0] = p;
    else points[points.length - 1] = p;
    return { ...orig, points };
  }
  if (orig.kind === "rect") {
    const [a, b] = [orig.points[0]!, orig.points.at(-1)!];
    let [x1, x2, y1, y2] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)];
    if (handle === "nw" || handle === "sw") x1 = p.x;
    else x2 = p.x;
    if (handle === "nw" || handle === "ne") y1 = p.y;
    else y2 = p.y;
    return {
      ...orig,
      points: [
        { x: x1, y: y1 },
        { x: x2, y: y2 },
      ],
    };
  }
  if (orig.kind === "text") {
    const size = Math.max(12, Math.min(160, (orig.size ?? TEXT_SIZE) + (p.y - from.y) * 0.6));
    return { ...orig, size };
  }
  // Free-hand: scale the drawing from its top-left corner.
  const xs = orig.points.map((q) => q.x);
  const ys = orig.points.map((q) => q.y);
  const [minX, minY] = [Math.min(...xs), Math.min(...ys)];
  const sx = Math.max(0.1, (p.x - minX) / Math.max(1, Math.max(...xs) - minX));
  const sy = Math.max(0.1, (p.y - minY) / Math.max(1, Math.max(...ys) - minY));
  return { ...orig, points: orig.points.map((q) => ({ x: minX + (q.x - minX) * sx, y: minY + (q.y - minY) * sy })) };
}

/**
 * Marks drawn over the page while recording: frames, arrows, free-hand lines and text. The armed
 * tool draws one mark and then hands the mouse back to the page. Marks can be clicked, dragged to
 * another place, resized by their handles, and removed with Delete or Backspace; Escape lets go of
 * a selection or a tool.
 */
export function AnnotationOverlay({
  armed,
  color,
  fadeSeconds,
  marks,
  setMarks,
  onDrawn,
}: {
  armed: MarkTool | null;
  color: string;
  fadeSeconds: number | null;
  marks: Mark[];
  setMarks: (update: (marks: Mark[]) => Mark[]) => void;
  onDrawn: () => void;
}) {
  const [draft, setDraft] = useState<Mark | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [typing, setTyping] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const action = useRef<
    | { kind: "draw" }
    | { kind: "move"; id: number; from: { x: number; y: number }; orig: Mark["points"] }
    | { kind: "resize"; id: number; handle: Handle; from: { x: number; y: number }; orig: Mark }
    | null
  >(null);

  // Delete, Backspace and Escape act on the selected mark (unless someone is typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const field = (e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable=true]");
      if (field || selected === null) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        setMarks((list) => list.filter((m) => m.id !== selected));
        setSelected(null);
        e.preventDefault();
      } else if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, setMarks]);

  // A click anywhere else on the page lets go of the selection.
  useEffect(() => {
    if (selected === null) return;
    const onDown = (e: globalThis.PointerEvent) => {
      if (!(e.target as Element | null)?.closest("[data-mark]")) setSelected(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [selected]);

  // Fading marks go away once their time is up.
  useEffect(() => {
    if (fadeSeconds === null || marks.length === 0) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [fadeSeconds, marks.length]);
  useEffect(() => {
    if (fadeSeconds === null) return;
    const expired = (m: Mark) => m.id !== typing && now - m.at > fadeSeconds * 1000;
    setMarks((list) => (list.some(expired) ? list.filter((m) => !expired(m)) : list));
  }, [now, fadeSeconds, typing, setMarks]);

  const point = (e: { clientX: number; clientY: number }) => ({ x: e.clientX, y: e.clientY });

  function startDraw(e: PointerEvent<SVGSVGElement>) {
    if (!armed || e.button !== 0) return;
    const p = point(e);
    if (armed === "text") {
      const mark: Mark = { id: nextId++, kind: "text", color, points: [p], text: "", at: Date.now() };
      setMarks((list) => [...list, mark]);
      setTyping(mark.id);
      onDrawn();
      e.preventDefault();
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    action.current = { kind: "draw" };
    setDraft({ id: nextId++, kind: armed, color, points: [p, p], at: Date.now() });
  }

  function startMove(e: PointerEvent<SVGGElement>, m: Mark) {
    if (armed || e.button !== 0 || typing === m.id) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelected(m.id);
    action.current = { kind: "move", id: m.id, from: point(e), orig: m.points };
  }

  function startResize(e: PointerEvent<SVGCircleElement>, m: Mark, handle: Handle) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    action.current = { kind: "resize", id: m.id, handle, from: point(e), orig: m };
  }

  function onMove(e: PointerEvent<SVGElement>) {
    const a = action.current;
    if (!a) return;
    const p = point(e);
    if (a.kind === "draw")
      setDraft((d) => d && { ...d, points: d.kind === "pen" ? [...d.points, p] : [d.points[0]!, p] });
    else if (a.kind === "resize")
      setMarks((list) =>
        list.map((m) => (m.id === a.id ? { ...reshape(a.orig, a.handle, p, a.from), at: Date.now() } : m)),
      );
    else {
      const dx = p.x - a.from.x;
      const dy = p.y - a.from.y;
      setMarks((list) =>
        list.map((m) =>
          m.id === a.id ? { ...m, points: a.orig.map((q) => ({ x: q.x + dx, y: q.y + dy })), at: Date.now() } : m,
        ),
      );
    }
  }

  function onUp() {
    const a = action.current;
    action.current = null;
    if (a?.kind !== "draw") return;
    setDraft((d) => {
      if (d) {
        const [s, t] = [d.points[0]!, d.points.at(-1)!];
        if (d.kind === "pen" || Math.hypot(t.x - s.x, t.y - s.y) > 6)
          setMarks((list) => [...list, { ...d, at: Date.now() }]);
      }
      return null;
    });
    onDrawn();
  }

  function finishTyping(id: number, text: string) {
    setTyping(null);
    setMarks((list) =>
      text.trim()
        ? list.map((m) => (m.id === id ? { ...m, text: text.trim(), at: Date.now() } : m))
        : list.filter((m) => m.id !== id),
    );
  }

  const opacity = (m: Mark) =>
    fadeSeconds === null || m.id === typing ? 1 : Math.max(0, Math.min(1, (fadeSeconds * 1000 - (now - m.at)) / 600));
  const sel = marks.find((m) => m.id === selected);
  return (
    <svg
      aria-hidden
      onPointerDown={startDraw}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      className="fixed inset-0 z-[2147483000] h-dvh w-dvw"
      style={{
        pointerEvents: armed ? "auto" : "none",
        cursor: armed ? (armed === "text" ? "text" : "crosshair") : undefined,
        touchAction: armed ? "none" : undefined,
      }}
    >
      <defs>
        {markColors.map((c) => (
          <marker
            key={c}
            id={`academy-arrow-${c.slice(1)}`}
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="4"
            markerHeight="4"
            orient="auto-start-reverse"
          >
            <path d="M0 0 10 5 0 10z" fill={c} />
          </marker>
        ))}
      </defs>
      {marks.map((m) =>
        m.id === typing ? (
          <TextInput key={m.id} mark={m} onDone={(text) => finishTyping(m.id, text)} />
        ) : (
          <g
            key={m.id}
            data-mark
            onPointerDown={(e) => startMove(e, m)}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onDoubleClick={() => m.kind === "text" && setTyping(m.id)}
            style={{ pointerEvents: armed ? "none" : "auto", cursor: "move" }}
          >
            <MarkShape mark={m} opacity={opacity(m)} hit />
            <MarkShape mark={m} opacity={opacity(m)} />
          </g>
        ),
      )}
      {draft && <MarkShape mark={draft} opacity={1} />}
      {sel && sel.id !== typing && (
        <g data-mark>
          {(() => {
            const b = boxOf(sel);
            return (
              <rect
                x={b.x}
                y={b.y}
                width={b.w}
                height={b.h}
                rx={6}
                fill="none"
                stroke="#64748b"
                strokeWidth={1.5}
                strokeDasharray="6 4"
                style={{ pointerEvents: "none" }}
              />
            );
          })()}
          {handlesOf(sel).map((h) => (
            <circle
              key={h.handle}
              cx={h.x}
              cy={h.y}
              r={7}
              fill="#ffffff"
              stroke="#334155"
              strokeWidth={2}
              onPointerDown={(e) => startResize(e, sel, h.handle)}
              onPointerMove={onMove}
              onPointerUp={onUp}
              style={{
                pointerEvents: armed ? "none" : "auto",
                cursor: h.handle === "start" || h.handle === "end" ? "move" : `${h.handle}-resize`,
              }}
            />
          ))}
        </g>
      )}
    </svg>
  );
}

function TextInput({ mark, onDone }: { mark: Mark; onDone: (text: string) => void }) {
  const p = mark.points[0]!;
  const size = mark.size ?? TEXT_SIZE;
  const done = (e: { currentTarget: HTMLInputElement }) => onDone(e.currentTarget.value);
  return (
    <foreignObject
      x={p.x - 4}
      y={p.y - size - 6}
      width={Math.max(320, window.innerWidth - p.x - 16)}
      height={size + 20}
      style={{ pointerEvents: "auto" }}
    >
      <input
        autoFocus
        defaultValue={mark.text}
        maxLength={200}
        onBlur={done}
        onKeyDown={(e: ReactKeyboardEvent<HTMLInputElement>) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") onDone("");
        }}
        className="w-full rounded border-2 border-dashed bg-white/90 px-1 font-bold outline-none"
        style={{ color: mark.color, borderColor: mark.color, fontSize: size, lineHeight: 1.1 }}
      />
    </foreignObject>
  );
}

function MarkShape({ mark, opacity, hit = false }: { mark: Mark; opacity: number; hit?: boolean }) {
  const [a, b] = [mark.points[0]!, mark.points.at(-1)!];
  // The hit copy is wide and invisible, so thin lines are easy to grab.
  const common = hit
    ? { stroke: "transparent", strokeWidth: 22, fill: "none", style: { pointerEvents: "stroke" as const } }
    : {
        stroke: mark.color,
        strokeWidth: 5,
        fill: "none",
        strokeLinecap: "round" as const,
        strokeLinejoin: "round" as const,
        opacity,
        style: { pointerEvents: "none" as const },
      };
  if (mark.kind === "text") {
    if (hit) {
      const box = boxOf(mark);
      return (
        <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="transparent" style={{ pointerEvents: "all" }} />
      );
    }
    return (
      <text
        x={a.x}
        y={a.y}
        fill={mark.color}
        stroke="#ffffff"
        strokeWidth={6}
        paintOrder="stroke"
        fontSize={mark.size ?? TEXT_SIZE}
        fontWeight={700}
        opacity={opacity}
        style={{ pointerEvents: "none" }}
      >
        {mark.text}
      </text>
    );
  }
  if (mark.kind === "rect") {
    return (
      <rect
        x={Math.min(a.x, b.x)}
        y={Math.min(a.y, b.y)}
        width={Math.abs(b.x - a.x)}
        height={Math.abs(b.y - a.y)}
        rx={8}
        {...common}
      />
    );
  }
  if (mark.kind === "arrow") {
    return (
      <line
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        markerEnd={hit ? undefined : `url(#academy-arrow-${mark.color.slice(1)})`}
        {...common}
      />
    );
  }
  return <polyline points={mark.points.map((p) => `${p.x},${p.y}`).join(" ")} {...common} />;
}
