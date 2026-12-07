// LTI, cmi5 and links to other learning platforms.
import type {
  ApiError,
  DeepLinkResponse,
  LtiPlatform,
  LtiToolConfig,
  RegisterLtiPlatformRequest,
} from "@academy/contracts";
import { API_URL, ApiRequestError } from "../api-base";
import { post, request } from "../api-core";
import { sessionHeaders } from "../session-slot";
import type { Cmi5Export } from "../api";

export const lmsApi = {
  ltiTool: (token: string) => request<{ tool: LtiToolConfig }>("/v1/admin/lti/tool", { token }),
  ltiPlatforms: (token: string) => request<{ platforms: LtiPlatform[] }>("/v1/admin/lti/platforms", { token }),
  addLtiPlatform: (token: string, body: RegisterLtiPlatformRequest) =>
    post<{ platform: LtiPlatform }>("/v1/admin/lti/platforms", body, token),
  removeLtiPlatform: (token: string, id: string) =>
    request<void>(`/v1/admin/lti/platforms/${id}`, { method: "DELETE", token }),
  deepLink: (token: string, contextId: string, courseId: string) =>
    post<DeepLinkResponse>("/v1/lti/deep-link/respond", { contextId, courseId }, token),
  exportCmi5: async (token: string, courseId: string) => {
    const res = await fetch(`${API_URL}/v1/courses/${courseId}/exports/cmi5`, {
      method: "POST",
      credentials: "include",
      headers: sessionHeaders(token),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as ApiError | null;
      throw new ApiRequestError(res.status, body?.error ?? "error", body?.message ?? res.statusText);
    }
    return res.blob();
  },
  cmi5Exports: (token: string, courseId: string) =>
    request<{ exports: Cmi5Export[] }>(`/v1/courses/${courseId}/exports`, { token }),
  lmsLinkCode: (token: string) =>
    request<{ code: string; expiresAt: string }>("/v1/lms/link-code", { method: "POST", token, body: "{}" }),
  lmsLinks: (token: string) =>
    request<{
      links: { id: string; organisation: string; status: "active" | "blocked"; createdAt: string }[];
      requests: { id: string; organisation: string; course: string; createdAt: string }[];
    }>("/v1/me/lms-links", { token }),
  addLmsLink: (token: string, code: string) =>
    request<{ link: { id: string } }>("/v1/me/lms-links", { method: "POST", token, body: JSON.stringify({ code }) }),
  removeLmsLink: (token: string, id: string) => request<void>(`/v1/me/lms-links/${id}`, { method: "DELETE", token }),
  answerLmsLink: (token: string, id: string, answer: "yes" | "no") =>
    request<{ state: string }>(`/v1/me/lms-link-requests/${encodeURIComponent(id)}`, {
      method: "POST",
      token,
      body: JSON.stringify({ answer }),
    }),
  lmsFunctions: (token: string, courseId: string) =>
    request<{ tutor: boolean; readAloud: boolean }>(`/v1/courses/${courseId}/lms-functions`, { token }),
  setLmsFunctions: (token: string, courseId: string, body: { tutor: boolean; readAloud: boolean }) =>
    request<{ tutor: boolean; readAloud: boolean }>(`/v1/courses/${courseId}/lms-functions`, {
      method: "PUT",
      token,
      body: JSON.stringify(body),
    }),
  revokeCmi5: (token: string, id: string) => request<void>(`/v1/cmi5/packages/${id}`, { method: "DELETE", token }),
  terminateCmi5: (token: string, sessionId: string) =>
    post<{ returnUrl: string | null }>(`/v1/cmi5/sessions/${sessionId}/terminate`, {}, token),
};
