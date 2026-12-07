/** Verifies the factory job card's credit badge and its explanation of the next attempt. */
import type { KitJobView } from "@academy/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { JobCard, waitsForCredit } from "./jobs";

const now = "2027-01-15T12:00:00Z";
const waitingForCredit: KitJobView = {
  id: "job",
  topicId: "topic",
  blockKey: null,
  projectKey: null,
  versionId: null,
  kind: "verify",
  status: "queued",
  stepwise: false,
  waitReason: null,
  output: null,
  stage: "verify",
  error: "ai_resources: no model has credit left (fixture)",
  attempts: 1,
  maxAttempts: 3,
  retryAt: now,
  stuck: false,
  updatedAt: now,
  costEur: 0,
  costCap: 1,
  models: {},
  log: [],
  checks: [],
  brief: null,
  createdAt: now,
  finishedAt: null,
};

function render(job: KitJobView) {
  return renderToStaticMarkup(
    <I18nProvider>
      <JobCard token="fixture" job={job} canWrite={false} onChanged={() => {}} />
    </I18nProvider>,
  );
}

it("shows the credit badge and retry explanation for active jobs awaiting provider credit", () => {
  for (const status of ["queued", "running"] as const) {
    const html = render({ ...waitingForCredit, status });
    expect(html.split(/<[^>]+>/)).toContain("waiting for credit");
    expect(html).toContain("Waiting for AI credit at the providers.");
  }
});

it("keeps ordinary retries and completed credit errors out of the credit wait state", () => {
  const html = render({ ...waitingForCredit, error: "temporary model error" });
  expect(html.split(/<[^>]+>/)).toContain("trying again");
  expect(html).toContain("Attempt 1 of 3 failed.");
  for (const status of ["waiting", "done", "failed", "cancelled"] as const) {
    expect(waitsForCredit({ ...waitingForCredit, status })).toBe(false);
  }
  expect(waitsForCredit({ ...waitingForCredit, error: null })).toBe(false);
});
