"use client";
// The diagram editor and, read-only, the viewer of a diagram lesson; nodes take the palette their room gives (ADR 0598).

import "@xyflow/react/dist/style.css";
import { useContext } from "react";
import { Background, ConnectionMode, Controls, MiniMap, ReactFlow, ReactFlowProvider } from "@xyflow/react";
import { PATH } from "./look";
import { DiagramPalette } from "./palette";
import { type ShapeData } from "./model";
import { ShapeNode, LineEdge, DRAG_TYPE, PathStyle, Live, EditorProps } from "./editor/flow-model";
import { nodeTypes, edgeTypes } from "./editor/flow-types";
import { Library } from "./editor/library";
import { useEditor } from "./editor/use-editor";
import { FlowPanels, SidePanel } from "./editor/panels";

/**
 * The diagram editor (React Flow): a library of shapes and icons, the canvas, and the info card of the
 * chosen node or line. Reports the document whenever its content changes (not on selection); saving
 * is up to the page. Everything runs in the browser, nothing is fetched from elsewhere.
 */
export default function DiagramEditor(props: EditorProps) {
  return (
    <ReactFlowProvider>
      <Editor {...props} />
    </ReactFlowProvider>
  );
}

function Editor(props: EditorProps) {
  const e = useEditor(props);
  const palette = useContext(DiagramPalette);
  const {
    type,
    overview,
    wrap,
    outer,
    still,
    t,
    attach,
    nodes,
    onNodesChange,
    edges,
    onEdgesChange,
    setFocusLabel,
    libraryOpen,
    dependFrom,
    setDependFrom,
    live,
    node,
    addShape,
    addIcon,
    addContent,
    onConnect,
    onNodeClick,
    onDrop,
    onKeyDown,
    fitViewOptions,
  } = e;
  return (
    <PathStyle.Provider value={PATH[type]}>
      <Live.Provider value={live}>
        <div
          ref={outer}
          className="relative flex size-full bg-white text-slate-900"
          onKeyDown={onKeyDown}
          tabIndex={-1}
        >
          {!still && (
            <aside
              className={`${libraryOpen ? "absolute inset-y-2 left-2 z-20 flex rounded-xl border shadow-lg" : "hidden"} w-56 shrink-0 flex-col border-slate-200 bg-white lg:static lg:flex lg:rounded-none lg:border-0 lg:border-r lg:shadow-none dark:border-slate-700 dark:bg-slate-900`}
              aria-label={t("diagrams.library.title")}
            >
              <Library onShape={addShape} onIcon={addIcon} onContent={(c) => addContent(c)} hasNode={Boolean(node)} />
            </aside>
          )}

          <div
            ref={wrap}
            className="relative min-w-0 flex-1"
            onDragOver={(e) =>
              (e.dataTransfer.types.includes(DRAG_TYPE) || (attach && e.dataTransfer.types.includes("Files"))) &&
              e.preventDefault()
            }
            onDrop={onDrop}
            role="application"
            aria-label={t("diagrams.editor.canvas")}
          >
            <ReactFlow<ShapeNode, LineEdge>
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={still ? undefined : onConnect}
              onNodeClick={onNodeClick}
              nodesDraggable={!still}
              nodesConnectable={!still}
              edgesFocusable={!still}
              onPaneClick={() => setDependFrom(null)}
              isValidConnection={(c) => c.source !== c.target}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              connectionMode={ConnectionMode.Loose}
              deleteKeyCode={still ? null : ["Delete", "Backspace"]}
              onNodeDoubleClick={still ? undefined : () => setFocusLabel(true)}
              fitView
              fitViewOptions={fitViewOptions}
              minZoom={0.2}
              maxZoom={2.5}
              snapToGrid
              snapGrid={[10, 10]}
              className={dependFrom ? "cursor-crosshair" : undefined}
            >
              <Background gap={22} size={1.4} color="#d9e2ee" />
              <Controls showInteractive={false} position="bottom-left" />
              {overview && (
                <MiniMap
                  pannable
                  zoomable
                  position="bottom-right"
                  nodeColor={(n) => palette[(n.data as ShapeData).color].stroke}
                  maskColor="rgba(238,243,250,0.7)"
                />
              )}
              <FlowPanels e={e} />
            </ReactFlow>
          </div>

          <SidePanel e={e} />
        </div>
      </Live.Provider>
    </PathStyle.Provider>
  );
}
