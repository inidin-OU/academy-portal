/** A model provider for the factory's tests: answers each task from a script (moved from src/kits/factory.ts). */
import type { KitTask } from "@academy/contracts";
import type { z } from "zod";
import { withStable, type LlmProvider } from "../src/ai/provider.js";

export type ScriptedAnswers = Partial<Record<KitTask, (prompt: string) => unknown>>;
export const scriptedLlm = (answers: ScriptedAnswers, model = "scripted"): LlmProvider =>
  ({
    name: "fake",
    streamTutor: () => Promise.reject(new Error("not used")),
    check: () => Promise.resolve(),
    generateJson: <T>(req: { feature: string; prompt: string; stable?: string; schema: z.ZodType<T> }) => {
      const task = req.feature.replace(/^kit_/, "") as KitTask;
      // A script without a check list: none listed, so it is taken from the block once written (ADR 0505).
      const answer = answers[task] ?? (task === "checklist" ? () => ({ units: [], whole: [] }) : undefined);
      if (!answer) return Promise.reject(new Error(`no scripted answer for ${task}`));
      // The stable part first, as a provider reads it (ADR 0414).
      return Promise.resolve({
        value: req.schema.parse(answer(withStable(req))),
        model,
        usage: { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0 },
        stopReason: "end_turn",
      });
    },
  }) as LlmProvider;
