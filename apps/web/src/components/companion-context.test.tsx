/** Checks that the public dock provider also reaches consumers using the shared companion hook. */
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { useCompanion } from "./companion-context";
import { CompanionProvider, useCompanion as useDock } from "./companion-overlay";

vi.mock("./language-trainer", () => ({ LanguagesPanel: () => null }));
vi.mock("./mentor-panel", () => ({ MentorPanel: () => null }));

it("shares the dock provider state with consumers of both companion entry points", () => {
  const readings: ReturnType<typeof useCompanion>[] = [];
  function ReadDock() {
    const shared = useCompanion();
    const dock = useDock();
    expect(dock).toBe(shared);
    readings.push(shared);
    return null;
  }

  renderToStaticMarkup(
    <>
      <ReadDock />
      <CompanionProvider>
        <ReadDock />
        <ReadDock />
      </CompanionProvider>
    </>,
  );
  const [outside, first, second] = readings;
  expect(readings).toHaveLength(3);
  expect(first).toMatchObject({ open: false, mode: "courses" });
  expect(first).toBe(second);
  expect(first).not.toBe(outside);
});
