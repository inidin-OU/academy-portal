"use client";
import "@annotorious/react/annotorious-react.css";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  Annotorious,
  ImageAnnotator,
  ShapeType,
  UserSelectAction,
  useAnnotator,
  type AnnotoriousImageAnnotator,
  type ImageAnnotation,
} from "@annotorious/react";

/** A marked area of a picture, in its own proportions (0..1), as feedback keeps it. */
export interface Mark {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  state: "open" | "resolved" | "draft";
}
const COLORS = { open: "#d97706", resolved: "#16a34a", draft: "#2563eb" } as const;

/**
 * Marking areas of a picture with Annotorious (BSD-3-Clause): drag a rectangle to mark where the
 * feedback belongs; marks of earlier feedback are shown in their colours. The picture is never
 * changed; only the marked area's proportions are kept.
 */
/** imgStyle: an exact size for the picture, where it has to fit a given space (a canvas tile). */
export function ImageMarks({
  src,
  alt,
  marks,
  canDraw,
  onDraw,
  imgStyle,
}: {
  src: string;
  alt: string;
  marks: Mark[];
  canDraw: boolean;
  onDraw: (m: Omit<Mark, "id" | "state">) => void;
  imgStyle?: CSSProperties;
}) {
  return (
    <Annotorious>
      <Marks src={src} alt={alt} marks={marks} canDraw={canDraw} onDraw={onDraw} imgStyle={imgStyle} />
    </Annotorious>
  );
}

function Marks({
  src,
  alt,
  marks,
  canDraw,
  onDraw,
  imgStyle,
}: {
  src: string;
  alt: string;
  marks: Mark[];
  canDraw: boolean;
  onDraw: (m: Omit<Mark, "id" | "state">) => void;
  imgStyle?: CSSProperties;
}) {
  const anno = useAnnotator<AnnotoriousImageAnnotator>();
  const image = useRef<HTMLImageElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const draw = useRef(onDraw);
  draw.current = onDraw;
  useEffect(() => {
    if (!anno || !size) return;
    anno.setAnnotations(
      marks.map((m) => {
        const x = m.x * size.w,
          y = m.y * size.h,
          w = m.width * size.w,
          h = m.height * size.h;
        return {
          id: `${m.state}:${m.id}`,
          bodies: [],
          target: {
            annotation: `${m.state}:${m.id}`,
            selector: {
              type: ShapeType.RECTANGLE,
              geometry: { x, y, w, h, bounds: { minX: x, minY: y, maxX: x + w, maxY: y + h } },
            },
          },
        } as ImageAnnotation;
      }),
      true,
    );
  }, [anno, size, marks]);
  useEffect(() => {
    if (!anno || !size) return;
    const created = (a: ImageAnnotation) => {
      const b = a.target.selector.geometry.bounds;
      const clamp = (v: number) => Math.max(0, Math.min(1, v));
      const x = clamp(b.minX / size.w),
        y = clamp(b.minY / size.h);
      const width = clamp(b.maxX / size.w) - x,
        height = clamp(b.maxY / size.h) - y;
      anno.removeAnnotation(a.id);
      if (width > 0.005 && height > 0.005) draw.current({ x, y, width, height });
    };
    anno.on("createAnnotation", created);
    return () => anno.off("createAnnotation", created);
  }, [anno, size]);
  return (
    <ImageAnnotator
      tool="rectangle"
      drawingEnabled={canDraw}
      userSelectAction={UserSelectAction.NONE}
      style={(a: ImageAnnotation) => {
        const state = a.id.split(":")[0] as Mark["state"];
        const c = COLORS[state] ?? COLORS.draft;
        return { fill: c, fillOpacity: 0.18, stroke: c, strokeOpacity: 1, strokeWidth: 2 };
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a local object address of a protected file */}
      <img
        ref={image}
        src={src}
        alt={alt}
        className={imgStyle ? "block" : "block max-h-[70vh] max-w-full object-contain"}
        style={imgStyle}
        onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
      />
    </ImageAnnotator>
  );
}
