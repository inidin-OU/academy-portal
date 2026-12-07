// Skills, prerequisites, job profiles, diagnostics, today's plan and analytics.
import type {
  AssignJobProfile,
  CourseAnalytics,
  DemandTopic,
  DiagnosticStep,
  EscoMatch,
  JobProfile,
  JobProfileOptions,
  JobSkill,
  OrgOverview,
  RecordSkillAssessment,
  ReviseJobProfile,
  SaveJobProfile,
  Skill,
  SkillDevelopment,
  SkillMatrix,
  TodayPlan,
} from "@academy/contracts";
import { post, put, request } from "../api-core";
import type { FitReport, SkillParams } from "../api";

export const skillsApi = {
  jobProfiles: {
    options: (token: string) => request<JobProfileOptions>("/v1/job-profiles", { token }),
    create: (token: string, body: SaveJobProfile) => post<{ profile: JobProfile }>("/v1/job-profiles", body, token),
    update: (token: string, id: string, body: ReviseJobProfile) =>
      put<{ profile: JobProfile }>(`/v1/job-profiles/${id}`, body, token),
    skill: (token: string, body: { key: string; name: string }) =>
      post<{ skill: JobSkill }>("/v1/job-profiles/skills", body, token),
    person: (token: string, userId: string) => request<SkillDevelopment>(`/v1/skill-development/${userId}`, { token }),
    matrix: (token: string, query: string) => request<SkillMatrix>("/v1/skill-development/matrix?" + query, { token }),
    assign: (token: string, userId: string, body: AssignJobProfile) =>
      put<{ ok: true }>(`/v1/skill-development/${userId}/profile`, body, token),
    assess: (token: string, userId: string, body: RecordSkillAssessment) =>
      post<{ id: string }>(`/v1/skill-development/${userId}/assessments`, body, token),
    withdraw: (token: string, userId: string, id: string, reason: string) =>
      post<{ ok: true }>(`/v1/skill-development/${userId}/assessments/${id}/withdraw`, { reason }, token),
  },
  /** For trainers: topics people asked for, from 5 people on. */
  teachingDemand: (token: string) => request<{ topics: DemandTopic[] }>("/v1/teaching/demand", { token }),
  escoSearch: (token: string, skillId: string, q: string, language: string) =>
    request<{ matches: EscoMatch[] }>(`/v1/admin/skills/${skillId}/esco?${new URLSearchParams({ q, language })}`, {
      token,
    }),
  linkEsco: (token: string, skillId: string, body: { uri: string | null; label: string | null }) =>
    put<{ ok: true }>(`/v1/admin/skills/${skillId}/esco`, body, token),

  skills: (token: string) => request<{ skills: Skill[] }>("/v1/skills", { token }),
  addPrerequisite: (token: string, skillId: string, prerequisiteId: string) =>
    post<void>(`/v1/skills/${skillId}/prerequisites`, { prerequisiteId }, token),
  removePrerequisite: (token: string, skillId: string, prerequisiteId: string) =>
    request<void>(`/v1/skills/${skillId}/prerequisites/${prerequisiteId}`, { method: "DELETE", token }),
  todayPlan: (token: string) => request<{ plan: TodayPlan }>("/v1/me/plan", { token }),
  answerDiagnostic: (token: string, sessionId: string, optionIds: string[]) =>
    post<{ step: DiagnosticStep }>(`/v1/diagnostics/${sessionId}/answer`, { optionIds }, token),
  courseAnalytics: (token: string, courseId: string) =>
    request<{ analytics: CourseAnalytics }>(`/v1/analytics/courses/${courseId}`, { token }),
  overview: (token: string) => request<{ overview: OrgOverview }>("/v1/analytics/overview", { token }),
  skillParams: (token: string) => request<{ params: SkillParams[] }>("/v1/admin/skills/params", { token }),
  fitSkills: (token: string) => post<{ skills: FitReport[] }>("/v1/admin/skills/fit", {}, token),
};
