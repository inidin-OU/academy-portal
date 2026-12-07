/**
 * The deletions of a person's erasure (GDPR Art. 17) in steps, grouped by area. `eraseUser` runs them one after
 * the other in its transaction; the order counts, because some updates must come before or after a deletion.
 */
import type { Tx } from "../db/client.js";
import { progressAndChoices } from "./course-progress.js";
import { forgetTrashOfMember } from "../trash/trash.js";

/** Rows deleted per table by an erasure (camel-cased table names), for the receipt. */
export type ErasureReceipt = Record<string, number>;

/** One erasure: the transaction, the person, and the receipt each deletion writes its count to. */
export interface ErasureContext {
  tx: Tx;
  userId: string;
  receipt: ErasureReceipt;
  /** Runs a deletion and writes its row count to the receipt under the table's camel-cased name. */
  del: (table: string, rows: Promise<{ count: number }>) => Promise<void>;
}

/**
 * Progress, attempts, the learning estimate, the companion, lab work and notes; also job profiles, skill
 * assessments, notifications, idempotency keys and the trash.
 */
export async function eraseLearning({ tx, userId, receipt, del }: ErasureContext): Promise<void> {
  await del("lo_progress", progressAndChoices(tx, userId));
  await del("lti_resource_attempts", tx`delete from lti_resource_attempts where user_id = ${userId}`);
  await del("lti_subjects", tx`delete from lti_subjects where user_id = ${userId}`);
  await del("package_registrations", tx`delete from package_registrations where user_id = ${userId}`);
  await del("quiz_attempts", tx`delete from quiz_attempts where user_id = ${userId}`);
  await del("quiz_sessions", tx`delete from quiz_sessions where user_id = ${userId}`);
  await del("assignment_submissions", tx`delete from assignment_submissions where user_id = ${userId}`);
  await del("notifications", tx`delete from notifications where user_id = ${userId}`);
  await del("notification_settings", tx`delete from notification_settings where user_id = ${userId}`);
  await del("xapi_statements", tx`delete from xapi_statements where user_id = ${userId}`);
  await del("mastery_evidence", tx`delete from mastery_evidence where user_id = ${userId}`);
  await del("mastery", tx`delete from mastery where user_id = ${userId}`);
  await del("job_profile_assignments", tx`delete from job_profile_assignments where user_id = ${userId}`);
  await del("skill_assessments", tx`delete from skill_assessments where user_id = ${userId}`);
  await tx`update job_profile_assignments set assigned_by = null where assigned_by = ${userId}`;
  // Preserve the subject's professional record while removing the erased reviewer's identity and prose.
  await tx`update skill_assessments set assessor_id = null, reason = '' where assessor_id = ${userId}`;
  await tx`update skill_assessments set withdrawn_by = null, withdrawal_reason = null where withdrawn_by = ${userId}`;
  await del("diagnostic_sessions", tx`delete from diagnostic_sessions where user_id = ${userId}`);
  await del("video_watch", tx`delete from video_watch where user_id = ${userId}`);
  await del("idempotency_keys", tx`delete from idempotency_keys where user_id = ${userId}`);
  // The companion's conversations show to no one but the person (ADR 0138): a narrow function deletes
  // them (with the bot's links to them) and destroys the person's keys, without reading anything.
  receipt.mentorConversations = (await tx<{ n: number }[]>`select companion_erase(${userId}) as n`)[0]!.n;
  await del("practice_sets", tx`delete from practice_sets where user_id = ${userId}`);
  await del("lab_task_submissions", tx`delete from lab_task_submissions where user_id = ${userId}`);
  await del("lab_runs", tx`delete from lab_runs where user_id = ${userId}`);
  await del("lab_project_members", tx`delete from lab_project_members where user_id = ${userId}`);
  await del("lab_projects", tx`delete from lab_projects where owner_id = ${userId}`);
  // The repositories' folders follow within the hour (GitServer.sweep).
  await del("git_repos", tx`delete from git_repos where owner_id = ${userId}`);
  await tx`update lab_submission_comments set author_id = null where author_id = ${userId}`;
  await tx`update lab_task_submissions set graded_by = null where graded_by = ${userId}`;
  await del("learner_notes", tx`delete from learner_notes where user_id = ${userId}`);
  receipt.trashItems = await forgetTrashOfMember(tx, userId);
  await del("live_notes", tx`delete from live_notes where user_id = ${userId}`);
}

/** Ratings, live sessions, messages, hubs, mentoring, profiles, LMS links and badges. */
export async function eraseParticipation({ tx, userId, del }: ErasureContext): Promise<void> {
  await del("course_ratings", tx`delete from course_ratings where user_id = ${userId}`);
  await del("evaluation_invitations", tx`delete from evaluation_invitations where user_id = ${userId}`);
  // A recording the person is in can't be cut per person: it is hidden from viewers (ADR 0309).
  await tx`update live_sessions set recording_hidden_at = coalesce(recording_hidden_at, now())
    where id in (select session_id from live_recording_consents where user_id = ${userId} and in_recording)`;
  await del("live_recording_consents", tx`delete from live_recording_consents where user_id = ${userId}`);
  await del("live_participants", tx`delete from live_participants where user_id = ${userId}`);
  await del("live_attendance_events", tx`delete from live_attendance_events where user_id = ${userId}`);
  await del("live_attendance_marks", tx`delete from live_attendance_marks where user_id = ${userId}`);
  await del("live_attendance_bookings", tx`delete from live_attendance_bookings where user_id = ${userId}`);
  await del("live_registrations", tx`delete from live_registrations where user_id = ${userId}`);
  await del("live_waitlist", tx`delete from live_waitlist where user_id=${userId}`);
  await del("live_session_presenters", tx`delete from live_session_presenters where user_id = ${userId}`);
  await del("live_poll_votes", tx`delete from live_poll_votes where user_id = ${userId}`);
  await del("live_question_votes", tx`delete from live_question_votes where user_id = ${userId}`);
  await del("live_questions", tx`delete from live_questions where author_id = ${userId}`);
  await del("live_chat_messages", tx`delete from live_chat_messages where user_id = ${userId}`);
  await del("live_transcript", tx`delete from live_transcript where speaker_id = ${userId}`);
  await del("messages", tx`delete from messages where author_id = ${userId}`);
  await del("conversation_members", tx`delete from conversation_members where user_id = ${userId}`);
  await del("hub_members", tx`delete from hub_members where user_id = ${userId}`);
  await del("bookings", tx`delete from bookings where learner_id = ${userId} or mentor_id = ${userId}`);
  // A mentoring workspace is the two people's own: it goes with either of them.
  await del(
    "mentoring_workspaces",
    tx`delete from mentoring_workspaces where mentor_id = ${userId} or mentee_id = ${userId}`,
  );
  await del("mentor_slots", tx`delete from mentor_slots where mentor_id = ${userId}`);
  await del("mentor_profiles", tx`delete from mentor_profiles where user_id = ${userId}`);
  await del("learner_profiles", tx`delete from learner_profiles where user_id = ${userId}`);
  await del("trainer_profiles", tx`delete from trainer_profiles where user_id = ${userId}`);
  await del("lti_grade_targets", tx`delete from lti_grade_targets where user_id = ${userId}`);
  await del("lti_users", tx`delete from lti_users where user_id = ${userId}`);
  await del("cmi5_sessions", tx`delete from cmi5_sessions where user_id = ${userId}`);
  await del("cmi5_actors", tx`delete from cmi5_actors where user_id = ${userId}`);
  await del("badges", tx`delete from badges where user_id = ${userId}`);
}

/** Classes and teams, tool links, reports, external trainings, employment, knowledge, enrolments and orders. */
export async function eraseOrganisationLinks({ tx, userId, del }: ErasureContext): Promise<void> {
  await del("class_members", tx`delete from class_members where user_id = ${userId}`);
  // Teams go; the training records stay as the organisation's proof, pointing at the pseudonymised row.
  await del("team_role_grants", tx`delete from team_role_grants where user_id = ${userId}`);
  await del("team_members", tx`delete from team_members where user_id = ${userId}`);
  await del("team_leads", tx`delete from team_leads where user_id = ${userId}`);
  await del("slack_members", tx`delete from slack_members where user_id = ${userId}`);
  await del("teams_members", tx`delete from teams_members where user_id = ${userId}`);
  await del("calendar_feeds", tx`delete from calendar_feeds where user_id = ${userId}`);
  await del("outlook_events", tx`delete from outlook_events where user_id = ${userId}`);
  await del("delivery_preferences", tx`delete from delivery_preferences where user_id = ${userId}`);
  await del("training_report_subscriptions", tx`delete from training_report_subscriptions where user_id = ${userId}`);
  await del("report_definitions", tx`delete from report_definitions where owner_id = ${userId}`);
  await tx`update report_definitions set recipient_ids = array_remove(recipient_ids, ${userId}::uuid) where ${userId} = any(recipient_ids)`;
  await tx`update training_records set evidence_id = null where user_id = ${userId} and evidence_id is not null`;
  await del("external_trainings", tx`delete from external_trainings where user_id = ${userId}`);
  await del("manager_digests", tx`delete from manager_digests where user_id = ${userId}`);
  await del(
    "training_manager_notifications",
    tx`delete from training_manager_notifications where recipient_id = ${userId}
    or record_id in (select id from training_records where user_id = ${userId})`,
  );
  await tx`update users set manager_id = null, employment_field_sources = employment_field_sources - 'managerId' where manager_id = ${userId}`;
  await tx`update users set job_title = null, department = null, location = null, employee_number = null,
    entry_date = null, manager_id = null, employment_source = 'manual', employment_field_sources = '{}' where id = ${userId}`;
  // After the fields are cleared: the change log of rules holds old values.
  await del("employment_changes", tx`delete from employment_changes where user_id = ${userId}`);
  await del("automation_rule_runs", tx`delete from automation_rule_runs where user_id = ${userId}`);
  // Who the person is in the knowledge sources (ADR 0020) goes with them.
  await del("knowledge_person_principals", tx`delete from knowledge_person_principals where user_id = ${userId}`);
  await del("knowledge_trainer_scope_items", tx`delete from knowledge_trainer_scope_items where user_id = ${userId}`);
  await del("knowledge_trainer_scopes", tx`delete from knowledge_trainer_scopes where user_id = ${userId}`);
  await del("course_enrollments", tx`delete from course_enrollments where user_id = ${userId}`);
  // Orders are bookkeeping records the organisation must keep; they lose the link to the person.
  await tx`update orders set user_id = null, customer_email = null where user_id = ${userId}`;
  await tx`update course_offer_payments set document_url = null where purchase_id in
    (select id from course_offer_purchases where user_id = ${userId})`;
  // Durable cancellation survives erasure. The payment worker expires open checkouts and cancels subscriptions.
  await tx`update course_offer_purchases set user_id = null, cancel_requested = true, synced_at = 'epoch',
    checkout_url = null where user_id = ${userId}`;
}

/**
 * What only the person sees (speaking, the language trainer, voices), devices, sign-in tokens and consents;
 * also SCORM, live tutor and presenter sessions, lab task threads, live session files, inbox blocks, the age
 * status, avatar rekeys and AI usage.
 */
export async function erasePersonalAndSignIn({ tx, userId, del }: ErasureContext): Promise<void> {
  // What the erasure didn't reach before (ADR 0316). Speaking recordings and the language trainer are
  // visible to the person alone (a restrictive rule on app.user_id): deleted as them, for these rows only.
  await tx`select set_config('app.user_id', ${userId}, true)`;
  await del("speaking_recordings", tx`delete from speaking_recordings where user_id = ${userId}`);
  await del("language_evidence", tx`delete from language_evidence where user_id = ${userId}`);
  await del("language_sessions", tx`delete from language_sessions where user_id = ${userId}`);
  await del("language_profiles", tx`delete from language_profiles where user_id = ${userId}`);
  await tx`select set_config('app.user_id', '', true)`;
  await del("user_voices", tx`delete from user_voices where user_id = ${userId}`);
  await del("scorm_attempts", tx`delete from scorm_attempts where user_id = ${userId}`);
  await del("live_tutor_sessions", tx`delete from live_tutor_sessions where user_id = ${userId}`);
  await del(
    "presentation_presenter_sessions",
    tx`delete from presentation_presenter_sessions where user_id = ${userId}`,
  );
  await del("lab_task_threads", tx`delete from lab_task_threads where user_id = ${userId}`);
  // Files they shared in live sessions go like their chat messages; the bytes leave the store after commit.
  await del("live_session_files", tx`delete from live_session_files where uploaded_by = ${userId}`);
  await del("inbox_blocks", tx`delete from inbox_blocks where blocker_id = ${userId} or blocked_id = ${userId}`);
  await del("account_age_status", tx`delete from account_age_status where user_id = ${userId}`);
  await del("avatar_rekeys", tx`delete from avatar_rekeys where user_id = ${userId}`);
  await del("oauth_codes", tx`delete from oauth_codes where user_id = ${userId}`);
  await del("oauth_refresh_tokens", tx`delete from oauth_refresh_tokens where user_id = ${userId}`);
  await del("app_devices", tx`delete from app_devices where user_id = ${userId}`);
  await del("auth_tokens", tx`delete from auth_tokens where user_id = ${userId}`);
  // Passkeys, recovery codes and connected accounts belong to the account: they go with it when this
  // was the person's last membership (modules/compliance/routes/data-rights.ts).
  await del("access_tokens", tx`delete from access_tokens where user_id = ${userId}`);
  await tx`update ai_usage set user_id = null where user_id = ${userId}`;
  // Consents end with the membership; the records stay as the proof, tied to the pseudonymised row (ADR 0293).
  await tx`update person_consents set withdrawn_at = now(), withdrawn_via = 'erasure' where user_id = ${userId} and withdrawn_at is null`;
}
