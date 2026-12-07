// Live sessions: series, resources, waitlists, attendance, live tutor and live providers.
import {
  type AddLiveMaterialRequest,
  type AiAvatar,
  type AiPage,
  type AiVoice,
  type AttendanceMarkRequest,
  type AttendanceSheet,
  type BoardUpdate,
  type CaptionLanguage,
  type ChatMessage,
  type CreateLiveSeriesRequest,
  type CreateLiveSessionRequest,
  type CreatePollRequest,
  LIVE_RECORDING_CONSENT,
  type LiveApprovalsView,
  type LiveCaptions,
  type LiveFile,
  type LiveMaterial,
  type LiveMode,
  type LiveNote,
  type LiveProvider,
  type LiveRecording,
  type LiveSession,
  type LiveSessionManagement,
  type LiveSessionState,
  type LiveTutorSession,
  type LiveTutorSettings,
  type LiveTutorSettingsRequest,
  type LiveTutorState,
  type MediaToken,
  type MoveToRoomsRequest,
  type MyRecordingConsent,
  type OpenLiveQuestion,
  type Participant,
  type Poll,
  type PresentRequest,
  type PresentedMaterial,
  type Presenting,
  type PresentingUpdateRequest,
  type Question,
  type RecordingConsents,
  type RegisterSelfRequest,
  type SaveLiveApprovalRequest,
  type SaveLiveNoteRequest,
  type SetCaptionsRequest,
  type SetLiveMaterialsRequest,
  type StartLiveTutorRequest,
  type Transcript,
  type TranscriptLine,
  type UpdateLiveSessionRequest,
  type WhiteboardScene,
} from "@academy/contracts";
import { aiMade, download, post, put, qs, request, uploadWithProgress } from "../api-core";

/** The live sessions' calls: sessions, attendance, waitlists, registrations and the live tutor. */
export const liveApi = {
  attendanceSessions: (token: string, offset = 0) =>
    request<{ sessions: { id: string; title: string; scheduledStart: string }[] }>(
      `/v1/me/attendance-sessions?offset=${offset}`,
      { token },
    ),
  attendance: (token: string, id: string) => request<AttendanceSheet>(`/v1/live-sessions/${id}/attendance`, { token }),
  confirmAttendance: (token: string, id: string, userId: string, body: AttendanceMarkRequest) =>
    request(`/v1/live-sessions/${id}/attendance/${userId}`, { token, method: "PUT", body: JSON.stringify(body) }),
  attendanceHistory: (token: string, id: string, userId: string) =>
    request<{
      events: {
        status: AttendanceMarkRequest["status"];
        minutes: number;
        note: string;
        revision: number;
        createdAt: string;
        actor: string;
      }[];
    }>(`/v1/live-sessions/${id}/attendance/${userId}/history`, { token }),
  attendanceHeartbeat: (token: string, id: string, connectionId: string) =>
    request(`/v1/live-sessions/${id}/attendance/heartbeat`, {
      token,
      method: "POST",
      body: JSON.stringify({ connectionId }),
    }),
  reviewDraft: (token: string, sessionId: string, questionId: string, action: "approve" | "discard", answer?: string) =>
    post(
      `/v1/live-sessions/${sessionId}/questions/${questionId}/draft`,
      { action, ...(answer ? { answer } : {}) },
      token,
    ),
  /** Approval of the live providers (ADR 0311): the organisation's entries per provider and live mode. */
  liveApprovals: (token: string) => request<LiveApprovalsView>("/v1/admin/live-providers", { token }),
  saveLiveApproval: (token: string, provider: LiveProvider, mode: LiveMode, body: SaveLiveApprovalRequest) =>
    put<LiveApprovalsView>(`/v1/admin/live-providers/${provider}/${mode}`, body, token),
  removeLiveApproval: (token: string, provider: LiveProvider, mode: LiveMode) =>
    request<LiveApprovalsView>(`/v1/admin/live-providers/${provider}/${mode}`, { method: "DELETE", token }),
  liveTutorAvatars: (token: string, q: { own?: "1"; token?: string } = {}) =>
    request<AiPage<AiAvatar>>(`/v1/live-tutor/avatars${qs(q)}`, { token }),
  liveTutorVoices: (token: string, q: { token?: string } = {}) =>
    request<AiPage<AiVoice>>(`/v1/live-tutor/voices${qs(q)}`, { token }),
  liveTutorSettings: (token: string, courseId: string) =>
    request<{ tutor: LiveTutorSettings }>(`/v1/courses/${courseId}/live-tutor/settings`, { token }),
  saveLiveTutorSettings: (token: string, courseId: string, body: LiveTutorSettingsRequest) =>
    request<{ tutor: LiveTutorSettings }>(`/v1/courses/${courseId}/live-tutor/settings`, {
      method: "PUT",
      body: JSON.stringify(body),
      token,
    }),
  liveTutor: (token: string, courseId: string) =>
    request<LiveTutorState>(`/v1/courses/${courseId}/live-tutor`, { token }),
  startLiveTutor: (token: string, courseId: string, body: StartLiveTutorRequest) =>
    post<{ session: LiveTutorSession }>(`/v1/courses/${courseId}/live-tutor/sessions`, body, token),
  endLiveTutor: (token: string, id: string) =>
    post<{ ok: true; seconds: number | null }>(`/v1/live-tutor/sessions/${id}/end`, {}, token),

  listLiveSessions: (token: string, courseId?: string) =>
    request<{ sessions: LiveSession[] }>(
      `/v1/live-sessions${courseId ? "?courseId=" + encodeURIComponent(courseId) : ""}`,
      { token },
    ),
  createLiveSession: (token: string, body: CreateLiveSessionRequest) =>
    post<{ session: LiveSession }>("/v1/live-sessions", body, token),
  createLiveSeries: (token: string, body: CreateLiveSeriesRequest) =>
    post<{ sessions: LiveSession[] }>("/v1/live-series", body, token),
  liveRecording: (token: string, id: string) =>
    request<{ recording: LiveRecording }>(`/v1/live-sessions/${id}/recording`, { token }),
  liveSummary: (token: string, id: string) =>
    request<{
      session: LiveSession;
      participants: Participant[];
      polls: Poll[];
      questions: Question[];
      chat: ChatMessage[];
      recordingConsent: MyRecordingConsent;
    }>(`/v1/live-sessions/${id}`, { token }),
  liveResources: (token: string) =>
    request<{ resources: import("@academy/contracts").LiveResource[] }>("/v1/live-resources", { token }),
  saveLiveResource: (token: string, id: string | null, body: import("@academy/contracts").SaveLiveResource) =>
    id
      ? put<{ resource: import("@academy/contracts").LiveResource }>(`/v1/live-resources/${id}`, body, token)
      : post<{ resource: import("@academy/contracts").LiveResource }>("/v1/live-resources", body, token),
  liveResourceCalendar: (token: string, from: string, to: string) =>
    request<import("@academy/contracts").LiveResourceCalendar>(
      `/v1/live-resources/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      { token },
    ),
  myLiveWaitlist: (token: string) =>
    request<{ entries: import("@academy/contracts").MyLiveWaitlistEntry[] }>("/v1/me/live-waitlist", { token }),
  liveWaitlist: (token: string, id: string, invite?: string | null) =>
    request<import("@academy/contracts").LiveWaitlistView>(
      `/v1/live-sessions/${id}/waitlist${invite ? "?invite=" + encodeURIComponent(invite) : ""}`,
      { token },
    ),
  joinLiveWaitlist: (token: string, id: string, body: RegisterSelfRequest) =>
    post<import("@academy/contracts").LiveWaitlistView>(`/v1/live-sessions/${id}/waitlist`, body, token),
  leaveLiveWaitlist: (token: string, id: string) =>
    request<import("@academy/contracts").LiveWaitlistView>(`/v1/live-sessions/${id}/waitlist`, {
      method: "DELETE",
      token,
    }),
  manageLiveWaitlist: (token: string, id: string) =>
    request<import("@academy/contracts").LiveWaitlistManagement>(`/v1/live-sessions/${id}/waitlist/manage`, { token }),
  removeLiveWaitlist: (token: string, id: string, userId: string) =>
    request(`/v1/live-sessions/${id}/waitlist/users/${userId}`, { method: "DELETE", token }),
  liveTrainers: (token: string) =>
    request<{ trainers: { userId: string; name: string }[] }>("/v1/live-sessions/trainers", { token }),
  updateLiveSession: (token: string, id: string, body: UpdateLiveSessionRequest) =>
    request<{ session: LiveSession }>(`/v1/live-sessions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  cancelLiveSession: (token: string, id: string) =>
    post<{ cancelled: boolean; notified: number; refundsDue: number }>(`/v1/live-sessions/${id}/cancel`, {}, token),
  manageLiveSession: (token: string, id: string) =>
    request<LiveSessionManagement>(`/v1/live-sessions/${id}/manage`, { token }),
  renewInviteCode: (token: string, id: string) =>
    post<{ inviteCode: string }>(`/v1/live-sessions/${id}/invite-code`, {}, token),
  registerForLiveSession: (token: string, id: string, body: RegisterSelfRequest) =>
    post<{ registered: boolean }>(`/v1/live-sessions/${id}/register`, body, token),
  liveCheckout: (token: string, id: string, invite?: string | null, voucher?: string, waiver?: boolean) =>
    post<{ checkoutUrl: string }>(
      `/v1/live-sessions/${id}/checkout`,
      { ...(invite ? { invite } : {}), ...(voucher ? { voucher } : {}), ...(waiver ? { waiver } : {}) },
      token,
    ),
  liveRegistration: (token: string, id: string) =>
    request<{ registered: boolean }>(`/v1/live-sessions/${id}/registration`, { token }),
  cancelLiveRegistration: (token: string, id: string) =>
    request<{ registered: boolean }>(`/v1/live-sessions/${id}/register`, { method: "DELETE", token }),
  joinLiveSession: (token: string, id: string) => post<LiveSessionState>(`/v1/live-sessions/${id}/join`, {}, token),
  openLiveQuestions: (token: string) =>
    request<{ questions: OpenLiveQuestion[] }>("/v1/live-questions/open", { token }),
  live: (token: string, id: string) => {
    const base = `/v1/live-sessions/${id}`;
    return {
      start: () => post(`${base}/start`, {}, token),
      end: () => post(`${base}/end`, {}, token),
      mediaToken: () => post<MediaToken>(`${base}/media-token`, {}, token),
      setCaptions: (body: SetCaptionsRequest) => put<{ captions: LiveCaptions }>(`${base}/captions`, body, token),
      captionLanguage: (language: CaptionLanguage | null) =>
        put<{ language: CaptionLanguage | null }>(`${base}/captions/language`, { language }, token),
      captionAudio: (audio: Blob) =>
        uploadWithProgress<{ line: TranscriptLine } | null>(`${base}/captions/audio`, token, audio, { method: "POST" }),
      transcript: (language?: CaptionLanguage) =>
        request<Transcript>(`${base}/transcript${language ? `?language=${language}` : ""}`, { token }),
      present: (body: PresentRequest) =>
        request<{ presenting: Presenting }>(`${base}/presenting`, { method: "PUT", body: JSON.stringify(body), token }),
      stopPresenting: () => request(`${base}/presenting`, { method: "DELETE", token }),
      materials: () => request<{ materials: LiveMaterial[] }>(`${base}/materials`, { token }),
      setMaterials: (body: SetLiveMaterialsRequest) =>
        request<{ materials: LiveMaterial[] }>(`${base}/materials`, {
          method: "PUT",
          body: JSON.stringify(body),
          token,
        }),
      addMaterial: (body: AddLiveMaterialRequest) =>
        post<{ materials: LiveMaterial[] }>(`${base}/materials`, body, token),
      recordingState: (recording: boolean) =>
        post<{ ok: true; recordable: string[] }>(`${base}/recording-state`, { recording }, token),
      /** My own choice about being recorded (ADR 0309): agree to the words shown, or not / withdraw. */
      recordingConsent: (agreed: boolean, locale?: string) =>
        put<{ recordingConsent: MyRecordingConsent }>(
          `${base}/recording-consent`,
          { agreed, ...(agreed ? { version: LIVE_RECORDING_CONSENT.version, ...(locale ? { locale } : {}) } : {}) },
          token,
        ),
      /** For the recorder: who may be recorded now (only those leading the session). */
      recordingConsents: () => request<RecordingConsents>(`${base}/recording-consents`, { token }),
      relayBoard: (update: BoardUpdate, to?: string) => post(`${base}/board`, { update, ...(to ? { to } : {}) }, token),
      updatePresenting: (body: PresentingUpdateRequest) =>
        request<{ presenting: Presenting }>(`${base}/presenting`, {
          method: "PATCH",
          body: JSON.stringify(body),
          token,
        }),
      notes: () => request<{ note: LiveNote | null }>(`${base}/notes`, { token }),
      saveNotes: (body: SaveLiveNoteRequest) =>
        request<{ note: LiveNote }>(`${base}/notes`, { method: "PUT", body: JSON.stringify(body), token }),
      presentingContent: () => request<{ material: PresentedMaterial }>(`${base}/presenting/content`, { token }),
      /** A file of the diagram on the stage. */
      presentingFile: (fileId: string) => download(`${base}/presenting/files/${fileId}`, token),
      stage: (userId: string, onStage: boolean) => post(`${base}/stage`, { userId, onStage }, token),
      hand: (raised: boolean) => post(`${base}/hand`, { raised }, token),
      allowSpeaking: (userId: string, allowed: boolean) =>
        post(`${base}/participants/${userId}/speak`, { allowed }, token),
      mute: (userId: string, lock = false) => post(`${base}/participants/${userId}/mute`, { lock }, token),
      cameraOff: (userId: string) => post(`${base}/participants/${userId}/camera-off`, {}, token),
      removeParticipant: (userId: string) => post(`${base}/participants/${userId}/remove`, {}, token),
      openBreakouts: (rooms: number, distribute = true, minutes?: number) =>
        post(`${base}/breakouts`, { rooms, distribute, ...(minutes ? { minutes } : {}) }, token),
      breakoutTimer: (minutes: number | null) =>
        request(`${base}/breakouts`, { method: "PATCH", body: JSON.stringify({ minutes }), token }),
      moveToRooms: (moves: MoveToRoomsRequest["moves"]) =>
        request(`${base}/breakouts/assignments`, { method: "PUT", body: JSON.stringify({ moves }), token }),
      renameRoom: (room: number, name: string) =>
        request(`${base}/breakouts/rooms/${room}`, { method: "PATCH", body: JSON.stringify({ name }), token }),
      broadcastToRooms: (text: string) => post(`${base}/breakouts/broadcast`, { text }, token),
      roomBoard: (room: number, open: boolean) => post(`${base}/breakouts/rooms/${room}/board`, { open }, token),
      roomBoardScene: (room: number) =>
        request<{ whiteboardId: string; scene: WhiteboardScene }>(`${base}/breakouts/rooms/${room}/board`, { token }),
      saveRoomBoard: (room: number, scene: WhiteboardScene) =>
        request(`${base}/breakouts/rooms/${room}/board`, { method: "PUT", body: JSON.stringify({ scene }), token }),
      closeBreakouts: () => request(`${base}/breakouts`, { method: "DELETE", token }),
      createPoll: (body: CreatePollRequest) => post<{ poll: Poll }>(`${base}/polls`, body, token),
      vote: (pollId: string, optionId: string) => post(`${base}/polls/${pollId}/vote`, { optionId }, token),
      closePoll: (pollId: string) => post(`${base}/polls/${pollId}/close`, {}, token),
      ask: (text: string) => post(`${base}/questions`, { text }, token),
      upvote: (questionId: string) => post<{ voted: boolean }>(`${base}/questions/${questionId}/vote`, {}, token),
      setQuestion: (questionId: string, status: "answered" | "dismissed" | "open", answer?: string) =>
        post(`${base}/questions/${questionId}/status`, { status, ...(answer ? { answer } : {}) }, token),
      chat: (text: string, fileId?: string) =>
        post<{ message: ChatMessage }>(`${base}/chat`, { text, ...(fileId ? { fileId } : {}) }, token),
      uploadFile: (file: File, onProgress?: (fraction: number) => void, ai?: boolean) =>
        uploadWithProgress<{ file: LiveFile }>(
          `${base}/files`,
          token,
          new Blob([file], { type: "application/octet-stream" }),
          { onProgress, method: "POST", headers: { "x-file-name": encodeURIComponent(file.name), ...aiMade(ai) } },
        ),
      deleteFile: (fileId: string) => request(`${base}/files/${fileId}`, { method: "DELETE", token }),
      uploadRecording: (blob: Blob, onProgress?: (f: number) => void) =>
        uploadWithProgress<{ videoAssetId: string; learningObjectId: string | null }>(
          `${base}/recording`,
          token,
          blob,
          { onProgress },
        ),
    };
  },
};
