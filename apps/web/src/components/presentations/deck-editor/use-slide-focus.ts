// What is selected, and the slide opened for editing: opening one, going back to all slides, and
// showing a slide of the path.
import { useRef, useState, type RefObject } from "react";
import type { CanvasDeck, DeckItem } from "@academy/contracts";
import { bounds, fit, framesOf, resolveConnectors, type Camera } from "@/lib/deck";

export interface SlideFocusOptions {
  deck: CanvasDeck;
  deckRef: RefObject<CanvasDeck>;
  camera: Camera | null;
  setCamera: (camera: Camera | null) => void;
  size: { w: number; h: number };
  editing: string | null;
  finishEditing: () => void;
}

export interface SlideFocus {
  selected: string | null;
  setSelected: React.Dispatch<React.SetStateAction<string | null>>;
  /** The slide opened for editing (double-click): its content can be selected and moved; elsewhere a click takes a whole slide. */
  focus: string | null;
  open: (f: DeckItem) => void;
  close: () => void;
  /** Back to all slides, the view staying where it is. */
  leave: () => void;
  show: (id: string) => void;
}

export function useSlideFocus({
  deck,
  deckRef,
  camera,
  setCamera,
  size,
  editing,
  finishEditing,
}: SlideFocusOptions): SlideFocus {
  const [selected, setSelected] = useState<string | null>(null);
  /** The slide opened for editing (double-click): its content can be selected and moved; elsewhere a click takes a whole slide. */
  const [focus, setFocus] = useState<string | null>(null);
  const overview = useRef<Camera | null>(null);

  // ── One slide at a time: open it for editing, back to all slides ──
  function open(f: DeckItem) {
    if (!focus) overview.current = camera;
    setFocus(f.id);
    setSelected(null);
    if (size.w) setCamera(fit(f, size, 0, 0.92));
  }
  function close() {
    if (editing) finishEditing();
    const was = focus;
    setFocus(null);
    setSelected(was);
    setCamera(
      overview.current ?? (size.w ? fit(bounds(resolveConnectors(deckRef.current).items), size, 0, 0.85) : camera),
    );
    overview.current = null;
  }
  const leave = () => {
    setFocus(null);
    overview.current = null;
  };
  const show = (id: string) => {
    const f = framesOf(deck).find((x) => x.id === id);
    setFocus(null);
    overview.current = null;
    if (f && size.w) setCamera(fit(f, size, 0, 0.85));
    setSelected(id);
  };

  return { selected, setSelected, focus, open, close, leave, show };
}
