"use client";

/** What LearningObjectForm and its parts share. */

import {
  AssignmentContent,
  type PolicyContent,
  type LabIoTest,
  type LabLanguage,
  type LearningObject,
  type LearningObjectType,
  type QuizQuestion,
  type StagePicture,
  authorableLearningObjectTypes,
} from "@academy/contracts";
import { questionComplete, type QuizRules } from "@/components/authoring";

/** What the form edits, as the content functions read it. */
export type FormState = {
  type: LearningObjectType;
  item?: LearningObject | undefined;
  sessionContent: { sessionIds: string[]; seriesId: string | null };
  body: string;
  /** A reading's own picture (ADR 0592). */
  picture?: StagePicture | undefined;
  questions: QuizQuestion[];
  passPct: string;
  rules: QuizRules;
  labLanguage: LabLanguage;
  starter: string;
  tests: string;
  unitTests: boolean;
  ioTests: LabIoTest[];
  labSeconds: string;
  presentationId: string;
  whiteboardId: string;
  diagramId: string;
  assignment: AssignmentContent;
  policy: PolicyContent;
};

/** The item's content as saved: what the form shows of its type; fields it does not show (a video's checkpoints) are kept. */
export function contentOf({
  type,
  item,
  sessionContent,
  body,
  picture,
  questions,
  passPct,
  rules,
  labLanguage,
  starter,
  tests,
  unitTests,
  ioTests,
  labSeconds,
  presentationId,
  whiteboardId,
  diagramId,
  assignment,
  policy,
}: FormState) {
  return type === "session"
    ? sessionContent
    : type === "reading"
      ? { ...item?.content, body, picture }
      : type === "quiz"
        ? {
            ...item?.content,
            questions,
            passThreshold: Math.min(100, Math.max(0, Number(passPct) || 0)) / 100,
            ...rules,
          }
        : type === "lab"
          ? {
              ...item?.content,
              language: labLanguage,
              instructions: body,
              starterCode: starter,
              tests: unitTests ? tests : "",
              ioTests,
              timeoutMs: Math.round(Math.min(30, Math.max(0.5, Number(labSeconds) || 5)) * 1000),
            }
          : type === "presentation"
            ? { presentationId }
            : type === "whiteboard"
              ? { whiteboardId }
              : type === "diagram"
                ? { diagramId }
                : type === "assignment"
                  ? assignment
                  : type === "policy"
                    ? policy
                    : undefined;
}

/** Whether the form can be saved: each type with what it needs (questions complete, a check, a picked item, a text …). */
export function validOf(f: FormState) {
  const { type, questions, presentationId, whiteboardId, diagramId, policy, sessionContent } = f;
  return (
    (type !== "quiz" || questions.every(questionComplete)) &&
    (type !== "lab" || labValid(f)) &&
    (type !== "presentation" || presentationId !== "") &&
    (type !== "whiteboard" || whiteboardId !== "") &&
    (type !== "diagram" || diagramId !== "") &&
    (type !== "policy" || (policy.text.trim() !== "" && policy.statement.trim() !== "")) &&
    (type !== "assignment" || assignmentValid(f.assignment)) &&
    (type !== "session" || sessionContent.sessionIds.length > 0 || !!sessionContent.seriesId)
  );
}

/** A lab needs a check: unit tests where its language has them, or named input/output tests. */
export const labValid = ({ unitTests, tests, ioTests }: FormState) =>
  ((unitTests && tests.trim().length > 0) || ioTests.length > 0) && ioTests.every((io) => io.name.trim() !== "");

/** An assignment takes text or a file, and every criterion of its rubric is named. */
export const assignmentValid = (assignment: AssignmentContent) =>
  (assignment.allowText || assignment.allowFile) && assignment.rubric.every((c) => c.criterion.trim() !== "");

export type AuthorableType = (typeof authorableLearningObjectTypes)[number];
