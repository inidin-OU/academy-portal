import { sessionHeaders } from "./session-slot";
import type { ApiError, MentorStreamEvent, SendMentorMessageRequest } from "@academy/contracts";
import { API_URL, ApiRequestError } from "./api-base";

import { fetchOnceMore } from "./api-core";
export { API_URL, WS_URL, ApiRequestError, setApiUrl } from "./api-base";
export { integrationRequest, SESSION_ENDED, AGE_REQUIRED, apiDownload, saveBlob, apiUrl } from "./api-core";
export type { CellInfo } from "./api-core";
import { authApi } from "./api/auth";
import { meApi } from "./api/me";
import { privacyApi } from "./api/privacy";
import { coursesApi } from "./api/courses";
import { courseOrdersApi } from "./api/course-orders";
import { kitsApi } from "./api/kits";
import { learningObjectsApi } from "./api/learning-objects";
import { skillsApi } from "./api/skills";
import { mediaApi } from "./api/media";
import { presentationsApi } from "./api/presentations";
import { liveApi } from "./api/live";
import { creativeApi } from "./api/creative";
import { mentoringApi } from "./api/mentoring";
import { mentorApi } from "./api/mentor";
import { companionApi } from "./api/companion";
import { communityApi } from "./api/community";
import { labApi } from "./api/lab";
import { knowledgeApi } from "./api/knowledge";
import { reportsApi } from "./api/reports";
import { peopleApi } from "./api/people";
import { lmsApi } from "./api/lms";
import { adminSecurityApi } from "./api/admin-security";
import { adminOrganisationApi } from "./api/admin-organisation";
import { adminAiApi } from "./api/admin-ai";
import { adminMarketplaceApi } from "./api/admin-marketplace";
import { adminIntegrationsApi } from "./api/admin-integrations";
import { catalogApi } from "./api/catalog";
import { proApi } from "./api/pro";

export interface TenantKey {
  id: string;
  version: number;
  provider: "platform" | "external";
  externalUrl: string | null;
  status: "active" | "retired" | "destroyed";
  createdAt: string;
}

export interface SkillParams {
  key: string;
  name: string;
  init: number;
  learn: number;
  slip: number;
  guess: number;
  learners: number;
  observations: number;
  fittedAt: string;
}

export interface FitReport {
  key: string;
  learners: number;
  observations: number;
  fitted: boolean;
  reason?: string;
  logLikelihood?: number;
  baselineLogLikelihood?: number;
}

export interface Cmi5Export {
  id: string;
  createdAt: string;
  revokedAt: string | null;
  launches: number;
}

/** A community post's text: a rich document and its files, or Markdown. */
export type CommunityText = { doc?: unknown; body?: string; files?: string[] };

/** Where an AI set-up lives: the organisation's (admins). */
export type AiSetupPrefix = "/v1/admin/ai";

export const api = {
  ...authApi,
  ...meApi,
  ...privacyApi,
  ...coursesApi,
  ...courseOrdersApi,
  ...kitsApi,
  ...learningObjectsApi,
  ...skillsApi,
  ...mediaApi,
  ...presentationsApi,
  ...liveApi,
  ...creativeApi,
  ...mentoringApi,
  ...mentorApi,
  ...companionApi,
  ...communityApi,
  ...labApi,
  ...knowledgeApi,
  ...reportsApi,
  ...peopleApi,
  ...lmsApi,
  ...adminSecurityApi,
  ...adminOrganisationApi,
  ...adminAiApi,
  ...adminMarketplaceApi,
  ...adminIntegrationsApi,
  ...catalogApi,
  ...proApi,
};

/**
 * Sends a mentor message and reads the reply as server-sent events from the
 * response body (EventSource cannot POST or send an Authorization header).
 */
export async function streamMentorReply(
  token: string,
  conversationId: string,
  body: SendMentorMessageRequest,
  onEvent: (e: MentorStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetchOnceMore(`${API_URL}/v1/mentor/conversations/${conversationId}/messages`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json", ...sessionHeaders(token) },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.headers.get("content-type")?.startsWith("text/event-stream")) {
    const err = (await res.json().catch(() => null)) as ApiError | null;
    throw new ApiRequestError(res.status, err?.error ?? "error", err?.message ?? res.statusText);
  }
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) >= 0) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const data = frame.split("\n").find((l) => l.startsWith("data: "));
      if (data) onEvent(JSON.parse(data.slice(6)) as MentorStreamEvent);
    }
  }
}
