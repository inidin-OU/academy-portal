/** The node and line views React Flow draws, kept at module level so their identity never changes. */

import { ShapeNodeView } from "./node-view";
import { LineEdgeView } from "./edge-view";

export const nodeTypes = { shape: ShapeNodeView };
export const edgeTypes = { line: LineEdgeView };
