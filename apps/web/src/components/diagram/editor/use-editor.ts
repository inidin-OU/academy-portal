/** The diagram editor's state and actions, as hooks called in a fixed order. */
"use client";

import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import {
  addEdge,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type NodeMouseHandler,
} from "@xyflow/react";
import {
  diagramTotals,
  evaluateDiagram,
  type DiagramContent,
  type DiagramEdgeKind,
  type DiagramRules,
  type DiagramShape,
} from "@academy/contracts";
import { toPng, toSvg } from "html-to-image";
import { saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { NEW_EDGE, SIZE, type IconName } from "../look";
import { ALL_RULES, BACKDROP, BLANK, uid, type ShapeData } from "../model";
import { Attach, KIND_ICON, useFullscreen } from "../panels";
import {
  ShapeNode,
  LineData,
  LineEdge,
  marker,
  DRAG_TYPE,
  Dragged,
  layer,
  toNode,
  toEdge,
  toDoc,
  EditorProps,
  stopsOf,
} from "../editor/flow-model";

/** The editor's state: the flow, the document's nodes, lines and rules, the figures, and saving each real change. */
export function useEditorState(props: EditorProps) {
  const { doc, type, title, onChange, readOnly = false, follow, overview = true } = props;
  const flow = useReactFlow<ShapeNode, LineEdge>();
  const wrap = useRef<HTMLDivElement>(null);
  const outer = useRef<HTMLDivElement>(null);
  const [presenting, setPresenting] = useFullscreen(outer);
  const [ownStop, setOwnStop] = useState(0);
  const stepping = presenting || Boolean(follow);
  const still = readOnly || stepping;
  const labelId = useId();
  const { t, number } = useI18n();
  const attach = useContext(Attach);
  const [initial] = useState(() => ({
    nodes: doc.nodes.map(toNode),
    edges: doc.edges.map(toEdge),
    rules: { ...ALL_RULES, ...doc.rules },
  }));
  const [rules, setRules] = useState<DiagramRules>(initial.rules);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [nodes, setNodes, onNodesChange] = useNodesState<ShapeNode>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<LineEdge>(initial.edges);
  const [focusLabel, setFocusLabel] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  /** The node that gets a dependency on the next node clicked. */
  const [dependFrom, setDependFrom] = useState<string | null>(null);

  // Only real changes count: moving, resizing, editing; selecting a node changes nothing worth saving.
  // Compared in our own form, since the stored document comes back with its keys reordered.
  const last = useRef(JSON.stringify(toDoc(initial.nodes, initial.edges, initial.rules)));
  useEffect(() => {
    const next = toDoc(nodes, edges, rules);
    const json = JSON.stringify(next);
    if (json === last.current) return;
    last.current = json;
    onChange?.(next);
  }, [nodes, edges, rules, onChange]);

  const money = useCallback(
    (n: number) => number(n, { style: "currency", currency: "EUR", maximumFractionDigits: 2 }),
    [number],
  );
  const figures = useMemo(() => {
    const parts = {
      nodes: nodes.map((n) => ({ id: n.id, cost: n.data.cost, formula: n.data.formula, budget: n.data.budget })),
      edges: edges.map((e) => ({ source: e.source, target: e.target, kind: e.data?.kind ?? "arrow" })),
    };
    return { values: evaluateDiagram(parts, rules.formulas), totals: diagramTotals(parts, rules.formulas) };
  }, [nodes, edges, rules.formulas]);
  const live = useMemo(
    () => ({ values: figures.values, rules, money, readOnly: still }),
    [figures.values, rules, money, still],
  );

  return {
    doc,
    type,
    title,
    onChange,
    readOnly,
    follow,
    overview,
    flow,
    wrap,
    outer,
    presenting,
    setPresenting,
    ownStop,
    setOwnStop,
    stepping,
    still,
    labelId,
    t,
    number,
    attach,
    initial,
    rules,
    setRules,
    rulesOpen,
    setRulesOpen,
    nodes,
    setNodes,
    onNodesChange,
    edges,
    setEdges,
    onEdgesChange,
    focusLabel,
    setFocusLabel,
    libraryOpen,
    setLibraryOpen,
    dependFrom,
    setDependFrom,
    last,
    money,
    figures,
    live,
  };
}

type State = ReturnType<typeof useEditorState>;

/** Presenting: the stops, the step shown, moving between them, and fitting the view to each. */
export function usePresenting(c: State) {
  const { follow, flow, presenting, ownStop, setOwnStop, stepping, nodes, edges } = c;
  const stops = useMemo(() => (stepping ? stopsOf(nodes, edges) : [null]), [stepping, nodes, edges]);
  const stop = Math.min(follow ? follow.step : ownStop, stops.length - 1);
  /** Who moves the steps: the one presenting here, or the presenter of a live session. */
  const steps = presenting || follow?.onStep;
  const go = (to: number) => {
    const next = Math.max(0, Math.min(stops.length - 1, to));
    if (follow) follow.onStep?.(next);
    else setOwnStop(next);
  };
  useEffect(() => {
    if (!stepping) {
      setOwnStop(0);
      return;
    }
    const at = stops[Math.min(stop, stops.length - 1)];
    // Let the full screen settle before fitting into it.
    const timer = setTimeout(
      () =>
        void flow.fitView({
          nodes: at ? at.map((id) => ({ id })) : undefined,
          padding: 0.25,
          duration: 450,
          maxZoom: 1.6,
        }),
      80,
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only a new stop or leaving moves the view: `stops` is rebuilt on every change of the nodes, and refitting then would jump the view while editing.
  }, [stepping, stop]);
  return { stops, stop, steps, go };
}

type Present = ReturnType<typeof usePresenting>;

/** The whole diagram as a picture, PNG or SVG. */
export function useExport(c: State & Present) {
  const { title, flow, wrap, nodes, setNodes, setEdges } = c;
  /** The whole diagram as a picture: everything placed, at most 4000 px wide, on white. */
  const exportAs = async (format: "png" | "svg") => {
    const el = wrap.current?.querySelector<HTMLElement>(".react-flow__viewport");
    if (!el || !nodes.length) return;
    setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setEdges((es) => es.map((e) => (e.selected ? { ...e, selected: false } : e)));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const b = flow.getNodesBounds(nodes);
    const pad = 40;
    const zoom = Math.min(1, 4000 / (b.width + 2 * pad));
    const width = Math.round((b.width + 2 * pad) * zoom),
      height = Math.round((b.height + 2 * pad) * zoom);
    const options = {
      backgroundColor: "#ffffff",
      width,
      height,
      style: {
        width: `${width}px`,
        height: `${height}px`,
        transform: `translate(${(pad - b.x) * zoom}px, ${(pad - b.y) * zoom}px) scale(${zoom})`,
      },
    };
    const url = format === "png" ? await toPng(el, { ...options, pixelRatio: 2 }) : await toSvg(el, options);
    saveBlob(await (await fetch(url)).blob(), `${title.replace(/[\\/:*?"<>|]+/g, "-").trim() || "diagram"}.${format}`);
  };
  return { exportAs };
}

type Export = ReturnType<typeof useExport>;

/** What is chosen: one node or one line, and choosing a node. */
export function useSelection(c: State & Present & Export) {
  const { labelId, t, nodes, setNodes, edges, setEdges, focusLabel, setFocusLabel } = c;
  const selectedNodes = nodes.filter((n) => n.selected);
  const node = selectedNodes.length === 1 ? selectedNodes[0] : undefined;
  const selectedEdges = edges.filter((e) => e.selected);
  const edge = !node && selectedEdges.length === 1 ? selectedEdges[0] : undefined;
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const nameOf = (id: string) => byId.get(id)?.data.label.trim() || t("diagrams.panel.unnamed");

  useEffect(() => {
    if (!focusLabel || !node) return;
    document.getElementById(labelId)?.focus();
    setFocusLabel(false);
  }, [focusLabel, node, labelId, setFocusLabel]);

  const select = useCallback(
    (id: string) => {
      setNodes((ns) => ns.map((n) => (n.selected !== (n.id === id) ? { ...n, selected: n.id === id } : n)));
      setEdges((es) => es.map((e) => (e.selected ? { ...e, selected: false } : e)));
    },
    [setNodes, setEdges],
  );
  return { selectedNodes, node, selectedEdges, edge, byId, nameOf, select };
}

type Selection = ReturnType<typeof useSelection>;

/** Placing nodes: shapes, icons, content and dropped files, and a child under the chosen node. */
export function usePlacement(c: State & Present & Export & Selection) {
  const { type, flow, wrap, attach, setNodes, edges, setEdges, setFocusLabel, node } = c;
  const place = useCallback(
    (shape: DiagramShape, at: { x: number; y: number }, extra: Partial<ShapeData> = {}) => {
      const [w, h] = SIZE[shape];
      const created: ShapeNode = {
        id: uid(),
        type: "shape",
        position: { x: at.x - w / 2, y: at.y - h / 2 },
        width: w,
        height: h,
        zIndex: layer(shape),
        selected: true,
        data: {
          ...BLANK,
          label: "",
          shape,
          color: shape === "sticky" ? "sticky" : BACKDROP.has(shape) ? "navySoft" : "white",
          ...extra,
        },
      };
      setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)).concat(created));
      setEdges((es) => es.map((e) => (e.selected ? { ...e, selected: false } : e)));
      setFocusLabel(true);
      return created;
    },
    [setNodes, setEdges, setFocusLabel],
  );

  const viewCentre = () => {
    const r = wrap.current?.getBoundingClientRect();
    return r ? flow.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 }) : { x: 0, y: 0 };
  };
  const addShape = (shape: DiagramShape) => place(shape, viewCentre());
  const patchNode = (id: string, patch: Partial<ShapeData>) =>
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)));
  const addIcon = (icon: IconName) => (node ? patchNode(node.id, { icon }) : place("round", viewCentre(), { icon }));
  /** A node for a piece of content, or (with a node chosen) a link on that node. */
  const addContent = (c: DiagramContent, at?: { x: number; y: number }) => {
    attach?.remember(c);
    const link = { kind: c.kind, id: c.id };
    if (!at && node) {
      if (!node.data.links.some((l) => l.kind === c.kind && l.id === c.id))
        patchNode(node.id, { links: [...node.data.links, link].slice(0, 10) });
      return;
    }
    place("round", at ?? viewCentre(), { label: c.title, icon: KIND_ICON[c.kind], links: [link] });
  };
  /** Files dropped from the computer: uploaded, each on a node of its own. */
  const dropFiles = async (list: File[], at: { x: number; y: number }) => {
    if (!attach) return;
    for (const [i, file] of list.slice(0, 10).entries()) {
      const saved = await attach.upload(file);
      if (saved)
        place(
          "round",
          { x: at.x + i * 30, y: at.y + i * 70 },
          { label: saved.filename, icon: "file", files: [saved.id] },
        );
    }
  };

  /** A node under the chosen one: to the right in a mind map, below elsewhere, after its siblings. */
  const addChild = () => {
    if (!node) return;
    const w = node.width ?? SIZE.round[0],
      h = node.height ?? SIZE.round[1];
    const siblings = edges.filter((e) => e.source === node.id && e.data?.kind !== "dependency").length;
    const at =
      type === "mindmap"
        ? {
            x: node.position.x + w + 80 + SIZE.round[0] / 2,
            y: node.position.y + h / 2 + siblings * (SIZE.round[1] + 20),
          }
        : {
            x: node.position.x + w / 2 + siblings * (SIZE.round[0] + 24),
            y: node.position.y + h + 70 + SIZE.round[1] / 2,
          };
    const child = place(type === "fishbone" ? "text" : "round", at);
    setEdges((es) =>
      es.concat(
        toEdge({
          id: uid(),
          source: node.id,
          target: child.id,
          kind: NEW_EDGE[type] === "dependency" ? "branch" : NEW_EDGE[type],
          label: "",
        }),
      ),
    );
  };
  return { place, viewCentre, addShape, patchNode, addIcon, addContent, dropFiles, addChild };
}

type Placement = ReturnType<typeof usePlacement>;

/** Lines between nodes, a dependency by clicking, and what is dropped on the canvas. */
export function useConnect(c: State & Present & Export & Selection & Placement) {
  const { type, flow, edges, setEdges, dependFrom, setDependFrom, select, place, addContent, dropFiles } = c;
  const connect = useCallback(
    (source: string, target: string, kind: DiagramEdgeKind) =>
      setEdges((es) => addEdge(toEdge({ id: uid(), source, target, kind, label: "" }), es)),
    [setEdges],
  );
  const onConnect = useCallback((c: Connection) => connect(c.source, c.target, NEW_EDGE[type]), [connect, type]);

  const onNodeClick: NodeMouseHandler<ShapeNode> = (_, clicked) => {
    if (!dependFrom) return;
    if (
      clicked.id !== dependFrom &&
      !edges.some((e) => e.data?.kind === "dependency" && e.source === dependFrom && e.target === clicked.id)
    ) {
      connect(dependFrom, clicked.id, "dependency");
    }
    select(dependFrom);
    setDependFrom(null);
  };

  const onDrop = (e: DragEvent) => {
    const at = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const raw = e.dataTransfer.getData(DRAG_TYPE);
    if (!raw) {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      void dropFiles([...e.dataTransfer.files], at);
      return;
    }
    e.preventDefault();
    const what = JSON.parse(raw) as Dragged;
    if ("shape" in what) place(what.shape, at);
    else if ("icon" in what) place("round", at, { icon: what.icon });
    else addContent(what.content, at);
  };

  return { connect, onConnect, onNodeClick, onDrop };
}

type Connect = ReturnType<typeof useConnect>;

/** Editing a line or a node's shape, the keys on the canvas, and the lines as the panels read them. */
export function useEdits(c: State & Present & Export & Selection & Placement & Connect) {
  const {
    readOnly,
    presenting,
    setPresenting,
    stepping,
    setNodes,
    edges,
    setEdges,
    dependFrom,
    setDependFrom,
    stop,
    steps,
    go,
    node,
    addChild,
  } = c;
  const patchEdge = (id: string, patch: Partial<LineData>) =>
    setEdges((es) =>
      es.map((e) => {
        if (e.id !== id || !e.data) return e;
        const data = { ...e.data, ...patch };
        return { ...e, data, markerEnd: marker(data.kind) };
      }),
    );
  const setShape = (id: string, shape: DiagramShape) => {
    const [w, h] = SIZE[shape];
    setNodes((ns) =>
      ns.map((x) =>
        x.id === id
          ? {
              ...x,
              width: w,
              height: h,
              zIndex: layer(shape),
              data: { ...x.data, shape, color: shape === "sticky" ? "sticky" : x.data.color },
            }
          : x,
      ),
    );
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (stepping) {
      if (e.key === "Escape" && presenting) setPresenting(false);
      if (!steps) return;
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") go(stop + 1);
      if (e.key === "ArrowLeft" || e.key === "PageUp") go(stop - 1);
      return;
    }
    if (readOnly) return;
    const typing =
      e.target instanceof HTMLElement &&
      (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
    if (e.key === "Escape" && dependFrom) setDependFrom(null);
    if (e.key === "Tab" && node && !typing) {
      e.preventDefault();
      addChild();
    }
  };

  const fitViewOptions = useMemo(() => ({ padding: 0.2, maxZoom: 1 }), []);
  const plainEdges = edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    kind: e.data?.kind ?? "arrow",
  }));
  const canvasOnly = (e: { kind: DiagramEdgeKind }) => e.kind === "branch";
  return { patchEdge, setShape, onKeyDown, fitViewOptions, plainEdges, canvasOnly };
}

/** Everything the editor shows and does, from its hooks in their fixed order. */
export function useEditor(props: EditorProps) {
  const statePart = useEditorState(props);
  const presentPart = usePresenting({ ...statePart });
  const exportPart = useExport({ ...statePart, ...presentPart });
  const selectionPart = useSelection({ ...statePart, ...presentPart, ...exportPart });
  const placementPart = usePlacement({ ...statePart, ...presentPart, ...exportPart, ...selectionPart });
  const connectPart = useConnect({ ...statePart, ...presentPart, ...exportPart, ...selectionPart, ...placementPart });
  const editsPart = useEdits({
    ...statePart,
    ...presentPart,
    ...exportPart,
    ...selectionPart,
    ...placementPart,
    ...connectPart,
  });
  return {
    ...statePart,
    ...presentPart,
    ...exportPart,
    ...selectionPart,
    ...placementPart,
    ...connectPart,
    ...editsPart,
  };
}

export type EditorView = ReturnType<typeof useEditor>;
