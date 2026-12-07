/** What the evaluations page and its parts share: what a round is opened for and the form versions to compare. */

import type { EvaluationCampaignView } from "@academy/contracts";

/** What a round of answers is opened for: a course or a session. */
export type TargetKind = "course" | "session";

/** A form version some round used, offered for comparing the results of its rounds. */
export type FormVersion = { id: string; title: string; version: number };

/** The form versions the rounds used, each once, in the place of its first round. */
export const formVersions = (campaigns: EvaluationCampaignView[]): FormVersion[] => [
  ...new Map(
    campaigns.map((c) => [c.formVersionId, { id: c.formVersionId, title: c.title, version: c.version }]),
  ).values(),
];

/** The closed rounds of one form version, at most 20: the ones whose results are compared side by side. */
export const comparedRounds = (campaigns: EvaluationCampaignView[], versionId: string): EvaluationCampaignView[] =>
  campaigns.filter((c) => c.formVersionId === versionId && c.closedAt).slice(0, 20);
