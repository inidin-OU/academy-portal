// Community, inbox, notifications, platform messages, hubs, shared docs and tickets.
import type {
  BlockedPerson,
  CollabDoc,
  CommunityArea,
  CommunityBoard,
  CommunityFile,
  CommunityLinkPreview,
  CommunityReport,
  CommunityTopic,
  CommunityTopicSummary,
  CommunityTranslation,
  ConversationDetail,
  CreateCannedReplyRequest,
  CreateCollabDocRequest,
  CreateTicketRequest,
  DecideNoticeRequest,
  HubDetail,
  HubMember,
  HubRole,
  HubSummary,
  InboxContacts,
  InboxList,
  InboxPerson,
  LabLanguage,
  LabRun,
  MergeTicketRequest,
  MyNoticeView,
  NoticeCategory,
  NoticeGround,
  NotificationSettingsView,
  NotificationsList,
  OrganisationNoticeView,
  PlatformConversationDetail,
  PlatformConversationSummary,
  RateTicketRequest,
  ReportContentRequest,
  SaveNotificationSettings,
  StartConversationRequest,
  TicketAssignee,
  TicketCannedReply,
  TicketDetail,
  TicketFile,
  TicketListQuery,
  TicketQueue,
  TicketReplyRequest,
  TicketSummary,
  UpdateTicketRequest,
} from "@academy/contracts";
import { aiMade, download, post, put, qs, request } from "../api-core";
import type { CommunityText } from "../api";

export const communityApi = {
  // ── Inbox ──
  inbox: (token: string) => request<InboxList>("/v1/inbox", { token }),
  inboxUnread: (token: string) => request<{ unread: number }>("/v1/inbox/unread", { token }),
  inboxPeople: (token: string, q?: string) =>
    request<{ people: InboxPerson[] }>(`/v1/inbox/people${qs({ q })}`, { token }),
  inboxContacts: (token: string) => request<InboxContacts>("/v1/inbox/contacts", { token }),
  conversation: (token: string, id: string) => request<ConversationDetail>(`/v1/inbox/${id}`, { token }),
  startConversation: (token: string, body: StartConversationRequest) => post<{ id: string }>("/v1/inbox", body, token),
  replyToConversation: (token: string, id: string, body: string) =>
    post<{ id: string }>(`/v1/inbox/${id}/messages`, { body }, token),
  /** People one blocked in the organisation: their messages stay out of one's inbox. */
  inboxBlocks: (token: string) => request<{ blocked: BlockedPerson[] }>("/v1/inbox/blocks", { token }),
  block: (token: string, userId: string) => post<void>("/v1/inbox/blocks", { userId }, token),
  unblock: (token: string, userId: string) => request<void>(`/v1/inbox/blocks/${userId}`, { method: "DELETE", token }),
  /** Reports a message: a ticket for the organisation's administrators or the platform. */
  reportMessage: (token: string, messageId: string, reason: string) =>
    post<{ ticketId: string }>(`/v1/inbox/messages/${messageId}/report`, { reason }, token),
  /** Conversations with the platform's team, as the person written to sees them. */
  /** The person's own notifications (ADR 0425). */
  notifications: {
    list: (token: string) => request<NotificationsList>("/v1/notifications", { token }),
    read: (token: string, ids?: string[]) =>
      post<{ unread: number }>("/v1/notifications/read", ids ? { ids } : {}, token),
    settings: (token: string) => request<NotificationSettingsView>("/v1/notifications/settings", { token }),
    saveSettings: (token: string, body: SaveNotificationSettings) =>
      put<NotificationSettingsView>("/v1/notifications/settings", body, token),
  },
  platformMessages: {
    list: (token: string) =>
      request<{ conversations: PlatformConversationSummary[] }>("/v1/platform-messages", { token }),
    unread: (token: string) => request<{ unread: number }>("/v1/platform-messages/unread", { token }),
    get: (token: string, id: string) => request<PlatformConversationDetail>(`/v1/platform-messages/${id}`, { token }),
    reply: (token: string, id: string, body: string) =>
      post<{ id: string }>(`/v1/platform-messages/${id}`, { body }, token),
    report: (token: string, id: string, messageId: string, reason: string) =>
      post<{ ticketId: string }>(`/v1/platform-messages/${id}/messages/${messageId}/report`, { reason }, token),
  },

  /** Support tickets (ADR 0026): one's own under Help, the queues for the organisation's and the platform's handlers. */
  tickets: {
    list: (token: string, query: TicketListQuery) =>
      request<{ tickets: TicketSummary[] }>(
        `/v1/tickets?${new URLSearchParams({ scope: query.scope ?? "mine", status: query.status ?? "active" })}`,
        { token },
      ),
    get: (token: string, id: string) => request<{ ticket: TicketDetail }>(`/v1/tickets/${id}`, { token }),
    create: (token: string, body: CreateTicketRequest) =>
      post<{ ticket: TicketDetail; messageId: string }>("/v1/tickets", body, token),
    reply: (token: string, id: string, body: TicketReplyRequest) =>
      post<{ ticket: TicketDetail; messageId: string }>(`/v1/tickets/${id}/messages`, body, token),
    update: (token: string, id: string, body: UpdateTicketRequest) =>
      request<{ ticket: TicketDetail }>(`/v1/tickets/${id}`, { method: "PATCH", body: JSON.stringify(body), token }),
    assignees: (token: string, id: string) =>
      request<{ assignees: TicketAssignee[] }>(`/v1/tickets/${id}/assignees`, { token }),
    escalate: (token: string, id: string) => post<{ ticket: TicketDetail }>(`/v1/tickets/${id}/escalate`, {}, token),
    rate: (token: string, id: string, body: RateTicketRequest) =>
      post<{ ticket: TicketDetail }>(`/v1/tickets/${id}/rating`, body, token),
    merge: (token: string, id: string, into: number) =>
      post<{ ticket: TicketDetail }>(`/v1/tickets/${id}/merge`, { into } satisfies MergeTicketRequest, token),
    replies: (token: string, queue: TicketQueue) =>
      request<{ replies: TicketCannedReply[] }>(`/v1/ticket-replies?queue=${queue}`, { token }),
    addReply: (token: string, body: CreateCannedReplyRequest) =>
      post<{ reply: TicketCannedReply }>("/v1/ticket-replies", body, token),
    removeReply: (token: string, queue: TicketQueue, id: string) =>
      request<void>(`/v1/ticket-replies/${id}?queue=${queue}`, { method: "DELETE", token }),
    upload: (token: string, id: string, messageId: string, file: File) =>
      request<{ file: TicketFile }>(`/v1/tickets/${id}/messages/${messageId}/files`, {
        method: "POST",
        body: file,
        token,
        headers: {
          "content-type": "application/octet-stream",
          "x-filename": encodeURIComponent(file.name),
          "x-file-type": file.type || "application/octet-stream",
        },
      }),
    file: (token: string, id: string, fileId: string) => download(`/v1/tickets/${id}/files/${fileId}`, token),
  },

  hubs: (token: string) => request<{ hubs: HubSummary[] }>("/v1/hubs", { token }),
  createHub: (token: string, body: { name: string; description?: string; courseId?: string }) =>
    post<{ hub: HubSummary }>("/v1/hubs", body, token),
  hub: (token: string, id: string) => request<{ hub: HubDetail }>(`/v1/hubs/${id}`, { token }),
  addHubMember: (token: string, hubId: string, email: string, role: Exclude<HubRole, "owner">) =>
    post<{ member: HubMember }>(`/v1/hubs/${hubId}/members`, { email, role }, token),
  /** Adds someone I know from a class or course, without needing their email. */
  addHubMemberById: (token: string, hubId: string, userId: string, role: Exclude<HubRole, "owner">) =>
    post<{ member: HubMember }>(`/v1/hubs/${hubId}/members`, { userId, role }, token),
  removeHubMember: (token: string, hubId: string, userId: string) =>
    request<void>(`/v1/hubs/${hubId}/members/${userId}`, { method: "DELETE", token }),
  createDoc: (token: string, hubId: string, body: CreateCollabDocRequest) =>
    post<{ doc: CollabDoc }>(`/v1/hubs/${hubId}/docs`, body, token),
  collabDoc: (token: string, id: string) =>
    request<{ doc: CollabDoc; role: HubRole; hubName: string }>(`/v1/collab-docs/${id}`, { token }),
  renameDoc: (token: string, id: string, title: string) =>
    request<{ doc: CollabDoc }>(`/v1/collab-docs/${id}`, { method: "PATCH", body: JSON.stringify({ title }), token }),
  deleteDoc: (token: string, id: string) => request<void>(`/v1/collab-docs/${id}`, { method: "DELETE", token }),
  runDoc: (token: string, id: string, code: string, language: LabLanguage, stdin?: string) =>
    post<{ run: LabRun }>(`/v1/collab-docs/${id}/runs`, { code, language, stdin }, token),
  community: {
    board: (token: string) => request<CommunityBoard>("/v1/community", { token }),
    topics: (token: string, q: { area?: string; q?: string; before?: string }) =>
      request<{ topics: CommunityTopicSummary[] }>(
        `/v1/community/topics?${new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][])}`,
        { token },
      ),
    topic: (token: string, id: string) => request<CommunityTopic>(`/v1/community/topics/${id}`, { token }),
    createTopic: (token: string, body: { areaId: string; title: string } & CommunityText) =>
      post<CommunityTopic>("/v1/community/topics", body, token),
    reply: (token: string, topic: string, body: { replyTo: string | null } & CommunityText) =>
      post<CommunityTopic>(`/v1/community/topics/${topic}/posts`, body, token),
    editPost: (token: string, id: string, body: CommunityText) =>
      request<CommunityTopic>(`/v1/community/posts/${id}`, { method: "PATCH", body: JSON.stringify(body), token }),
    /** A moderator removing someone else's post gives the reason (ADR 0332). */
    deletePost: (token: string, id: string, reason?: string) =>
      request<CommunityTopic>(`/v1/community/posts/${id}`, {
        method: "DELETE",
        token,
        ...(reason ? { body: JSON.stringify({ reason }) } : {}),
      }),
    like: (token: string, id: string) => post<CommunityTopic>(`/v1/community/posts/${id}/like`, {}, token),
    updateTopic: (
      token: string,
      id: string,
      body: { title?: string; pinned?: boolean; closed?: boolean; solutionId?: string | null },
    ) => request<CommunityTopic>(`/v1/community/topics/${id}`, { method: "PATCH", body: JSON.stringify(body), token }),
    /** Through the shared report dialog: a notice under the DSA as well (ADR 0332). */
    report: (
      token: string,
      id: string,
      body: { reason: string; ground: NoticeGround; category: NoticeCategory; goodFaith: boolean },
    ) => post<{ ok: true; ref?: number }>(`/v1/community/posts/${id}/report`, body, token),
    reports: (token: string) => request<{ reports: CommunityReport[] }>("/v1/community/reports", { token }),
    resolve: (
      token: string,
      id: string,
      outcome: "kept" | "hidden",
      why: { facts?: string; rule?: string; ground?: "law" | "terms" } = {},
    ) => post<{ ok: true }>(`/v1/community/reports/${id}/resolve`, { outcome, ...why }, token),
    mute: (token: string, area: string, body: { accountId: string; days: number; reason: string; rule?: string }) =>
      post<{ ok: true }>(`/v1/community/areas/${area}/mutes`, body, token),
    createArea: (
      token: string,
      body: {
        kind: "general" | "organisation" | "class";
        classId?: string | null;
        title: string;
        description?: string;
        moderatorsPost?: boolean;
        questions?: boolean;
      },
    ) => post<{ area: CommunityArea }>("/v1/community/areas", body, token),
    updateArea: (
      token: string,
      id: string,
      body: { title?: string; description?: string; moderatorsPost?: boolean; questions?: boolean; archived?: boolean },
    ) =>
      request<{ area: CommunityArea }>(`/v1/community/areas/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
        token,
      }),
    settings: (token: string, body: { translate?: boolean }) =>
      put<{ ok: true; translate: boolean }>("/v1/community/settings", body, token),
    translate: (token: string, id: string) =>
      post<CommunityTranslation>(`/v1/community/posts/${id}/translate`, {}, token),
    previews: (token: string, id: string) =>
      request<{ previews: CommunityLinkPreview[] }>(`/v1/community/posts/${id}/previews`, { token }),
    creative: (token: string, space: string) =>
      request<{ area: CommunityArea }>(`/v1/community/creative/${space}`, { token }),
    upload: (token: string, area: string, file: File, ai?: boolean) =>
      request<{ file: CommunityFile }>(`/v1/community/areas/${area}/files`, {
        token,
        method: "POST",
        body: file,
        headers: {
          "content-type": "application/octet-stream",
          "x-file-name": encodeURIComponent(file.name),
          "x-file-size": String(file.size),
          "x-file-type": file.type || "application/octet-stream",
          ...aiMade(ai),
        },
      }),
    file: (token: string, id: string) => download(`/v1/community/files/${id}`, token),
  },
  // Notices about content (ADR 0332): reporting, one's own reports, the organisation's queue.
  contentNotices: {
    report: (token: string, body: ReportContentRequest) =>
      post<{ id: string; ref: number }>("/v1/content-notices", body, token),
    mine: (token: string) => request<{ notices: MyNoticeView[] }>("/v1/content-notices/mine", { token }),
    organisation: (token: string) =>
      request<{ notices: OrganisationNoticeView[]; days: number }>("/v1/organisation/content-notices", { token }),
    decide: (token: string, id: string, body: DecideNoticeRequest) =>
      post<{ ok: true; statementId: string | null }>(`/v1/organisation/content-notices/${id}/decide`, body, token),
  },
};
