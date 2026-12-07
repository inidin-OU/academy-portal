/** The jobs on a single instance's organisation, LTI keys and organisation sign-ups. */
import { ToolKeys } from "../../lti/keys.js";
import { z } from "zod";
import { SignupRequest } from "@academy/contracts";
import { type Sql } from "../../db/client.js";
import { sendLink } from "../../auth/invitations.js";
import { createOrganisation, organisationCount } from "../../modules/identity/organisations.js";
import {
  dropExpiredSignups,
  newSignupToken,
  openClaimedSignup,
  signupMail,
  signupTokenHash,
  type ClaimedSignup,
  type SignupHeld,
} from "../../modules/identity/signups.js";
import { releaseBetaCode } from "../../auth/beta-codes.js";
import { operatorSettings } from "../../operator/operator.js";

import { Handler, JobRefused, ReasonText, refusedAs } from "./common.js";

const SignupJob = z.object({ signupId: z.uuid() }).strict();
/** A claimed request older than this was left behind by a stopped process (the console shows it as stuck). */
const STUCK = "10 minutes";

/** Why a sign-up job found no request it may act on. */
async function signupNotOpen(sql: Sql, signupId: string, activating = false): Promise<JobRefused> {
  const [s] = await sql<{ claimed: boolean; stuck: boolean; expired: boolean }[]>`
    select claimed_at is not null as claimed, claimed_at < now() - ${STUCK}::interval as stuck, expires_at <= now() as expired
    from organisation_signups where id = ${signupId}`;
  if (!s)
    return new JobRefused("signup_gone", "this sign-up is no longer there: it was confirmed, rejected or expired");
  if (s.claimed) {
    return s.stuck
      ? new JobRefused(
          "signup_stuck",
          "this sign-up was claimed but its organisation was not finished; reject it and let the person sign up again",
        )
      : new JobRefused("signup_in_progress", "this sign-up is being confirmed right now");
  }
  if (activating && s.expired) return new JobRefused("signup_expired", "this sign-up expired; extend it first");
  return new JobRefused("signup_gone", "this sign-up is no longer there");
}

export const signupJobs = {
  /**
   * Creates a single instance's one organisation with its owner, a global administrator, who gets an
   * invitation to set a password (ADR 0269): nobody signs up there. Where the platform runs as a
   * service, organisations sign up themselves and accept the operator's terms as they do; the
   * console makes none there.
   */
  /**
   * A new LTI signing key of the tool: asked for in the console by
   * a named staff member, written to the platform's audit log; the old keys stay in the JWKS.
   */
  async lti_tool_key_rotate(job, { sql, kms }, log) {
    z.object({})
      .strict()
      .parse(job.payload ?? {});
    if (!kms) throw new JobRefused("kms_missing", "this portal has no key service for the tool's keys");
    const { kid, previous } = await new ToolKeys(sql, kms).rotate();
    await log.platform("lti_tool_key_rotated", `lti-key:${kid}`, { previous });
    return { kid, previous };
  },
  async organisation_create(job, { sql, mailer, config, directory, identities }, log) {
    const p = z
      .object({
        name: SignupRequest.shape.tenantName,
        slug: SignupRequest.shape.tenantSlug,
        ownerName: SignupRequest.shape.ownerName,
        ownerEmail: SignupRequest.shape.ownerEmail,
        locale: SignupRequest.shape.locale,
      })
      .strict()
      .parse(job.payload);
    if ((await operatorSettings(sql)).operationMode !== "single") {
      throw new JobRefused(
        "organisations_sign_up_themselves",
        "organisations sign up themselves where the platform runs as a service",
      );
    }
    if ((await organisationCount(sql)) > 0) {
      throw new JobRefused("single_instance_organisation_exists", "a single instance has its one organisation already");
    }
    const { tenantId, user } = await createOrganisation(
      { sql, config, directory, identities },
      {
        slug: p.slug,
        name: p.name,
        kind: "business",
        region: directory.self.region,
        ownerEmail: p.ownerEmail,
        ownerName: p.ownerName,
        locale: p.locale ?? null,
        acceptTerms: false,
        ownerAdult: false,
        passwordHash: null,
      },
    );
    const invited = await sendLink({ sql, mailer, config }, "invite", {
      tenantId,
      userId: user.id,
      locale: p.locale ?? null,
    });
    await log.org(tenantId, "organisation_created", `tenant:${tenantId}`, { slug: p.slug, owner: user.email });
    return { tenantId, slug: p.slug, ownerUserId: user.id, invited };
  },

  /**
   * An organisation's sign-up whose email didn't arrive (ADR 0453): the platform team sends the link
   * again, gives it more time, activates it after checking the person, or rejects it. The payloads
   * name the request only; its token, its hashes and the password never leave the portal.
   */
  async organisation_signup_resend(job, { sql, mailer, config, directory }, log) {
    const { signupId } = SignupJob.parse(job.payload);
    // A new token (the old link stops working) and 24 hours from now, in one with the mail: should it
    // not go out, nothing changed and the old link still works.
    const token = newSignupToken(directory.self.id);
    const sent = await sql.begin(async (tx) => {
      const [s] = await tx<{ email: string; request: SignupHeld; expiresAt: Date }[]>`
        update organisation_signups set token_hash = ${signupTokenHash(token)}, expires_at = greatest(expires_at, now() + interval '24 hours')
        where id = ${signupId} and claimed_at is null returning email, request, expires_at`;
      if (!s) return null;
      try {
        await mailer.send(signupMail(config, s.email, s.request, token));
      } catch {
        throw new JobRefused(
          "mail_failed",
          "the confirmation email could not be sent; nothing changed and the earlier link still works",
        );
      }
      return s;
    });
    if (!sent) throw await signupNotOpen(sql, signupId);
    await log.platform("organisation_signup_resent", `organisation_signup:${signupId}`, {
      slug: sent.request.tenantSlug,
    });
    return { signupId, expiresAt: sent.expiresAt.toISOString() };
  },

  /** Seven more days, so the request doesn't vanish while support sorts things out. */
  async organisation_signup_extend(job, { sql }, log) {
    const { signupId } = SignupJob.parse(job.payload);
    // At least seven days from now: asked twice, it is the same.
    const [s] = await sql<{ expiresAt: Date; slug: string }[]>`
      update organisation_signups set expires_at = greatest(expires_at, now() + interval '7 days')
      where id = ${signupId} and claimed_at is null returning expires_at, request->>'tenantSlug' as slug`;
    if (!s) throw await signupNotOpen(sql, signupId);
    await log.platform("organisation_signup_extended", `organisation_signup:${signupId}`, {
      slug: s.slug,
      expiresAt: s.expiresAt.toISOString(),
    });
    return { signupId, expiresAt: s.expiresAt.toISOString() };
  },

  /**
   * Makes the organisation without the email's link, by the link's own path: claimed once (a request
   * claimed or expired can't be activated, migration 0463), the organisation, its owner, the beta
   * code's plan and the contracts as the form accepted them. The owner's address counts as confirmed
   * by the platform team; the reason and the operator go into the new organisation's audit trail.
   * Without a password in the form, the owner gets the invitation to set one.
   */
  async organisation_signup_activate(job, deps, log) {
    const { sql, mailer, config } = deps;
    const p = SignupJob.extend({ reason: ReasonText }).strict().parse(job.payload);
    await dropExpiredSignups(sql);
    const [pending] = await sql<ClaimedSignup[]>`
      update organisation_signups set claimed_at = now() where id = ${p.signupId} and expires_at > now() and claimed_at is null
      returning id, email, request, password_hash, beta_code`;
    if (!pending) throw await signupNotOpen(sql, p.signupId, true);
    // By the team: also a request without a code during the closed beta, which its note says (ADR 0401).
    const { tenantId, user, byTeam } = await refusedAs(() => openClaimedSignup(deps, pending, true));
    await log.org(tenantId, "organisation_signup_activated", `tenant:${tenantId}`, {
      signupId: p.signupId,
      slug: pending.request.tenantSlug,
      owner: user.email,
      reason: p.reason,
      ...byTeam,
    });
    const invited = pending.passwordHash
      ? false
      : await sendLink({ sql, mailer, config }, "invite", {
          tenantId,
          userId: user.id,
          locale: pending.request.locale ?? null,
        });
    return {
      signupId: p.signupId,
      tenantId,
      slug: pending.request.tenantSlug,
      ownerUserId: user.id,
      password: !!pending.passwordHash,
      invited,
    };
  },

  /** The request goes and its beta code comes back, as when it expires. */
  async organisation_signup_reject(job, { sql }, log) {
    const { signupId } = SignupJob.parse(job.payload);
    // One claimed a moment ago is being made into its organisation: left alone. One claimed long ago is
    // stuck (the process stopped in between) and may go; its code stays spent if it opened an organisation.
    const [s] = await sql<{ betaCode: string | null; slug: string }[]>`
      delete from organisation_signups where id = ${signupId} and (claimed_at is null or claimed_at < now() - ${STUCK}::interval)
      returning beta_code, request->>'tenantSlug' as slug`;
    if (!s) throw await signupNotOpen(sql, signupId);
    if (s.betaCode) await releaseBetaCode(sql, s.betaCode, { unlessOpened: true });
    await log.platform("organisation_signup_rejected", `organisation_signup:${signupId}`, {
      slug: s.slug,
      betaCodeReleased: !!s.betaCode,
    });
    return { signupId, deleted: true };
  },
} satisfies Record<string, Handler>;
