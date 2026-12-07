// The editor's view of the canvas: where the camera is, fitting everything in at the start, zooming
// (buttons, wheel, two fingers) and full screen.
import { useEffect, useRef, useState } from "react";
import type { CanvasDeck } from "@academy/contracts";
import { bounds, fit, resolveConnectors, type Camera } from "@/lib/deck";
import { useSize } from "../deck-player";
import { centreOf, zoomAround, type Centre } from "./deck-ops";
import { useFullscreen } from "./use-fullscreen";

export interface DeckCamera {
  camera: Camera | null;
  setCamera: (camera: Camera | null) => void;
  /** The editor's own element, which full screen shows. */
  root: React.RefObject<HTMLDivElement | null>;
  full: boolean;
  toggleFull: () => void;
  /** The canvas element and its size. */
  view: React.RefObject<HTMLDivElement | null>;
  size: { w: number; h: number };
  /** Two fingers on the canvas: how far apart they began, and the view then. */
  pinch: React.RefObject<{ distance: number; camera: Camera } | null>;
  zoom: (factor: number, at?: { x: number; y: number }) => void;
  /** Where new items go: the middle of the view. */
  centre: () => Centre;
}

export function useDeckCamera(deck: CanvasDeck): DeckCamera {
  const [camera, setCamera] = useState<Camera | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [full, toggleFull] = useFullscreen(root);
  const [view, size] = useSize<HTMLDivElement>();
  const pinch = useRef<{ distance: number; camera: Camera } | null>(null);

  // Start by showing everything.
  useEffect(() => {
    if (!camera && size.w) setCamera(fit(bounds(resolveConnectors(deck).items), size, 0, 0.85));
  }, [camera, size, deck]);

  const zoom = (factor: number, at?: { x: number; y: number }) => {
    if (!camera || !size.w) return;
    setCamera(zoomAround(camera, size, factor, { x: at?.x ?? size.w / 2, y: at?.y ?? size.h / 2 }));
  };

  // Wheel zoom needs a non-passive listener to keep the page from scrolling.
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY * 0.0015), { x: e.clientX - rect.left, y: e.clientY - rect.top });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  const centre = () => centreOf(camera, size);

  return { camera, setCamera, root, full, toggleFull, view, size, pinch, zoom, centre };
}
