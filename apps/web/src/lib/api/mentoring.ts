// Mentoring with people: mentors, slots, bookings, workspaces and packages.
import type {
  AssignMentoringCourseRequest,
  BookInWorkspaceRequest,
  Booking,
  CreateDiagramRequest,
  CreateMentoringDocRequest,
  CreateMentoringMilestoneRequest,
  CreateMentoringTaskRequest,
  CreateSlotsRequest,
  CreateWhiteboardRequest,
  Diagram,
  MentorListing,
  MentorProfile,
  MentorSlot,
  MentoringCallMode,
  MentoringCourseAssignment,
  MentoringCourseRef,
  MentoringFile,
  MentoringLibraryItem,
  MentoringLibraryKind,
  MentoringMessage,
  MentoringMessagePage,
  MentoringOrderStatus,
  MentoringPackage,
  MentoringPackageRequest,
  MentoringPlan,
  MentoringWorkspace,
  MentoringWorkspaceSummary,
  PriceVat,
  SendMentoringMessageRequest,
  SessionNotes,
  UpdateDiagramRequest,
  UpdateMentorProfileRequest,
  UpdateMentoringCourseRequest,
  UpdateMentoringMilestoneRequest,
  UpdateMentoringTaskRequest,
  UpdateMentoringWorkspaceRequest,
  UpdateWhiteboardRequest,
  Whiteboard,
} from "@academy/contracts";
import { API_URL, ApiRequestError } from "../api-base";
import { aiMade, download, post, put, request, uploadWithProgress } from "../api-core";
import { sessionHeaders } from "../session-slot";

/** The mentoring calls. */
export const mentoringApi = {
  mentors: (token: string) => request<{ mentors: MentorListing[]; vat: PriceVat }>("/v1/mentors", { token }),
  myMentorProfile: (token: string) =>
    request<{ profile: MentorProfile | null; slots: MentorSlot[] }>("/v1/mentors/me", { token }),
  saveMentorProfile: (token: string, body: UpdateMentorProfileRequest) =>
    put<{ profile: MentorProfile }>("/v1/mentors/me", body, token),
  addSlots: (token: string, body: CreateSlotsRequest) =>
    post<{ slots: MentorSlot[] }>("/v1/mentors/me/slots", body, token),
  deleteSlot: (token: string, id: string) => request<void>(`/v1/mentors/me/slots/${id}`, { method: "DELETE", token }),
  book: (token: string, slotId: string, topic: string) =>
    post<{ booking: Booking }>("/v1/bookings", { slotId, topic }, token),
  bookings: (token: string) => request<{ bookings: Booking[] }>("/v1/bookings", { token }),
  cancelBooking: (token: string, id: string) => post<{ booking: Booking }>(`/v1/bookings/${id}/cancel`, {}, token),
  saveNotes: (token: string, id: string, notes: SessionNotes) =>
    put<{ booking: Booking }>(`/v1/bookings/${id}/notes`, notes, token),
  mentoringWorkspaces: (token: string) =>
    request<{ workspaces: MentoringWorkspaceSummary[] }>("/v1/mentoring/workspaces", { token }),
  mentoringWorkspace: (token: string, id: string) =>
    request<{ workspace: MentoringWorkspace }>(`/v1/mentoring/workspaces/${id}`, { token }),
  updateMentoringWorkspace: (token: string, id: string, body: UpdateMentoringWorkspaceRequest) =>
    request<{ workspace: MentoringWorkspace }>(`/v1/mentoring/workspaces/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  bookInWorkspace: (token: string, id: string, body: BookInWorkspaceRequest) =>
    post<{ booking: Booking }>(`/v1/mentoring/workspaces/${id}/bookings`, body, token),
  /** Tasks and milestones of a mentoring workspace; every change answers with the whole plan. */
  mentoringPlan(token: string, id: string) {
    const base = `/v1/mentoring/workspaces/${id}`;
    const patch = <T>(path: string, body: unknown) =>
      request<T>(path, { method: "PATCH", body: JSON.stringify(body), token });
    return {
      get: () => request<MentoringPlan>(`${base}/plan`, { token }),
      addTask: (body: CreateMentoringTaskRequest) => post<MentoringPlan>(`${base}/tasks`, body, token),
      updateTask: (taskId: string, body: UpdateMentoringTaskRequest) =>
        patch<MentoringPlan>(`${base}/tasks/${taskId}`, body),
      deleteTask: (taskId: string) => request<MentoringPlan>(`${base}/tasks/${taskId}`, { method: "DELETE", token }),
      addMilestone: (body: CreateMentoringMilestoneRequest) => post<MentoringPlan>(`${base}/milestones`, body, token),
      updateMilestone: (milestoneId: string, body: UpdateMentoringMilestoneRequest) =>
        patch<MentoringPlan>(`${base}/milestones/${milestoneId}`, body),
      deleteMilestone: (milestoneId: string) =>
        request<MentoringPlan>(`${base}/milestones/${milestoneId}`, { method: "DELETE", token }),
    };
  },
  /** Courses of a mentoring workspace: assigned by the mentor, suggested by the mentee. */
  mentoringCourses(token: string, id: string) {
    const base = `/v1/mentoring/workspaces/${id}`;
    type List = { assignments: MentoringCourseAssignment[] };
    return {
      list: () => request<List>(`${base}/courses`, { token }),
      options: (q: string) =>
        request<{ courses: MentoringCourseRef[] }>(`${base}/course-options?q=${encodeURIComponent(q)}`, { token }),
      assign: (body: AssignMentoringCourseRequest) => post<List>(`${base}/courses`, body, token),
      update: (assignmentId: string, body: UpdateMentoringCourseRequest) =>
        request<List>(`${base}/courses/${assignmentId}`, { method: "PATCH", body: JSON.stringify(body), token }),
      remove: (assignmentId: string) => request<List>(`${base}/courses/${assignmentId}`, { method: "DELETE", token }),
    };
  },
  startMentoringCall: (token: string, id: string, mode: MentoringCallMode) =>
    post<{ sessionId: string; mode: MentoringCallMode }>(`/v1/mentoring/workspaces/${id}/call`, { mode }, token),
  declineMentoringCall: (token: string, id: string, sessionId: string) =>
    post<void>(`/v1/mentoring/workspaces/${id}/call/decline`, { sessionId }, token),
  myPackages: (token: string) => request<{ packages: MentoringPackage[] }>("/v1/mentors/me/packages", { token }),
  createPackage: (token: string, body: MentoringPackageRequest) =>
    post<{ package: MentoringPackage }>("/v1/mentors/me/packages", body, token),
  updatePackage: (token: string, id: string, body: MentoringPackageRequest) =>
    put<{ package: MentoringPackage }>(`/v1/mentoring/packages/${id}`, body, token),
  deletePackage: (token: string, id: string) =>
    request<void>(`/v1/mentoring/packages/${id}`, { method: "DELETE", token }),
  adminMentoringPackages: (token: string) =>
    request<{ packages: (MentoringPackage & { mentorName: string })[] }>("/v1/admin/mentoring-packages", { token }),
  takePackage: (token: string, id: string) =>
    post<{ workspaceId: string }>(`/v1/mentoring/packages/${id}/take`, {}, token),
  packageCheckout: (token: string, id: string, voucher?: string, waiver?: boolean) =>
    post<{ checkoutUrl: string }>(
      `/v1/mentoring/packages/${id}/checkout`,
      { ...(voucher ? { voucher } : {}), ...(waiver ? { waiver } : {}) },
      token,
    ),
  mentoringOrder: (token: string, id: string) => request<MentoringOrderStatus>(`/v1/mentoring/orders/${id}`, { token }),
  /** Shared documents, whiteboards and diagrams of a mentoring workspace. */
  mentoringLibrary(token: string, id: string) {
    const base = `/v1/mentoring/workspaces/${id}`;
    const patch = <T>(path: string, body: unknown) =>
      request<T>(path, { method: "PATCH", body: JSON.stringify(body), token });
    return {
      list: () => request<{ items: MentoringLibraryItem[] }>(`${base}/library`, { token }),
      remove: (kind: MentoringLibraryKind, itemId: string) =>
        request<void>(`${base}/${kind}s/${itemId}`, { method: "DELETE", token }),
      createDoc: (body: CreateMentoringDocRequest) =>
        post<{ doc: { id: string; title: string } }>(`${base}/docs`, body, token),
      doc: (docId: string) =>
        request<{ doc: { id: string; title: string; updatedAt: string }; readOnly: boolean }>(`${base}/docs/${docId}`, {
          token,
        }),
      renameDoc: (docId: string, title: string) =>
        patch<{ doc: { id: string; title: string } }>(`${base}/docs/${docId}`, { title }),
      createWhiteboard: (body: CreateWhiteboardRequest) =>
        post<{ whiteboard: Whiteboard }>(`${base}/whiteboards`, body, token),
      whiteboard: (boardId: string) =>
        request<{ whiteboard: Whiteboard; readOnly: boolean }>(`${base}/whiteboards/${boardId}`, { token }),
      saveWhiteboard: (boardId: string, body: UpdateWhiteboardRequest) =>
        patch<{ whiteboard: { id: string; updatedAt: string } }>(`${base}/whiteboards/${boardId}`, body),
      createDiagram: (body: CreateDiagramRequest) => post<{ diagram: Diagram }>(`${base}/diagrams`, body, token),
      diagram: (diagramId: string) =>
        request<{ diagram: Diagram; readOnly: boolean }>(`${base}/diagrams/${diagramId}`, { token }),
      saveDiagram: (diagramId: string, body: UpdateDiagramRequest) =>
        patch<{ diagram: { id: string; updatedAt: string } }>(`${base}/diagrams/${diagramId}`, body),
    };
  },
  /** Chat and files of a mentoring workspace. */
  mentoringChat(token: string, id: string) {
    const base = `/v1/mentoring/workspaces/${id}`;
    return {
      messages: (before?: string) =>
        request<MentoringMessagePage>(`${base}/messages${before ? `?before=${encodeURIComponent(before)}` : ""}`, {
          token,
        }),
      send: (body: SendMentoringMessageRequest) => post<{ message: MentoringMessage }>(`${base}/messages`, body, token),
      remove: (messageId: string) => request<void>(`${base}/messages/${messageId}`, { method: "DELETE", token }),
      read: () => post<void>(`${base}/read`, {}, token),
      typing: () => post<void>(`${base}/typing`, {}, token),
      files: () => request<{ files: MentoringFile[] }>(`${base}/files`, { token }),
      upload: (file: File, onProgress?: (fraction: number) => void, ai?: boolean) =>
        uploadWithProgress<{ file: MentoringFile }>(
          `${base}/files`,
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
      download: (fileId: string) => download(`${base}/files/${fileId}`, token),
      deleteFile: (fileId: string) => request<void>(`${base}/files/${fileId}`, { method: "DELETE", token }),
    };
  },
  /** Downloads a booking's .ics (needs the auth header, so not a plain link). */
  bookingIcs: async (token: string, id: string) => {
    const res = await fetch(`${API_URL}/v1/bookings/${id}/ics`, {
      credentials: "include",
      headers: sessionHeaders(token),
    });
    if (!res.ok) throw new ApiRequestError(res.status, "error", "could not download the calendar file");
    return res.blob();
  },
};
