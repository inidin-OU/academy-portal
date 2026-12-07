// Lessons and learning objects: quizzes, assignments, progress, SCORM and learning tools.
import type {
  AskLessonQuestionRequest,
  AttachLearningTool,
  GradeSubmissionRequest,
  LearningLaunch,
  LearningObject,
  LearningPackageLaunch,
  LearningPackageView,
  LearningPlatformConfig,
  LearningTool,
  PolicyAcknowledgementView,
  PolicyOverview,
  QuestionBankDetail,
  QuestionBankSummary,
  QuizAttemptResult,
  QuizStart,
  RegisterLearningTool,
  SaveQuestionBankRequest,
  ScormAttemptView,
  ScormLaunch,
  ScormPackageView,
  SessionLesson,
  SpeakingFeedback,
  SubmissionView,
  SubmitAssignmentRequest,
  UpdateLearningObjectRequest,
  UpdateLearningTool,
} from "@academy/contracts";
import { aiMade, download, post, put, request } from "../api-core";
import { sendOrQueue } from "../offline";

export const learningObjectsApi = {
  importLearningPackage: (token: string, id: string, file: File, ai?: boolean) =>
    request<{ package: LearningPackageView }>(`/v1/learning-objects/${id}/external/package`, {
      token,
      method: "POST",
      body: file,
      headers: { "content-type": "application/zip", ...aiMade(ai) },
    }),
  launchLearningPackage: (token: string, id: string, unitId?: string) =>
    post<LearningPackageLaunch>(`/v1/learning-objects/${id}/external/package/launch`, unitId ? { unitId } : {}, token),
  learningTools: (token: string) =>
    request<{ tools: LearningTool[]; platform: LearningPlatformConfig }>("/v1/learning-standards/tools", { token }),
  createLearningTool: (token: string, body: RegisterLearningTool) =>
    post<{ tool: LearningTool }>("/v1/learning-standards/tools", body, token),
  updateLearningTool: (token: string, id: string, body: UpdateLearningTool) =>
    request<{ tool: LearningTool }>(`/v1/learning-standards/tools/${id}`, {
      token,
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  attachLearningTool: (token: string, id: string, body: AttachLearningTool) =>
    put<{ content: Record<string, unknown> }>(`/v1/learning-objects/${id}/external/lti`, body, token),
  launchLearningTool: (token: string, id: string) =>
    post<LearningLaunch>(`/v1/learning-objects/${id}/external/lti/launch`, {}, token),
  sessionLesson: (token: string, id: string) =>
    request<SessionLesson>(`/v1/learning-objects/${id}/sessions`, { token }),
  bookSessionLesson: (token: string, id: string, sessionId: string) =>
    request(`/v1/learning-objects/${id}/sessions`, { token, method: "POST", body: JSON.stringify({ sessionId }) }),
  scormImport: (token: string, learningObjectId: string, file: File, ai?: boolean) =>
    request<{ package: ScormPackageView }>(`/v1/learning-objects/${learningObjectId}/scorm`, {
      method: "POST",
      body: file,
      token,
      headers: { "content-type": "application/zip", ...aiMade(ai) },
    }),
  scormLaunch: (token: string, learningObjectId: string, sco?: string) =>
    post<ScormLaunch>(`/v1/learning-objects/${learningObjectId}/scorm/launch`, sco ? { sco } : {}, token),
  scormCommit: (
    token: string,
    attemptId: string,
    body: { capability: string; values: Record<string, string>; finish: boolean; sessionSeconds: number },
  ) => put<{ attempt: ScormAttemptView }>(`/v1/scorm/attempts/${attemptId}`, body, token),
  updateLearningObject: (token: string, id: string, body: UpdateLearningObjectRequest) =>
    request<{ learningObject: LearningObject }>(`/v1/learning-objects/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  deleteLearningObject: (token: string, id: string) =>
    request<void>(`/v1/learning-objects/${id}`, { method: "DELETE", token }),

  // Learner writes go through the offline queue: sent now, or replayed once back online.
  submitQuiz: (token: string, loId: string, answers: Record<string, string[]>, sessionId?: string) =>
    sendOrQueue<QuizAttemptResult>(token, {
      method: "POST",
      path: `/v1/learning-objects/${loId}/attempts`,
      body: sessionId ? { answers, sessionId } : { answers },
      label: "Quiz answers",
    }),
  startQuiz: (token: string, loId: string) => post<QuizStart>(`/v1/learning-objects/${loId}/attempts/start`, {}, token),
  policies: {
    acknowledge: (token: string, loId: string) =>
      post<{ acknowledgement: PolicyAcknowledgementView }>(
        `/v1/learning-objects/${loId}/acknowledge`,
        { confirmed: true },
        token,
      ),
    mine: (token: string, loId: string) =>
      request<{ acknowledgements: PolicyAcknowledgementView[] }>(`/v1/learning-objects/${loId}/acknowledgements`, {
        token,
      }),
    overview: (token: string, courseId: string) =>
      request<{ policies: PolicyOverview[] }>(`/v1/courses/${courseId}/policies`, { token }),
  },
  assignments: {
    mine: (token: string, loId: string) =>
      request<{ submissions: SubmissionView[] }>(`/v1/learning-objects/${loId}/submissions`, { token }),
    upload: (token: string, loId: string, file: File, ai?: boolean) =>
      request<{ fileToken: string; name: string; sizeBytes: number }>(`/v1/learning-objects/${loId}/submissions/file`, {
        token,
        method: "POST",
        body: file,
        headers: {
          "content-type": "application/octet-stream",
          "x-file-name": encodeURIComponent(file.name),
          ...aiMade(ai),
        },
      }),
    submit: (token: string, loId: string, body: SubmitAssignmentRequest) =>
      post<{ submission: SubmissionView }>(`/v1/learning-objects/${loId}/submissions`, body, token),
    queue: (token: string) => request<{ submissions: SubmissionView[] }>("/v1/assignments/queue", { token }),
    grade: (token: string, id: string, body: GradeSubmissionRequest) =>
      post<{ submission: SubmissionView }>(`/v1/submissions/${id}/grade`, body, token),
  },
  questionBanks: {
    list: (token: string) => request<{ banks: QuestionBankSummary[] }>("/v1/question-banks", { token }),
    get: (token: string, id: string) => request<{ bank: QuestionBankDetail }>(`/v1/question-banks/${id}`, { token }),
    create: (token: string, body: SaveQuestionBankRequest) =>
      post<{ bank: QuestionBankDetail }>("/v1/question-banks", body, token),
    save: (token: string, id: string, body: SaveQuestionBankRequest) =>
      put<{ bank: QuestionBankDetail }>(`/v1/question-banks/${id}`, body, token),
    remove: (token: string, id: string) => request<void>(`/v1/question-banks/${id}`, { method: "DELETE", token }),
  },
  answerCheckpoint: (token: string, loId: string, checkpointId: string, optionIds: string[]) =>
    sendOrQueue<{ correct: boolean; correctOptionIds: string[]; explanation: string }>(token, {
      method: "POST",
      path: `/v1/learning-objects/${loId}/checkpoints/${checkpointId}/answer`,
      body: { optionIds },
      label: "In-video question",
    }),
  updateProgress: (token: string, loId: string, body: { positionMs?: number; completed?: boolean }) =>
    sendOrQueue<{ ok: true }>(token, {
      method: "PUT",
      path: `/v1/learning-objects/${loId}/progress`,
      body,
      label: body.completed ? "Completed an item" : "Playback position",
    }),
  reportWatch: (token: string, loId: string, buckets: number[]) =>
    put<{ ok: true }>(`/v1/learning-objects/${loId}/watch`, { buckets }, token),
  askAboutLesson: (token: string, learningObjectId: string, body: AskLessonQuestionRequest) =>
    post<{ id: string }>(`/v1/learning-objects/${learningObjectId}/questions`, body, token),
  /** The audio of a spoken question (made once, kept). */
  questionAudio: (token: string, learningObjectId: string, questionId: string) =>
    download(`/v1/learning-objects/${learningObjectId}/questions/${encodeURIComponent(questionId)}/audio`, token),
  speakingFeedback: (token: string, learningObjectId: string, questionId: string, said: string) =>
    post<SpeakingFeedback>(`/v1/learning-objects/${learningObjectId}/speaking-feedback`, { questionId, said }, token),
  saveRecording: (
    token: string,
    learningObjectId: string,
    body: { questionId: string; audio: string; scores?: Record<string, unknown> },
  ) => post<{ id: string } | undefined>(`/v1/learning-objects/${learningObjectId}/recordings`, body, token),
  recordings: (token: string, learningObjectId: string, questionId: string) =>
    request<{ recordings: { id: string; scores: Record<string, unknown> | null; createdAt: string }[] }>(
      `/v1/learning-objects/${learningObjectId}/recordings?question=${encodeURIComponent(questionId)}`,
      { token },
    ),
};
