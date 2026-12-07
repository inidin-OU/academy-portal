// Courses, modules, programs, notes, course files and the learner's courses.
import type {
  CourseDetail,
  CourseFile,
  CourseLifecycleResponse,
  CourseRemoval,
  CourseLanguage,
  CourseModule,
  CoursePath,
  CourseProgress,
  CourseRatings,
  CourseSummary,
  CourseVersionDetail,
  CourseVersionView,
  CreateCourseRequest,
  CreateLearningObjectRequest,
  CreateNoteRequest,
  CreateProgramRequest,
  DiagnosticStep,
  GenerateCoverRequest,
  ImageSources,
  LearnerNote,
  LessonPicture,
  LearningObject,
  MyCourse,
  MyCourseRating,
  MyLearningOrganisation,
  MyNote,
  MyResource,
  ProgramProgress,
  ProgramView,
  PublishCourseRequest,
  RateCourseRequest,
  RichNode,
  SaveProgramBlocksRequest,
  SearchHit,
  StockCoverRequest,
  StockSearchQuery,
  StockSearchResult,
  ConvertModuleRequest,
  ConvertModuleResult,
  ClassBranchWay,
  CopyWayRequest,
  SetClassBranchRequest,
  CopyWayResult,
  UpdateLinkRequest,
  CreateBranchPointRequest,
  CreateWayRequest,
  UpdateBranchPointRequest,
  UpdateModuleRequest,
} from "@academy/contracts";
import { aiMade, download, post, put, qs, request, uploadWithProgress } from "../api-core";

/** The API calls for courses: the studio, learning in them, programmes, notes, handouts and a course's way out. */
export const coursesApi = {
  /** My courses in every organisation I learn in. */
  myLearning: (token: string) => request<{ organisations: MyLearningOrganisation[] }>("/v1/me/learning", { token }),
  listCourses: (token: string) => request<{ courses: CourseSummary[] }>("/v1/courses", { token }),
  getCourse: (token: string, id: string) => request<{ course: CourseDetail }>(`/v1/courses/${id}`, { token }),
  /** Deactivate, archive, delete (ADR 0566); `removal` says what goes, what stays and what stops it. */
  courseLifecycle: {
    archived: (token: string) => request<{ courses: CourseSummary[] }>("/v1/courses/archived", { token }),
    /** Every course this person may change the state of: their own, or all for an administrator. */
    removable: (token: string) => request<{ courses: CourseSummary[] }>("/v1/courses/removable", { token }),
    removal: (token: string, id: string) => request<{ removal: CourseRemoval }>(`/v1/courses/${id}/removal`, { token }),
    change: (token: string, id: string, action: "deactivate" | "reactivate" | "archive" | "unarchive") =>
      post<CourseLifecycleResponse>(`/v1/courses/${id}/${action}`, {}, token),
    remove: (token: string, id: string) => request<void>(`/v1/courses/${id}`, { method: "DELETE", token }),
  },
  createCourse: (token: string, body: CreateCourseRequest) =>
    post<{ course: CourseSummary }>("/v1/courses", body, token),
  addModule: (token: string, courseId: string, title: string) =>
    post<{ module: CourseModule }>(`/v1/courses/${courseId}/modules`, { title }, token),
  addLearningObject: (token: string, moduleId: string, body: CreateLearningObjectRequest) =>
    post<{ learningObject: LearningObject }>(`/v1/modules/${moduleId}/learning-objects`, body, token),
  publishCourse: (token: string, courseId: string, body: PublishCourseRequest = {}) =>
    post<{ course: CourseDetail; version: number | null; retrained: number }>(
      `/v1/courses/${courseId}/publish`,
      body,
      token,
    ),
  programs: {
    create: (token: string, body: CreateProgramRequest) => post<{ program: ProgramView }>("/v1/programs", body, token),
    get: (token: string, id: string) => request<{ program: ProgramView }>(`/v1/programs/${id}`, { token }),
    saveBlocks: (token: string, id: string, body: SaveProgramBlocksRequest) =>
      put<{ program: ProgramView }>(`/v1/programs/${id}/blocks`, body, token),
    progress: (token: string, id: string) => request<ProgramProgress>(`/v1/programs/${id}/progress`, { token }),
  },
  courseVersions: (token: string, courseId: string) =>
    request<{ versions: CourseVersionView[] }>(`/v1/courses/${courseId}/versions`, { token }),
  courseVersion: (token: string, courseId: string, number: number) =>
    request<{ version: CourseVersionDetail }>(`/v1/courses/${courseId}/versions/${number}`, { token }),
  uploadCover: (token: string, courseId: string, file: File, ai?: boolean) =>
    uploadWithProgress<{ course: CourseDetail }>(`/v1/courses/${courseId}/cover`, token, file, {
      method: "PUT",
      headers: aiMade(ai),
    }),
  /** Pictures for lesson texts (ADR 0562): upload one, list the course's, delete one at once. */
  uploadLessonPicture: (token: string, courseId: string, file: File, ai: boolean, onProgress?: (f: number) => void) =>
    uploadWithProgress<{ picture: LessonPicture }>(`/v1/courses/${courseId}/lesson-pictures`, token, file, {
      onProgress,
      method: "POST",
      headers: aiMade(ai),
    }),
  lessonPictures: (token: string, courseId: string) =>
    request<{ pictures: LessonPicture[] }>(`/v1/courses/${courseId}/lesson-pictures`, { token }),
  deleteLessonPicture: (token: string, courseId: string, pictureId: string) =>
    request<void>(`/v1/courses/${courseId}/lesson-pictures/${pictureId}`, { method: "DELETE", token }),
  removeCover: (token: string, courseId: string) =>
    request<{ course: CourseDetail }>(`/v1/courses/${courseId}/cover`, { method: "DELETE", token }),
  setPreviewVideo: (token: string, courseId: string, videoAssetId: string | null) =>
    request<{ course: CourseDetail }>(`/v1/courses/${courseId}/preview-video`, {
      method: "PUT",
      body: JSON.stringify({ videoAssetId }),
      token,
    }),
  renameModule: (token: string, id: string, title: string) =>
    request<{ module: CourseModule }>(`/v1/modules/${id}`, { method: "PATCH", body: JSON.stringify({ title }), token }),
  /** A module's title; a way's invitation and mark too (ADR 0559). */
  updateModule: (token: string, id: string, body: UpdateModuleRequest) =>
    request<{ module: CourseModule }>(`/v1/modules/${id}`, { method: "PATCH", body: JSON.stringify(body), token }),
  /** Deep dives and choices off the main path (ADR 0559). */
  branches: {
    add: (token: string, courseId: string, body: CreateBranchPointRequest) =>
      post<{ branchPointId: string }>(`/v1/courses/${courseId}/branch-points`, body, token),
    update: (token: string, id: string, body: UpdateBranchPointRequest) =>
      request<{ ok: true }>(`/v1/branch-points/${id}`, { method: "PATCH", body: JSON.stringify(body), token }),
    remove: (token: string, id: string) => request<void>(`/v1/branch-points/${id}`, { method: "DELETE", token }),
    addWay: (token: string, id: string, body: CreateWayRequest) =>
      post<{ module: CourseModule }>(`/v1/branch-points/${id}/ways`, body, token),
    convert: (token: string, moduleId: string, body: ConvertModuleRequest) =>
      post<ConvertModuleResult>(`/v1/modules/${moduleId}/convert`, body, token),
    /** A linked way takes over its course's newest version (ADR 0559 addendum). */
    updateLink: (token: string, wayId: string, body: UpdateLinkRequest) =>
      post<ConvertModuleResult>(`/v1/modules/${wayId}/link-update`, body, token),
    copyTo: (token: string, wayId: string, body: CopyWayRequest) =>
      post<CopyWayResult>(`/v1/modules/${wayId}/copy-to`, body, token),
    /** Deep dives and ways of a class's course, on or off for the class (ADR 0559, per class). */
    forClass: (token: string, classId: string, courseId: string) =>
      request<{ ways: ClassBranchWay[] }>(`/v1/classes/${classId}/courses/${courseId}/branches`, { token }),
    setForClass: (token: string, classId: string, courseId: string, body: SetClassBranchRequest) =>
      put<{ ways: ClassBranchWay[] }>(`/v1/classes/${classId}/courses/${courseId}/branches`, body, token),
  },
  deleteModule: (token: string, id: string) => request<void>(`/v1/modules/${id}`, { method: "DELETE", token }),
  search: (token: string, q: string) =>
    request<{ hits: SearchHit[] }>(`/v1/search?q=${encodeURIComponent(q)}`, { token }),
  resetMyProgress: (token: string, courseId: string) =>
    request<{ ok: true }>(`/v1/courses/${courseId}/my-progress`, { method: "DELETE", token }),
  courseProgress: (token: string, courseId: string) =>
    request<{ progress: CourseProgress }>(`/v1/courses/${courseId}/progress`, { token }),
  /** Choosing a way at a choice, or giving it up (ADR 0559). */
  chooseWay: (token: string, courseId: string, wayId: string, chosen: boolean) =>
    put<{ ok: true }>(`/v1/courses/${courseId}/ways/${wayId}/choice`, { chosen }, token),

  myCourseRating: (token: string, courseId: string) =>
    request<MyCourseRating>(`/v1/courses/${courseId}/rating`, { token }),
  rateCourse: (token: string, courseId: string, body: RateCourseRequest) =>
    put<MyCourseRating>(`/v1/courses/${courseId}/rating`, body, token),
  courseRatings: (token: string, courseId: string) =>
    request<CourseRatings>(`/v1/courses/${courseId}/ratings`, { token }),
  courseNotes: (token: string, courseId: string) =>
    request<{ notes: LearnerNote[] }>(`/v1/courses/${courseId}/notes`, { token }),
  myNotes: (token: string) => request<{ notes: MyNote[] }>("/v1/me/notes", { token }),
  courseFiles: (token: string, courseId: string) =>
    request<{ files: CourseFile[] }>(`/v1/courses/${courseId}/files`, { token }),
  uploadCourseFile: (token: string, courseId: string, file: File, onProgress?: (f: number) => void, ai?: boolean) =>
    uploadWithProgress<{ file: CourseFile }>(
      `/v1/courses/${courseId}/files`,
      token,
      new Blob([file], { type: "application/octet-stream" }),
      {
        onProgress,
        method: "POST",
        headers: {
          "x-file-name": encodeURIComponent(file.name),
          ...aiMade(ai),
        },
      },
    ),
  deleteCourseFile: (token: string, courseId: string, fileId: string) =>
    request<void>(`/v1/courses/${courseId}/files/${fileId}`, { method: "DELETE", token }),
  myResources: (token: string) => request<{ resources: MyResource[] }>("/v1/me/resources", { token }),
  myCourses: (token: string) => request<{ courses: MyCourse[] }>("/v1/me/courses", { token }),
  /** A file that opens only with the sign-in (e.g. in a mentoring workspace). */
  downloadFile: (token: string, path: string) => download(path, token),
  createNote: (token: string, body: CreateNoteRequest) => post<{ note: LearnerNote }>("/v1/notes", body, token),
  updateNote: (token: string, id: string, doc: RichNode) =>
    request<{ note: LearnerNote }>(`/v1/notes/${id}`, { method: "PATCH", body: JSON.stringify({ doc }), token }),
  deleteNote: (token: string, id: string) => request<{ ok: true }>(`/v1/notes/${id}`, { method: "DELETE", token }),
  /** Language courses (ADR 0204): what a course teaches; null: not a language course. */
  setCourseLanguage: (token: string, courseId: string, language: CourseLanguage | null) =>
    request<{ language: CourseLanguage | null }>(`/v1/courses/${courseId}/language`, {
      method: "PATCH",
      body: JSON.stringify({ language }),
      token,
    }),
  coursePath: (token: string, courseId: string) =>
    request<{ path: CoursePath }>(`/v1/courses/${courseId}/path`, { token }),
  startDiagnostic: (token: string, courseId: string) =>
    post<{ step: DiagnosticStep }>(`/v1/courses/${courseId}/diagnostic`, {}, token),
  imageSources: (token: string) => request<ImageSources>("/v1/images/sources", { token }),
  searchImages: (token: string, q: StockSearchQuery) =>
    request<StockSearchResult>(
      `/v1/images/search${qs({ provider: q.provider, q: q.q, page: q.page ? String(q.page) : undefined, locale: q.locale })}`,
      { token },
    ),
  coverFromStock: (token: string, courseId: string, body: StockCoverRequest) =>
    post<{ course: CourseDetail }>(`/v1/courses/${courseId}/cover/stock`, body, token),
  generateCover: (token: string, courseId: string, body: GenerateCoverRequest) =>
    post<{ draftUrl: string; generator: string }>(`/v1/courses/${courseId}/cover/generate`, body, token),
  takeCoverDraft: (token: string, courseId: string, generator: string) =>
    post<{ course: CourseDetail }>(`/v1/courses/${courseId}/cover/draft`, { generator }, token),
};
