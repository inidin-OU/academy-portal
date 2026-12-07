// Knowledge: upload areas, company knowledge, knowledge providers and knowledge for learners.
import type {
  KnowledgeHandling,
  KnowledgeValidityRequest,
  KnowledgePassagePage,
  BrowseResult,
  ConnectorCatalogEntry,
  CourseAudiencePreview,
  CourseFreshness,
  CourseKnowledgeAudience,
  CourseSourceView,
  CreateKnowledgeConnector,
  CreateKnowledgeSource,
  CreateKnowledgeTopic,
  DecideKnowledgeUpload,
  KnowledgeConflictDecision,
  KnowledgeConflictView,
  KnowledgeConnectorCreated,
  KnowledgeConnectorView,
  KnowledgeDocumentDetail,
  KnowledgeDocumentPage,
  KnowledgeDocumentQuery,
  KnowledgeHeldUploadView,
  KnowledgeMap,
  KnowledgePersonAccess,
  KnowledgePrincipalView,
  KnowledgeProviderTest,
  KnowledgeProtectionView,
  KnowledgeProviderView,
  KnowledgeReviewConnectionView,
  KnowledgeReviewManagedView,
  RequestKnowledgeProtection,
  SaveKnowledgeReviewConnection,
  KnowledgeSearchResult,
  KnowledgeSettingsView,
  KnowledgeSourceView,
  KnowledgeTopicChoice,
  KnowledgeTopicList,
  KnowledgeTopicView,
  KnowledgeTrainerScopeView,
  KnowledgeUploadAreaView,
  KnowledgeUploadView,
  LessonRevisionView,
  LiveSearchRequest,
  LiveSearchResult,
  OutdatedCourse,
  SaveKnowledgeProviderRequest,
  SaveKnowledgeUploadArea,
  StartKnowledgeUpload,
  TestResult,
  TrainerScopeRequest,
  UpdateKnowledgeConnector,
  UpdateKnowledgePrincipal,
  UpdateKnowledgeSource,
  UpdateKnowledgeTopic,
} from "@academy/contracts";
import { download, post, put, qs, request, uploadWithProgress } from "../api-core";
import { SINGLE_UPLOAD_BYTES, sendInParts } from "./upload-parts";

/** The knowledge base's calls. */
export const knowledgeApi = {
  knowledgeForLearners: (token: string) => request<{ enabled: boolean }>("/v1/admin/knowledge-for-learners", { token }),
  setKnowledgeForLearners: (token: string, enabled: boolean) =>
    put<{ enabled: boolean }>("/v1/admin/knowledge-for-learners", { enabled }, token),
  /** Knowledge sources: connectors, their sources, the documents, topics and the knowledge map. */
  knowledge: {
    // Uploaded files (ADR 0400): upload areas, uploading in two steps, and the administrators' decisions.
    uploadAreas: (token: string) =>
      request<{ areas: KnowledgeUploadAreaView[] }>("/v1/knowledge/upload-areas", { token }),
    /** The course factory's topics a source can be given to (ADR 0402). */
    kitTopics: (token: string) =>
      request<{ topics: { id: string; title: string; workPath: "org_internal" | "org_public" }[] }>(
        "/v1/knowledge/kit-topics",
        { token },
      ),
    createUploadArea: (token: string, body: SaveKnowledgeUploadArea) =>
      post<{ area: KnowledgeUploadAreaView }>("/v1/admin/knowledge/upload-areas", body, token),
    updateUploadArea: (token: string, id: string, body: SaveKnowledgeUploadArea) =>
      request<{ area: KnowledgeUploadAreaView }>(`/v1/admin/knowledge/upload-areas/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
        token,
      }),
    deleteUploadArea: (token: string, id: string) =>
      request<void>(`/v1/admin/knowledge/upload-areas/${id}`, { method: "DELETE", token }),
    startUpload: (token: string, body: StartKnowledgeUpload) =>
      post<{ upload: KnowledgeUploadView }>("/v1/knowledge/uploads", body, token),
    /** A large file goes in parts, each tried again when it fails (ADR 0475). */
    sendUpload: (token: string, id: string, file: Blob, onProgress?: (fraction: number) => void) =>
      file.size > SINGLE_UPLOAD_BYTES
        ? sendInParts(token, id, file, onProgress)
        : uploadWithProgress<{ upload: KnowledgeUploadView }>(
            `/v1/knowledge/uploads/${id}/content`,
            token,
            new Blob([file], { type: "application/octet-stream" }),
            { onProgress },
          ),
    uploads: (token: string, query: { ids?: string[]; mine?: boolean } = {}) =>
      request<{ uploads: KnowledgeUploadView[] }>(
        `/v1/knowledge/uploads${qs({ ids: query.ids?.join(","), mine: query.mine ? "1" : undefined })}`,
        { token },
      ),
    deleteUpload: (token: string, id: string) =>
      request<void>(`/v1/knowledge/uploads/${id}`, { method: "DELETE", token }),
    reviewConnection: (token: string) =>
      request<{ connection: KnowledgeReviewConnectionView | null; managed: KnowledgeReviewManagedView | null }>(
        "/v1/admin/knowledge/review-connection",
        { token },
      ),
    /** The organisation's switch for the review model the platform runs for it (ADR 0486). */
    switchManagedReview: (token: string, enabled: boolean) =>
      put<{ connection: KnowledgeReviewConnectionView | null; managed: KnowledgeReviewManagedView | null }>(
        "/v1/admin/knowledge/review-connection/managed",
        { enabled },
        token,
      ),
    saveReviewConnection: (token: string, body: SaveKnowledgeReviewConnection) =>
      put<{ connection: KnowledgeReviewConnectionView }>("/v1/admin/knowledge/review-connection", body, token),
    checkReviewConnection: (token: string) =>
      post<{ connection: KnowledgeReviewConnectionView }>("/v1/admin/knowledge/review-connection/check", {}, token),
    removeReviewConnection: (token: string) =>
      request<{ ok: true }>("/v1/admin/knowledge/review-connection", { method: "DELETE", token }),
    protection: (token: string) => request<KnowledgeProtectionView>("/v1/admin/knowledge/protection", { token }),
    requestProtection: (token: string, body: RequestKnowledgeProtection) =>
      post<KnowledgeProtectionView>("/v1/admin/knowledge/protection/request", body, token),
    heldUploads: (token: string) =>
      request<{ uploads: KnowledgeUploadView[] }>("/v1/admin/knowledge/uploads/held", { token }),
    heldUpload: (token: string, id: string) =>
      request<{ upload: KnowledgeHeldUploadView }>(`/v1/admin/knowledge/uploads/${id}/held`, { token }),
    decideUpload: (token: string, id: string, body: DecideKnowledgeUpload) =>
      post<{ upload: KnowledgeUploadView | null }>(`/v1/admin/knowledge/uploads/${id}/decision`, body, token),
    settings: (token: string) => request<KnowledgeSettingsView>("/v1/knowledge/settings", { token }),
    setActive: (token: string, active: boolean) =>
      request<KnowledgeSettingsView>("/v1/knowledge/settings", {
        method: "PUT",
        body: JSON.stringify({ active }),
        token,
      }),
    catalog: (token: string) =>
      request<{ catalog: ConnectorCatalogEntry[]; hosting: boolean }>("/v1/admin/knowledge/catalog", { token }),
    connectors: (token: string) =>
      request<{ connectors: KnowledgeConnectorView[] }>("/v1/admin/knowledge/connectors", { token }),
    createConnector: (token: string, body: CreateKnowledgeConnector) =>
      post<KnowledgeConnectorCreated>("/v1/admin/knowledge/connectors", body, token),
    updateConnector: (token: string, id: string, body: UpdateKnowledgeConnector) =>
      request<{ connector: KnowledgeConnectorView }>(`/v1/admin/knowledge/connectors/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
        token,
      }),
    renewToken: (token: string, id: string) =>
      post<KnowledgeConnectorCreated>(`/v1/admin/knowledge/connectors/${id}/token`, {}, token),
    revokeConnector: (token: string, id: string) =>
      post<{ connector: KnowledgeConnectorView }>(`/v1/admin/knowledge/connectors/${id}/revoke`, {}, token),
    deleteConnector: (token: string, id: string) =>
      request<{ ok: true }>(`/v1/admin/knowledge/connectors/${id}`, { method: "DELETE", token }),
    testConnector: (token: string, id: string, settings: Record<string, unknown> = {}) =>
      post<TestResult>(`/v1/admin/knowledge/connectors/${id}/test`, { settings }, token),
    browse: (
      token: string,
      id: string,
      body: { sourceSettings: Record<string, unknown>; field: string; path: string | null },
    ) => post<BrowseResult>(`/v1/admin/knowledge/connectors/${id}/browse`, body, token),
    sources: (token: string) => request<{ sources: KnowledgeSourceView[] }>("/v1/admin/knowledge/sources", { token }),
    createSource: (token: string, body: CreateKnowledgeSource) =>
      post<{ source: KnowledgeSourceView }>("/v1/admin/knowledge/sources", body, token),
    updateSource: (token: string, id: string, body: UpdateKnowledgeSource) =>
      request<{ source: KnowledgeSourceView }>(`/v1/admin/knowledge/sources/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
        token,
      }),
    syncSource: (token: string, id: string, full = false) =>
      post<{ ok: true }>(`/v1/admin/knowledge/sources/${id}/sync`, full ? { full } : {}, token),
    deleteSource: (token: string, id: string) =>
      request<{ ok: true }>(`/v1/admin/knowledge/sources/${id}`, { method: "DELETE", token }),
    documents: (token: string, q: KnowledgeDocumentQuery = {}) =>
      request<KnowledgeDocumentPage>(
        `/v1/admin/knowledge/documents${qs(Object.fromEntries(Object.entries(q).map(([k, v]) => [k, v === undefined ? undefined : String(v)])))}`,
        { token },
      ),
    document: (token: string, id: string) =>
      request<{ document: KnowledgeDocumentDetail }>(`/v1/admin/knowledge/documents/${id}`, { token }),
    decide: (token: string, id: string, decision: "release" | "exclude" | "reanalyse") =>
      post<{ status: string }>(`/v1/admin/knowledge/documents/${id}/decision`, { decision }, token),
    /** A person confirms or corrects version and validity; until then they are the AI's proposal (ADR 0512). */
    confirmValidity: (token: string, id: string, body: KnowledgeValidityRequest) =>
      post<{ validityConfirmed: true }>(`/v1/admin/knowledge/documents/${id}/validity`, body, token),
    /** Reads the document again from its source, from the start, also one that hangs (ADR 0494). */
    reread: (token: string, id: string) =>
      post<{ status: string }>(`/v1/admin/knowledge/documents/${id}/reread`, {}, token),
    /** The organisation's rights to a connector's copy-protected PDF, confirmed; it is read again (ADR 0534). */
    confirmCopyProtected: (token: string, id: string) =>
      post<{ status: string }>(`/v1/admin/knowledge/documents/${id}/copy-protected`, {}, token),
    /** How the document is handled from now on (ADR 0494). */
    setHandling: (token: string, id: string, handling: KnowledgeHandling) =>
      post<{ handling: KnowledgeHandling; status: string }>(
        `/v1/admin/knowledge/documents/${id}/handling`,
        { handling },
        token,
      ),
    /** The original, fetched live through its connector (not kept by the portal). */
    original: (token: string, id: string) => download(`/v1/admin/knowledge/documents/${id}/original`, token),
    passages: (token: string, id: string, page = 1) =>
      request<KnowledgePassagePage>(`/v1/admin/knowledge/documents/${id}/passages${qs({ page: String(page) })}`, {
        token,
      }),
    topics: (token: string) => request<KnowledgeTopicList>("/v1/admin/knowledge/topics", { token }),
    createTopic: (token: string, body: CreateKnowledgeTopic) =>
      post<{ topic: KnowledgeTopicView }>("/v1/admin/knowledge/topics", body, token),
    updateTopic: (token: string, id: string, body: UpdateKnowledgeTopic) =>
      request<{ topics: KnowledgeTopicView[] }>(`/v1/admin/knowledge/topics/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
        token,
      }),
    deleteTopic: (token: string, id: string) =>
      request<{ topics: KnowledgeTopicView[] }>(`/v1/admin/knowledge/topics/${id}`, { method: "DELETE", token }),
    confirmTopics: (token: string, topicIds?: string[]) =>
      post<{ confirmed: number; topics: KnowledgeTopicView[] }>(
        "/v1/admin/knowledge/topics/confirm",
        topicIds ? { topicIds } : {},
        token,
      ),
    proposeTopics: (token: string) => post<{ queued: boolean }>("/v1/admin/knowledge/topics/propose", {}, token),
    map: (token: string) => request<KnowledgeMap>("/v1/admin/knowledge/map", { token }),
    principals: (token: string, kind?: "group" | "label" | "everyone") =>
      request<{ principals: KnowledgePrincipalView[] }>(`/v1/admin/knowledge/principals${qs({ kind })}`, { token }),
    updatePrincipal: (token: string, id: string, body: UpdateKnowledgePrincipal) =>
      request<{ ok: true }>(`/v1/admin/knowledge/principals/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
        token,
      }),
    liveSearch: (token: string, body: LiveSearchRequest) =>
      post<LiveSearchResult>("/v1/admin/knowledge/live-search", body, token),
    refreshPrincipals: (token: string) => post<{ queued: number }>("/v1/admin/knowledge/principals/refresh", {}, token),
    trainers: (token: string) =>
      request<{ trainers: KnowledgeTrainerScopeView[] }>("/v1/admin/knowledge/trainers", { token }),
    setTrainerScope: (token: string, userId: string, body: TrainerScopeRequest) =>
      put<{ ok: true }>(`/v1/admin/knowledge/trainers/${userId}/scope`, body, token),
    personAccess: (token: string, userId: string, resolve = false) =>
      request<KnowledgePersonAccess>(`/v1/admin/knowledge/people/${userId}/access${resolve ? "?resolve=1" : ""}`, {
        token,
      }),
    conflicts: (token: string, status: KnowledgeConflictView["status"] = "open") =>
      request<{ conflicts: KnowledgeConflictView[] }>(`/v1/admin/knowledge/conflicts${qs({ status })}`, { token }),
    decideConflict: (token: string, id: string, status: KnowledgeConflictDecision["status"]) =>
      post<{ status: string }>(`/v1/admin/knowledge/conflicts/${id}`, { status }, token),
  },
  /** The organisation's knowledge for trainers: search, topics, and course drafts made from it (ADR 0017). */
  companyKnowledge: {
    /** `lookup`: looking something up, not choosing a course's material: documents searched only too (ADR 0495). */
    search: (
      token: string,
      q: string,
      {
        topic,
        limit,
        source,
        lookup = false,
      }: { topic?: string; limit?: number; source?: string; lookup?: boolean } = {},
    ) =>
      request<KnowledgeSearchResult>(
        `/v1/knowledge/search${qs({ q, topic, source, limit: limit === undefined ? undefined : String(limit), lookup: lookup ? "true" : undefined })}`,
        { token },
      ),
    topics: (token: string) => request<{ topics: KnowledgeTopicChoice[] }>("/v1/knowledge/topics", { token }),
    courseSources: (token: string, courseId: string) =>
      request<{ lessons: CourseSourceView[] }>(`/v1/courses/${courseId}/sources`, { token }),
    freshness: (token: string, courseId: string) =>
      request<CourseFreshness>(`/v1/courses/${courseId}/freshness`, { token }),
    audience: (token: string, courseId: string) =>
      request<CourseKnowledgeAudience>(`/v1/courses/${courseId}/knowledge-audience`, { token }),
    audiencePreview: (token: string, body: CourseAudiencePreview) =>
      post<CourseKnowledgeAudience>("/v1/knowledge/course-audience", body, token),
    outdatedCourses: (token: string) =>
      request<{ courses: OutdatedCourse[] }>("/v1/knowledge/outdated-courses", { token }),
    reviseLesson: (token: string, courseId: string, lessonId: string) =>
      post<{ revision: LessonRevisionView }>(`/v1/courses/${courseId}/lessons/${lessonId}/revise`, {}, token),
    applyRevision: (token: string, revisionId: string) =>
      post<{ ok: true }>(`/v1/lesson-revisions/${revisionId}/apply`, {}, token),
    dismissRevision: (token: string, revisionId: string) =>
      post<{ ok: true }>(`/v1/lesson-revisions/${revisionId}/dismiss`, {}, token),
    confirmCurrent: (token: string, courseId: string, lessonId: string) =>
      post<{ resolved: number }>(`/v1/courses/${courseId}/lessons/${lessonId}/confirm-current`, {}, token),
  },
  /** Knowledge providers by API (ADR 0232): an organisation's under /v1/admin/knowledge-providers. */
  knowledgeProviders: {
    list: (token: string, base: string) => request<{ providers: KnowledgeProviderView[] }>(base, { token }),
    create: (token: string, base: string, body: SaveKnowledgeProviderRequest) =>
      post<{ provider: KnowledgeProviderView }>(base, body, token),
    update: (token: string, base: string, id: string, body: SaveKnowledgeProviderRequest) =>
      put<{ provider: KnowledgeProviderView }>(`${base}/${id}`, body, token),
    remove: (token: string, base: string, id: string) => request<void>(`${base}/${id}`, { method: "DELETE", token }),
    test: (token: string, base: string, id: string, query: string) =>
      post<{ test: KnowledgeProviderTest }>(`${base}/${id}/test`, { query }, token),
  },
};
