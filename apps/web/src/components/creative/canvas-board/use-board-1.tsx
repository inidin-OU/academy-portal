"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { CREATIVE_TOOL_URL } from "@academy/contracts";
import { CreativeBoardProvider, type BoardView } from "@/lib/creative-board";
import { useI18n } from "@/lib/i18n";
import { TILE_LOOK, TOOL_SIZE, TOOL_START } from "../canvas-tools";
import { base, type Item } from "./helpers";
import type { BoardProps } from "./props";

/** The board's hooks and actions, part 1 of 5. */
export function useBoardPart1({ token, spaceId, artifactId, targets = [], own = false }: BoardProps) {
  const place = useMemo(() => ({ token, spaceId, artifactId }), [token, spaceId, artifactId]);
  const [sheetsOpen, setSheetsOpen] = useState(false);
  const { t, locale, dateTime } = useI18n();
  const [state, setState] = useState<BoardView | null>(null),
    [provider, setProvider] = useState<CreativeBoardProvider | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null),
    [menu, setMenu] = useState<{ x: number; y: number; scene: { x: number; y: number } } | null>(null);
  const wrap = useRef<HTMLDivElement>(null),
    picture = useRef<HTMLInputElement>(null),
    pictureAt = useRef<{ x: number; y: number } | null>(null);
  const [uploading, setUploading] = useState(0),
    [fileProblem, setFileProblem] = useState<string | null>(null);
  /** Said before files are dropped, pasted or picked: a model made them (ADR 0320). */
  const [aiFiles, setAiFiles] = useState(false);
  const [selected, setSelected] = useState(0),
    [copyOpen, setCopyOpen] = useState(false),
    [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<{ elementIds: string[]; title: string } | null>(null),
    [keeping, setKeeping] = useState(false),
    [statesOpen, setStatesOpen] = useState(false),
    [keptCount, setKeptCount] = useState(0),
    [naming, setNaming] = useState<string | null>(null);
  const [assisting, setAssisting] = useState(false);
  const [picking, setPicking] = useState<{ x: number; y: number } | null>(null),
    [dock, setDock] = useState<HTMLElement | null>(null);
  // The room's bar on the right, when the canvas is shown in a room.
  useEffect(() => setDock(document.getElementById("creative-canvas-dock")), []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(
    () =>
      api?.onChange((_elements, appState) =>
        setSelected(Object.values(appState.selectedElementIds).filter(Boolean).length),
      ),
    [api],
  );
  useEffect(() => {
    if (!fileProblem) return;
    const timer = setTimeout(() => setFileProblem(null), 8000);
    return () => clearTimeout(timer);
  }, [fileProblem]);
  const latest = useRef(token);
  latest.current = token;
  useEffect(() => {
    const p = new CreativeBoardProvider(latest.current, spaceId, artifactId, setState, true);
    setProvider(p);
    return () => p.destroy();
  }, [spaceId, artifactId, epoch]);
  useEffect(() => provider?.setToken(token), [provider, token]);
  const seen = useRef(state);
  seen.current = state;
  /** Waits until what was drawn here is saved, and answers the canvas's revision then. */
  const ready = useCallback(async () => {
    for (let i = 0; i < 100 && seen.current?.pending; i++) await new Promise((r) => setTimeout(r, 200));
    if (!seen.current || seen.current.pending) throw new Error(t("creative.canvasPreview.notSavedYet"));
    return seen.current.revision;
  }, [t]);
  const writable = !!state?.ready && state.editable && !["blocked", "invalid"].includes(state.status);

  // Screen to canvas coordinates, synchronously: a right click must be claimed before the event ends.
  const toScene = useCallback(
    (clientX: number, clientY: number) => {
      const s = api!.getAppState(),
        zoom = s.zoom.value;
      return { x: (clientX - s.offsetLeft) / zoom - s.scrollX, y: (clientY - s.offsetTop) / zoom - s.scrollY };
    },
    [api],
  );
  const center = useCallback(() => {
    const r = wrap.current!.getBoundingClientRect();
    return toScene(r.left + r.width / 2, r.top + r.height / 2);
  }, [toScene]);

  const add = useCallback(
    async (item: Item, at?: { x: number; y: number }) => {
      if (!api || !writable) return;
      const p = at ?? center();
      if (item === "image") {
        pictureAt.current = p;
        picture.current?.click();
        return;
      }
      if (item === "template") {
        setPicking(p);
        return;
      }
      const { convertToExcalidrawElements, CaptureUpdateAction } = await import("@excalidraw/excalidraw");
      let made;
      if (item === "sheet") {
        const sheets = api.getSceneElements().filter((e) => e.type === "frame").length;
        made = convertToExcalidrawElements([
          {
            type: "frame",
            children: [],
            x: p.x - 600,
            y: p.y - 425,
            width: 1200,
            height: 850,
            name: t("creative.canvasPreview.sheetName", { n: sheets + 1 }),
          },
        ]);
      } else if (item === "text") {
        made = convertToExcalidrawElements([
          { type: "text", x: p.x - 100, y: p.y - 20, text: t("creative.canvasPreview.textText"), fontSize: 28 },
        ]);
      } else {
        const [w, h] = TOOL_SIZE[item];
        made = convertToExcalidrawElements([
          {
            ...base(p.x - w / 2, p.y - h / 2, w, h),
            ...TILE_LOOK,
            type: "embeddable",
            link: CREATIVE_TOOL_URL + item,
            customData: TOOL_START[item],
          } as never,
        ]);
      }
      api.updateScene({
        elements: [...api.getSceneElementsIncludingDeleted(), ...made],
        appState: { selectedElementIds: Object.fromEntries(made.map((e) => [e.id, true as const])) },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    },
    [api, writable, center, t],
  );
  return {
    token,
    spaceId,
    artifactId,
    targets,
    own,
    sheetsOpen,
    setSheetsOpen,
    state,
    setState,
    epoch,
    setEpoch,
    api,
    setApi,
    uploading,
    setUploading,
    aiFiles,
    setAiFiles,
    selected,
    setSelected,
    submitting,
    setSubmitting,
    assisting,
    setAssisting,
    picking,
    setPicking,
    provider,
    setProvider,
    menu,
    setMenu,
    fileProblem,
    setFileProblem,
    copyOpen,
    setCopyOpen,
    notice,
    setNotice,
    keeping,
    setKeeping,
    statesOpen,
    setStatesOpen,
    keptCount,
    setKeptCount,
    naming,
    setNaming,
    dock,
    setDock,
    picture,
    pictureAt,
    place,
    wrap,
    latest,
    seen,
    ready,
    writable,
    toScene,
    center,
    add,
    t,
    locale,
    dateTime,
  };
}

export type Part1 = ReturnType<typeof useBoardPart1>;
