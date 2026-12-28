// Integrations: providers, Slack, Microsoft Teams, HR, webhooks and the calendar.
import type {
  CreateWebhookRequest,
  DeliveryChannel,
  HrConnectionView,
  HrRunItemView,
  HrRunView,
  IntegrationProvider,
  IntegrationView,
  MyDeliveryView,
  PictureOrder,
  PictureOrderView,
  SaveHrConnectionRequest,
  SaveHrWebhookRequest,
  SaveIntegrationRequest,
  SlackInstallView,
  UpdateWebhookRequest,
  WebhookCreated,
  WebhookDeliveryView,
  WebhookView,
} from "@academy/contracts";
import { download, post, put, request } from "../api-core";

/** The web app's calls for Admin → Integrations: provider keys, picture generators' order, Slack, Teams, HR, webhooks. */
export const adminIntegrationsApi = {
  integrations: (token: string) => request<{ integrations: IntegrationView[] }>("/v1/admin/integrations", { token }),
  saveIntegration: (token: string, provider: IntegrationProvider, settings: string | SaveIntegrationRequest) =>
    request<{ integration: IntegrationView }>(`/v1/admin/integrations/${provider}`, {
      method: "PUT",
      body: JSON.stringify(typeof settings === "string" ? { apiKey: settings } : settings),
      token,
    }),
  /** The order of the picture generators (ADR 0661): the organisation's own, the platform's and the one that applies. */
  pictureOrder: (token: string) => request<PictureOrderView>("/v1/admin/picture-order", { token }),
  setPictureOrder: (token: string, order: PictureOrder | null) =>
    put<PictureOrderView>("/v1/admin/picture-order", { order }, token),
  disconnectIntegration: (token: string, provider: IntegrationProvider) =>
    request<{ integration: IntegrationView }>(`/v1/admin/integrations/${provider}`, { method: "DELETE", token }),
  slack: {
    org: (token: string) => request<{ slack: SlackInstallView }>("/v1/admin/slack", { token }),
    install: (token: string) => post<{ url: string }>("/v1/admin/slack/install", {}, token),
    remove: (token: string) => request<{ ok: true }>("/v1/admin/slack", { method: "DELETE", token }),
    setDefault: (token: string, defaultChannel: DeliveryChannel) =>
      put<{ slack: SlackInstallView }>("/v1/admin/slack/delivery", { defaultChannel }, token),
    test: (token: string) => post<{ ok: true }>("/v1/admin/slack/test", {}, token),
    mine: (token: string) => request<{ delivery: MyDeliveryView }>("/v1/me/delivery", { token }),
    setMine: (token: string, channel: DeliveryChannel | null) =>
      put<{ delivery: MyDeliveryView }>("/v1/me/delivery", { channel }, token),
  },
  calendar: {
    mine: (token: string) =>
      request<{ calendar: import("@academy/contracts").MyCalendarView }>("/v1/me/calendar", { token }),
    createFeed: (token: string) =>
      post<{ feed: import("@academy/contracts").CalendarFeedCreated }>("/v1/me/calendar/feed", {}, token),
    removeFeed: (token: string) => request<{ ok: true }>("/v1/me/calendar/feed", { method: "DELETE", token }),
    outlook: (token: string) =>
      request<{ outlook: import("@academy/contracts").OutlookCalendarView }>("/v1/admin/outlook", { token }),
    saveOutlook: (token: string, body: import("@academy/contracts").SaveOutlookCalendarRequest) =>
      put<{ outlook: import("@academy/contracts").OutlookCalendarView }>("/v1/admin/outlook", body, token),
    removeOutlook: (token: string) => request<{ ok: true }>("/v1/admin/outlook", { method: "DELETE", token }),
    testOutlook: (token: string) => post<{ ok: true }>("/v1/admin/outlook/test", {}, token),
  },
  msteams: {
    get: (token: string) =>
      request<{ teams: import("@academy/contracts").TeamsAppView }>("/v1/admin/msteams", { token }),
    save: (token: string, body: import("@academy/contracts").SaveTeamsAppRequest) =>
      put<{ teams: import("@academy/contracts").TeamsAppView }>("/v1/admin/msteams", body, token),
    remove: (token: string) => request<{ ok: true }>("/v1/admin/msteams", { method: "DELETE", token }),
    package: (token: string) => download("/v1/admin/msteams/package", token),
    test: (token: string) => post<{ ok: true }>("/v1/admin/msteams/test", {}, token),
    delivery: (token: string) =>
      request<{ delivery: import("@academy/contracts").DeliveryOverview }>("/v1/admin/delivery", { token }),
    setDelivery: (token: string, defaultChannel: DeliveryChannel) =>
      put<{ delivery: import("@academy/contracts").DeliveryOverview }>("/v1/admin/delivery", { defaultChannel }, token),
  },
  hr: {
    evidence: (token: string) =>
      request<{ evidence: import("@academy/contracts").HrEvidenceView }>("/v1/admin/hr/evidence", { token }),
    evidenceTargets: (token: string) =>
      request<{ targets: import("@academy/contracts").HrEvidenceTargets }>("/v1/admin/hr/evidence/targets", { token }),
    saveEvidence: (token: string, body: import("@academy/contracts").SaveHrEvidenceRequest) =>
      put<{ evidence: import("@academy/contracts").HrEvidenceView }>("/v1/admin/hr/evidence", body, token),
    retryEvidence: (token: string, recordId: string) =>
      post<{ evidence: import("@academy/contracts").HrEvidenceView }>(
        `/v1/admin/hr/evidence/${recordId}/retry`,
        {},
        token,
      ),
    fields: (token: string) =>
      request<{ fields: import("@academy/contracts").HrSourceField[] }>("/v1/admin/hr/fields", { token }),
    get: (token: string) =>
      request<{ connection: HrConnectionView | null; runs: HrRunView[]; organisationTimeZone: string }>(
        "/v1/admin/hr",
        {
          token,
        },
      ),
    save: (token: string, body: SaveHrConnectionRequest) =>
      put<{ connection: HrConnectionView }>("/v1/admin/hr", body, token),
    remove: (token: string) => request<{ ok: true }>("/v1/admin/hr", { method: "DELETE", token }),
    preview: (token: string) => post<{ run: HrRunView }>("/v1/admin/hr/preview", {}, token),
    run: (token: string, previewRunId?: string) =>
      post<{ run: HrRunView }>("/v1/admin/hr/run", { previewRunId }, token),
    items: (token: string, runId: string) =>
      request<{ items: HrRunItemView[] }>(`/v1/admin/hr/runs/${runId}/items`, { token }),
    hook: (token: string, body: SaveHrWebhookRequest) =>
      post<{ connection: HrConnectionView }>("/v1/admin/hr/hook", body, token),
    removeHook: (token: string) => request<{ ok: true }>("/v1/admin/hr/hook", { method: "DELETE", token }),
    oauthStart: (token: string) => post<{ url: string }>("/v1/admin/hr/oauth/start", {}, token),
    createConnector: (token: string, body: { name: string; type: string }) =>
      post<{ connector: { id: string; name: string; type: string }; token: string; apiUrl: string }>(
        "/v1/admin/hr/connector",
        body,
        token,
      ),
  },
  webhooks: (token: string) => request<{ webhooks: WebhookView[] }>("/v1/admin/webhooks", { token }),
  createWebhook: (token: string, body: CreateWebhookRequest) => post<WebhookCreated>("/v1/admin/webhooks", body, token),
  updateWebhook: (token: string, id: string, body: UpdateWebhookRequest) =>
    request<{ webhook: WebhookView }>(`/v1/admin/webhooks/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  deleteWebhook: (token: string, id: string) =>
    request<{ ok: true }>(`/v1/admin/webhooks/${id}`, { method: "DELETE", token }),
  rotateWebhookSecret: (token: string, id: string) =>
    post<WebhookCreated>(`/v1/admin/webhooks/${id}/secret`, {}, token),
  testWebhook: (token: string, id: string) =>
    post<{ delivery: WebhookDeliveryView }>(`/v1/admin/webhooks/${id}/test`, {}, token),
  webhookDeliveries: (token: string, id: string) =>
    request<{ deliveries: WebhookDeliveryView[] }>(`/v1/admin/webhooks/${id}/deliveries`, { token }),
  retryWebhookDelivery: (token: string, id: string, deliveryId: string) =>
    post<{ delivery: WebhookDeliveryView }>(`/v1/admin/webhooks/${id}/deliveries/${deliveryId}/retry`, {}, token),
};
