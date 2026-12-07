// Owned and ordered courses, course features, course audio and team course orders.
import type {
  CourseAudioStyle,
  CourseAudioView,
  CourseFeaturesView,
  MemberCourseRequest,
  MyKitOrderView,
  OrderCourseFeaturesRequest,
  OrgCourseSettings,
  OwnedCourseExport,
  OwnedCourseView,
  TeamCourseRequest,
} from "@academy/contracts";
import { apiDownload, ownedExportName, post, put, request } from "../api-core";

export const courseOrdersApi = {
  /** A course the person owns and its features (ADR 0437). */
  courseFeatures: (token: string, courseId: string) =>
    request<CourseFeaturesView>(`/v1/me/courses/${courseId}/features`, { token }),
  orderCourseFeatures: (token: string, courseId: string, body: OrderCourseFeaturesRequest) =>
    post<{ orderId: string; checkoutUrl: string | null }>(`/v1/me/courses/${courseId}/features`, body, token),
  redeemPointsVoucher: (token: string, code: string) =>
    post<{ points: number; expiresAt: string }>("/v1/me/points/voucher", { code }, token),
  /** Listening to a course (ADR 0438). */
  courseAudio: (token: string, courseId: string) =>
    request<CourseAudioView>(`/v1/me/courses/${courseId}/audio`, { token }),
  courseAudioProgress: (
    token: string,
    courseId: string,
    body: { lessonId: string; positionMs: number; heard: boolean },
  ) =>
    request<{ saved: true }>(`/v1/me/courses/${courseId}/audio/progress`, {
      token,
      method: "PUT",
      body: JSON.stringify(body),
    }),
  courseAudioDownload: (token: string, courseId: string, style: CourseAudioStyle) =>
    apiDownload(token, `/v1/me/courses/${courseId}/audio/${style}/download`, `course-audio-${style}.zip`),
  courseAudioRequests: (token: string, courseId: string) =>
    request<{ requests: { style: CourseAudioStyle; status: string; error: string | null }[] }>(
      `/v1/admin/courses/${courseId}/audio`,
      { token },
    ),
  makeCourseAudio: (token: string, courseId: string, style: CourseAudioStyle) =>
    post<{ style: CourseAudioStyle; status: string }>(`/v1/admin/courses/${courseId}/audio`, { style }, token),
  /** Courses made for me on request (ADR 0159). */
  myOwnedCourses: (token: string) => request<{ courses: OwnedCourseView[] }>("/v1/me/owned-courses", { token }),
  /** Downloads one of my courses in a format and saves it. */
  myCourseExport: (token: string, id: string, format: OwnedCourseExport) =>
    apiDownload(token, `/v1/me/owned-courses/${id}/export/${format}`, ownedExportName(format)),
  /** Courses on request in my organisation (ADR 0161, 0251): whether I may order, ordering, my orders, sharing with the trainers. */
  myCourseRequests: (token: string) => request<{ available: boolean }>("/v1/me/course-requests", { token }),
  /** A course the course factory makes for the person, at their organisation (ADR 0251). */
  orderMemberCourse: (token: string, body: Partial<MemberCourseRequest> & { title: string }) =>
    post<{ order: MyKitOrderView }>("/v1/me/kit-orders", body, token),
  myKitOrders: (token: string) => request<{ orders: MyKitOrderView[] }>("/v1/me/kit-orders", { token }),
  cancelMyKitOrder: (token: string, id: string) =>
    post<{ order: MyKitOrderView }>(`/v1/me/kit-orders/${id}/cancel`, {}, token),
  shareMyCourse: (token: string, id: string) => post<{ shared: true }>(`/v1/me/owned-courses/${id}/share`, {}, token),
  /** The organisation's settings for courses on request (administrators). */
  orgCourseSettings: (token: string) =>
    request<{ settings: OrgCourseSettings }>("/v1/admin/course-requests", { token }),
  saveOrgCourseSettings: (token: string, body: OrgCourseSettings) =>
    put<{ settings: OrgCourseSettings }>("/v1/admin/course-requests", body, token),
  /** Courses the course factory makes for the organisation's teams, as drafts (ADR 0252). */
  teamCourseOrders: (token: string) => request<{ orders: MyKitOrderView[] }>("/v1/admin/kit-orders", { token }),
  orderTeamCourse: (token: string, body: Partial<TeamCourseRequest> & { title: string }) =>
    post<{ order: MyKitOrderView }>("/v1/admin/kit-orders", body, token),
  cancelTeamCourseOrder: (token: string, id: string) =>
    post<{ order: MyKitOrderView }>(`/v1/admin/kit-orders/${id}/cancel`, {}, token),
  courseDownloads: (token: string, id: string) =>
    request<{ downloads: boolean | null; organisation: boolean }>(`/v1/admin/courses/${id}/downloads`, { token }),
  setCourseDownloads: (token: string, id: string, downloads: boolean | null) =>
    put<{ downloads: boolean | null }>(`/v1/admin/courses/${id}/downloads`, { downloads }, token),
};
