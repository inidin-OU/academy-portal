// The signed-in person's own account: profile, security, devices, tokens and settings.
import {
  type AgentSkillClient,
  type AgentSkillsInfo,
  type AccessTokenView,
  type AccountInfo,
  type AuthResponse,
  CONSENT_TEXTS,
  type ChangeEmailRequest,
  type ConnectedAgent,
  type CreateAccessTokenRequest,
  type CreatedAccessToken,
  type DeleteAccountRequest,
  type DevicePairingStart,
  type DevicePairingState,
  type MyAgeView,
  type MyFeatures,
  type MyOrganisation,
  type OAuthProvider,
  type OnboardingState,
  type PairedDevice,
  type PasskeyInfo,
  type PasskeyMoveNotice,
  type PasskeyOptions,
  type PostalAddress,
  type PublicProfileSettings,
  type RecoveryCodes,
  type SaveMyAgeRequest,
  type SensitiveNoticeState,
  type TotpSetup,
  type TrashList,
  type TwoFactorRequirement,
  type UpdateMeRequest,
  type UpdateOnboardingRequest,
  type UpdatePublicProfileRequest,
} from "@academy/contracts";
import { download, post, put, request, uploadWithProgress } from "../api-core";

export const meApi = {
  /** The postal address in my profile, sealed by the API; trainers of my class read it to send a kit. */
  address: (token: string) => ({
    get: () => request<{ address: PostalAddress | null; updatedAt: string | null }>("/v1/me/address", { token }),
    save: (address: PostalAddress) => put<{ address: PostalAddress }>("/v1/me/address", address, token),
    remove: () => request<{ ok: boolean }>("/v1/me/address", { token, method: "DELETE" }),
    reads: () =>
      request<{ reads: { at: string; purpose: string; organisation: string | null; reader: string | null }[] }>(
        "/v1/me/address/reads",
        { token },
      ),
  }),
  /** The signed-in person's organisations, and switching between them without signing in again. */
  myOrganisations: (token: string) => request<{ organisations: MyOrganisation[] }>("/v1/me/organisations", { token }),
  account: (token: string) => request<AccountInfo>("/v1/me/account", { token }),
  updateMe: (token: string, body: UpdateMeRequest) =>
    request<AccountInfo>("/v1/me", { method: "PATCH", body: JSON.stringify(body), token }),
  uploadAvatar: (token: string, image: Blob) =>
    uploadWithProgress<{ publicProfile: PublicProfileSettings }>("/v1/me/avatar", token, image),
  removeAvatar: (token: string) =>
    request<{ publicProfile: PublicProfileSettings }>("/v1/me/avatar", { method: "DELETE", token }),
  /** A public photo and the trainer listing are consents: switched on, they name the text's version (ADR 0293). */
  updatePublicProfile: (token: string, body: UpdatePublicProfileRequest) =>
    request<{ publicProfile: PublicProfileSettings }>("/v1/me/public-profile", {
      method: "PATCH",
      body: JSON.stringify({
        ...body,
        ...(body.avatarPublic ? { avatarPublicVersion: CONSENT_TEXTS.photo_public.version } : {}),
        ...(body.listed ? { listedVersion: CONSENT_TEXTS.trainer_listing.version } : {}),
      }),
      token,
    }),
  changePassword: (token: string, password: string, current?: string) =>
    put<AuthResponse>("/v1/me/password", { password, ...(current ? { current } : {}) }, token),
  /** Changing one's own email address (ADR 0304): the new address gets a link; confirmed signed in, it counts. */
  requestEmailChange: (token: string, body: ChangeEmailRequest) =>
    post<{ sent: true; expiresAt: string }>("/v1/me/email", body, token),
  emailChangePasskeyOptions: (token: string) => post<PasskeyOptions>("/v1/me/email/passkey-options", {}, token),
  tokenPasskeyOptions: (token: string) => post<PasskeyOptions>("/v1/me/tokens/passkey-options", {}, token),
  cancelEmailChange: (token: string) => request<void>("/v1/me/email", { method: "DELETE", token }),
  confirmEmailChange: (token: string, linkToken: string) =>
    post<AuthResponse>("/v1/me/email/confirm", { token: linkToken }, token),
  disconnectAccount: (token: string, provider: OAuthProvider) =>
    request<void>(`/v1/me/connections/${provider}`, { method: "DELETE", token }),
  startTwoFactor: (token: string) => post<TotpSetup>("/v1/me/two-factor/setup", {}, token),
  enableTwoFactor: (token: string, code: string) => post<RecoveryCodes>("/v1/me/two-factor/enable", { code }, token),
  disableTwoFactor: (token: string, code: string) => post<void>("/v1/me/two-factor/disable", { code }, token),
  renewRecoveryCodes: (token: string, code: string) =>
    post<RecoveryCodes>("/v1/me/two-factor/recovery-codes", { code }, token),
  passkeyRegistrationOptions: (token: string, opts: { code?: string; grant?: string; device?: boolean } = {}) =>
    post<PasskeyOptions>(
      "/v1/me/passkeys/options",
      Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined && v !== "")),
      token,
    ),
  addPasskey: (token: string, challengeId: string, response: unknown, name?: string) =>
    post<PasskeyInfo>("/v1/me/passkeys", { challengeId, response, ...(name ? { name } : {}) }, token),
  renamePasskey: (token: string, id: string, name: string) =>
    request<PasskeyInfo>(`/v1/me/passkeys/${id}`, { method: "PATCH", body: JSON.stringify({ name }), token }),
  removePasskey: (token: string, id: string) => request<void>(`/v1/me/passkeys/${id}`, { method: "DELETE", token }),
  signOutEverywhere: (token: string) => post<void>("/v1/me/sign-out-everywhere", {}, token),
  /** Age group and status (ADR 0216). */
  myAge: (token: string) => request<MyAgeView>("/v1/me/age", { token }),
  saveMyAge: (token: string, body: SaveMyAgeRequest) =>
    request<MyAgeView>("/v1/me/age", { method: "PUT", body: JSON.stringify(body), token }),
  exportMe: (token: string) => download("/v1/me/export", token),
  twoFactorRequired: (token: string) => request<TwoFactorRequirement>("/v1/me/two-factor/required", { token }),
  /** After a move to another domain: whether the person's passkeys are all for the old one (ADR 0501). */
  passkeyMove: (token: string) => request<PasskeyMoveNotice>("/v1/me/passkeys/move", { token }),
  /** Deletes the whole account, with every organisation in it (204). */
  /** Deactivates the account now; it is deleted 48 hours later unless the email's link takes it back. */
  deleteAccount: (token: string, body: DeleteAccountRequest) =>
    request<{ deletesAt: string }>("/v1/me/account", { method: "DELETE", body: JSON.stringify(body), token }),
  myFeatures: (token: string) => request<MyFeatures>("/v1/me/features", { token }),
  myAgents: (token: string) => request<{ agents: ConnectedAgent[]; mcpUrl: string }>("/v1/me/agents", { token }),
  disconnectAgent: (token: string, clientId: string) =>
    request<void>(`/v1/me/agents/${clientId}`, { method: "DELETE", token }),
  /** The skills my roles get for my own assistant, and their package for Claude or Codex (ADR 0502). */
  agentSkills: (token: string) => request<AgentSkillsInfo>("/v1/me/agent-skills", { token }),
  agentSkillsPackage: (token: string, client: AgentSkillClient) => download(`/v1/me/agent-skills/${client}`, token),
  // Pairing the learning app (ADR 0363).
  startPairing: (token: string) => post<DevicePairingStart>("/v1/me/devices/pairings", {}, token),
  pairingState: (token: string, id: string) => request<DevicePairingState>(`/v1/me/devices/pairings/${id}`, { token }),
  confirmPairing: (token: string, id: string, matchNumber: string) =>
    post<DevicePairingState>(`/v1/me/devices/pairings/${id}/confirm`, { matchNumber }, token),
  cancelPairing: (token: string, id: string) =>
    request<{ ok: true }>(`/v1/me/devices/pairings/${id}`, { method: "DELETE", token }),
  myDevices: (token: string) => request<{ devices: PairedDevice[] }>("/v1/me/devices", { token }),
  disconnectDevice: (token: string, id: string) =>
    request<{ ok: true }>(`/v1/me/devices/${id}`, { method: "DELETE", token }),
  myTokens: (token: string) => request<{ tokens: AccessTokenView[]; mcpUrl: string }>("/v1/me/tokens", { token }),
  createToken: (token: string, body: CreateAccessTokenRequest) =>
    post<CreatedAccessToken>("/v1/me/tokens", body, token),
  revokeToken: (token: string, id: string) => request<{ ok: true }>(`/v1/me/tokens/${id}`, { method: "DELETE", token }),
  /** The trash (ADR 0325): one's own, the organisation's for its administrators; restore or delete for good. */
  trash: {
    mine: (token: string) => request<TrashList>("/v1/me/trash", { token }),
    organisation: (token: string) => request<TrashList>("/v1/admin/trash", { token }),
    restore: (token: string, id: string) => post<{ ok: true }>(`/v1/trash/${id}/restore`, {}, token),
    deleteNow: (token: string, id: string) => request<{ ok: true }>(`/v1/trash/${id}`, { method: "DELETE", token }),
  },
  onboarding: (token: string) => request<OnboardingState>("/v1/me/onboarding", { token }),
  saveOnboarding: (token: string, body: UpdateOnboardingRequest) =>
    put<OnboardingState>("/v1/me/onboarding", body, token),
  /** The notice not to enter sensitive information (ADR 0349), confirmed once per person. */
  sensitiveNotice: (token: string) => request<SensitiveNoticeState>("/v1/me/sensitive-notice", { token }),
  confirmSensitiveNotice: (token: string) => post<SensitiveNoticeState>("/v1/me/sensitive-notice", {}, token),
};
