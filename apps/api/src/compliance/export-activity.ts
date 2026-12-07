/**
 * Live sessions, sign-in and memberships in a person's data export: what they did in live sessions, how they
 * sign in, and the badges, courses, LMS accounts and hubs they have.
 */
import { PLATFORM_ACCOUNT, q, type ExportContext } from "./export-common.js";

/** The `live` part of the export. */
export async function liveOf({ tx, tenantId, userId, keyring }: ExportContext) {
  return {
    sessions: await q(
      tx`select session_id, role, joined_at, removed_at from live_participants where user_id = ${userId}`,
    ),
    registrations: await q(
      tx`select session_id, source, status, created_at, cancelled_at from live_registrations where user_id = ${userId}`,
    ),
    waitlist: await q(
      tx`select session_id,source,state,queued_at,offered_until,time_zone from live_waitlist where user_id=${userId}`,
    ),
    questions: await q(
      tx`select session_id, text, status, answer, created_at from live_questions where author_id = ${userId}`,
    ),
    chat: await q(tx`select session_id, text, created_at from live_chat_messages where user_id = ${userId}`),
    // My choices about being recorded, with the words' version and the period shown (ADR 0309).
    recordingConsents: await q(
      tx`select session_id, decision, text_version, keep_days, scope, locale, decided_at, in_recording, ended_at from live_recording_consents where user_id = ${userId} order by decided_at`,
    ),
    // What I said while captions were on.
    transcript: await Promise.all(
      (
        await tx<{ sessionId: string; text: string; spokenAt: Date }[]>`
          select session_id, text, spoken_at from live_transcript where speaker_id = ${userId} order by spoken_at
        `
      ).map(async (l) => ({
        ...l,
        text: await keyring.decryptOr(tx, tenantId, "live_transcript.text", l.text, "[encrypted; key unavailable]"),
      })),
    ),
  };
}

/** The `signIn` part of the export. */
export async function signInOf({ tx, userId, platformAccount }: ExportContext) {
  return {
    // Password, two-step sign-in, passkeys and connected accounts belong to the person's account;
    // a free learner's platform account is not the organisation's to export (ADR 0313).
    ...(platformAccount
      ? { account: PLATFORM_ACCOUNT }
      : ((
          await tx<{ summary: Record<string, unknown> | null }[]>`select account_sign_in_summary(${userId}) as summary`
        )[0]?.summary ?? { hasPassword: false })),
    accessTokens: await q(
      tx`select name, prefix, created_at, last_used_at, expires_at, revoked_at from access_tokens where user_id = ${userId}`,
    ),
    // The learning app on my devices (ADR 0363): what each device said it is, when it was paired and last seen.
    // A free learner's devices belong to the platform account, like the rest of the sign-in (ADR 0313).
    ...(platformAccount
      ? {}
      : {
          pairedDevices: await q(
            tx`select d.name, d.platform, d.app_version, d.created_at, d.last_seen_at, d.revoked_at, p.endpoint as push_endpoint, p.created_at as push_since from app_devices d left join app_device_push p on p.device_id = d.id where d.user_id = ${userId}`,
          ),
        }),
  };
}

/** The `badges`, `courses`, `lms` and `collaboration` parts of the export. */
export async function membershipsOf({ tx, userId }: ExportContext) {
  return {
    badges: await q(tx`select id, course_id, credential, issued_at, revoked_at from badges where user_id = ${userId}`),
    courses: {
      classes: await q(
        tx`select c.name, m.role, m.added_at from class_members m join classes c on c.id = m.class_id where m.user_id = ${userId}`,
      ),
      teams: await q(
        tx`select t.name, m.source, m.added_at from team_members m join teams t on t.id = m.team_id where m.user_id = ${userId}`,
      ),
      trainings: await q(tx`
        select coalesce(c.title, q.course_title) as course, q.kind, r.status, r.opened_at, r.due_at, r.completed_at, r.score, r.passed, r.valid_until, r.evidence_kind, r.evidence_id
        from training_records r join training_requirements q on q.id = r.requirement_id left join courses c on c.id = q.course_id
        where r.user_id = ${userId} order by r.opened_at
      `),
      enrollments: await q(
        tx`select course_id, source, status, due_at, created_at from course_enrollments where user_id = ${userId}`,
      ),
      courseOffers:
        await q(tx`select p.id,o.snapshot,p.status,p.subscription_status,p.access_until,p.cancel_at_period_end,p.created_at
        from course_offer_purchases p join course_offers o on o.id = p.offer_id where p.user_id = ${userId}`),
      courseOfferPayments: await q(tx`select x.amount_cents,x.currency,x.paid_at,x.period_start,x.period_end,x.refunded
        from course_offer_payments x join course_offer_purchases p on p.id = x.purchase_id where p.user_id = ${userId}`),
      ratings: await q(
        tx`select course_id, stars, comment, created_at, updated_at from course_ratings where user_id = ${userId}`,
      ),
      evaluationInvitations: await q(
        tx`select campaign_id, submitted from evaluation_invitations where user_id = ${userId}`,
      ),
      orders: await q(
        tx`select id, course_id, live_session_id, amount_cents, currency, status, customer_email, created_at, paid_at, refunded_at from orders where user_id = ${userId}`,
      ),
    },
    lms: {
      accounts: await q(
        tx`select p.name as platform, p.issuer, l.sub from lti_users l join lti_platforms p on p.id = l.platform_id where l.user_id = ${userId}`,
      ),
    },
    collaboration: {
      hubs: await q(
        tx`select h.name, m.role, m.added_at from hub_members m join hubs h on h.id = m.hub_id where m.user_id = ${userId}`,
      ),
    },
  };
}
