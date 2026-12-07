// Data protection: rights, restriction, consents, privacy choices, retention and provider deletions.
import {
  CONSENT_TEXTS,
  type ConsentKind,
  type ControllerRestrictionView,
  type DataForOrganisationView,
  type DeleteLikenessAtProviderRequest,
  type EmbedProvider,
  type LikenessConsentView,
  type LiveRecordingSettings,
  type MyDataRequest,
  type MyDataRequestReceipt,
  type MyRightsView,
  type MyVoiceNoticeView,
  type OnceNotice,
  type OrganisationLegalDocument,
  type OrganisationLegalDocumentView,
  type PrivacyChoicesView,
  type PrivacyNoticeView,
  type ProviderCopyOutcome,
  type ProviderDeletionView,
  type RecordLikenessConsentRequest,
  type RestrictionExceptionRequest,
  type RestrictionGround,
  type RestrictionPurpose,
  type RetentionCategory,
  type RetentionConfig,
  type RetentionPreview,
  type RetentionState,
  type VoiceNoticeVendor,
} from "@academy/contracts";
import { post, put, request } from "../api-core";

export const privacyApi = {
  requestMyData: (token: string, body: MyDataRequest) => post<MyDataRequestReceipt>("/v1/me/data-request", body, token),
  /** My rights (ADR 0293): restriction, objection to profiling, consents, recipients and the notices sent. */
  myRights: (token: string) => request<MyRightsView>("/v1/me/rights", { token }),
  setRestriction: (token: string, restricted: boolean, ground?: RestrictionGround, purposes?: RestrictionPurpose[]) =>
    put<MyRightsView>(
      "/v1/me/rights/restriction",
      { restricted, ...(ground ? { ground } : {}), ...(purposes ? { purposes } : {}) },
      token,
    ),
  // The organisation's review of a person's restriction (ADR 0297), Manage → People.
  personRestriction: (token: string, id: string) =>
    request<ControllerRestrictionView>(`/v1/admin/people/${id}/restriction`, { token }),
  grantRestrictionException: (token: string, id: string, body: RestrictionExceptionRequest) =>
    post<ControllerRestrictionView>(`/v1/admin/people/${id}/restriction/exceptions`, body, token),
  endRestrictionException: (token: string, id: string, exceptionId: string) =>
    request<ControllerRestrictionView>(`/v1/admin/people/${id}/restriction/exceptions/${exceptionId}`, {
      method: "DELETE",
      token,
    }),
  liftRestriction: (token: string, id: string, reason: string) =>
    post<ControllerRestrictionView>(`/v1/admin/people/${id}/restriction/lift`, { reason }, token),
  cancelRestrictionLift: (token: string, id: string) =>
    request<ControllerRestrictionView>(`/v1/admin/people/${id}/restriction/lift`, { method: "DELETE", token }),
  setProfilingObjection: (token: string, objected: boolean) =>
    put<MyRightsView>("/v1/me/rights/profiling", { objected }, token),
  setConsent: (token: string, kind: ConsentKind, given: boolean, membershipId: string, locale?: string) =>
    put<MyRightsView>(
      `/v1/me/consents/${kind}`,
      { given, membershipId, ...(given ? { version: CONSENT_TEXTS[kind].version, locale } : {}) },
      token,
    ),
  retention: {
    state: (token: string) => request<RetentionState>("/v1/admin/retention", { token }),
    preview: (token: string, config: RetentionConfig, expectedRevision: number) =>
      post<RetentionPreview>("/v1/admin/retention/preview", { config, expectedRevision }, token),
    save: (token: string, config: RetentionConfig, expectedRevision: number, previewId: string) =>
      put<RetentionState>("/v1/admin/retention", { config, expectedRevision, previewId, confirm: true }, token),
    pause: (token: string) => post<RetentionState>("/v1/admin/retention/pause", {}, token),
    hold: (token: string, category: RetentionCategory | null, reason: string) =>
      post<{ id: string }>("/v1/admin/retention/holds", { category, reason }, token),
    release: (token: string, id: string) =>
      post<{ ok: boolean }>(`/v1/admin/retention/holds/${id}/release`, { confirm: true }, token),
    run: (token: string) =>
      post<{ counts: Record<string, number> | null }>("/v1/admin/retention/run", { confirm: true }, token),
    /** How long live session recordings are kept by default (ADR 0309). */
    liveRecordings: (token: string) => request<LiveRecordingSettings>("/v1/admin/live-recordings", { token }),
    saveLiveRecordings: (token: string, keepDays: number) =>
      put<LiveRecordingSettings>("/v1/admin/live-recordings", { keepDays }, token),
  },
  /** Agrees to (or withdraws) emails about an organisation's offers; without `organisation`, this session's. */
  setContactConsent: (token: string, consent: boolean, organisation?: string, locale?: string) =>
    request<{ consent: boolean }>("/v1/me/contact-consent", {
      method: "PUT",
      body: JSON.stringify({
        consent,
        ...(organisation ? { organisation } : {}),
        ...(consent ? { version: CONSENT_TEXTS.organisation_offers.version, locale } : {}),
      }),
      token,
    }),
  /** My choices about third parties in the browser (ADR 0292): players allowed at once, voice notices seen. */
  privacyChoices: (token: string) => request<PrivacyChoicesView>("/v1/me/privacy-choices", { token }),
  voiceNotice: (token: string) => request<MyVoiceNoticeView>("/v1/me/voice-notice", { token }),
  setEmbedChoice: (token: string, provider: EmbedProvider, allowed: boolean) =>
    put<PrivacyChoicesView>(`/v1/me/privacy-choices/embeds/${provider}`, { allowed }, token),
  sawVoiceNotice: (token: string, vendors: VoiceNoticeVendor[]) =>
    post<PrivacyChoicesView>("/v1/me/privacy-choices/voice-notice", { vendors }, token),
  /** A notice shown once that I put away (ADR 0318); kept on the server, so it stays away on every device. */
  putNoticeAway: (token: string, notice: OnceNotice) =>
    post<PrivacyChoicesView>(`/v1/me/privacy-choices/notices/${notice}`, {}, token),
  /** Who is responsible in the notices (ADR 0312): the session's organisation and its privacy notice. */
  privacyNotice: (token: string) => request<PrivacyNoticeView>("/v1/me/privacy-notice", { token }),
  /** Before joining (ADR 0312): what the organisation receives for one course, live session or class. */
  learnerData: (
    token: string,
    slug: string,
    of: { course: string } | { event: string; invite?: string } | { class: string },
  ) =>
    request<DataForOrganisationView>(
      `/v1/orgs/${encodeURIComponent(slug)}/learner-data?${new URLSearchParams(Object.entries(of).filter(([, v]) => v) as [string, string][]).toString()}`,
      { token },
    ),
  /** One of an organisation's legal texts on its portal page (ADR 0350): signed in. */
  organisationLegalDocument: (token: string, slug: string, doc: OrganisationLegalDocument) =>
    request<OrganisationLegalDocumentView>(`/v1/orgs/${encodeURIComponent(slug)}/legal/${doc}`, { token }),
  likenessConsents: (token: string) =>
    request<{ consents: LikenessConsentView[] }>("/v1/admin/likeness-consents", { token }),
  recordLikenessConsent: (token: string, body: RecordLikenessConsentRequest) =>
    post<{ consent: LikenessConsentView }>("/v1/admin/likeness-consents", body, token),
  revokeLikenessConsent: (token: string, id: string, reason: string) =>
    post<{ consent: LikenessConsentView; videosHidden: number }>(
      `/v1/admin/likeness-consents/${id}/revoke`,
      { reason },
      token,
    ),
  deleteLikenessAtProvider: (token: string, body: DeleteLikenessAtProviderRequest) =>
    post<{ atProviders: ProviderCopyOutcome[] }>("/v1/admin/likeness-consents/delete-at-provider", body, token),
  providerDeletions: (token: string) =>
    request<{ deletions: ProviderDeletionView[] }>("/v1/admin/provider-deletions", { token }),
  retryProviderDeletion: (token: string, id: string) =>
    post<{ deletions: ProviderDeletionView[] }>(`/v1/admin/provider-deletions/${id}/retry`, {}, token),
};
