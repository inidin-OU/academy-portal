// People, users, learners, classes, students, minors and course assignments.
import type {
  AgeGroup,
  AssignCourseRequest,
  AuthResponse,
  BulkInviteRequest,
  BulkInviteResult,
  ClassAccess,
  ClassDetail,
  ClassProgress,
  ClassRole,
  ClassSummary,
  CourseAssignmentsView,
  CourseSettingsRequest,
  CourseSummary,
  EngagementKind,
  ErasureResult,
  LearnerDetail,
  LearnerStats,
  LearnerSummary,
  MyClassDetail,
  MyClassSummary,
  OpenClass,
  OrgMinorsView,
  PersonView,
  Role,
  SaveMinorAssessmentRequest,
  SaveOrgMinorsRequest,
  StudentOverview,
  UpdatePersonRequest,
} from "@academy/contracts";
import { download, post, put, request } from "../api-core";

export const peopleApi = {
  inviteUser: (
    token: string,
    body: {
      email: string;
      name: string;
      roles: Role[];
      locale?: string;
      ageGroup?: AgeGroup;
      engagement?: EngagementKind;
      startPassword?: string;
    },
  ) => post<{ user: AuthResponse["user"]; invitation: "sent" | "failed" | "none" }>("/v1/users", body, token),
  resendInvitation: (token: string, userId: string) =>
    post<{ invitation: "sent" }>(`/v1/users/${userId}/invite`, {}, token),
  setPersonAge: (
    token: string,
    userId: string,
    body: { ageGroup: AgeGroup | null; engagement: EngagementKind | null },
  ) =>
    request<Pick<PersonView, "ageGroup" | "engagement" | "ageConflict">>(`/v1/admin/people/${userId}/age`, {
      method: "PUT",
      body: JSON.stringify(body),
      token,
    }),
  /** Minors in training (ADR 0217). */
  orgMinors: (token: string) => request<OrgMinorsView>("/v1/admin/minors", { token }),
  saveOrgMinors: (token: string, body: SaveOrgMinorsRequest) =>
    request<OrgMinorsView>("/v1/admin/minors", { method: "PUT", body: JSON.stringify(body), token }),
  saveMinorAssessment: (token: string, body: SaveMinorAssessmentRequest) =>
    request<OrgMinorsView>("/v1/admin/minors/assessment", { method: "PUT", body: JSON.stringify(body), token }),
  users: (token: string) => request<{ users: PersonView[] }>("/v1/users", { token }),
  /** People in the organisation, for teachers (class members, course assignment). */
  people: (token: string) => request<{ people: PersonView[] }>("/v1/people", { token }),
  changeRole: (token: string, id: string, roles: Role[]) =>
    request<{ ok: true; changed: boolean }>(`/v1/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ roles }),
      token,
    }),
  updatePerson: (token: string, id: string, body: UpdatePersonRequest) =>
    request<{ user: PersonView }>(`/v1/users/${id}/profile`, { method: "PATCH", body: JSON.stringify(body), token }),
  sendPasswordReset: (token: string, id: string) => post<{ sent: true }>(`/v1/users/${id}/password-reset`, {}, token),
  setPersonPassword: (token: string, id: string, password: string) =>
    put<{ ok: true }>(`/v1/users/${id}/password`, { password }, token),
  eraseUser: (token: string, id: string) =>
    request<{ erasure: ErasureResult }>(`/v1/admin/users/${id}`, { method: "DELETE", token }),
  /** Suspends a person or lets them in again. */
  setUserSuspended: (token: string, id: string, suspended: boolean, reason?: string) =>
    request<{ ok: true; changed: boolean }>(`/v1/admin/users/${id}/suspension`, {
      method: "PUT",
      body: JSON.stringify({ suspended, ...(reason ? { reason } : {}) }),
      token,
    }),
  exportUser: (token: string, id: string) => download(`/v1/admin/users/${id}/export`, token),
  learners: (token: string, kind: "external" | "internal") =>
    request<{ learners: LearnerSummary[] }>(`/v1/admin/learners?kind=${kind}`, { token }),
  learner: (token: string, id: string) => request<LearnerDetail>(`/v1/admin/learners/${id}`, { token }),
  learnerStats: (token: string) => request<LearnerStats>("/v1/admin/learners/stats", { token }),

  // ── Course access, classes, students ──
  courseSettings: (token: string, courseId: string, body: CourseSettingsRequest) =>
    request<{ course: CourseSummary }>(`/v1/courses/${courseId}/settings`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  courseAssignments: (token: string, courseId: string) =>
    request<CourseAssignmentsView>(`/v1/courses/${courseId}/assignments`, { token }),
  assignCourse: (token: string, courseId: string, body: AssignCourseRequest) =>
    post<{ ok: true; people: number }>(`/v1/courses/${courseId}/assign`, body, token),
  unassignClass: (token: string, courseId: string, classId: string) =>
    request<{ ok: true }>(`/v1/courses/${courseId}/assign/classes/${classId}`, { method: "DELETE", token }),
  unassignPerson: (token: string, courseId: string, userId: string) =>
    request<{ ok: true }>(`/v1/courses/${courseId}/assign/people/${userId}`, { method: "DELETE", token }),
  classes: (token: string) => request<{ classes: ClassSummary[] }>("/v1/classes", { token }),
  myClasses: (token: string) => request<{ classes: MyClassSummary[] }>("/v1/me/classes", { token }),
  myClass: (token: string, id: string) => request<{ class: MyClassDetail }>(`/v1/me/classes/${id}`, { token }),
  createClass: (
    token: string,
    body: { name: string; description?: string; access?: ClassAccess; courseId?: string | null },
  ) => post<{ class: ClassSummary }>("/v1/classes", body, token),
  openClasses: (token: string) => request<{ classes: OpenClass[] }>("/v1/me/classes/open", { token }),
  joinClass: (token: string, id: string) => post<{ ok: boolean }>(`/v1/me/classes/${id}/join`, {}, token),
  getClass: (token: string, id: string) => request<{ class: ClassDetail }>(`/v1/classes/${id}`, { token }),
  updateClass: (
    token: string,
    id: string,
    body: { name?: string; description?: string; access?: ClassAccess; courseId?: string | null },
  ) => request<{ class: ClassSummary }>(`/v1/classes/${id}`, { method: "PATCH", body: JSON.stringify(body), token }),
  deleteClass: (token: string, id: string) => request<{ ok: true }>(`/v1/classes/${id}`, { method: "DELETE", token }),
  addClassMembers: (token: string, id: string, userIds: string[], role: ClassRole = "learner") =>
    post<{ added: number }>(`/v1/classes/${id}/members`, { userIds, role }, token),
  removeClassMember: (token: string, id: string, userId: string) =>
    request<{ ok: true }>(`/v1/classes/${id}/members/${userId}`, { method: "DELETE", token }),
  classProgress: (token: string, id: string) => request<ClassProgress>(`/v1/classes/${id}/progress`, { token }),
  bulkInvite: (token: string, body: BulkInviteRequest) => post<BulkInviteResult>("/v1/users/bulk-invite", body, token),
  student: (token: string, id: string) => request<StudentOverview>(`/v1/students/${id}`, { token }),
};
