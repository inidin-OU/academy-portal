// The code lab: runtime, projects, sessions, git, environments, tasks and runs.
import type {
  AddLabCommentRequest,
  ClassLabSettings,
  ClassWorkplaceEventsView,
  ClassWorkplaceFireView,
  ClassWorkplaceRow,
  ClassWorkplaceView,
  WorkplaceHistoryView,
  SetClassLabSettingsRequest,
  CreateGitRepoRequest,
  CreateLabProjectRequest,
  EnvCatalogView,
  EnvResolution,
  EnvSpec,
  EnvTemplateSummary,
  EnvironmentView,
  GitBranchRequest,
  GitCommitRequest,
  GitCommitView,
  GitCommitsView,
  GitFileView,
  GitMergePreview,
  GitMergePreviewRequest,
  GitMergeRequest,
  GitRefsView,
  GitRepoView,
  GitReposResponse,
  GitTreeView,
  GradeLabSubmissionRequest,
  LabActionResult,
  LabFiles,
  LabGitSync,
  LabHttpRequest,
  LabMilestoneCheck,
  LabMilestoneView,
  LabModelLogView,
  LabProject,
  LabProjectSummary,
  LabProjectVersion,
  LabRun,
  LabRuntime,
  LabSessionView,
  LabTask,
  LabTaskContent,
  LabTaskOverviewRow,
  LabTaskSubmission,
  LabTimeView,
  LearnerLabTask,
  OrgEnvironmentSettings,
  OrgEnvironmentsView,
  OrgLabUsage,
  SetLabMilestonesRequest,
  ShareLabProjectRequest,
  UpdateLabProjectRequest,
} from "@academy/contracts";
import { apiDownload, post, put, request } from "../api-core";

/** A file of a lab image's recipe: text, or (kept from a version before) base64. */
export type LabRecipeFile = { path: string; text: string } | { path: string; base64: string };
export type OrgLabImageState = "waiting" | "building" | "active" | "failed" | "removing";
/** What GET /v1/admin/lab-images answers (apps/api/src/modules/labs/org-images.ts). */
/** One open security finding of an organisation's own lab image (ADR 0528). */
export interface OrgLabImageFinding {
  versionNumber: number;
  advisory: string;
  package: string;
  installed: string;
  severity: "critical" | "high" | "medium" | "low" | "unknown";
  summary: string;
  fixed: string[];
}

/** A node's state for a security build: built beside its version, taken on, or running it (ADR 0602). */
export type SecurityBuildState = "waiting" | "building" | "built" | "failed" | "assigned" | "active";
/** A security build of an organisation's own image, with the console's check per finding (ADR 0602). */
export interface OrgSecurityBuild {
  versionId: string;
  number: number;
  fromNumber: number;
  bases: { from: string; to: string }[];
  requestedAt: string;
  checkedAt: string | null;
  checkError: string | null;
  result: {
    findings: { advisory: string; package: string; severity: string; fixed: boolean; now: string | null }[];
    other: number;
    nodes: number;
  } | null;
  nodes: { nodeId: string; wanted: number | null; state: SecurityBuildState }[];
}

/** What an organisation's administrators see of its own lab images, or that the platform does not allow them. */
export type OrgLabImagesView =
  | { allowed: false }
  | {
      allowed: true;
      nodes: { id: string; name: string; status: string }[];
      platform: { id: string; key: string; title: string; latest: number | null }[];
      images: {
        id: string;
        key: string;
        title: string;
        archivedAt: string | null;
        /** The security watch's open findings for the image (ADR 0528), worst first. */
        findings: OrgLabImageFinding[];
        /** Its security builds, newest first (ADR 0602). */
        securityBuilds: OrgSecurityBuild[];
        versions: { number: number; recipeHash: string; sizeBytes: number; createdAt: string }[];
        nodes: {
          nodeId: string;
          wanted: number | null;
          active: number | null;
          state: OrgLabImageState;
          outdated: boolean;
          builtAt: string | null;
          sizeMb: number | null;
          log: string | null;
        }[];
      }[];
    };

/** The code lab's calls by token: lesson runs, projects, sessions, git, environments, class tasks and their checks. */
export const labApi = {
  runLab: (token: string, loId: string, code: string, mode: "run" | "submit", stdin?: string) =>
    post<{ run: LabRun }>(`/v1/learning-objects/${loId}/lab-runs`, { code, mode, stdin }, token),
  labRuntime: (token: string) => request<LabRuntime>("/v1/labs/runtime", { token }),
  /** Lab projects ("Mein Labor"), class tasks and code tiles (ADR 0104). */
  labProjects: (token: string) => ({
    list: () => request<{ projects: LabProjectSummary[] }>("/v1/lab-projects", { token }),
    create: (body: CreateLabProjectRequest) => post<{ project: LabProject }>("/v1/lab-projects", body, token),
    get: (id: string) => request<{ project: LabProject }>(`/v1/lab-projects/${id}`, { token }),
    save: (id: string, body: UpdateLabProjectRequest) =>
      put<{ project: LabProject }>(`/v1/lab-projects/${id}`, body, token),
    remove: (id: string) => request<void>(`/v1/lab-projects/${id}`, { token, method: "DELETE" }),
    versions: (id: string) => request<{ versions: LabProjectVersion[] }>(`/v1/lab-projects/${id}/versions`, { token }),
    saveVersion: (id: string, label: string) =>
      post<{ version: LabProjectVersion }>(`/v1/lab-projects/${id}/versions`, { label }, token),
    restore: (id: string, versionId: string) =>
      post<{ project: LabProject }>(`/v1/lab-projects/${id}/versions/${versionId}/restore`, {}, token),
    run: (id: string, stdin?: string, http?: LabHttpRequest[]) =>
      post<{ run: LabRun }>(`/v1/lab-projects/${id}/runs`, { stdin, http }, token),
    versionFiles: (id: string, versionId: string) =>
      request<{ files: LabFiles }>(`/v1/lab-projects/${id}/versions/${versionId}`, { token }),
    share: (id: string, body: ShareLabProjectRequest) =>
      post<{ project: LabProject }>(`/v1/lab-projects/${id}/members`, body, token),
    unshare: (id: string, userId: string) =>
      request<void>(`/v1/lab-projects/${id}/members/${userId}`, { token, method: "DELETE" }),
  }),
  /** Sessions of projects in a lab environment (ADR 0184). */
  /** A lab project's agent log (ADR 0550), newest first; `before` pages back. */
  labModelCalls: (token: string, projectId: string, before?: number) =>
    request<LabModelLogView>(`/v1/lab-projects/${projectId}/model-calls${before ? `?before=${before}` : ""}`, {
      token,
    }),
  /** A lab project's stored workplace checks and waiting class events (ADR 0557), newest first; `before` pages back. */
  labWorkplaceHistory: (token: string, projectId: string, before?: number) =>
    request<WorkplaceHistoryView>(
      `/v1/lab-projects/${projectId}/workplace-history${before ? `?before=${before}` : ""}`,
      { token },
    ),
  labSessions: (token: string) => ({
    get: (projectId: string) =>
      request<{ session: LabSessionView | null; labTime: LabTimeView }>(`/v1/lab-projects/${projectId}/session`, {
        token,
      }),
    start: (projectId: string) =>
      post<{ session: LabSessionView; labTime: LabTimeView }>(`/v1/lab-projects/${projectId}/session`, {}, token),
    stop: (projectId: string) =>
      request<{ session: LabSessionView | null }>(`/v1/lab-projects/${projectId}/session`, { token, method: "DELETE" }),
    sync: (projectId: string) =>
      post<{ project: LabProject; left: number }>(`/v1/lab-projects/${projectId}/session/sync`, {}, token),
    action: (projectId: string, action: string) =>
      post<{ result: LabActionResult }>(`/v1/lab-projects/${projectId}/session/actions/${action}`, {}, token),
    /** The session's preview: its own address, with a ticket for a minute (ADR 0186). */
    preview: (projectId: string) => post<{ url: string }>(`/v1/lab-projects/${projectId}/session/preview`, {}, token),
  }),
  /** Git in a project's sessions (ADR 0195): its repository, what the session pushed, what came from elsewhere. */
  labSessionGit: (token: string) => ({
    link: (projectId: string, repoId: string | null) =>
      request<{ project: LabProject }>(`/v1/lab-projects/${projectId}/git`, {
        token,
        method: "PUT",
        body: JSON.stringify({ repoId }),
      }),
    sync: (projectId: string) =>
      post<{ sync: LabGitSync }>(`/v1/lab-projects/${projectId}/session/git/sync`, {}, token),
    fetch: (projectId: string) => post<{ ok: true }>(`/v1/lab-projects/${projectId}/session/git/fetch`, {}, token),
  }),
  /** The Git area (ADR 0188): the person's repositories; cloning and pushing need a Git token. */
  gitRepos: (token: string) => ({
    list: () => request<GitReposResponse>("/v1/git-repos", { token }),
    create: (body: CreateGitRepoRequest) => post<{ repo: GitRepoView }>("/v1/git-repos", body, token),
    remove: (id: string) => request<{ ok: true }>(`/v1/git-repos/${id}`, { token, method: "DELETE" }),
    bundle: (repo: GitRepoView) => apiDownload(token, `/v1/git-repos/${repo.id}/bundle`, `${repo.name}.bundle`),
    // Git in the portal (ADR 0203): reading, and committing and branching by click.
    refs: (id: string) => request<GitRefsView>(`/v1/git-repos/${id}/refs`, { token }),
    tree: (id: string, ref: string, path: string) =>
      request<GitTreeView>(`/v1/git-repos/${id}/tree?${new URLSearchParams({ ref, ...(path ? { path } : {}) })}`, {
        token,
      }),
    file: (id: string, ref: string, path: string) =>
      request<GitFileView>(`/v1/git-repos/${id}/file?${new URLSearchParams({ ref, path })}`, { token }),
    commits: (id: string, opts: { ref?: string; skip?: number }) =>
      request<GitCommitsView>(
        `/v1/git-repos/${id}/commits?${new URLSearchParams({ ...(opts.ref ? { ref: opts.ref } : { all: "1" }), skip: String(opts.skip ?? 0) })}`,
        { token },
      ),
    commit: (id: string, sha: string) => request<GitCommitView>(`/v1/git-repos/${id}/commits/${sha}`, { token }),
    commitFiles: (id: string, body: GitCommitRequest) =>
      post<{ sha: string; branch: string }>(`/v1/git-repos/${id}/commits`, body, token),
    mergePreview: (id: string, body: GitMergePreviewRequest) =>
      post<GitMergePreview>(`/v1/git-repos/${id}/merge/preview`, body, token),
    merge: (id: string, body: GitMergeRequest) =>
      post<{ sha: string; kind: "fast-forward" | "merge"; branch: string }>(`/v1/git-repos/${id}/merge`, body, token),
    createBranch: (id: string, body: GitBranchRequest) =>
      post<{ name: string; sha: string }>(`/v1/git-repos/${id}/branches`, body, token),
    deleteBranch: (id: string, name: string) =>
      request<{ ok: true }>(`/v1/git-repos/${id}/branches?${new URLSearchParams({ name })}`, {
        token,
        method: "DELETE",
      }),
    zip: (repo: GitRepoView, ref: string) =>
      apiDownload(token, `/v1/git-repos/${repo.id}/zip?${new URLSearchParams({ ref })}`, `${repo.name}.zip`),
  }),
  /** Milestones of a lab project (ADR 0190): check one in the session, go back to its checkpoint. */
  labMilestones: (token: string) => ({
    list: (projectId: string) =>
      request<{ milestones: LabMilestoneView[] }>(`/v1/lab-projects/${projectId}/milestones`, { token }),
    set: (projectId: string, body: SetLabMilestonesRequest) =>
      put<{ milestones: LabMilestoneView[] }>(`/v1/lab-projects/${projectId}/milestones`, body, token),
    check: (projectId: string, key: string) =>
      post<{ check: LabMilestoneCheck }>(`/v1/lab-projects/${projectId}/milestones/${key}/check`, {}, token),
    restore: (projectId: string, key: string) =>
      post<{ project: LabProject }>(`/v1/lab-projects/${projectId}/milestones/${key}/restore`, {}, token),
  }),
  /** An organisation's lab use this month (Administration → Plan & usage). */
  orgLabUsage: (token: string) => request<OrgLabUsage>("/v1/admin/lab-usage", { token }),
  /** The organisation's own lab images, for its own lab nodes (ADR 0493 K5), where the platform allows them. */
  orgLabImages: (token: string) => ({
    view: () => request<OrgLabImagesView>("/v1/admin/lab-images", { token }),
    version: (id: string, n: number) =>
      request<{ number: number; smoke: string | null; files: LabRecipeFile[] }>(
        `/v1/admin/lab-images/${id}/versions/${n}`,
        { token },
      ),
    create: (body: {
      key: string;
      title: string;
      copyOf?: string;
      recipe?: { files: LabRecipeFile[]; smoke: string | null };
    }) => post<OrgLabImagesView & { id: string }>("/v1/admin/lab-images", body, token),
    addVersion: (id: string, body: { files: LabRecipeFile[]; smoke: string | null }) =>
      post<OrgLabImagesView & { number: number }>(`/v1/admin/lab-images/${id}/versions`, body, token),
    choose: (id: string, nodeId: string, version: number | null) =>
      put<OrgLabImagesView>(`/v1/admin/lab-images/${id}/nodes/${nodeId}`, { version }, token),
    rebuild: (id: string, nodeId: string) =>
      post<OrgLabImagesView>(`/v1/admin/lab-images/${id}/nodes/${nodeId}/rebuild`, {}, token),
    archive: (id: string, archived: boolean) =>
      post<OrgLabImagesView>(`/v1/admin/lab-images/${id}/archive`, { archived }, token),
    securityBuild: (id: string) =>
      post<OrgLabImagesView & { number: number }>(`/v1/admin/lab-images/${id}/security-build`, {}, token),
  }),
  /** The organisation's lab environments for its trainers (ADR 0198), and what its administrators allow. */
  orgLabEnvironments: (token: string) => ({
    catalog: () =>
      request<{ catalog: EnvCatalogView; settings: OrgEnvironmentSettings }>("/v1/lab-environments/catalog", { token }),
    resolve: (spec: EnvSpec) => post<{ resolution: EnvResolution }>("/v1/lab-environments/resolve", { spec }, token),
    list: () => request<OrgEnvironmentsView>("/v1/lab-environments/organisation", { token }),
    create: (body: { key: string; title: string; description?: string; template?: boolean; spec: EnvSpec }) =>
      post<{ environment: EnvironmentView }>("/v1/lab-environments", body, token),
    get: (id: string) => request<{ environment: EnvironmentView }>(`/v1/lab-environments/${id}`, { token }),
    build: (id: string) => post<{ environment: EnvironmentView }>(`/v1/lab-environments/${id}/build`, {}, token),
    /** A trainer's test project in the environment, from `files` (a task's starting files) or the language's starter. */
    probe: (id: string, files?: LabFiles) =>
      post<{ project: LabProject }>(`/v1/lab-environments/${id}/probe`, files ? { files } : {}, token),
    settings: () => request<{ settings: OrgEnvironmentSettings }>("/v1/admin/lab-environment-settings", { token }),
    saveSettings: (settings: OrgEnvironmentSettings) =>
      request<{ settings: OrgEnvironmentSettings }>("/v1/admin/lab-environment-settings", {
        token,
        method: "PUT",
        body: JSON.stringify(settings),
      }),
  }),
  /** The environments a new lab project can be made in. */
  labEnvironments: (token: string) =>
    request<{ environments: EnvTemplateSummary[] }>("/v1/lab-environments", { token }),
  labTasks: (token: string) => ({
    ofClass: (classId: string) => request<{ tasks: LabTask[] }>(`/v1/classes/${classId}/lab-tasks`, { token }),
    // The lab hours each participant has (ADR 0215) and the lab agent's cost limits (ADR 0550); left out, a setting stays.
    settings: (classId: string) =>
      request<{ settings: ClassLabSettings }>(`/v1/classes/${classId}/lab-settings`, { token }),
    setSettings: (classId: string, body: SetClassLabSettingsRequest) =>
      put<{ settings: ClassLabSettings }>(`/v1/classes/${classId}/lab-settings`, body, token),
    // A class's workplace lab (ADR 0554): copies, checks read now, manual events for the whole class.
    workplace: (classId: string) => request<ClassWorkplaceView>(`/v1/classes/${classId}/workplace`, { token }),
    checkWorkplace: (classId: string) => post<ClassWorkplaceView>(`/v1/classes/${classId}/workplace/checks`, {}, token),
    workplaceEvents: (classId: string) =>
      request<ClassWorkplaceEventsView>(`/v1/classes/${classId}/workplace/events`, { token }),
    // One learner's checks now, and events kept for the next session of who has none running (ADR 0557).
    checkWorkplaceCopy: (classId: string, projectId: string) =>
      post<ClassWorkplaceRow>(`/v1/classes/${classId}/workplace/checks/${projectId}`, {}, token),
    fireWorkplaceEvent: (classId: string, name: string, queue = false) =>
      post<ClassWorkplaceFireView>(
        `/v1/classes/${classId}/workplace/events/${encodeURIComponent(name)}`,
        { queue },
        token,
      ),
    cancelQueuedWorkplaceEvent: (classId: string, queuedId: string) =>
      request<{ ok: true }>(`/v1/classes/${classId}/workplace/queued/${queuedId}`, { token, method: "DELETE" }),
    create: (classId: string, body: LabTaskContent) =>
      post<{ task: LabTask }>(`/v1/classes/${classId}/lab-tasks`, body, token),
    update: (id: string, body: LabTaskContent) => put<{ task: LabTask }>(`/v1/lab-tasks/${id}`, body, token),
    archive: (id: string) => request<void>(`/v1/lab-tasks/${id}`, { token, method: "DELETE" }),
    overview: (id: string) =>
      request<{ task: LabTask; rows: LabTaskOverviewRow[] }>(`/v1/lab-tasks/${id}/overview`, { token }),
    grade: (submissionId: string, body: GradeLabSubmissionRequest) =>
      post<{ submission: LabTaskSubmission }>(`/v1/lab-submissions/${submissionId}/grade`, body, token),
    mineInClass: (classId: string) =>
      request<{ tasks: LearnerLabTask[] }>(`/v1/me/classes/${classId}/lab-tasks`, { token }),
    mine: (id: string) =>
      request<{ task: LearnerLabTask; submissions: LabTaskSubmission[] }>(`/v1/lab-tasks/${id}/mine`, { token }),
    project: (id: string) => post<{ project: LabProject }>(`/v1/lab-tasks/${id}/project`, {}, token),
    submit: (id: string) => post<{ submission: LabTaskSubmission }>(`/v1/lab-tasks/${id}/submissions`, {}, token),
    comment: (submissionId: string, body: AddLabCommentRequest) =>
      post<{ submission: LabTaskSubmission }>(`/v1/lab-submissions/${submissionId}/comments`, body, token),
    removeComment: (id: string) => request<void>(`/v1/lab-submission-comments/${id}`, { token, method: "DELETE" }),
  }),
  labRuns: (token: string, loId: string) =>
    request<{ runs: LabRun[] }>(`/v1/learning-objects/${loId}/lab-runs`, { token }),
  labRun: (token: string, id: string) => request<{ run: LabRun }>(`/v1/lab-runs/${id}`, { token }),
};
