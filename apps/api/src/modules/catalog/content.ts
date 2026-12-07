import {
  AssignmentContent,
  PolicyContent,
  SessionContent,
  LabContent,
  PresentationContent,
  QuizContent,
  ReadingContent,
  VideoContent,
  WhiteboardContent,
  DiagramItemContent,
  toPublicQuestion,
  quizNeedsStart,
  type LearningObjectType,
  type PublicCheckpoint,
  type PublicLabContent,
  type PublicQuizContent,
} from "@academy/contracts";

/** Validates and normalises a learning object's type-specific content. Throws a ZodError when invalid. */
export function validateContent(type: LearningObjectType, content: Record<string, unknown>): Record<string, unknown> {
  switch (type) {
    case "session":
      return SessionContent.parse(content);
    case "quiz":
      return QuizContent.parse(content);
    case "video":
      return VideoContent.parse(content);
    case "reading":
      return ReadingContent.parse(content);
    case "lab":
      return LabContent.parse(content);
    case "presentation":
      return PresentationContent.parse(content);
    case "whiteboard":
      return WhiteboardContent.parse(content);
    case "diagram":
      return DiagramItemContent.parse(content);
    case "assignment":
      return AssignmentContent.parse(content);
    case "policy":
      return PolicyContent.parse(content);
    default:
      return content;
  }
}

/** The learner-facing view of content: answers and explanations are removed. */
export function publicContent(type: LearningObjectType, content: Record<string, unknown>): Record<string, unknown> {
  if (type === "quiz") {
    const quiz = QuizContent.safeParse(content);
    if (!quiz.success) return { questions: [], passThreshold: 1 };
    const q = quiz.data;
    // Attempts started on the server get their questions with the start (ADR 0050).
    const requiresStart = quizNeedsStart(q);
    return {
      questions: requiresStart ? [] : q.questions.map(toPublicQuestion),
      passThreshold: q.passThreshold,
      requiresStart,
      timeLimitSeconds: q.timeLimitSeconds ?? null,
      maxAttempts: q.maxAttempts ?? null,
      cooldownMinutes: q.cooldownMinutes ?? null,
    } satisfies PublicQuizContent;
  }
  if (type === "video") {
    const video = VideoContent.safeParse(content);
    if (!video.success) return { checkpoints: [] };
    const checkpoints: PublicCheckpoint[] = video.data.checkpoints.map((c) => ({
      id: c.id,
      atMs: c.atMs,
      question: toPublicQuestion(c.question),
    }));
    return {
      ...(video.data.videoAssetId ? { videoAssetId: video.data.videoAssetId } : {}),
      ...(video.data.liveSessionId ? { liveSessionId: video.data.liveSessionId } : {}),
      checkpoints,
    };
  }
  if (type === "lab") {
    const lab = LabContent.safeParse(content);
    if (!lab.success) return { language: "python", instructions: "", starterCode: "", timeoutMs: 5000, testCount: 0 };
    const { tests, ioTests, ...rest } = lab.data;
    return { ...rest, testCount: countTests(lab.data.language, tests) + ioTests.length } satisfies PublicLabContent;
  }
  return content;
}

/** How many hidden tests a lab has, shown to learners without revealing them. */
export function countTests(language: string, tests: string): number {
  const re = language === "python" ? /^def\s+test_\w*\s*\(/gm : /\btest\s*\(/g;
  return tests.match(re)?.length ?? 0;
}
