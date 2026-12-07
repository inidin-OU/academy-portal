"use client";

/** A line between two nodes, drawn from side to side. */

import { useContext } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  useInternalNode,
  type EdgeProps,
  type InternalNode,
} from "@xyflow/react";
import { LineEdge, TEAL, PathStyle } from "./flow-model";

/** Where a line leaves a node: the middle of the side that faces the other node. */
export function end(n: InternalNode, toward: { x: number; y: number }): [number, number, Position] {
  const { x, y } = n.internals.positionAbsolute;
  const w = n.measured.width ?? n.width ?? 0;
  const h = n.measured.height ?? n.height ?? 0;
  const cx = x + w / 2,
    cy = y + h / 2;
  const dx = toward.x - cx,
    dy = toward.y - cy;
  if (Math.abs(dx) * h > Math.abs(dy) * w) return dx > 0 ? [x + w, cy, Position.Right] : [x, cy, Position.Left];
  return dy > 0 ? [cx, y + h, Position.Bottom] : [cx, y, Position.Top];
}
export const middle = (n: InternalNode) => ({
  x: n.internals.positionAbsolute.x + (n.measured.width ?? 0) / 2,
  y: n.internals.positionAbsolute.y + (n.measured.height ?? 0) / 2,
});

/** A line between two nodes, wherever they are: branches soft, arrows darker, dependencies dashed teal. */
export function LineEdgeView({ id, source, target, markerEnd, data, selected }: EdgeProps<LineEdge>) {
  const from = useInternalNode(source);
  const to = useInternalNode(target);
  const style = useContext(PathStyle);
  if (!from || !to) return null;
  const [sourceX, sourceY, sourcePosition] = end(from, middle(to));
  const [targetX, targetY, targetPosition] = end(to, middle(from));
  const args = { sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition };
  const kind = data?.kind ?? "arrow";
  // Dependencies cut across the structure, so they always curve.
  const [path, labelX, labelY] =
    kind === "dependency"
      ? getBezierPath(args)
      : style === "straight"
        ? getStraightPath(args)
        : style === "step"
          ? getSmoothStepPath({ ...args, borderRadius: 10 })
          : getBezierPath(args);
  const stroke = selected ? "#1fb5b0" : kind === "branch" ? "#9db5d9" : kind === "dependency" ? TEAL : "#5a6a84";
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={16}
        style={{
          stroke,
          strokeWidth: kind === "branch" ? 2.4 : 1.7,
          strokeDasharray: kind === "dependency" ? "6 5" : undefined,
        }}
      />
      {data?.label && (
        <EdgeLabelRenderer>
          <div
            className={`nodrag nopan absolute rounded-full border bg-white px-2 py-0.5 text-[11px] font-semibold ${kind === "dependency" ? "border-teal-300 text-teal-800" : "border-slate-300 text-slate-700"}`}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, pointerEvents: "all" }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
