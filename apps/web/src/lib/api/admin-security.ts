// Organisation security: cells, audit, keys, SSO, SCIM and organisation access tokens.
import type {
  AgentRule,
  AgentRuleView,
  AuditEntryView,
  AuditVerification,
  CreateSsoConnectionRequest,
  OrganisationAccessTokenView,
  PasskeyOptions,
  ScimTokenView,
  SsoConnectionView,
  SsoSetup,
  SsoTestRequest,
  SsoTestResult,
  MyAgentRuleView,
  UpdateSsoConnectionRequest,
} from "@academy/contracts";
import { type CellInfo, post, put, request } from "../api-core";
import type { TenantKey } from "../api";

export const adminSecurityApi = {
  // ── Phase 6: cells, compliance, keys, LTI, cmi5, badges, model fitting ──
  cells: () => request<{ self: CellInfo; regions: string[] }>("/v1/cells"),
  audit: (token: string, before?: number) =>
    request<{ entries: AuditEntryView[] }>(`/v1/admin/audit?limit=50${before ? `&before=${before}` : ""}`, { token }),
  // The organisation's rule for its members' AI agents (ADR 0503), and a person's view of it.
  agentRule: (token: string) => request<AgentRuleView>("/v1/admin/agent-rule", { token }),
  setAgentRule: (token: string, rule: AgentRule) => put<AgentRuleView>("/v1/admin/agent-rule", { rule }, token),
  myAgentRule: (token: string) => request<MyAgentRuleView>("/v1/me/agent-rule", { token }),
  verifyAudit: (token: string) => request<{ verification: AuditVerification }>("/v1/admin/audit/verify", { token }),
  keys: (token: string) => request<{ keys: TenantKey[] }>("/v1/admin/keys", { token }),
  rotateKey: (token: string) => post<{ key: TenantKey }>("/v1/admin/keys/rotate", {}, token),
  useExternalKey: (token: string, url: string, keyToken: string) =>
    put<{ key: TenantKey }>("/v1/admin/keys/external", { url, token: keyToken }, token),
  reencrypt: (token: string) => post<{ rewritten: Record<string, number> }>("/v1/admin/keys/reencrypt", {}, token),
  /** Confirming it's the person goes with it: the password and code, or a passkey. */
  destroyKeys: (
    token: string,
    confirm: { password?: string; code?: string; passkey?: { challengeId: string; response: Record<string, unknown> } },
  ) =>
    request<{ destroyed: number }>("/v1/admin/keys", {
      method: "DELETE",
      body: JSON.stringify({ confirm: "destroy all data keys", ...confirm }),
      token,
    }),
  keysPasskeyOptions: (token: string) => post<PasskeyOptions>("/v1/admin/keys/passkey-options", {}, token),
  scim: {
    get: (token: string) => request<{ baseUrl: string; tokens: ScimTokenView[] }>("/v1/admin/scim", { token }),
    create: (token: string) => post<{ token: ScimTokenView; secret: string }>("/v1/admin/scim/tokens", {}, token),
    revoke: (token: string, id: string) => request<void>(`/v1/admin/scim/tokens/${id}`, { method: "DELETE", token }),
  },
  sso: {
    get: (token: string) => request<{ setup: SsoSetup; connections: SsoConnectionView[] }>("/v1/admin/sso", { token }),
    create: (token: string, body: CreateSsoConnectionRequest) =>
      post<{ connection: SsoConnectionView }>("/v1/admin/sso/connections", body, token),
    update: (token: string, id: string, body: UpdateSsoConnectionRequest) =>
      request<{ connection: SsoConnectionView }>(`/v1/admin/sso/connections/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
        token,
      }),
    remove: (token: string, id: string) =>
      request<void>(`/v1/admin/sso/connections/${id}`, { method: "DELETE", token }),
    activate: (token: string, id: string) =>
      post<{ connection: SsoConnectionView }>(`/v1/admin/sso/connections/${id}/activate`, {}, token),
    deactivate: (token: string, id: string) =>
      post<{ connection: SsoConnectionView }>(`/v1/admin/sso/connections/${id}/deactivate`, {}, token),
    addDomain: (token: string, id: string, domain: string) =>
      post<{ connection: SsoConnectionView }>(`/v1/admin/sso/connections/${id}/domains`, { domain }, token),
    verifyDomain: (token: string, id: string, domain: string) =>
      post<{ connection: SsoConnectionView }>(
        `/v1/admin/sso/connections/${id}/domains/${encodeURIComponent(domain)}/verify`,
        {},
        token,
      ),
    /** Starts a test sign-in: the browser goes to the returned URL and comes back to Admin → Sign-in. */
    test: (token: string, id: string, body: SsoTestRequest = {}) =>
      post<{ url: string }>(`/v1/admin/sso/connections/${id}/test`, body, token),
    testResult: (token: string, id: string) =>
      request<{ result: SsoTestResult | null }>(`/v1/admin/sso/connections/${id}/test`, { token }),
    /** Google Workspace: the service account (JSON key) and the administrator to read the directory as. */
    setDirectory: (token: string, id: string, key: string, admin: string) =>
      request<{ connection: SsoConnectionView }>(`/v1/admin/sso/connections/${id}/directory`, {
        method: "PUT",
        body: JSON.stringify({ key, admin }),
        token,
      }),
    removeDirectory: (token: string, id: string) =>
      request<{ connection: SsoConnectionView }>(`/v1/admin/sso/connections/${id}/directory`, {
        method: "DELETE",
        token,
      }),
    removeDomain: (token: string, id: string, domain: string) =>
      request<{ connection: SsoConnectionView }>(
        `/v1/admin/sso/connections/${id}/domains/${encodeURIComponent(domain)}`,
        { method: "DELETE", token },
      ),
  },
  organisationTokens: (token: string) =>
    request<{ tokens: OrganisationAccessTokenView[]; mcpUrl: string }>("/v1/admin/access-tokens", { token }),
  revokeOrganisationToken: (token: string, id: string) =>
    request<{ ok: true }>(`/v1/admin/access-tokens/${id}`, { method: "DELETE", token }),
};
