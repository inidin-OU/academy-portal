// The learning companion: languages, memory, career, wishes, orders, notices and path.
import type {
  AddLanguageRequest,
  AddPathStepRequest,
  CareerView,
  CompanionMemory,
  CompanionMemoryView,
  CompanionNotice,
  CompanionSettingsRequest,
  CourseFeatureOrderView,
  CourseOfferView,
  CourseOrderView,
  LanguageProfileView,
  LanguageProgressView,
  LearnedView,
  MascotResponse,
  MyLanguagesView,
  OrderCourseRequest,
  PathStep,
  Placement,
  PlacementResult,
  PracticeSessionView,
  SaveMemoryRequest,
  StartSessionRequest,
  UpdateLanguageRequest,
  UpdateMemoryRequest,
  UpdateSessionRequest,
} from "@academy/contracts";
import { post, put, request } from "../api-core";

export const companionApi = {
  /** The language trainer (ADR 0218). */
  myLanguages: (token: string) => request<MyLanguagesView>("/v1/companion/languages", { token }),
  addLanguage: (token: string, body: AddLanguageRequest) =>
    post<{ language: LanguageProfileView }>("/v1/companion/languages", body, token),
  updateLanguage: (token: string, language: string, body: UpdateLanguageRequest) =>
    request<{ language: LanguageProfileView }>(`/v1/companion/languages/${language}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  removeLanguage: (token: string, language: string) =>
    request<void>(`/v1/companion/languages/${language}`, { method: "DELETE", token }),
  /** My own switch "Record learning evidence" (ADR 0301). */
  setEvidenceRecording: (token: string, recording: boolean) =>
    put<MyLanguagesView["evidence"]>("/v1/companion/language-evidence", { recording }, token),
  finishPlacement: (token: string, language: string, conversationId: string) =>
    post<{ language: LanguageProfileView }>(`/v1/companion/languages/${language}/placement`, { conversationId }, token),
  startPractice: (token: string, language: string, body: StartSessionRequest) =>
    post<{ session: PracticeSessionView }>(`/v1/companion/languages/${language}/sessions`, body, token),
  practiceSessions: (token: string, language: string) =>
    request<{ sessions: PracticeSessionView[] }>(`/v1/companion/languages/${language}/sessions`, { token }),
  updatePractice: (token: string, id: string, body: UpdateSessionRequest) =>
    request<{ session: PracticeSessionView }>(`/v1/companion/sessions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  learned: (token: string, sessionId: string) =>
    post<LearnedView>(`/v1/companion/sessions/${sessionId}/learned`, {}, token),
  languageProgress: (token: string, language: string) =>
    request<LanguageProgressView>(`/v1/companion/languages/${language}/progress`, { token }),
  /** What the companion keeps about me (ADR 0139): only I see it. */
  companionMemory: (token: string) => request<CompanionMemoryView>("/v1/companion/memory", { token }),
  addCompanionMemory: (token: string, body: SaveMemoryRequest) =>
    post<{ memory: CompanionMemory }>("/v1/companion/memory", body, token),
  updateCompanionMemory: (token: string, id: string, body: UpdateMemoryRequest) =>
    request<{ memory: CompanionMemory }>(`/v1/companion/memory/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  deleteCompanionMemory: (token: string, id: string) =>
    request<{ ok: true }>(`/v1/companion/memory/${id}`, { method: "DELETE", token }),
  deleteCompanionWish: (token: string, id: string) =>
    request<{ ok: true }>(`/v1/companion/wishes/${id}`, { method: "DELETE", token }),
  /** My role, the role I aim for, my required trainings (ADR 0146): only I see them. */
  companionCareer: (token: string) => request<CareerView>("/v1/companion/career", { token }),
  setCareerTarget: (token: string, profileId: string | null) =>
    put<CareerView>("/v1/companion/career/target", { profileId }, token),
  /** Reports one of my wishes to the trainers as anonymous demand, or takes it back. */
  reportDemand: (token: string, wishId: string, report: boolean) =>
    post<{ ok: true }>(`/v1/companion/wishes/${wishId}/demand`, { report }, token),
  /** Courses on request (ADR 0148): what can be offered to me, ordering, my orders, packs of points. */
  companionOffer: (token: string) => request<CourseOfferView>("/v1/companion/offer", { token }),
  orderCourse: (token: string, body: OrderCourseRequest) =>
    post<{ orderId: string; checkoutUrl: string | null }>("/v1/companion/orders", body, token),
  companionOrders: (token: string) =>
    request<{ orders: CourseOrderView[]; features: CourseFeatureOrderView[] }>("/v1/companion/orders", { token }),
  /** What the companion has to say to me (ADR 0145). */
  companionNotices: (token: string) => request<{ notices: CompanionNotice[] }>("/v1/companion/notices", { token }),
  /** The operator's mascot in this language, or null for the neutral figure (ADR 0365). */
  mascot: (token: string, lang: string) =>
    request<MascotResponse>(`/v1/mascot?lang=${encodeURIComponent(lang)}`, { token }),
  updateCompanionNotice: (token: string, id: string, body: { read?: boolean; dismiss?: boolean; mute?: boolean }) =>
    request<{ ok: true }>(`/v1/companion/notices/${id}`, { method: "PATCH", body: JSON.stringify(body), token }),
  /** My learning path (ADR 0144). */
  addPathStep: (token: string, body: AddPathStepRequest) =>
    post<{ steps: PathStep[] }>("/v1/companion/path", body, token),
  deletePathStep: (token: string, id: string) =>
    request<{ ok: true }>(`/v1/companion/path/${id}`, { method: "DELETE", token }),
  /** Pro: the path's open courses as goals in my planner; 403 `pro_required` without Pro. */
  pathToPlanner: (token: string) => post<{ added: number }>("/v1/companion/path/planner", {}, token),
  /** A few questions to place me for a wish; 409 `no_material` when nothing checked exists on the topic. */
  startPlacement: (token: string, wishId: string) =>
    post<{ placement: Placement }>(`/v1/companion/wishes/${wishId}/placement`, {}, token),
  answerPlacement: (token: string, id: string, answers: Record<string, string>) =>
    post<PlacementResult>(`/v1/companion/placements/${id}/answers`, { answers }, token),
  saveCompanionSettings: (token: string, body: CompanionSettingsRequest) =>
    put<CompanionMemoryView>("/v1/companion/settings", body, token),
  forgetCompanion: (token: string, conversations: boolean) =>
    post<{ memories: number; summaries: number; conversations: number }>(
      "/v1/companion/forget",
      { confirm: "forget", conversations },
      token,
    ),
};
