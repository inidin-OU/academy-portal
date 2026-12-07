// Creative Space: spaces, rooms, boards and their lab runs.
import type {
  AnswerCreativePerception,
  CanvasAssistantAccess,
  CanvasAssistantAnswer,
  CreateCreativeFeedback,
  CreateCreativePerception,
  CreateCreativeVariant,
  CreativeAccess,
  CreativeArtifact,
  CreativeArtifactDetail,
  CreativeArtifactKind,
  CreativeBoardChange,
  CreativeBoardInfo,
  CreativeBoardKind,
  CreativeBoardState,
  CreativeCanvasEntry,
  CreativeCanvases,
  CreativeDate,
  CreativeDateInput,
  CreativeGroup,
  CreativeMember,
  CreativeMemberRole,
  CreativePerceptionDetail,
  CreativePerceptionSummary,
  CreativeProject,
  CreativeProjectDetail,
  CreativeProjectInput,
  CreativeReview,
  CreativeReviewSummary,
  CreativeScope,
  CreativeShareRole,
  CreativeSpace,
  CreativeSpaceKind,
  CreativeTaskInput,
  CreativeTextAck,
  CreativeTextTicket,
  CreativeTextUpdate,
  CreativeVariant,
  CreativeVersion,
  CreativeWorkMode,
  KitPackageStatus,
  LabRun,
  ProjectKit,
  ReviewCreativeSubmission,
  RunLabFilesRequest,
  ShareCreativeVersion,
  SubmitCreativeTask,
  UpdateCreativeProject,
  UpdateCreativeTask,
} from "@academy/contracts";
import { aiMade, download, post, put, request } from "../api-core";

/** Creative Space calls with `token`: boards, texts, variants, perception tests and projects. */
const spaceBoardCalls = (token: string) => ({
  board: (id: string, aid: string, revision?: number, signal?: AbortSignal) =>
    request<CreativeBoardState>(
      `/v1/creative/spaces/${id}/artifacts/${aid}/board${revision === undefined ? "" : "?revision=" + revision}`,
      { token, signal },
    ),
  updateBoard: (id: string, aid: string, body: CreativeBoardChange, signal?: AbortSignal) =>
    request<CreativeBoardState>(`/v1/creative/spaces/${id}/artifacts/${aid}/board`, {
      token,
      method: "POST",
      body: JSON.stringify(body),
      signal,
    }),
  textSession: (id: string, aid: string, signal?: AbortSignal) =>
    request<CreativeTextTicket>(`/v1/creative/spaces/${id}/artifacts/${aid}/text/session`, {
      token,
      method: "POST",
      signal,
    }),
  updateText: (id: string, aid: string, body: CreativeTextUpdate, signal?: AbortSignal) =>
    request<CreativeTextAck>(`/v1/creative/spaces/${id}/artifacts/${aid}/text/updates`, {
      token,
      method: "POST",
      body: JSON.stringify(body),
      signal,
    }),
  variants: (id: string) => request<{ variants: CreativeVariant[] }>(`/v1/creative/spaces/${id}/variants`, { token }),
  createVariant: (id: string, vid: string, body: CreateCreativeVariant) =>
    post<{ variant: CreativeVariant }>(`/v1/creative/spaces/${id}/reviews/${vid}/variants`, body, token),
  cancelVariant: (id: string, jid: string) =>
    post<{ variant: CreativeVariant }>(`/v1/creative/spaces/${id}/variants/${jid}/cancel`, {}, token),
  perceptionTests: (id: string, vid: string) =>
    request<{ tests: CreativePerceptionSummary[] }>(`/v1/creative/spaces/${id}/reviews/${vid}/tests`, { token }),
  perceptionTest: (id: string, vid: string, tid: string) =>
    request<CreativePerceptionDetail>(`/v1/creative/spaces/${id}/reviews/${vid}/tests/${tid}`, { token }),
  createPerceptionTest: (id: string, vid: string, body: typeof CreateCreativePerception._output) =>
    post<CreativePerceptionDetail>(`/v1/creative/spaces/${id}/reviews/${vid}/tests`, body, token),
  closePerceptionTest: (id: string, vid: string, tid: string, revision: number, closed: boolean) =>
    request<CreativePerceptionDetail>(`/v1/creative/spaces/${id}/reviews/${vid}/tests/${tid}`, {
      token,
      method: "PATCH",
      body: JSON.stringify({ revision, closed }),
    }),
  answerPerceptionTest: (id: string, vid: string, tid: string, body: typeof AnswerCreativePerception._output) =>
    post<CreativePerceptionDetail>(`/v1/creative/spaces/${id}/reviews/${vid}/tests/${tid}/responses`, body, token),
  projects: (id: string) => request<{ projects: CreativeProject[] }>(`/v1/creative/spaces/${id}/projects`, { token }),
  project: (id: string, pid: string) =>
    request<CreativeProjectDetail>(`/v1/creative/spaces/${id}/projects/${pid}`, { token }),
  createProject: (id: string, body: typeof CreativeProjectInput._output) =>
    post<CreativeProjectDetail>(`/v1/creative/spaces/${id}/projects`, body, token),
  updateProject: (id: string, pid: string, body: typeof UpdateCreativeProject._output) =>
    request<CreativeProjectDetail>(`/v1/creative/spaces/${id}/projects/${pid}`, {
      token,
      method: "PATCH",
      body: JSON.stringify(body),
    }),
});

/** Creative Space calls with `token`: tasks, submissions, reviews, feedback, class sources, deleting artifacts. */
const spaceTaskCalls = (token: string) => ({
  createCreativeTask: (id: string, pid: string, body: typeof CreativeTaskInput._output) =>
    post<CreativeProjectDetail>(`/v1/creative/spaces/${id}/projects/${pid}/tasks`, body, token),
  updateCreativeTask: (id: string, pid: string, tid: string, body: typeof UpdateCreativeTask._output) =>
    request<CreativeProjectDetail>(`/v1/creative/spaces/${id}/projects/${pid}/tasks/${tid}`, {
      token,
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  submitCreativeTask: (id: string, pid: string, tid: string, body: typeof SubmitCreativeTask._output) =>
    post<CreativeProjectDetail>(`/v1/creative/spaces/${id}/projects/${pid}/tasks/${tid}/submissions`, body, token),
  reviewCreativeSubmission: (
    id: string,
    pid: string,
    tid: string,
    sid: string,
    body: typeof ReviewCreativeSubmission._output,
  ) =>
    request<CreativeProjectDetail>(`/v1/creative/spaces/${id}/projects/${pid}/tasks/${tid}/submissions/${sid}`, {
      token,
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  withdrawCreativeSubmission: (id: string, pid: string, tid: string, sid: string, revision: number) =>
    post<CreativeProjectDetail>(
      `/v1/creative/spaces/${id}/projects/${pid}/tasks/${tid}/submissions/${sid}/withdraw`,
      { revision },
      token,
    ),
  reviews: (id: string) =>
    request<{ versions: CreativeReviewSummary[] }>(`/v1/creative/spaces/${id}/reviews`, { token }),
  review: (id: string, vid: string) => request<CreativeReview>(`/v1/creative/spaces/${id}/reviews/${vid}`, { token }),
  shareVersion: (id: string, vid: string, body: ShareCreativeVersion) =>
    put<CreativeReview>(`/v1/creative/spaces/${id}/reviews/${vid}/sharing`, body, token),
  feedback: (id: string, vid: string, body: typeof CreateCreativeFeedback._output) =>
    post<CreativeReview>(`/v1/creative/spaces/${id}/reviews/${vid}/feedback`, body, token),
  resolveFeedback: (id: string, vid: string, fid: string, revision: number, resolved: boolean) =>
    request<CreativeReview>(`/v1/creative/spaces/${id}/reviews/${vid}/feedback/${fid}`, {
      token,
      method: "PATCH",
      body: JSON.stringify({ revision, resolved }),
    }),
  reviewAsset: (id: string, vid: string, fid: string) =>
    download(`/v1/creative/spaces/${id}/reviews/${vid}/assets/${fid}`, token),
  classSource: (id: string) =>
    request<{ classes: { id: string; name: string }[]; source: { classId: string; name: string } | null }>(
      `/v1/creative/spaces/${id}/class-source`,
      { token },
    ),
  syncClass: (id: string, classId: string | null) =>
    put<{ invited: number }>(`/v1/creative/spaces/${id}/class-source`, { classId }, token),
  deleteArtifact: (id: string, aid: string, revision: number) =>
    request<void>(`/v1/creative/spaces/${id}/artifacts/${aid}`, {
      token,
      method: "DELETE",
      body: JSON.stringify({ revision }),
    }),
});

/** Creative Space calls with `token`: artifacts, versions, the assistant and assets. */
const spaceArtifactCalls = (token: string) => ({
  artifacts: (id: string) =>
    request<{ artifacts: CreativeArtifact[] }>(`/v1/creative/spaces/${id}/artifacts`, { token }),
  createArtifact: (id: string, body: { title: string; kind: CreativeArtifactKind; projectId?: string | null }) =>
    post<CreativeArtifactDetail>(`/v1/creative/spaces/${id}/artifacts`, body, token),
  artifact: (id: string, aid: string) =>
    request<CreativeArtifactDetail>(`/v1/creative/spaces/${id}/artifacts/${aid}`, { token }),
  saveArtifact: (
    id: string,
    aid: string,
    body: { revision: number; title?: string; content?: Record<string, unknown>; archived?: boolean },
  ) =>
    request<CreativeArtifactDetail>(`/v1/creative/spaces/${id}/artifacts/${aid}`, {
      token,
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  shareArtifact: (
    id: string,
    aid: string,
    body: {
      revision: number;
      visibility: "private" | "space";
      spaceRole: CreativeShareRole;
      members: { memberId: string; role: CreativeShareRole }[];
    },
  ) => put<CreativeArtifactDetail>(`/v1/creative/spaces/${id}/artifacts/${aid}/sharing`, body, token),
  versions: (id: string, aid: string) =>
    request<{ versions: CreativeVersion[] }>(`/v1/creative/spaces/${id}/artifacts/${aid}/versions`, { token }),
  saveVersion: (
    id: string,
    aid: string,
    revision: number,
    part?: { elementIds?: string[]; title?: string; label?: string },
  ) =>
    post<{ version: CreativeVersion }>(
      `/v1/creative/spaces/${id}/artifacts/${aid}/versions`,
      { revision, ...part },
      token,
    ),
  assistantAccess: (id: string) => request<CanvasAssistantAccess>(`/v1/creative/spaces/${id}/assistant`, { token }),
  askAssistant: (
    id: string,
    aid: string,
    body: { instruction: string; context: string; catalogue: string; language: string; previous?: string },
  ) => post<CanvasAssistantAnswer>(`/v1/creative/spaces/${id}/artifacts/${aid}/assistant`, body, token),
  renameVersion: (id: string, aid: string, vid: string, label: string) =>
    request<{ version: CreativeVersion }>(`/v1/creative/spaces/${id}/artifacts/${aid}/versions/${vid}`, {
      token,
      method: "PATCH",
      body: JSON.stringify({ label }),
    }),
  version: (id: string, aid: string, vid: string) =>
    request<{
      version: CreativeVersion;
      content: Record<string, unknown>;
      manifest: { id: string; filename: string; bytes: number }[];
    }>(`/v1/creative/spaces/${id}/artifacts/${aid}/versions/${vid}`, { token }),
  uploadAsset: (id: string, aid: string, revision: number, file: File, ai?: boolean) =>
    request<CreativeArtifactDetail>(`/v1/creative/spaces/${id}/artifacts/${aid}/assets`, {
      token,
      method: "POST",
      body: file,
      headers: {
        "content-type": "application/octet-stream",
        "x-file-name": encodeURIComponent(file.name),
        "x-file-size": String(file.size),
        "x-file-type": ["image/png", "image/jpeg", "image/webp", "application/pdf"].includes(file.type)
          ? file.type
          : "application/octet-stream",
        "x-creative-revision": String(revision),
        ...aiMade(ai),
      },
    }),
  downloadAsset: (id: string, aid: string, fid: string) =>
    download(`/v1/creative/spaces/${id}/artifacts/${aid}/assets/${fid}`, token),
});

/** Creative Space calls with `token`: the spaces themselves, groups, dates, canvases, kits and members. */
const spaceCalls = (token: string) => ({
  access: (scope: CreativeScope) => request<CreativeAccess>("/v1/creative/access?scope=" + scope, { token }),
  settings: (scope: CreativeScope, enabled: boolean) =>
    put<CreativeAccess>("/v1/creative/settings", { scope, enabled }, token),

  list: (scope: CreativeScope) => request<{ spaces: CreativeSpace[] }>("/v1/creative/spaces?scope=" + scope, { token }),
  create: (body: { scope: CreativeScope; kind: CreativeSpaceKind; title: string; description: string }) =>
    post<{ space: CreativeSpace }>("/v1/creative/spaces", body, token),
  get: (id: string) =>
    request<{ space: CreativeSpace; members: CreativeMember[] }>("/v1/creative/spaces/" + id, { token }),
  update: (
    id: string,
    body: {
      title?: string;
      description?: string;
      status?: "active" | "archived";
      defaultWorkMode?: CreativeWorkMode;
      assistant?: boolean;
    },
  ) =>
    request<{ space: CreativeSpace }>("/v1/creative/spaces/" + id, {
      token,
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  openClassRoom: (
    classId: string,
    body: { title?: string; description?: string; defaultWorkMode?: CreativeWorkMode } = {},
  ) => post<{ space: CreativeSpace }>(`/v1/creative/classes/${classId}/space`, body, token),
  groups: (id: string, pid: string) =>
    request<{ groups: CreativeGroup[] }>(`/v1/creative/spaces/${id}/projects/${pid}/groups`, { token }),
  setGroups: (id: string, pid: string, groups: { name: string; memberIds: string[] }[]) =>
    put<{ groups: CreativeGroup[] }>(`/v1/creative/spaces/${id}/projects/${pid}/groups`, { groups }, token),
  dates: (id: string) => request<{ dates: CreativeDate[] }>(`/v1/creative/spaces/${id}/dates`, { token }),
  canvases: (id: string) => request<CreativeCanvases>(`/v1/creative/spaces/${id}/canvases`, { token }),
  addBoard: (
    id: string,
    body: { title: string; kind: CreativeBoardKind; everyoneAdds: boolean; writerIds: string[] },
  ) => post<{ board: CreativeBoardInfo }>(`/v1/creative/spaces/${id}/boards`, body, token),
  changeBoard: (
    id: string,
    boardId: string,
    body: { title?: string; everyoneAdds?: boolean; writerIds?: string[]; archived?: boolean },
  ) =>
    request<{ board: CreativeBoardInfo | null }>(`/v1/creative/spaces/${id}/boards/${boardId}`, {
      token,
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  copyAssets: (id: string, aid: string, assetIds: string[]) =>
    post<{ copies: Record<string, string> }>(
      `/v1/creative/spaces/${id}/artifacts/${aid}/assets/copy`,
      { assetIds },
      token,
    ),
  myCanvases: (scope: CreativeScope) =>
    request<{ canvases: CreativeCanvasEntry[] }>("/v1/creative/canvases?scope=" + scope, { token }),
  createDate: (id: string, body: typeof CreativeDateInput._input) =>
    post<{ date: CreativeDate }>(`/v1/creative/spaces/${id}/dates`, body, token),
  saveDate: (id: string, did: string, body: typeof CreativeDateInput._input) =>
    put<{ date: CreativeDate }>(`/v1/creative/spaces/${id}/dates/${did}`, body, token),
  deleteDate: (id: string, did: string) =>
    request<{ ok: boolean }>(`/v1/creative/spaces/${id}/dates/${did}`, { token, method: "DELETE" }),
  projectKit: (id: string, pid: string) =>
    request<{ kit: ProjectKit | null }>(`/v1/creative/spaces/${id}/projects/${pid}/kit`, { token }),
  setKitPackage: (id: string, pid: string, memberId: string, body: { status: KitPackageStatus; problem?: string }) =>
    put<{ ok: boolean }>(`/v1/creative/spaces/${id}/projects/${pid}/kit/packages/${memberId}`, body, token),
  kitExport: (id: string, pid: string, kind: "packing" | "shipping", lang: string) =>
    download(`/v1/creative/spaces/${id}/projects/${pid}/kit/export?kind=${kind}&lang=${lang}`, token),
  accept: (id: string) => post<{ space: CreativeSpace }>("/v1/creative/spaces/" + id + "/accept", {}, token),
  invite: (id: string, body: { email: string; role: Exclude<CreativeMemberRole, "owner"> }) =>
    post<{ invited: boolean }>("/v1/creative/spaces/" + id + "/members", body, token),
  member: (id: string, memberId: string, body: { role: Exclude<CreativeMemberRole, "owner">; active?: boolean }) =>
    request<{ ok: boolean }>("/v1/creative/spaces/" + id + "/members/" + memberId, {
      token,
      method: "PATCH",
      body: JSON.stringify(body),
    }),
});

/** The Creative Space calls: a space's methods with a token, and the lab runs of its artifacts. */
export const creativeApi = {
  creative: (token: string) => ({
    ...spaceBoardCalls(token),
    ...spaceTaskCalls(token),
    ...spaceArtifactCalls(token),
    ...spaceCalls(token),
  }),
  creativeLabRun: (token: string, spaceId: string, artifactId: string, body: RunLabFilesRequest) =>
    post<{ run: LabRun }>(`/v1/creative/spaces/${spaceId}/artifacts/${artifactId}/lab-runs`, body, token),
  creativeLabRunResult: (token: string, spaceId: string, artifactId: string, runId: string) =>
    request<{ run: LabRun }>(`/v1/creative/spaces/${spaceId}/artifacts/${artifactId}/lab-runs/${runId}`, { token }),
};
