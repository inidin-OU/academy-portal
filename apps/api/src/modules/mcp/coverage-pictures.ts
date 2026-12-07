import type { Exclusion } from "./coverage.js";

/** The routes of pictures in lesson texts without a tool (ADR 0175, 0562): the trainer's steps in the portal's editor. */
export const PICTURE_EXCLUSIONS: readonly Exclusion[] = [
  {
    match: /^(POST|GET) \/v1\/courses\/\{\}\/lesson-pictures$|^DELETE \/v1\/courses\/\{\}\/lesson-pictures\/\{\}$/,
    reason:
      "pictures in lesson texts are added in the portal's editor, where the trainer describes each one (its required description) and sees it (ADR 0562); a tool for agents is a later step",
  },
];
