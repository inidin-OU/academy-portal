"use client";

/** The editor's panels: on the canvas (present, export, steps, hints) and beside it (node, line, board). */

import { Panel } from "@xyflow/react";
import { type DiagramEdgeKind } from "@academy/contracts";
import { Button, Field, Input, Select } from "@/components/ui";
import { Icon } from "../look";
import { relationsOf } from "../model";
import { BoardPanel, CARD, NodeCard, NodeSummary, Section } from "../panels";
import type { EditorView } from "./use-editor";

/** The panels on the canvas: presenting and exporting, the steps of a presentation, the library and rules buttons, and the hints. */
export function FlowPanels({ e }: { e: EditorView }) {
  const {
    follow,
    presenting,
    setPresenting,
    still,
    t,
    rulesOpen,
    setRulesOpen,
    setNodes,
    setEdges,
    libraryOpen,
    setLibraryOpen,
    dependFrom,
    setDependFrom,
    stops,
    stop,
    steps,
    go,
    exportAs,
    node,
    edge,
    nameOf,
  } = e;
  return (
    <>
      {!follow && (
        <Panel position="top-right" className="flex gap-1.5">
          {presenting ? (
            <Button variant="secondary" className="px-2.5 py-1 text-xs" onClick={() => setPresenting(false)}>
              {t("diagrams.present.end")}
            </Button>
          ) : (
            <>
              <Button variant="secondary" className="px-2.5 py-1 text-xs" onClick={() => setPresenting(true)}>
                <Icon name="play" className="size-3.5" />
                {t("diagrams.present.start")}
              </Button>
              <Button
                variant="secondary"
                className="px-2.5 py-1 text-xs"
                title={t("diagrams.export.hint")}
                onClick={() => void exportAs("png")}
              >
                {t("diagrams.export.png")}
              </Button>
              <Button
                variant="secondary"
                className="px-2.5 py-1 text-xs"
                title={t("diagrams.export.hint")}
                onClick={() => void exportAs("svg")}
              >
                {t("diagrams.export.svg")}
              </Button>
            </>
          )}
        </Panel>
      )}
      {steps && stops.length > 1 && (
        <Panel
          position="bottom-center"
          className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-2 py-1 shadow-md"
        >
          <button
            type="button"
            aria-label={t("diagrams.present.back")}
            disabled={stop === 0}
            onClick={() => go(stop - 1)}
            className="grid size-8 place-items-center rounded-full hover:bg-slate-100 disabled:opacity-30"
          >
            <Icon name="back" className="size-4" />
          </button>
          <span className="min-w-14 text-center text-xs font-semibold tabular-nums">
            {t("diagrams.present.step", { n: stop + 1, total: stops.length })}
          </span>
          <button
            type="button"
            aria-label={t("diagrams.present.next")}
            disabled={stop >= stops.length - 1}
            onClick={() => go(stop + 1)}
            className="grid size-8 place-items-center rounded-full hover:bg-slate-100 disabled:opacity-30"
          >
            <Icon name="next" className="size-4" />
          </button>
        </Panel>
      )}
      {!still && (
        <Panel position="top-left" className="flex gap-2 xl:hidden">
          <Button
            variant="secondary"
            className="px-2.5 py-1 text-xs lg:hidden"
            aria-expanded={libraryOpen}
            onClick={() => setLibraryOpen((o) => !o)}
          >
            {libraryOpen ? t("diagrams.library.hide") : t("diagrams.library.show")}
          </Button>
          <Button
            variant="secondary"
            className="px-2.5 py-1 text-xs"
            aria-expanded={rulesOpen && !node && !edge}
            onClick={() => {
              setRulesOpen(!(rulesOpen && !node && !edge));
              setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
              setEdges((es) => es.map((e) => (e.selected ? { ...e, selected: false } : e)));
            }}
          >
            {rulesOpen && !node && !edge ? t("diagrams.rules.hide") : t("diagrams.rules.show")}
          </Button>
        </Panel>
      )}
      {!still && (
        <Panel position="top-center">
          {dependFrom ? (
            <p className="flex max-w-md items-center gap-2 rounded-lg border border-teal-300 bg-teal-50 px-3 py-2 text-xs text-teal-900 shadow-sm">
              {t("diagrams.panel.dependHint", { label: nameOf(dependFrom) })}
              <button type="button" className="font-semibold underline" onClick={() => setDependFrom(null)}>
                {t("diagrams.panel.cancel")}
              </button>
            </p>
          ) : (
            !node &&
            !edge && (
              <p className="max-w-md rounded-lg border border-slate-200 bg-white/90 px-3 py-2 text-center text-xs text-slate-600 shadow-sm">
                {t("diagrams.editor.hint")}
              </p>
            )
          )}
        </Panel>
      )}
    </>
  );
}

/** Beside the canvas: the chosen node (to read or to edit), the chosen line, or the board and its SmartRules. */
export function SidePanel({ e }: { e: EditorView }) {
  const {
    readOnly,
    flow,
    presenting,
    still,
    labelId,
    t,
    rules,
    setRules,
    rulesOpen,
    nodes,
    edges,
    dependFrom,
    setDependFrom,
    money,
    figures,
    node,
    edge,
    nameOf,
    select,
    patchNode,
    addChild,
    patchEdge,
    setShape,
    plainEdges,
    canvasOnly,
  } = e;
  return (
    <>
      {still ? (
        node &&
        !presenting && (
          <aside
            className={`absolute inset-y-2 right-2 z-10 w-72 overflow-y-auto xl:static xl:w-80 xl:shrink-0 ${CARD}`}
            aria-label={t("diagrams.panel.node")}
          >
            <NodeSummary
              data={node.data}
              result={figures.values.get(node.id)}
              rules={rules}
              money={money}
              relations={relationsOf(node.id, plainEdges, t)}
              nameOf={nameOf}
              onSelect={select}
              links={!readOnly}
            />
          </aside>
        )
      ) : node ? (
        <aside
          className={`absolute inset-y-2 right-2 z-10 w-72 overflow-y-auto xl:static xl:w-80 xl:shrink-0 ${CARD}`}
          aria-label={t("diagrams.panel.node")}
        >
          <NodeCard
            key={node.id}
            id={node.id}
            data={node.data}
            labelId={labelId}
            result={figures.values.get(node.id)}
            rules={rules}
            money={money}
            relations={relationsOf(node.id, plainEdges, t)}
            childCount={plainEdges.filter((e) => e.source === node.id && canvasOnly(e)).length}
            nameOf={nameOf}
            dependFrom={dependFrom}
            onPatch={(patch) => patchNode(node.id, patch)}
            onShape={(shape) => setShape(node.id, shape)}
            onAddChild={addChild}
            onDepend={() => setDependFrom(dependFrom === node.id ? null : node.id)}
            onSelect={select}
            onRemoveEdge={(id) => void flow.deleteElements({ edges: [{ id }] })}
            onDelete={() => void flow.deleteElements({ nodes: [{ id: node.id }] })}
          />
        </aside>
      ) : edge ? (
        <aside
          className={`absolute top-2 right-2 z-10 w-72 xl:static xl:w-80 xl:shrink-0 ${CARD}`}
          aria-label={t("diagrams.panel.edge")}
        >
          <Section title={t("diagrams.panel.edge")}>
            <p className="text-xs text-slate-600">
              {nameOf(edge.source)} → {nameOf(edge.target)}
            </p>
            <Field label={t("diagrams.panel.kind")}>
              <Select
                value={edge.data?.kind ?? "arrow"}
                onChange={(e) => patchEdge(edge.id, { kind: e.target.value as DiagramEdgeKind })}
              >
                <option value="branch">{t("diagrams.panel.branch")}</option>
                <option value="arrow">{t("diagrams.panel.arrow")}</option>
                <option value="dependency">{t("diagrams.panel.dependency")}</option>
              </Select>
            </Field>
            <Field label={t("diagrams.panel.edgeLabel")}>
              <Input
                maxLength={100}
                value={edge.data?.label ?? ""}
                placeholder={t("diagrams.panel.edgeLabelPlaceholder")}
                onChange={(e) => patchEdge(edge.id, { label: e.target.value })}
              />
            </Field>
            <Button
              variant="ghost"
              className="px-2.5 py-1 text-xs text-red-600!"
              onClick={() => void flow.deleteElements({ edges: [{ id: edge.id }] })}
            >
              {t("diagrams.panel.delete")}
            </Button>
          </Section>
        </aside>
      ) : (
        <aside
          className={`${rulesOpen ? "absolute inset-y-2 right-2 z-10 block w-72" : "hidden"} shrink-0 overflow-y-auto xl:static xl:block xl:w-80 ${CARD}`}
          aria-label={t("diagrams.board.title")}
        >
          <BoardPanel
            counts={[
              { label: t("diagrams.board.nodes"), value: nodes.length },
              { label: t("diagrams.board.lines"), value: edges.length },
              { label: t("diagrams.status.done"), value: nodes.filter((n) => n.data.status === "done").length },
            ]}
            totals={figures.totals}
            rules={rules}
            onRules={setRules}
            money={money}
          />
        </aside>
      )}
    </>
  );
}
