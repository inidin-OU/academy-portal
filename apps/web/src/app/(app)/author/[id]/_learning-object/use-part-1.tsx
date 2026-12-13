"use client";
// The lesson form's state, part 1: what it starts with, the fields' values and the lists it loads.

import { useEffect, useState } from "react";
import {
  AssignmentContent,
  type PolicyContent,
  LabContent,
  labUnitTestLanguages,
  type LabIoTest,
  type LabLanguage,
  type LabRuntime,
  QuizContent,
  ReadingContent,
  type StagePicture,
  type LibraryItem,
  type PresentationSummary,
  type WhiteboardSummary,
  type DiagramSummary,
  type LearningObjectType,
  type QuizQuestion,
  type LearningObject,
} from "@academy/contracts";
import { emptyQuestion, type QuizRules } from "@/components/authoring";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { contentOf } from "./common";
import type { Props } from "./props";

/** The item's content read as its type: a quiz's, a lab's or a reading's, else nothing. */
const parsedContent = (item: LearningObject | undefined) => ({
  quiz: item?.type === "quiz" ? QuizContent.safeParse(item.content).data : undefined,
  lab: item?.type === "lab" ? LabContent.safeParse(item.content).data : undefined,
  reading: item?.type === "reading" ? ReadingContent.safeParse(item.content).data : undefined,
});

/** What the form starts with: the item's values, else a new item's. */
function basicStart(item: LearningObject | undefined, { quiz, lab, reading }: ReturnType<typeof parsedContent>) {
  return {
    sessionContent: {
      sessionIds: Array.isArray(item?.content.sessionIds) ? (item.content.sessionIds as string[]) : [],
      seriesId: typeof item?.content.seriesId === "string" ? item.content.seriesId : null,
    },
    type: item?.type ?? "video",
    title: item?.title ?? "",
    minutes: item ? String(Math.round(item.durationSeconds / 6) / 10) : "5",
    tags: item?.skillTags ?? [],
    body: reading?.body ?? lab?.instructions ?? "",
    passPct: quiz ? String(Math.round(quiz.passThreshold * 100)) : "70",
  };
}

/** A lab's language, starter code, tests and time limit, else a new lab's. */
const labStart = (lab: ReturnType<typeof parsedContent>["lab"]) => ({
  labLanguage: lab?.language ?? "python",
  starter: lab?.starterCode ?? "",
  tests: lab?.tests ?? "",
  ioTests: lab?.ioTests ?? [],
  labSeconds: String((lab?.timeoutMs ?? 5000) / 1000),
});

/** The id of the presentation, whiteboard or diagram the item shows, else none. */
const contentId = (item: LearningObject | undefined, key: "presentationId" | "whiteboardId" | "diagramId") =>
  typeof item?.content[key] === "string" ? (item.content[key] as string) : "";

/** LearningObjectForm's hooks and actions, part 1 of 2, in their original order. */
export function useLearningObjectFormPart1({ module, item, skills, onDone }: Props) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const parsed = parsedContent(item);
  const { quiz, lab } = parsed;
  const start = basicStart(item, parsed);
  const [sessionContent, setSessionContent] = useState<{ sessionIds: string[]; seriesId: string | null }>(
    start.sessionContent,
  );
  const [type, setType] = useState<LearningObjectType>(start.type);
  const [title, setTitle] = useState(start.title);
  const [minutes, setMinutes] = useState(start.minutes);
  const [tags, setTags] = useState<string[]>(start.tags);
  const [body, setBody] = useState(start.body);
  const [picture, setPicture] = useState<StagePicture | undefined>(parsed.reading?.picture);
  const [questions, setQuestions] = useState<QuizQuestion[]>(() => quiz?.questions ?? [emptyQuestion()]);
  const [passPct, setPassPct] = useState(start.passPct);
  const [assignment, setAssignment] = useState<AssignmentContent>(() =>
    AssignmentContent.parse(item?.type === "assignment" ? item.content : {}),
  );
  const [policy, setPolicy] = useState<PolicyContent>(() => {
    const c = item?.type === "policy" ? (item.content as Partial<PolicyContent>) : {};
    return { text: c.text ?? "", statement: c.statement ?? t("author.policy.statementDefault") };
  });
  const [rules, setRules] = useState<QuizRules>(() => ({
    shuffle: quiz?.shuffle ?? false,
    timeLimitSeconds: quiz?.timeLimitSeconds ?? null,
    maxAttempts: quiz?.maxAttempts ?? null,
    cooldownMinutes: quiz?.cooldownMinutes ?? null,
    draw: quiz?.draw ?? null,
  }));
  const labStarts = labStart(lab);
  const [labLanguage, setLabLanguage] = useState<LabLanguage>(labStarts.labLanguage);
  const [starter, setStarter] = useState(labStarts.starter);
  const [tests, setTests] = useState(labStarts.tests);
  const [ioTests, setIoTests] = useState<LabIoTest[]>(labStarts.ioTests);
  const [labSeconds, setLabSeconds] = useState(labStarts.labSeconds);
  const [labRuntime, setLabRuntime] = useState<LabRuntime | null>(null);
  const unitTests = labUnitTestLanguages.includes(labLanguage);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A new video item can take a finished recording from the Studio instead of an upload.
  const [studio, setStudio] = useState<LibraryItem[] | null>(null);
  const [fromStudio, setFromStudio] = useState("");
  const [presentations, setPresentations] = useState<PresentationSummary[] | null>(null);
  const [presentationId, setPresentationId] = useState(contentId(item, "presentationId"));
  const [whiteboards, setWhiteboards] = useState<WhiteboardSummary[] | null>(null);
  const [whiteboardId, setWhiteboardId] = useState(contentId(item, "whiteboardId"));
  const [diagrams, setDiagrams] = useState<DiagramSummary[] | null>(null);
  const [diagramId, setDiagramId] = useState(contentId(item, "diagramId"));
  useEffect(() => {
    if (type !== "lab" || labRuntime || !session) return;
    api.labRuntime(session.token).then(setLabRuntime, () => setLabRuntime({ languages: [], externalLearners: false }));
  }, [type, labRuntime, session]);
  useEffect(() => {
    if (type !== "diagram" || diagrams || !session) return;
    api.diagrams(session.token).then(
      (r) => setDiagrams(r.diagrams),
      () => setDiagrams([]),
    );
  }, [type, diagrams, session]);
  useEffect(() => {
    if (type !== "whiteboard" || whiteboards || !session) return;
    api.whiteboards(session.token).then(
      (r) => setWhiteboards(r.whiteboards),
      () => setWhiteboards([]),
    );
  }, [type, whiteboards, session]);
  useEffect(() => {
    if (type !== "presentation" || presentations || !session) return;
    api.presentations(session.token).then(
      (r) => setPresentations(r.presentations),
      () => setPresentations([]),
    );
  }, [type, presentations, session]);
  useEffect(() => {
    if (item || type !== "video" || studio || !session) return;
    api.library(session.token).then(
      (r) => setStudio(r.videos.filter((v) => v.status === "ready")),
      () => setStudio([]),
    );
  }, [item, type, studio, session]);

  // Fields this form does not show (a video's checkpoints) are kept as they are.
  const content = contentOf({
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
  });
  return {
    module,
    item,
    skills,
    onDone,
    sessionContent,
    setSessionContent,
    type,
    setType,
    title,
    setTitle,
    minutes,
    setMinutes,
    tags,
    setTags,
    body,
    setBody,
    picture,
    setPicture,
    questions,
    setQuestions,
    passPct,
    setPassPct,
    assignment,
    setAssignment,
    policy,
    setPolicy,
    rules,
    setRules,
    labLanguage,
    setLabLanguage,
    starter,
    setStarter,
    tests,
    setTests,
    ioTests,
    setIoTests,
    labSeconds,
    setLabSeconds,
    labRuntime,
    setLabRuntime,
    error,
    setError,
    busy,
    setBusy,
    studio,
    setStudio,
    fromStudio,
    setFromStudio,
    presentations,
    setPresentations,
    presentationId,
    setPresentationId,
    whiteboards,
    setWhiteboards,
    whiteboardId,
    setWhiteboardId,
    diagrams,
    setDiagrams,
    diagramId,
    setDiagramId,
    errorText,
    quiz,
    lab,
    unitTests,
    content,
    session,
    t,
  };
}

export type Part1 = ReturnType<typeof useLearningObjectFormPart1>;
