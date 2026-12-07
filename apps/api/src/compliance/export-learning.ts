/**
 * The learning part of a person's data export: progress, attempts, the learning estimate, lab work and notes.
 * Who runs the export decides what of the estimate and the notes it holds (ADR 0272, 0276, 0301, 0328).
 */
import { examSessionsOf, progressOf } from "./course-progress.js";
import { ESTIMATE_WITHHELD } from "../policy/person-rights.js";
import { STAFF_ESTIMATE_OFF } from "../modules/job-profiles/staff-estimate.js";
import { OWN_ONLY, q, type ExportContext } from "./export-common.js";

/**
 * The person's own estimate moves with practice an AI judged and steers their review; staff see
 * only the estimate from evidence no AI wrote or judged (ADR 0272).
 */
async function masteryOf({ tx, userId, own, staffOff, withheld, personalSources }: ExportContext) {
  return {
    mastery: own
      ? await q(tx`
          select s.key, m.p_mastery, m.evidence_count, m.staff_p_mastery, m.staff_evidence_count, m.stability, m.difficulty, m.last_review_at, m.due_at
          from mastery m join skills s on s.id = m.skill_id where m.user_id = ${userId}
        `)
      : staffOff
        ? STAFF_ESTIMATE_OFF
        : withheld
          ? ESTIMATE_WITHHELD
          : await q(
              tx`select s.key, m.staff_p_mastery, m.staff_evidence_count from mastery m join skills s on s.id = m.skill_id where m.user_id = ${userId}`,
            ),
    masteryEvidence: own
      ? await q(
          tx`select s.key, e.source, e.correct, e.p_before, e.p_after, e.created_at from mastery_evidence e join skills s on s.id = e.skill_id where e.user_id = ${userId}`,
        )
      : await q(tx`select s.key, e.source, e.correct, e.created_at from mastery_evidence e join skills s on s.id = e.skill_id
          where e.user_id = ${userId} and not (e.source = any(${personalSources}::text[]))`),
  };
}

/** Lab runs, projects with their versions and saved states, git repositories and task submissions. */
async function labWorkOf({ tx, userId }: ExportContext) {
  return {
    labRuns: await q(
      tx`select learning_object_id, doc_id, project_id, task_id, mode, language, code, files, status, result, score, passed, created_at from lab_runs where user_id = ${userId}`,
    ),
    labProjects: await q(
      tx`select id, title, language, files, task_id, created_at, updated_at from lab_projects where owner_id = ${userId}`,
    ),
    labProjectVersions: await q(
      tx`select v.project_id, v.label, v.files, v.created_at from lab_project_versions v join lab_projects p on p.id = v.project_id where p.owner_id = ${userId}`,
    ),
    // The saved states of the projects (ADR 0187: services' dumps, binary files): each archive comes
    // from GET /v1/lab-projects/{project}/states/{id} (Art. 15, 20 GDPR).
    labProjectStates: await q(
      tx`select s.id, s.project_id, s.kind, s.label, s.bytes, s.created_at from lab_project_states s join lab_projects p on p.id = s.project_id where p.owner_id = ${userId}`,
    ),
    // Each repository's history comes as a git bundle from GET /v1/git-repos/{id}/bundle (ADR 0188).
    gitRepos: await q(
      tx`select id, name, description, size_bytes, created_at, pushed_at from git_repos where owner_id = ${userId}`,
    ),
    labTaskSubmissions: await q(
      tx`select task_id, attempt, status, auto_score, auto_passed, feedback, submitted_at, graded_at from lab_task_submissions where user_id = ${userId}`,
    ),
  };
}

/** The person's notes on lessons and live sessions: their own space, so only their own export opens them. */
async function ownNotesOf({ tx, tenantId, userId, keyring, own }: ExportContext) {
  return {
    notes: !own
      ? OWN_ONLY
      : await Promise.all(
          (
            await tx<
              {
                courseId: string;
                learningObjectId: string;
                slide: number | null;
                positionMs: number | null;
                doc: unknown;
                createdAt: Date;
                updatedAt: Date;
              }[]
            >`
          select course_id, learning_object_id, slide, position_ms, doc, created_at, updated_at from learner_notes where user_id = ${userId}
        `
          ).map(async (n) => ({
            ...n,
            doc: await keyring
              .openJson(tx, tenantId, "learner_notes.doc", n.doc)
              .catch(() => "[encrypted; key unavailable]"),
          })),
        ),
    liveNotes: !own
      ? OWN_ONLY
      : await Promise.all(
          (
            await tx<{ sessionId: string; doc: unknown; createdAt: Date; updatedAt: Date }[]>`
          select session_id, doc, created_at, updated_at from live_notes where user_id = ${userId}
        `
          ).map(async (n) => ({
            ...n,
            doc: await keyring
              .openJson(tx, tenantId, "live_notes.doc", n.doc)
              .catch(() => "[encrypted; key unavailable]"),
          })),
        ),
  };
}

/** The `learning` part of the export, its keys in the order the export shows them. */
export async function learningOf(ctx: ExportContext) {
  const { tx, userId } = ctx;
  return {
    ...(await progressOf(tx, userId)),
    attempts: await q(
      tx`select learning_object_id, kind, checkpoint_id, answers, score, passed, created_at, content_purged_at from quiz_attempts where user_id = ${userId}`,
    ),
    examSessions: await examSessionsOf(tx, userId),
    policyAcknowledgements: await q(
      tx`select learning_object_id, version_number, statement, acknowledged_at from policy_acknowledgements where user_id = ${userId} order by acknowledged_at`,
    ),
    submissions: await q(
      tx`select learning_object_id, attempt, body, file_name, submitted_at, status, rubric_scores, points, max_points, feedback, graded_at from assignment_submissions where user_id = ${userId}`,
    ),
    // The person's own notifications and which kinds come by email (ADR 0425).
    ownNotifications: await q(
      tx`select kind, data, created_at, read_at from notifications where user_id = ${userId} order by created_at`,
    ),
    notificationSettings: await q(tx`select kind, email from notification_settings where user_id = ${userId}`),
    xapiStatements: (
      await q(tx`select statement from xapi_statements where user_id = ${userId} order by stored_at`)
    ).map((r) => (r as { statement: unknown }).statement),
    ...(await masteryOf(ctx)),
    diagnostics: await q(
      tx`select course_id, status, created_at, completed_at from diagnostic_sessions where user_id = ${userId}`,
    ),
    videoWatch: await q(tx`select learning_object_id, buckets from video_watch where user_id = ${userId}`),
    ...(await labWorkOf(ctx)),
    ...(await ownNotesOf(ctx)),
  };
}
