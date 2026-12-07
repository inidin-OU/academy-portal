// The organisation's AI: set-up, AI for learners, AI functions and the staff estimate.
import type {
  AiFunctionRecipientsView,
  AiSetupView,
  AiUsageView,
  CreateAiConnectionRequest,
  ListAiProviderModelsRequest,
  ListAiVoicesRequest,
  ListAiVoicesResponse,
  ListModelsResponse,
  OrgAiFunctionsView,
  SaveAiRoutingRequest,
  SaveOrgAiFunctionsRequest,
  SpeechLanguagesView,
  StaffEstimateView,
  UpdateAiConnectionRequest,
} from "@academy/contracts";
import { post, put, request } from "../api-core";
import type { AiSetupPrefix } from "../api";

export const adminAiApi = {
  aiForLearners: (token: string) => request<{ enabled: boolean }>("/v1/admin/ai-for-learners", { token }),
  setAiForLearners: (token: string, enabled: boolean) =>
    put<{ enabled: boolean }>("/v1/admin/ai-for-learners", { enabled }, token),
  /** The AI functions that assess people, switched per organisation (ADR 0291). */
  aiFunctions: (token: string) => request<OrgAiFunctionsView>("/v1/admin/ai-functions", { token }),
  /** Who receives each AI function's data in the organisation, for the text that informs employees (ADR 0318). */
  aiFunctionRecipients: (token: string) =>
    request<AiFunctionRecipientsView>("/v1/admin/ai-functions/recipients", { token }),
  setAiFunctions: (
    token: string,
    functions: SaveOrgAiFunctionsRequest["functions"],
    evidenceDocumented?: SaveOrgAiFunctionsRequest["evidenceDocumented"],
  ) =>
    put<OrgAiFunctionsView>(
      "/v1/admin/ai-functions",
      { functions, ...(evidenceDocumented ? { evidenceDocumented } : {}) },
      token,
    ),
  /** The learning estimate for staff, switched and confirmed per organisation (ADR 0328). */
  staffEstimate: (token: string) => request<StaffEstimateView>("/v1/admin/staff-estimate", { token }),
  setStaffEstimate: (token: string, enabled: boolean) =>
    put<StaffEstimateView>(
      "/v1/admin/staff-estimate",
      { enabled, ...(enabled ? { notForPerformanceEvaluation: true } : {}) },
      token,
    ),
  /**
   * AI connections (ADR 0109) of an organisation (`/v1/admin/ai`): providers with their keys and a
   * model per role, and the providers of each task.
   */
  aiSetup: {
    get: (token: string, prefix: AiSetupPrefix) => request<{ ai: AiSetupView }>(prefix, { token }),
    speechLanguages: (token: string, prefix: AiSetupPrefix) =>
      request<SpeechLanguagesView>(`${prefix}/speech-languages`, { token }),
    /** What each provider served per model and task over the last days (ADR 0237). */
    usage: (token: string, prefix: AiSetupPrefix, days = 30) =>
      request<AiUsageView>(`${prefix}/usage?days=${days}`, { token }),
    /** The models a key may use: vendor and key (and address) for a new provider, `connectionId` for a stored one; `listed: false` means the name is typed in. */
    listModels: (token: string, prefix: AiSetupPrefix, body: ListAiProviderModelsRequest) =>
      post<ListModelsResponse>(`${prefix}/models/list`, body, token),
    /** The voices a speech output model may read with, asked like the models; `listed: false` means the voice is typed in. */
    listVoices: (token: string, prefix: AiSetupPrefix, body: ListAiVoicesRequest) =>
      post<ListAiVoicesResponse>(`${prefix}/voices/list`, body, token),
    /** A provider with a model per role, each checked first. */
    addConnection: (token: string, prefix: AiSetupPrefix, body: CreateAiConnectionRequest) =>
      post<{ id: string; ai: AiSetupView }>(`${prefix}/connections`, body, token),
    updateConnection: (token: string, prefix: AiSetupPrefix, id: string, body: UpdateAiConnectionRequest) =>
      request<{ ai: AiSetupView }>(`${prefix}/connections/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
        token,
      }),
    removeConnection: (token: string, prefix: AiSetupPrefix, id: string) =>
      request<{ ai: AiSetupView }>(`${prefix}/connections/${id}`, { method: "DELETE", token }),
    check: (token: string, prefix: AiSetupPrefix, id: string) =>
      post<{ ai: AiSetupView }>(`${prefix}/connections/${id}/check`, {}, token),
    /** The providers of every task (all of them) and, for the platform, its switch. */
    saveRouting: (token: string, prefix: AiSetupPrefix, body: SaveAiRoutingRequest) =>
      put<{ ai: AiSetupView }>(`${prefix}/routing`, body, token),
  },
};
