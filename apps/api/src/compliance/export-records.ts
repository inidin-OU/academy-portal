/**
 * The organisation's records about a person in their data export: attendance and external trainings, consents
 * and rights, learning standards, and management. Each part returns its keys in the order the export shows them.
 */
import { q, type ExportContext } from "./export-common.js";

/** Attendance at live sessions and the external trainings with their history. */
export async function trainingRecordsOf({ tx, userId }: ExportContext) {
  return {
    attendance: {
      observations: await q(
        tx`select session_id,room_sid,participant_sid,kind,occurred_at,received_at from live_attendance_events where user_id=${userId}`,
      ),
      confirmations: await q(tx`select * from live_attendance_marks where user_id=${userId}`),
      history: await q(tx`select * from live_attendance_history where user_id=${userId} order by created_at,revision`),
      bookings: await q(tx`select * from live_attendance_bookings where user_id=${userId}`),
    },
    externalTrainings: await q(tx`select id, title, provider, completed_on, valid_until, passed, score, status, kind,
      source, external_id, file_name, file_bytes, created_by, created_at, reviewed_by, reviewed_at, reason,
      case when file_name is null then null else '/v1/external-trainings/' || id || '/file' end as file_download
      from external_trainings where user_id = ${userId} order by created_at, id`),
    externalTrainingEvents:
      await q(tx`select v.id, v.evidence_id, v.actor_id, v.action, v.reason, v.record_id, v.created_at
      from external_training_events v join external_trainings e on e.id = v.evidence_id where e.user_id = ${userId} order by v.seq`),
  };
}

/** The consents and their records (ADR 0293), and the person's restriction or objection. */
export async function rightsOf({ tx, userId }: ExportContext) {
  return {
    consents: await q(
      tx`select kind, text_version, text_hash, locale, given_at, given_via, withdrawn_at, withdrawn_via from person_consents where user_id = ${userId} order by given_at`,
    ),
    rights:
      (
        await q(
          tx`select r.restricted_at, r.restriction_ground, r.restriction_purposes, r.profiling_objected_at from users u join person_rights r on r.account_id = u.account_id where u.id = ${userId}`,
        )
      )[0] ?? null,
    // The organisation's decisions on the restriction (ADR 0297): exceptions and liftings, with their reasons.
    restrictionExceptions: await q(
      tx`select e.purpose, e.basis, e.reason, e.created_at, e.ended_at from person_restriction_exceptions e join users u on u.account_id = e.account_id and u.tenant_id = e.tenant_id where u.id = ${userId} order by e.created_at`,
    ),
    restrictionLifts: await q(
      tx`select l.reason, l.announced_at, l.effective_at, l.cancelled_at from person_restriction_lifts l join users u on u.account_id = l.account_id and u.tenant_id = l.tenant_id where u.id = ${userId} order by l.announced_at`,
    ),
    // Video providers always allowed and voice notices seen in this membership (ADR 0292).
    privacyChoices:
      (
        (await q(tx`select privacy_choices from users where id = ${userId}`))[0] as
          { privacyChoices?: unknown } | undefined
      )?.privacyChoices ?? {},
  };
}

/** Learning packages and LTI tools: registrations, statements, states, subjects and attempts. */
export async function learningStandardsOf({ tx, userId }: ExportContext) {
  return {
    registrations: await q(tx`select * from package_registrations where user_id=${userId}`),
    statements: await q(
      tx`select ps.statement,ps.stored from package_statements ps join package_sessions s on s.id=ps.session_id join package_registrations r on r.id=s.registration_id where r.user_id=${userId}`,
    ),
    states: await q(
      tx`select s.unit_id,s.state_id,s.content_type,encode(s.body,'base64') as body_base64,s.updated_at from package_states s join package_registrations r on r.id=s.registration_id where r.user_id=${userId}`,
    ),
    subjects: await q(tx`select id,tool_id from lti_subjects where user_id=${userId}`),
    attempts: await q(
      tx`select id,tool_id,learning_object_id,course_version_id,launched_at,score,activity_progress,grading_progress,score_timestamp,completed_at,created_at from lti_resource_attempts where user_id=${userId}`,
    ),
  };
}

/** Job profiles, skill assessments, reports, employment changes and the person's links to chat and calendar tools. */
export async function managementOf({ tx, userId }: ExportContext) {
  return {
    jobProfiles: await q(tx`select a.profile_id,p.name,p.description,p.active,p.revision,a.assigned_by,a.assigned_at,
        (select json_agg(json_build_object('skillId',t.skill_id,'level',t.level) order by t.skill_id) from job_profile_targets t where t.profile_id=p.id) as targets
        from job_profile_assignments a join job_profiles p on p.id=a.profile_id where a.user_id = ${userId}`),
    skillAssessments:
      await q(tx`select id,skill_id,level,reason,assessor_id,created_at,valid_until,withdrawn_at,withdrawn_by,withdrawal_reason
        from skill_assessments where user_id = ${userId} order by seq`),
    reportSubscriptions: await q(
      tx`select id, name, report, cadence, enabled, next_run_at, last_sent_at, last_error from training_report_subscriptions where user_id = ${userId}`,
    ),
    reportDeliveries:
      await q(tx`select d.subscription_id, d.scheduled_for, d.attempts, d.sent_at from training_report_deliveries d
        join training_report_subscriptions s on s.id = d.subscription_id where s.user_id = ${userId}`),
    reportDefinitions: await q(
      tx`select id, name, spec, shared, cadence, recipient_ids, next_run_at, last_sent_at, last_error from report_definitions where owner_id = ${userId}`,
    ),
    reportsReceived: await q(
      tx`select id, name, cadence from report_definitions where ${userId} = any(recipient_ids) and owner_id <> ${userId}`,
    ),
    employmentChanges: await q(
      tx`select field, old_value, new_value, changed_at from employment_changes where user_id = ${userId} order by id`,
    ),
    ruleRuns: await q(
      tx`select rule_id, outcome, details, created_at from automation_rule_runs where user_id = ${userId} order by created_at`,
    ),
    slackMember: await q(tx`select slack_user_id, matched_at from slack_members where user_id = ${userId}`),
    teamsMember: await q(tx`select aad_object_id, seen_at from teams_members where user_id = ${userId}`),
    calendarFeed: await q(tx`select created_at, last_read_at from calendar_feeds where user_id = ${userId}`),
    outlookEntries: await q(tx`select uid, updated_at from outlook_events where user_id = ${userId}`),
    botChats: await q(tx`select channel, conversation_id, last_at from bot_conversations where user_id = ${userId}`),
    deliveryPreference: await q(tx`select channel from delivery_preferences where user_id = ${userId}`),
    teamLeadership: await q(tx`select team_id, kind from team_leads where user_id = ${userId}`),
    notifications: await q(
      tx`select record_id, kind, bucket, sent_at from training_manager_notifications where recipient_id = ${userId}`,
    ),
    digests: await q(tx`select week, sent_at from manager_digests where user_id = ${userId}`),
  };
}
