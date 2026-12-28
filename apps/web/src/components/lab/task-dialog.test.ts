// The task dialog for a workplace lab task: the kind of lab instead of a language, and none
// of a coding task's tests, test-decided review or time limit per run.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LabTask } from "@academy/contracts";
import { I18nProvider } from "@/lib/i18n";
import { TaskDialog } from "./task-dialog";

const task = (language: LabTask["language"]): LabTask => ({
  id: "00000000-0000-4000-8000-000000000001",
  classId: "00000000-0000-4000-8000-000000000002",
  title: "Rechnung",
  instructions: "",
  language,
  starter: { "scenarios/szenario.yaml": "extends: 02-prompt-injection.yaml\n" },
  tests: "",
  ioTests: [],
  timeoutMs: 5000,
  review: "trainer",
  dueAt: null,
  createdAt: "2026-12-07T10:00:00Z",
  environment: { environmentId: "00000000-0000-4000-8000-000000000003", title: "Arbeitsplatz", version: 1 },
  learners: 1,
  submitted: 0,
  decided: 0,
});

const render = (language: LabTask["language"]) =>
  renderToStaticMarkup(
    createElement(
      I18nProvider,
      null,
      createElement(TaskDialog, {
        token: "t",
        classId: "c",
        task: task(language),
        onClose: () => {},
        onSaved: () => {},
      }),
    ),
  );

describe("the task dialog", () => {
  it("shows a workplace task as the workplace lab, without tests, test-decided review or time limit", () => {
    const html = render("workplace");
    expect(html).toContain("Kind of lab");
    expect(html).toMatch(/<option value="workplace" selected="">Workplace lab<\/option>/);
    expect(html).not.toContain("Time limit per run");
    expect(html).not.toMatch(/<legend[^>]*>Input\/output tests/i);
    // Review: the trainer decides, fixed.
    expect(html).toMatch(/<select disabled=""[^>]*>[^]*?<option value="trainer" selected=""/);
  });

  it("keeps a language's tests and time limit for a coding task", () => {
    const html = render("python");
    expect(html).not.toContain("Kind of lab");
    expect(html).toContain("Time limit per run");
    expect(html).toMatch(/<legend[^>]*>Input\/output tests/i);
    expect(html).not.toContain(">Workplace lab<");
  });
});
