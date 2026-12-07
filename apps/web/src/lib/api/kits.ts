// Topic kits, the material catalogue and material pictures.
import type {
  CourseKit,
  CourseMaterial,
  ImportMaterials,
  Kit,
  KitBlockEstimate,
  KitBlockView,
  KitInput,
  KitJobView,
  KitPackageStatus,
  KitPlace,
  KitPlaces,
  KitProjectView,
  KitResearchView,
  KitTopicSourcesView,
  KitTopicSummary,
  KitTopicView,
  KitTranslationsView,
  KitVersionView,
  MaterialCatalog,
  MaterialEntry,
  MaterialEntryInput,
  MaterialLinkFound,
  StandardMaterialView,
  StartKitPathRequest,
} from "@academy/contracts";
import { aiMade, download, kitBase, post, put, request, uploadWithProgress } from "../api-core";

/** The material kits' calls. */
export const kitsApi = {
  /** The organisation's material kits (ADR 0086). */
  kits: (token: string) => ({
    list: () => request<{ kits: Kit[] }>("/v1/kits", { token }),
    create: (body: KitInput) => post<{ kit: Kit }>("/v1/kits", body, token),
    save: (id: string, body: KitInput) => put<{ kit: Kit }>(`/v1/kits/${id}`, body, token),
    archive: (id: string, archived: boolean) =>
      request<{ kit: Kit }>(`/v1/kits/${id}`, { token, method: "PATCH", body: JSON.stringify({ archived }) }),
    courseMaterial: (course: string) =>
      request<{ material: CourseMaterial | null }>(`/v1/courses/${course}/material`, { token }),
    setCourseMaterial: (course: string, kitVersionId: string | null) =>
      put<{ material: CourseMaterial | null }>(`/v1/courses/${course}/material`, { kitVersionId }, token),
    /** Where kits are used and can go: the organisation's courses and the projects of rooms I teach (ADR 0191). */
    places: () => request<KitPlaces>("/v1/kits/places", { token }),
    attach: (id: string, place: KitPlace) => post<{ ok: boolean }>(`/v1/kits/${id}/attach`, place, token),
    detach: (id: string, place: KitPlace) => post<{ ok: boolean }>(`/v1/kits/${id}/detach`, place, token),
    courseKit: (course: string) => request<{ kit: CourseKit | null }>(`/v1/courses/${course}/kit`, { token }),
    setCoursePackage: (course: string, userId: string, body: { status: KitPackageStatus; problem?: string }) =>
      put<{ ok: boolean }>(`/v1/courses/${course}/kit/packages/${userId}`, body, token),
    courseExport: (course: string, kind: "packing" | "shipping", lang: string) =>
      download(`/v1/courses/${course}/kit/export?kind=${kind}&lang=${lang}`, token),
  }),
  /** What kits can hold, kept by the organisation's administrators (ADR 0194). */
  materialCatalog: (token: string) => ({
    get: (archived = false) =>
      request<MaterialCatalog>(`/v1/material-catalog${archived ? "?archived=1" : ""}`, { token }),
    settings: (freeInput: boolean) =>
      put<{ freeInput: boolean }>("/v1/material-catalog/settings", { freeInput }, token),
    add: (body: MaterialEntryInput) => post<{ entry: MaterialEntry }>("/v1/material-catalog/entries", body, token),
    save: (id: string, body: MaterialEntryInput) =>
      put<{ entry: MaterialEntry }>(`/v1/material-catalog/entries/${id}`, body, token),
    archive: (id: string, archived: boolean) =>
      request<{ entry: MaterialEntry }>(`/v1/material-catalog/entries/${id}`, {
        token,
        method: "PATCH",
        body: JSON.stringify({ archived }),
      }),
    importDefaults: (body: ImportMaterials) => post<{ added: number }>("/v1/material-catalog/import", body, token),
    /** The platform's standard list in one language (ADR 0199). */
    standard: (lang: string) =>
      request<{ entries: StandardMaterialView[] }>(`/v1/material-catalog/standard?lang=${lang}`, { token }),
  }),
  /** Pictures of materials for kits and the catalog, uploaded or read from a shop's page (ADR 0199). */
  materialPictures: (token: string) => ({
    upload: (file: File, ai?: boolean) =>
      uploadWithProgress<{ picture: string }>("/v1/material-pictures", token, file, {
        method: "POST",
        headers: aiMade(ai),
      }),
    fromLink: (url: string) => post<{ found: MaterialLinkFound }>("/v1/material-pictures/from-link", { url }, token),
  }),
  /** The topic kits of the project courses (ADR 0179, 0181, 0185): topics, the design, blocks, the factory's jobs and steps. */
  topicKits: {
    list: (token: string) => request<{ topics: KitTopicSummary[] }>(kitBase(), { token }),
    /** What writing one block costs about with the organisation's current models and effort (ADR 0418). */
    estimate: (token: string) => request<{ estimate: KitBlockEstimate | null }>(`${kitBase()}/estimate`, { token }),
    create: (
      token: string,
      body: {
        key: string;
        title: string;
        description?: string;
        language?: string;
        labLanguage?: string | null;
        runtimeVersion?: string | null;
        targetLanguage?: string | null;
        cefr?: string | null;
        workPath?: "org_internal" | "org_public";
      },
    ) => post<{ topic: KitTopicView }>(kitBase(), body, token),
    topic: (token: string, id: string) => request<{ topic: KitTopicView }>(`${kitBase()}/${id}`, { token }),
    update: (token: string, id: string, body: { labEnvironmentId?: string | null; sourcesOnly?: boolean }) =>
      request<{ topic: KitTopicView }>(`${kitBase()}/${id}`, { method: "PATCH", body: JSON.stringify(body), token }),
    /** Out of the list or back into it (ADR 0226). */
    archive: (token: string, id: string, archived: boolean) =>
      post<{ topic: KitTopicView }>(`${kitBase()}/${id}/archive`, { archived }, token),
    /** With everything in it; refused while the factory works on it. */
    remove: (token: string, id: string) => request<void>(`${kitBase()}/${id}`, { method: "DELETE", token }),
    path: (token: string, id: string, body: StartKitPathRequest) =>
      post<{ job: KitJobView }>(`${kitBase()}/${id}/paths`, body, token),
    project: (token: string, id: string, key: string) =>
      request<{ project: KitProjectView }>(`${kitBase()}/${id}/projects/${encodeURIComponent(key)}`, { token }),
    environmentFromDesign: (token: string, id: string) =>
      post<{ topic: KitTopicView; created: boolean }>(`${kitBase()}/${id}/environment-from-design`, {}, token),
    /** The platform's lab environments a topic can run in. */
    block: (token: string, id: string, key: string) =>
      request<{ block: KitBlockView }>(`${kitBase()}/${id}/blocks/${encodeURIComponent(key)}`, { token }),
    version: (token: string, id: string) =>
      request<{ version: KitVersionView }>(`${kitBase()}/versions/${id}`, { token }),
    approveVersion: (token: string, id: string, acceptThinner?: string) =>
      post<{ version: KitVersionView }>(
        `${kitBase()}/versions/${id}/approve`,
        acceptThinner ? { acceptThinner } : {},
        token,
      ),
    blockVersion: (token: string, id: string, reason: string) =>
      post<{ version: KitVersionView; compositions: string[] }>(`${kitBase()}/versions/${id}/block`, { reason }, token),
    plan: (
      token: string,
      id: string,
      body: {
        goal: string;
        audience: string;
        targetLevel?: string;
        hours?: number;
        notes?: string;
        stepwise?: boolean;
        costCap?: number;
      },
    ) => post<{ job: KitJobView }>(`${kitBase()}/${id}/plan`, body, token),
    startJob: (
      token: string,
      id: string,
      key: string,
      body: {
        kind?: "write" | "check";
        versionId?: string;
        stepwise?: boolean;
        costCap?: number;
        notes?: string;
        sourceUrls?: string[];
      },
    ) => post<{ job: KitJobView }>(`${kitBase()}/${id}/blocks/${encodeURIComponent(key)}/jobs`, body, token),
    jobs: (token: string, id: string) => request<{ jobs: KitJobView[] }>(`${kitBase()}/${id}/jobs`, { token }),
    /** Writes every block without a version, or checks every draft with gaps a check closes (ADR 0226). */
    startJobs: (token: string, id: string, body: { kind: "write" | "check"; costCap?: number; stepwise?: boolean }) =>
      post<{ started: string[]; skipped: string[] }>(`${kitBase()}/${id}/jobs`, body, token),
    approveStep: (token: string, jobId: string) =>
      post<{ job: KitJobView }>(`${kitBase()}/jobs/${jobId}/approve`, {}, token),
    returnStep: (token: string, jobId: string, feedback: string) =>
      post<{ job: KitJobView }>(`${kitBase()}/jobs/${jobId}/return`, { feedback }, token),
    resumeJob: (token: string, jobId: string, costCap: number) =>
      post<{ job: KitJobView }>(`${kitBase()}/jobs/${jobId}/resume`, { costCap }, token),
    retryJob: (token: string, jobId: string, stage?: string) =>
      post<{ job: KitJobView }>(`${kitBase()}/jobs/${jobId}/retry`, stage ? { stage } : {}, token),
    cancelJob: (token: string, jobId: string) =>
      post<{ job: KitJobView }>(`${kitBase()}/jobs/${jobId}/cancel`, {}, token),
    research: (token: string, id: string) =>
      request<{ research: KitResearchView[] }>(`${kitBase()}/${id}/research`, { token }),
    /** The topic's sources from the register and its catalogue (ADR 0228). */
    sources: (token: string, id: string) => request<KitTopicSourcesView>(`${kitBase()}/${id}/sources`, { token }),
    approveSource: (token: string, body: { url: string; title?: string; basis: string; confirm: true }) =>
      post<{ id: string }>(`${kitBase()}/sources`, body, token),
    withdrawSource: (token: string, id: string) => post<void>(`${kitBase()}/sources/${id}/withdraw`, {}, token),
    /** The source agent scouts the topic now (ADR 0231). */
    scout: (token: string, id: string, costCap = 0) =>
      post<{ job: KitJobView }>(`${kitBase()}/${id}/scout`, { costCap }, token),
    /** Where each other language of the topic stands, and a translation job for one (ADR 0241). */
    translations: (token: string, id: string) =>
      request<KitTranslationsView>(`${kitBase()}/${id}/translations`, { token }),
    translate: (token: string, id: string, body: { language: string; costCap: number }) =>
      post<{ job: KitJobView }>(`${kitBase()}/${id}/translations`, body, token),
    /** A source a person gives the topic to build the course from (ADR 0230). */
    giveSource: (
      token: string,
      id: string,
      body: { url: string; scope: "page" | "section"; basis: string; confirm: true },
    ) => post<KitTopicSourcesView>(`${kitBase()}/${id}/given`, body, token),
    removeGiven: (token: string, id: string, sourceId: string) =>
      request<KitTopicSourcesView>(`${kitBase()}/${id}/given/${sourceId}`, { method: "DELETE", token }),
    /** A draft course from the topic's approved blocks, in the owner's catalogue (ADR 0246). */
    course: (token: string, id: string) =>
      post<{ courseId: string; lessons: number; skipped: string[] }>(`${kitBase()}/${id}/course`, {}, token),
  },
};
