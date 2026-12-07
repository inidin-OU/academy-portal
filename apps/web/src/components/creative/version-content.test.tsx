/** Verifies which viewer and access context a saved creative version receives. */
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { StaticDoc } from "./canvas-doc";
import { CanvasVersion } from "./canvas-review";
import { CreativeVersionContent } from "./version-content";

vi.mock("./canvas-doc", () => ({ StaticDoc: vi.fn(() => null) }));
vi.mock("./canvas-review", () => ({ CanvasVersion: vi.fn(() => null) }));

const place = { token: "fixture", spaceId: "space", artifactId: "artifact", versionId: "saved" };

it("opens a saved document in the static viewer without passing room access", () => {
  const doc = { type: "doc", content: [{ type: "paragraph" }] };
  renderToStaticMarkup(<CreativeVersionContent kind="canvas" title="Notes" content={{ doc }} place={place} />);
  expect(vi.mocked(StaticDoc).mock.calls.map(([props]) => props)).toEqual([{ token: null, spaceId: "", doc }]);
});

it("opens a saved whiteboard with its own file location and review marks", () => {
  const scene = { elements: [] };
  const marking = { canMark: true, marks: [{ id: "mark", x: 1, y: 2, width: 3, height: 4, state: "open" as const }] };
  renderToStaticMarkup(
    <CreativeVersionContent kind="whiteboard" title="Plan" content={scene} place={place} marking={marking} />,
  );
  expect(vi.mocked(CanvasVersion).mock.calls.map(([props]) => props)).toEqual([
    { scene, title: "Plan", place, ...marking },
  ]);
});
