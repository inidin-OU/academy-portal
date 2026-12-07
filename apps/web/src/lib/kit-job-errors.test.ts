import { describe, expect, it } from "vitest";
import { jobErrorKind } from "./kit-job-errors";

describe("a factory job's error in plain words", () => {
  it("tells the AI switched off, a missing second provider and a missing provider apart", () => {
    expect(jobErrorKind("platform_ai_off: the platform's AI is switched off (Admin console → AI → AI providers)")).toBe(
      "aiOff",
    );
    expect(jobErrorKind("org_ai_off: the organisation's AI is switched off")).toBe("aiOff");
    expect(jobErrorKind("kit_no_independent_provider: a check never takes the provider whose work it checks, …")).toBe(
      "noChecker",
    );
    expect(jobErrorKind("kit_task_unconfigured: no provider with a model for it is set")).toBe("noModel");
  });

  it("keeps the model errors and leaves anything else as it is", () => {
    expect(jobErrorKind("ai_resources: no model has credit left (opus)")).toBe("credit");
    expect(jobErrorKind("every model of the task failed: opus: cut off at the model's output limit")).toBe("cutOff");
    expect(jobErrorKind("the answer was not valid JSON")).toBe("invalid");
    expect(jobErrorKind("kit_job_running: a job for this block is running already")).toBeNull();
  });
});
