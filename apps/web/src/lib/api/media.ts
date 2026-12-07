// Videos, the studio library, AI video and translation.
import type {
  AgentStyle,
  AiAvatar,
  AiCredits,
  AiPage,
  AiProviderStatus,
  AiTemplate,
  AiTemplateDetail,
  AiVoice,
  AvatarJobView,
  CaptionTrack,
  CourseTranslationView,
  CreateAvatarJobRequest,
  CreateVideoRequest,
  DeleteVideoResponse,
  InsertVideoRequest,
  LearningObject,
  LibraryItem,
  RenderVideoRequest,
  TranslateCaptionsRequest,
  TranslateCourseRequest,
  TranslateDocumentQuery,
  TranslateLessonRequest,
  TranslateTextRequest,
  TranslateTextResult,
  TranslationDocumentView,
  TranslationLanguages,
  TranslationUsage,
  VideoAsset,
  VideoDetail,
  VideoProvider,
  VideoScript,
  VideoScriptRequest,
} from "@academy/contracts";
import { download, post, qs, request, uploadWithProgress } from "../api-core";

/** The media calls. */
export const mediaApi = {
  createVideo: (token: string, body: CreateVideoRequest) =>
    post<{ video: VideoAsset; uploadUrl: string }>("/v1/videos", body, token),
  uploadVideoSource: (token: string, uploadUrl: string, file: Blob, onProgress?: (f: number) => void) =>
    uploadWithProgress<{ video: VideoAsset }>(uploadUrl, token, file, { onProgress }),
  uploadCaptions: (token: string, videoId: string, file: File) =>
    uploadWithProgress<{ video: VideoAsset; cues: number }>(
      `/v1/videos/${videoId}/captions`,
      token,
      new Blob([file], { type: "text/vtt" }),
    ),
  getVideo: (token: string, id: string) => request<{ video: VideoDetail }>(`/v1/videos/${id}`, { token }),

  // ── Studio library ──
  library: (token: string) => request<{ videos: LibraryItem[] }>("/v1/videos", { token }),
  renameVideo: (token: string, id: string, title: string) =>
    request<{ video: VideoAsset }>(`/v1/videos/${id}`, { method: "PATCH", body: JSON.stringify({ title }), token }),
  deleteVideo: (token: string, id: string) =>
    request<DeleteVideoResponse>(`/v1/videos/${id}`, { method: "DELETE", token }),
  reprocessVideo: (token: string, id: string) => post<{ video: VideoAsset }>(`/v1/videos/${id}/reprocess`, {}, token),
  renderVideo: (token: string, id: string, body: RenderVideoRequest) =>
    post<{ video: VideoAsset }>(`/v1/videos/${id}/render`, body, token),
  insertVideo: (token: string, id: string, body: InsertVideoRequest) =>
    post<{ learningObject: LearningObject; video: VideoAsset }>(`/v1/videos/${id}/insert`, body, token),
  aiVideoJobs: (token: string) => request<{ jobs: AvatarJobView[] }>("/v1/ai-video/jobs", { token }),
  aiVideoJob: (token: string, id: string) => request<{ job: AvatarJobView }>(`/v1/ai-video/jobs/${id}`, { token }),
  aiProviders: (token: string) => request<{ providers: AiProviderStatus[] }>("/v1/ai-video/providers", { token }),
  aiAvatars: (
    token: string,
    provider: VideoProvider,
    q: { ownership?: "public" | "private"; token?: string; q?: string; gender?: "female" | "male" } = {},
  ) => request<AiPage<AiAvatar>>(`/v1/ai-video/${provider}/avatars${qs(q)}`, { token }),
  aiVoices: (token: string, provider: VideoProvider, q: { language?: string; token?: string } = {}) =>
    request<AiPage<AiVoice>>(`/v1/ai-video/${provider}/voices${qs(q)}`, { token }),
  aiTemplates: (token: string, provider: VideoProvider, q: { token?: string } = {}) =>
    request<AiPage<AiTemplate>>(`/v1/ai-video/${provider}/templates${qs(q)}`, { token }),
  aiTemplate: (token: string, provider: VideoProvider, id: string) =>
    request<{ template: AiTemplateDetail }>(`/v1/ai-video/${provider}/templates/${encodeURIComponent(id)}`, { token }),
  aiCredits: (token: string, provider: VideoProvider) =>
    request<AiCredits>(`/v1/ai-video/${provider}/credits`, { token }),
  aiTranslationLanguages: (token: string) =>
    request<{ languages: string[] }>("/v1/ai-video/heygen/translation-languages", { token }),
  aiScript: (token: string, body: VideoScriptRequest) => post<VideoScript>("/v1/ai-video/script", body, token),
  aiAgentStyles: (token: string) => request<{ styles: AgentStyle[] }>("/v1/ai-video/heygen/agent-styles", { token }),
  aiBrandKits: (token: string) =>
    request<{ brandKits: { id: string; name: string }[] }>("/v1/ai-video/heygen/brand-kits", { token }),
  translationStatus: (token: string) => request<{ connected: boolean }>("/v1/translate/status", { token }),
  translationLanguages: (token: string) => request<TranslationLanguages>("/v1/translate/languages", { token }),
  translationUsage: (token: string) => request<TranslationUsage>("/v1/translate/usage", { token }),
  translateText: (token: string, body: TranslateTextRequest) =>
    post<TranslateTextResult>("/v1/translate/text", body, token),
  translateLesson: (token: string, id: string, body: TranslateLessonRequest) =>
    post<{ learningObject: LearningObject }>(`/v1/learning-objects/${id}/translate`, body, token),
  translateCaptions: (token: string, videoId: string, body: TranslateCaptionsRequest) =>
    post<{ track: CaptionTrack }>(`/v1/videos/${videoId}/captions/translate`, body, token),
  deleteCaptionTrack: (token: string, videoId: string, language: string) =>
    request<void>(`/v1/videos/${videoId}/captions/${encodeURIComponent(language)}`, { method: "DELETE", token }),
  translateCourse: (token: string, courseId: string, body: TranslateCourseRequest) =>
    post<{ translation: CourseTranslationView }>(`/v1/courses/${courseId}/translate`, body, token),
  courseTranslations: (token: string, courseId: string) =>
    request<{ translations: CourseTranslationView[] }>(`/v1/courses/${courseId}/translations`, { token }),
  translationDocuments: (token: string) =>
    request<{ documents: TranslationDocumentView[] }>("/v1/translate/documents", { token }),
  translationDocument: (token: string, id: string) =>
    request<{ document: TranslationDocumentView }>(`/v1/translate/documents/${id}`, { token }),
  translateDocument: (token: string, file: Blob, q: TranslateDocumentQuery, onProgress?: (f: number) => void) =>
    uploadWithProgress<{ document: TranslationDocumentView }>(
      `/v1/translate/documents${qs({ filename: q.filename, target: q.target, source: q.source, formality: q.formality })}`,
      token,
      file,
      { onProgress, method: "POST" },
    ),
  translatedDocumentFile: (token: string, id: string) => download(`/v1/translate/documents/${id}/file`, token),
  deleteTranslationDocument: (token: string, id: string) =>
    request<void>(`/v1/translate/documents/${id}`, { method: "DELETE", token }),
  createAiVideoJob: (token: string, body: CreateAvatarJobRequest) =>
    post<{ job: AvatarJobView }>("/v1/ai-video/jobs", body, token),
};
