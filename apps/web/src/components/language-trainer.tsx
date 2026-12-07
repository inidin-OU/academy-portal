"use client";

import { useTrainer } from "./language-trainer/use-trainer";
import { homeView, learnedView, placementStartView, placementView, practiceView } from "./language-trainer/views";
export { useLevelName } from "./language-trainer/common";

/**
 * The language trainer (ADR 0218), the companion's "Languages" tab: my languages with how well I do
 * each skill as far as known, a placement conversation, and talking with the partner at my level.
 */
export function LanguagesPanel() {
  const tr = useTrainer();
  const { token, active, learned } = tr;
  if (!token) return null;
  const c = { ...tr, token };
  if (active?.kind === "practice") return practiceView(c, active);
  if (active && !active.started) return placementStartView(c, active);
  if (active) return placementView(c, active);
  if (learned) return learnedView(c, learned);
  return homeView(c);
}
