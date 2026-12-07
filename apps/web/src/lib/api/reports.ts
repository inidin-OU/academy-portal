// Reports, evaluations, rules, evidence, compliance, teams, certificates and badges.
import type {
  BadgeSummary,
  BadgeVerification,
  CertificateTemplateView,
  ComplianceRequirement,
  ComplianceRequirementDetail,
  CreateEvidenceRequest,
  CreateRequirementRequest,
  CreateTeamRequest,
  EmploymentImportResult,
  EmploymentPerson,
  EntraGroup,
  EscalationSettings,
  EvaluationCampaignInput,
  EvaluationCampaignView,
  EvaluationFormInput,
  EvaluationInvitation,
  EvaluationOptions,
  EvaluationResult,
  EvidenceEvent,
  EvidenceImportResult,
  EvidenceOptions,
  ExternalEvidence,
  ImportEmploymentRequest,
  ImportEvidenceRequest,
  MyTeamOverview,
  MyTraining,
  ReportDefinitionView,
  ReportOptions,
  ReportResult,
  ReportSpecInput,
  ReportSubscription,
  ReportSubscriptionRequest,
  ReviewEvidenceRequest,
  RulePreview,
  RuleRunView,
  RuleTeamView,
  RuleView,
  RulesOverview,
  SaveCertificateTemplateRequest,
  SaveReportDefinitionRequest,
  SaveRuleRequest,
  SaveRuleTeamRequest,
  SubmitEvaluation,
  TeamDetail,
  TeamLeadView,
  TeamLeadsRequest,
  TeamSummary,
  TrainingCertificate,
  TrainingReport,
  TrainingReportOptions,
  TrainingReportRequest,
  UpdateEmploymentRequest,
  UpdateRequirementRequest,
  UpdateTeamRequest,
  reportTemplates,
} from "@academy/contracts";
import { download, post, put, qs, request } from "../api-core";

export const reportsApi = {
  evaluations: {
    mine: (token: string) => request<{ invitations: EvaluationInvitation[] }>("/v1/evaluations/mine", { token }),
    options: (token: string) => request<EvaluationOptions>("/v1/evaluations/options", { token }),
    forms: (token: string, body: EvaluationFormInput) =>
      post<{ id: string; versionId: string; version: number }>("/v1/evaluations/forms", body, token),
    revise: (token: string, id: string, expectedVersion: number, form: EvaluationFormInput) =>
      post<{ id: string; versionId: string; version: number }>(
        `/v1/evaluations/forms/${id}/versions`,
        { expectedVersion, form },
        token,
      ),
    campaigns: (token: string) =>
      request<{ campaigns: EvaluationCampaignView[] }>("/v1/evaluations/campaigns", { token }),
    open: (token: string, body: EvaluationCampaignInput) =>
      post<{ campaign: EvaluationCampaignView }>("/v1/evaluations/campaigns", body, token),
    close: (token: string, id: string) =>
      post<{ campaign: EvaluationCampaignView }>(`/v1/evaluations/campaigns/${id}/close`, {}, token),
    results: (token: string, id: string) =>
      request<EvaluationResult>(`/v1/evaluations/campaigns/${id}/results`, { token }),
    submit: (token: string, id: string, body: SubmitEvaluation) =>
      post<{ ok: boolean }>(`/v1/evaluations/invitations/${id}/submit`, body, token),
  },
  evidence: {
    options: (token: string) => request<EvidenceOptions>("/v1/external-trainings/options", { token }),
    list: (token: string, filters: { userId?: string; status?: string; offset?: string } = {}) =>
      request<{ evidence: ExternalEvidence[]; total: number }>("/v1/external-trainings" + qs(filters), { token }),
    detail: (token: string, id: string) =>
      request<{ evidence: ExternalEvidence; events: EvidenceEvent[] }>(`/v1/external-trainings/${id}`, { token }),
    create: (token: string, body: CreateEvidenceRequest) =>
      post<{ evidence: ExternalEvidence; events: EvidenceEvent[] }>("/v1/external-trainings", body, token),
    review: (token: string, id: string, body: ReviewEvidenceRequest) =>
      post<{ evidence: ExternalEvidence; events: EvidenceEvent[] }>(`/v1/external-trainings/${id}/review`, body, token),
    credit: (token: string, id: string, recordId: string) =>
      post<{ evidence: ExternalEvidence; events: EvidenceEvent[] }>(
        `/v1/external-trainings/${id}/credit`,
        { recordId },
        token,
      ),
    import: (token: string, body: ImportEvidenceRequest) =>
      post<EvidenceImportResult>("/v1/external-trainings/import", body, token),
    file: (token: string, id: string) => download(`/v1/external-trainings/${id}/file`, token),
  },
  rules: {
    overview: (token: string) => request<RulesOverview>("/v1/rules", { token }),
    preview: (token: string, body: SaveRuleRequest) => post<RulePreview>("/v1/rules/preview", body, token),
    create: (token: string, body: SaveRuleRequest) => post<{ rule: RuleView }>("/v1/rules", body, token),
    update: (token: string, id: string, body: SaveRuleRequest) =>
      put<{ rule: RuleView }>(`/v1/rules/${id}`, body, token),
    remove: (token: string, id: string) => request<{ ok: boolean }>(`/v1/rules/${id}`, { method: "DELETE", token }),
    run: (token: string, id: string) => post<{ subjects: number }>(`/v1/rules/${id}/run`, {}, token),
    runs: (token: string, id: string) => request<{ runs: RuleRunView[] }>(`/v1/rules/${id}/runs`, { token }),
    escalation: (token: string, body: EscalationSettings) =>
      put<{ escalation: EscalationSettings }>("/v1/rules/escalation", body, token),
    createTeam: (token: string, body: SaveRuleTeamRequest) =>
      post<{ team: RuleTeamView }>("/v1/rules/teams", body, token),
    updateTeam: (token: string, id: string, body: SaveRuleTeamRequest) =>
      put<{ team: RuleTeamView }>(`/v1/rules/teams/${id}`, body, token),
  },
  reports: {
    options: (token: string) => request<ReportOptions>("/v1/reports/options", { token }),
    run: (token: string, spec: ReportSpecInput) => post<ReportResult>("/v1/reports/run", spec, token),
    export: (token: string, spec: ReportSpecInput) => download("/v1/reports/run/export", token, spec),
    definitions: (token: string) =>
      request<{ definitions: ReportDefinitionView[]; templates: typeof reportTemplates }>("/v1/reports/definitions", {
        token,
      }),
    create: (token: string, body: SaveReportDefinitionRequest) =>
      post<{ definition: ReportDefinitionView }>("/v1/reports/definitions", body, token),
    update: (token: string, id: string, body: SaveReportDefinitionRequest) =>
      put<{ definition: ReportDefinitionView }>(`/v1/reports/definitions/${id}`, body, token),
    remove: (token: string, id: string) =>
      request<{ ok: boolean }>(`/v1/reports/definitions/${id}`, { method: "DELETE", token }),
  },
  trainingReports: {
    options: (token: string) => request<TrainingReportOptions>("/v1/reports/training/options", { token }),
    query: (token: string, body: TrainingReportRequest) =>
      post<TrainingReport>("/v1/reports/training/query", body, token),
    export: (token: string, body: TrainingReportRequest) => download("/v1/reports/training/export", token, body),
    subscriptions: (token: string) =>
      request<{ subscriptions: ReportSubscription[] }>("/v1/reports/training/subscriptions", { token }),
    create: (token: string, body: ReportSubscriptionRequest) =>
      post<{ subscription: ReportSubscription }>("/v1/reports/training/subscriptions", body, token),
    update: (token: string, id: string, body: ReportSubscriptionRequest) =>
      put<{ subscription: ReportSubscription }>(`/v1/reports/training/subscriptions/${id}`, body, token),
    remove: (token: string, id: string) =>
      request<{ ok: boolean }>(`/v1/reports/training/subscriptions/${id}`, { method: "DELETE", token }),
  },
  management: {
    enabled: (token: string) => request<{ enabled: boolean }>("/v1/me/management", { token }),
    overview: (token: string, dueBefore = "") =>
      request<MyTeamOverview>("/v1/my-team" + (dueBefore ? "?dueBefore=" + encodeURIComponent(dueBefore) : ""), {
        token,
      }),
    remind: (token: string, userId: string, requirementId: string) =>
      post<{ sent: boolean }>(`/v1/my-team/people/${userId}/remind`, { requirementId }, token),
    people: (token: string) => request<{ people: EmploymentPerson[] }>("/v1/admin/employment", { token }),
    update: (token: string, userId: string, body: UpdateEmploymentRequest) =>
      request<{ ok: boolean }>(`/v1/admin/employment/${userId}`, {
        method: "PATCH",
        body: JSON.stringify(body),
        token,
      }),
    import: (token: string, body: ImportEmploymentRequest) =>
      post<EmploymentImportResult>("/v1/admin/employment/import", body, token),
    leads: (token: string, teamId: string) =>
      request<{ leads: TeamLeadView[] }>(`/v1/teams/${teamId}/leads`, { token }),
    setLeads: (token: string, teamId: string, body: TeamLeadsRequest) =>
      put<{ leads: TeamLeadView[] }>(`/v1/teams/${teamId}/leads`, body, token),
  },
  teams: {
    list: (token: string) => request<{ teams: TeamSummary[] }>("/v1/teams", { token }),
    get: (token: string, id: string) => request<{ team: TeamDetail }>(`/v1/teams/${id}`, { token }),
    create: (token: string, body: CreateTeamRequest) => post<{ team: TeamDetail }>("/v1/teams", body, token),
    update: (token: string, id: string, body: UpdateTeamRequest) =>
      request<{ team: TeamDetail }>(`/v1/teams/${id}`, { method: "PATCH", body: JSON.stringify(body), token }),
    remove: (token: string, id: string) => request<void>(`/v1/teams/${id}`, { method: "DELETE", token }),
    entraGroups: (token: string, connectionId: string, q: string) =>
      request<{ groups: EntraGroup[] }>(`/v1/teams/entra-groups?${new URLSearchParams({ connectionId, q })}`, {
        token,
      }),
    sync: (token: string, id: string) => post<{ team: TeamDetail }>(`/v1/teams/${id}/sync`, {}, token),
    addMembers: (token: string, id: string, userIds: string[]) =>
      post<{ team: TeamDetail }>(`/v1/teams/${id}/members`, { userIds }, token),
    removeMember: (token: string, id: string, userId: string) =>
      request<{ team: TeamDetail }>(`/v1/teams/${id}/members/${userId}`, { method: "DELETE", token }),
    require: (token: string, id: string, body: CreateRequirementRequest) =>
      post<{ team: TeamDetail }>(`/v1/teams/${id}/requirements`, body, token),
    updateRequirement: (token: string, id: string, requirementId: string, body: UpdateRequirementRequest) =>
      request<{ team: TeamDetail }>(`/v1/teams/${id}/requirements/${requirementId}`, {
        method: "PATCH",
        body: JSON.stringify(body),
        token,
      }),
    unrequire: (token: string, id: string, requirementId: string) =>
      request<{ team: TeamDetail }>(`/v1/teams/${id}/requirements/${requirementId}`, { method: "DELETE", token }),
  },
  compliance: {
    overview: (token: string) => request<{ requirements: ComplianceRequirement[] }>("/v1/compliance", { token }),
    requirement: (token: string, id: string) =>
      request<{ requirement: ComplianceRequirementDetail }>(`/v1/compliance/requirements/${id}`, { token }),
    person: (token: string, userId: string) =>
      request<{ person: { id: string; name: string; email: string }; trainings: MyTraining[] }>(
        `/v1/compliance/people/${userId}`,
        { token },
      ),
  },
  certificate: (token: string, id: string) =>
    request<{ certificate: TrainingCertificate }>(`/v1/certificates/${id}`, { token }),
  certificatePdf: (token: string, id: string) => download(`/v1/certificates/${id}/pdf`, token),
  certificateTemplates: {
    list: (token: string) => request<{ templates: CertificateTemplateView[] }>("/v1/certificate-templates", { token }),
    save: (token: string, body: SaveCertificateTemplateRequest) =>
      put<{ template: CertificateTemplateView }>("/v1/certificate-templates", body, token),
    remove: (token: string, id: string) =>
      request<{ ok: boolean }>(`/v1/certificate-templates/${id}`, { method: "DELETE", token }),
    preview: (token: string, body: SaveCertificateTemplateRequest) =>
      download("/v1/certificate-templates/preview", token, body),
  },
  myTrainings: (token: string) => request<{ trainings: MyTraining[] }>("/v1/me/trainings", { token }),
  myBadges: (token: string) => request<{ badges: BadgeSummary[] }>("/v1/me/badges", { token }),
  badge: (token: string, id: string) =>
    request<{ credential: Record<string, unknown>; jwt: string; revoked: boolean; verification: BadgeVerification }>(
      `/v1/badges/credentials/${id}`,
      { token },
    ),
  verifyBadge: (token: string, jwt: string) =>
    post<{ verification: BadgeVerification }>("/v1/badges/verify", { jwt }, token),
  revokeBadge: (token: string, id: string) => post<{ ok: true }>(`/v1/admin/badges/${id}/revoke`, {}, token),
};
