// Exercise the callbacks handed directly to both embedded diagram editors, without mounting Excalidraw.
import { DiagramDoc } from "@academy/contracts";
import { describe, expect, it, vi } from "vitest";
import { DiagramTileDocument } from "./canvas-diagram";

const doc = DiagramDoc.parse({ nodes: [], edges: [] });
describe("diagram tile edits entering the board save queue", () => {
  for (const type of ["flow", "kanban"] as const) {
    it("hands a " + type + " edit to the board immediately with its tile metadata", () => {
      const write = vi.fn();
      const data = { type, title: "Sprint", colour: "teal", doc };
      const view = DiagramTileDocument({ type, doc, title: "Sprint", data, write });
      const next = { ...doc, edges: [...doc.edges] };
      expect(view.props.readOnly).toBe(false);
      view.props.onChange(next);
      expect(write).toHaveBeenCalledExactlyOnceWith({ ...data, doc: next });
      expect(write.mock.calls[0]?.[0].doc).toBe(next);
    });
  }

  it("passes no edit callback when the current board view is read-only", () => {
    const view = DiagramTileDocument({ type: "kanban", doc, title: "Sprint", data: {} });
    expect(view.props.readOnly).toBe(true);
    expect(view.props.onChange).toBeUndefined();
  });
});
