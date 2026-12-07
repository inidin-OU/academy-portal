// Sign-in, sign-up, invitations and OAuth clients.
import {
  type AuthMethods,
  type AuthResponse,
  type AuthorizeRequest,
  CONSENT_TEXTS,
  type DevLoginRequest,
  type InvitationInfo,
  type OAuthClientView,
  type OAuthProvider,
  type OrgSignInPage,
  type PasskeyOptions,
  type SignInResult,
  type SignupRequest,
  type SsoDiscovery,
} from "@academy/contracts";
import { API_URL } from "../api-base";
import { post, request } from "../api-core";

export const authApi = {
  // ── Sign-in ──
  authMethods: () => request<AuthMethods>("/v1/auth/methods"),
  /** Where the company sign-in for this address starts (404 no_company_sign_in when there is none). */
  ssoDiscover: (email: string) => request<SsoDiscovery>(`/v1/auth/sso/discover?${new URLSearchParams({ email })}`),
  /** The company sign-ins an organisation offers on its own sign-in link. */
  orgSignIn: (slug: string) => request<OrgSignInPage>(`/v1/public/orgs/${encodeURIComponent(slug)}/sign-in`),
  /** `tenantSlug`: an organisation's own account; `platform`: the platform account (ADR 0023). */
  login: (email: string, password: string, to: { tenantSlug?: string; platform?: boolean } = {}) =>
    post<SignInResult>("/v1/auth/login", { email, password, ...to }),
  requestMagicLink: (email: string, locale: string, tenantSlug?: string) =>
    post<{ ok: true }>("/v1/auth/magic-link", { email, locale, ...(tenantSlug ? { tenantSlug } : {}) }),
  verifyMagicLink: (token: string) => post<SignInResult>("/v1/auth/magic-link/verify", { token }),
  requestPasswordReset: (email: string, locale: string, tenantSlug?: string) =>
    post<{ ok: true }>("/v1/auth/password-reset", { email, locale, ...(tenantSlug ? { tenantSlug } : {}) }),
  resetPassword: (token: string, password: string) =>
    post<SignInResult>("/v1/auth/password-reset/confirm", { token, password }),
  /** Second step of a sign-in: a code from the authenticator app or a recovery code. */
  verifySecondStep: (ticket: string, code: string) => post<AuthResponse>("/v1/auth/mfa/verify", { ticket, code }),
  passkeySignInOptions: (hint: { email?: string; ticket?: string; related?: boolean } = {}) =>
    post<PasskeyOptions>("/v1/auth/passkey/options", hint),
  passkeySignIn: (challengeId: string, response: unknown) =>
    post<AuthResponse>("/v1/auth/passkey/verify", { challengeId, response }),
  invitation: (token: string) => request<InvitationInfo>(`/v1/auth/invite?token=${encodeURIComponent(token)}`),
  acceptInvitation: (token: string, password: string, name?: string) =>
    post<SignInResult>("/v1/auth/invite/accept", { token, password, ...(name ? { name } : {}) }),
  /** Full-page navigation target: the API redirects to the provider. */
  oauthStartUrl: (provider: OAuthProvider, invite?: string) =>
    `${API_URL}/v1/auth/oauth/${provider}/start${invite ? `?intent=invite&token=${encodeURIComponent(invite)}` : ""}`,
  /** A student or mentee creates an account on the platform; the password comes with the emailed link. */
  signUpAccount: (name: string, email: string, locale: string, adult?: boolean, betaCode?: string) =>
    post<{ ok: true }>("/v1/accounts", {
      name,
      email,
      locale,
      ...(adult ? { adult } : {}),
      ...(betaCode ? { betaCode } : {}),
    }),
  confirmAccount: (token: string, password: string) => post<SignInResult>("/v1/accounts/confirm", { token, password }),
  /** Joins an organisation from its public pages as a learner, with the signed-in account: a session there. */
  joinOrganisation: (token: string, slug: string, contactConsent = false, locale?: string) =>
    post<AuthResponse>(
      `/v1/public/orgs/${encodeURIComponent(slug)}/join`,
      // A consent names the version of the text shown with it (ADR 0293).
      contactConsent
        ? {
            contactConsent,
            contactConsentVersion: CONSENT_TEXTS.organisation_offers.version,
            ...(locale ? { locale } : {}),
          }
        : {},
      token,
    ),
  /** Without an organisation: the platform (platform administrators). */
  switchOrganisation: (token: string, tenantSlug?: string) =>
    post<AuthResponse>("/v1/auth/switch", tenantSlug ? { tenantSlug } : {}, token),
  connectAccount: (token: string, provider: OAuthProvider) =>
    post<{ url: string }>(`/v1/auth/oauth/${provider}/link`, {}, token),

  /** Keeps the request and mails the owner a link (ADR 0422); `confirmSignup` makes the organisation. */
  signup: (body: SignupRequest) => post<{ pending: true }>("/v1/tenants", body),
  confirmSignup: (token: string) => post<AuthResponse>("/v1/tenants/confirm", { token }),
  devLogin: (body: DevLoginRequest) => post<AuthResponse>("/v1/auth/dev-login", body),
  cancelAccountDeletion: (token: string) => post<{ ok: true }>("/v1/accounts/deletion/cancel", { token }),

  // ── Access tokens (MCP clients) ──
  oauthClient: (token: string, id: string, scope?: string) =>
    request<{ client: OAuthClientView }>(
      `/v1/oauth/clients/${id}${scope ? `?${new URLSearchParams({ scope })}` : ""}`,
      { token },
    ),
  authorizeAgent: (token: string, body: AuthorizeRequest) =>
    post<{ redirect: string }>("/v1/oauth/authorize", body, token),
};
