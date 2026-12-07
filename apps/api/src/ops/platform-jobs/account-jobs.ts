/** The jobs on platform accounts, people and the platform's own files: restrictions, sessions, sign-in, support, lab. */
import { FileNotTaken, KitSourceFileJob, takeKitFile } from "../../kits/files.js";
import { personalAcademy } from "../../commons/academy.js";
import { coursesBehindJob, moveCoursesJob } from "../../labs/environments/moves.js";
import { orgImageFindingsJob } from "../../modules/labs/org-image-findings.js";
import { z } from "zod";
import { MaterialLinkLookup } from "@academy/contracts";
import { revokeAccount, revokeTokens } from "../../auth/plugin.js";
import { clearLimit } from "../../auth/ratelimit.js";
import { sendAccountLink, sendLink } from "../../auth/invitations.js";
import { dropAccountIfUnused, eraseMembership } from "../../compliance/erase.js";
import { lookupMaterialLink, storeMaterialPicture } from "../../modules/creative/material-pictures.js";
import { deleteOldOwnProjects } from "../../modules/labs/own-projects.js";
import { playthroughStartJob } from "../../modules/labs/playthroughs.js";
import { EXCEPTION_BASES, RESTRICTION_PURPOSES } from "@academy/contracts";
import {
  announceLift,
  cancelLift,
  controllerView,
  endException,
  grantException,
} from "../../compliance/restriction.js";
import { eraseOrganisation } from "../../modules/organisation/erasure.js";
import { logErasure, missingErasures } from "../../compliance/erasure-log.js";

import {
  Handler,
  Instruction,
  JobRefused,
  Membership,
  Person,
  ReasonText,
  Ticket,
  instructed,
  instructionDetails,
  logPerson,
  membershipsOf,
  noticeFailed,
  personOf,
  platformAccount,
  refusedAs,
  tellAdmins,
  tellPerson,
  withoutInfo,
} from "./common.js";

export const accountJobs = {
  /** An exception under Art. 18(2) for one purpose of a platform account's restriction; the person is emailed. */
  async person_restriction_exception(job, { sql, mailer, config }, log) {
    const p = z
      .object({
        accountId: z.uuid(),
        purpose: z.enum(RESTRICTION_PURPOSES),
        basis: z.enum(EXCEPTION_BASES),
        reason: ReasonText,
      })
      .strict()
      .parse(job.payload);
    const accountId = await platformAccount(sql, p.accountId);
    const exceptionId = await refusedAs(() =>
      grantException(
        { sql, mailer, webUrl: config.webUrl },
        {
          accountId,
          tenantId: null,
          purpose: p.purpose,
          basis: p.basis,
          reason: p.reason,
          by: { operator: job.requestedBy },
        },
      ),
    );
    await log.platform("person_restriction_exception_granted", `account:${accountId}`, {
      exceptionId,
      purpose: p.purpose,
      basis: p.basis,
      reason: p.reason,
    });
    return { exceptionId, restriction: await controllerView(sql, accountId, null) };
  },

  /** Ends such an exception: the purpose is restricted again at once. */
  async person_restriction_exception_end(job, { sql }, log) {
    const p = z.object({ accountId: z.uuid(), exceptionId: z.uuid() }).strict().parse(job.payload);
    const accountId = await platformAccount(sql, p.accountId);
    await refusedAs(() =>
      endException(sql, { accountId, tenantId: null, exceptionId: p.exceptionId, by: { operator: job.requestedBy } }),
    );
    await log.platform("person_restriction_exception_ended", `account:${accountId}`, { exceptionId: p.exceptionId });
    return { restriction: await controllerView(sql, accountId, null) };
  },

  /** Lifts a platform account's restriction (Art. 18(3)): the person is emailed first, it counts after the notice period. */
  async person_restriction_lift(job, { sql, mailer, config }, log) {
    const p = z.object({ accountId: z.uuid(), reason: ReasonText }).strict().parse(job.payload);
    const accountId = await platformAccount(sql, p.accountId);
    const lift = await refusedAs(() =>
      announceLift(
        { sql, mailer, webUrl: config.webUrl },
        { accountId, tenantId: null, reason: p.reason, by: { operator: job.requestedBy } },
      ),
    );
    await log.platform("person_restriction_lift_announced", `account:${accountId}`, {
      liftId: lift.id,
      effectiveAt: lift.effectiveAt,
      reason: p.reason,
    });
    return { lift };
  },

  /** Takes back the platform's announced lifting. */
  async person_restriction_lift_cancel(job, { sql }, log) {
    const p = z.object({ accountId: z.uuid() }).strict().parse(job.payload);
    const accountId = await platformAccount(sql, p.accountId);
    await refusedAs(() => cancelLift(sql, { accountId, tenantId: null, by: { operator: job.requestedBy } }));
    await log.platform("person_restriction_lift_cancelled", `account:${accountId}`, {});
    return { restriction: await controllerView(sql, accountId, null) };
  },

  /** Ends every session of the person, in every organisation of their account (lost device, misuse). */
  async sign_out(job, deps, log) {
    const { sql, redis } = deps;
    const who = Person.parse(job.payload);
    const p = await personOf(sql, who);
    const instruction = await instructed(sql, p, "instruction" in who ? who.instruction : undefined);
    if (p.userId) await revokeTokens(redis, p.userId);
    if (p.accountId) {
      await revokeAccount(redis, p.accountId);
      for (const m of await membershipsOf(sql, p.accountId)) await revokeTokens(redis, m.id);
    }
    await logPerson(log, p, "signed_out_everywhere", instruction);
    await tellAdmins(deps, p, "signed_out", instruction);
    // Signing out protects (a lost device): it never waits for the email, which is best effort.
    return { signedOut: true, told: await tellPerson(deps, p, "signed_out", who.ticket) };
  },

  /**
   * For someone who lost their phone and their recovery codes: TOTP and recovery codes off, then
   * everyone signs in again. The person is emailed in the same transaction (ADR 0305): if the email
   * can't go out, nothing is reset.
   */
  async reset_two_factor(job, deps, log) {
    const { sql, redis } = deps;
    const who = Person.parse(job.payload);
    const p = await personOf(sql, who);
    if (!p.accountId) throw new JobRefused("no_account", "this person signs in through their learning platform");
    const instruction = await instructed(sql, p, "instruction" in who ? who.instruction : undefined);
    await sql.begin(async (tx) => {
      await tx`update accounts set totp_secret = null, totp_enabled_at = null where id = ${p.accountId}`;
      await tx`delete from recovery_codes where account_id = ${p.accountId}`;
      if (!(await tellPerson(deps, p, "two_factor_reset", who.ticket)))
        throw noticeFailed("the second step was not reset");
    });
    await revokeAccount(redis, p.accountId);
    if (p.userId) await log.org(p.tenantId!, "two_factor_reset", `user:${p.userId}`, instructionDetails(instruction));
    await log.platform("two_factor_reset", `account:${p.accountId}`);
    await tellAdmins(deps, p, "two_factor_reset", instruction);
    return { reset: true, told: true };
  },

  /**
   * A one-time link back in, emailed to the person and never returned: an invitation for a member who
   * never set up access, else a password reset; a sign-in link for an account without a password.
   */
  async access_link(job, deps, log) {
    const who = Person.parse(job.payload);
    const p = await personOf(deps.sql, who);
    if (p.erased) throw new JobRefused("erased", "this person's account was deleted");
    const instruction = await instructed(deps.sql, p, "instruction" in who ? who.instruction : undefined);
    let purpose: "invite" | "reset" | "magic";
    let emailed: boolean;
    if (p.userId && p.tenantId) {
      purpose = p.invited ? "invite" : "reset";
      emailed = await sendLink(deps, purpose, { tenantId: p.tenantId, userId: p.userId });
    } else {
      purpose = p.hasPassword ? "reset" : "magic";
      emailed = await sendAccountLink(deps, purpose, {
        id: p.accountId!,
        email: p.email,
        name: p.name,
        locale: p.locale,
      });
    }
    if (!emailed) throw new JobRefused("mail_failed", "the mail server refused the message; try again later");
    await logPerson(log, p, "access_link_emailed", instruction);
    await tellAdmins(deps, p, "access_link_emailed", instruction);
    return { purpose, emailed: true };
  },

  /** Lifts the sign-in lockout after too many attempts (password, email link, reset). */
  async unlock(job, deps, log) {
    const { sql, redis, identities } = deps;
    const who = Person.parse(job.payload);
    const p = await personOf(sql, who);
    const instruction = await instructed(sql, p, "instruction" in who ? who.instruction : undefined);
    // The person is told first (ADR 0305): no email, no unlocking.
    if (!(await tellPerson(deps, p, "sign_in_unlocked", who.ticket))) throw noticeFailed("the lockout was not lifted");
    const hash = identities.hash(p.email);
    await Promise.all(["login", "magic", "reset"].map((k) => clearLimit(redis, `${k}:${hash}`)));
    await logPerson(log, p, "sign_in_unlocked", instruction);
    await tellAdmins(deps, p, "sign_in_unlocked", instruction);
    return { unlocked: true, told: true };
  },

  /**
   * Takes someone out of an organisation as its administrators would (ADR 0023): what they made stays,
   * pseudonymised; the account goes when nothing else needs it. Memberships only: free learners
   * delete their account themselves.
   */
  async erase_person(job, deps, log) {
    const { userId, ticket, instruction: given } = Membership.parse(job.payload);
    const p = await personOf(deps.sql, { userId });
    if (p.erased) throw new JobRefused("already_erased", "this account has already been erased");
    const instruction = await instructed(deps.sql, p, given);
    // The erasure's own audit entry names no actor (refused for the last administrator); the operator is in ours.
    const erase = { ...deps, erasureLogFile: deps.config.erasureLogFile };
    const erasure = await eraseMembership(erase, p.tenantId!, userId, { id: null });
    const accountGone = p.accountId ? await dropAccountIfUnused(erase, p.accountId) : false;
    await log.org(p.tenantId!, "member_removed", `user:${userId}`, {
      email: p.email,
      ...instructionDetails(instruction),
    });
    await tellAdmins(deps, p, "membership_removed", instruction);
    // Told afterwards, best effort, at the address the person had (ADR 0305): the erasure doesn't wait for an email.
    return { erasure, accountGone, told: await tellPerson(deps, p, "membership_removed", ticket) };
  },

  /**
   * Makes a member the organisation's global administrator, on its instruction (ADR 0433): an
   * organisation whose administrators are gone (they left, or the company removed them, ADR 0432)
   * gets one again. Never a customer of its catalog, an erased or a suspended membership. The
   * person's sessions end with the change of roles (migration 0214); the administrators are told.
   */
  async set_owner(job, deps, log) {
    const {
      tenantId,
      userId,
      instruction: given,
    } = z
      .object({ tenantId: z.uuid(), userId: z.uuid(), instruction: Instruction.optional() })
      .strict()
      .parse(job.payload);
    const p = await personOf(deps.sql, { userId });
    if (p.tenantId !== tenantId || p.erased) throw new JobRefused("not_found", "no such person in the organisation");
    const [u] = await deps.sql<
      { external: boolean; suspended: boolean; roles: string[] }[]
    >`select external, suspended_at is not null as suspended, roles from users where id = ${userId}`;
    if (u!.external) throw new JobRefused("customer", "customers can't own an organisation");
    if (u!.suspended) throw new JobRefused("suspended", "this membership is suspended");
    const instruction = await instructed(deps.sql, p, given);
    if (!u!.roles.includes("global_admin"))
      await deps.sql`update users set roles = array_append(array_remove(roles, 'org_admin'), 'global_admin') where id = ${userId} and tenant_id = ${tenantId}`;
    await log.org(tenantId, "owner_set", `user:${userId}`, instructionDetails(instruction));
    return { ok: true, told: await tellAdmins(deps, p, "owner_set", instruction) };
  },

  /**
   * Erases an organisation that left and whose time to retrieve its data is over, 7–30 days
   * (ORG_DELETE_AFTER_EXPORT_DAYS) after it ended and after two notices to its global administrators
   * (ADR 0315, 0374). A verified earlier controller instruction with its organisation ticket is separate.
   * First at the providers with its keys, then its files, then its rows.
   * `replay`: the portal queued it itself after a restore (ADR 0330); it runs only for an entry of
   * the erasure log's file that the database misses, never on the payload's word.
   */
  async erase_organisation(job, deps, log) {
    const { tenantId, ticket, replay, controllerInstruction } = z
      .object({
        tenantId: z.uuid(),
        ticket: Ticket,
        replay: z.uuid().optional(),
        controllerInstruction: z
          .object({ confirmed: z.literal(true), reference: z.string().trim().min(10).max(500) })
          .strict()
          .optional(),
      })
      .strict()
      .parse(job.payload);
    if (controllerInstruction && (replay || !ticket))
      throw new JobRefused(
        "instruction_invalid",
        "an earlier instruction needs its platform ticket and cannot be a restore replay",
      );
    if (replay) {
      const entry = (await missingErasures(deps.sql, deps.config.erasureLogFile)).find(
        (e) => e.id === replay && e.kind === "organisation" && e.tenantId === tenantId,
      );
      if (!entry)
        throw new JobRefused("not_found", "the erasure log's file has no such erasure that the database misses");
      try {
        const [tenant] = await deps.sql`select 1 from tenants where id = ${tenantId}`;
        const result = tenant
          ? await refusedAs(() =>
              eraseOrganisation({ ...deps, log: withoutInfo(deps.log) }, tenantId, { replay: entry }),
            )
          : {
              erased: false,
              afterRestore: true,
              alreadyGone: true,
              erasureId: await deps.sql.begin((tx) => logErasure(tx, entry)),
            };
        await deps.sql`delete from erasure_replays where erasure_id = ${entry.id}`;
        await log.platform("organisation_erased", `tenant:${tenantId}`, result);
        return result;
      } catch (err) {
        await deps.sql`update erasure_replays set status = 'failed', attempts = attempts + 1, last_tried_at = now(),
          next_try_at = now() + least(attempts + 1, 12) * interval '5 minutes', error = ${err instanceof JobRefused ? err.code : "internal"} where erasure_id = ${entry.id}`;
        throw err;
      }
    }
    const result = await refusedAs(() =>
      eraseOrganisation(
        { ...deps, log: withoutInfo(deps.log) },
        tenantId,
        controllerInstruction ? { instruction: { ticket: ticket!, reference: controllerInstruction.reference } } : {},
      ),
    );
    // The organisation's own trail goes with it: the platform's keeps the record.
    await log.platform("organisation_erased", `tenant:${tenantId}`, {
      ...result,
      ...(ticket ? { ticket } : {}),
      ...(controllerInstruction ? { controllerInstruction } : {}),
    });
    return result;
  },

  /** A picture for the standard material list (`blob`: JPEG, PNG or WebP, at most 5 MB); set on the entry when one is named. */
  async material_picture_upload(job, { sql, store }) {
    const { entryId } = z.object({ entryId: z.uuid().optional() }).strict().parse(job.payload);
    if (!job.blob?.length) throw new JobRefused("validation_failed", "blob: the picture's bytes are missing");
    const picture = await storeMaterialPicture(store, "platform", job.blob);
    if (entryId) {
      const rows =
        await sql`update material_standard_entries set picture = ${picture}, updated_at = now() where id = ${entryId}`;
      if (!rows.count) throw new JobRefused("not_found", "no such material");
    }
    return { picture };
  },

  /** One of the platform's own files for the course factory's register (ADR 0404): read, sealed, the file deleted with the blob. */
  async kit_source_file(job, { sql, intake, kms, config }, log) {
    const input = KitSourceFileJob.parse(job.payload);
    if (!job.blob?.length) throw new JobRefused("validation_failed", "blob: the file's bytes are missing");
    if (!intake || !kms)
      throw new JobRefused("file_type_unsupported", "this portal doesn't read files for the course factory");
    try {
      const taken = await takeKitFile(
        { sql, kms, intake, maxFileBytes: config.knowledge.maxFileBytes },
        input,
        job.blob,
        job.requestedBy,
      );
      await log.platform("kit_source_file_taken", `kit_source:${taken.sourceId}`, {
        name: input.name,
        origin: input.origin,
        declaration: input.declaration ?? null,
        licenceProof: input.licenceProof ?? null,
        url: taken.url,
        topicId: input.topicId ?? null,
        replaced: taken.replaced,
      });
      return taken;
    } catch (err) {
      if (err instanceof FileNotTaken) throw new JobRefused(err.code, err.message);
      throw err;
    }
  },

  /** Reads a shop's page once: its title, its picture (kept here) and its price. */
  async material_from_link(job, { store, config, materialsProxy }) {
    const { url } = MaterialLinkLookup.strict().parse(job.payload);
    return { found: await lookupMaterialLink(store, "platform", url, config.env === "test", materialsProxy) };
  },

  /** Deletes the old own lab projects (ADR 0201) no session is using, after the operator read the report. */
  async lab_own_projects_delete(job, { sql, forgetLabProject, log: logger }, log) {
    z.object({ confirm: z.literal(true) })
      .strict()
      .parse(job.payload);
    const gone = await deleteOldOwnProjects(sql, forgetLabProject, logger);
    await log.platform("lab_own_projects.deleted", "lab_projects", gone);
    return { deleted: gone.projects, organisations: gone.organisations };
  },

  /**
   * Puts a failed video back in the media queue with fresh attempts (the console's attention list): the
   * console no longer writes the organisation's video rows itself. The media worker takes it up.
   */
  async retry_video(job, { sql }, log) {
    const { videoId } = z.object({ videoId: z.uuid() }).strict().parse(job.payload);
    const video = await sql.begin(async (tx) => {
      const [v] = await tx<
        { tenantId: string }[]
      >`update video_assets set status = 'queued', error = null, updated_at = now() where id = ${videoId} and status = 'failed' returning tenant_id`;
      if (!v) return null;
      await tx`update media_jobs set status = 'queued', attempts = 0, last_error = null, locked_until = null, run_after = now(), updated_at = now()
        where video_asset_id = ${videoId} and status = 'failed'`;
      return v;
    });
    if (!video) throw new JobRefused("not_found", "no such failed video");
    await log.org(video.tenantId, "video_retried", `video:${videoId}`);
    return { ok: true };
  },

  /** A play-through of a lab project (ADR 0192), run as the project's owner; the console reads `lab_playthroughs` for its progress. */
  playthrough_start: async (job, { sql }, log) => playthroughStartJob(sql, job.payload, log),

  /** The running lab courses behind their environment's newest version, and moving them on purpose (ADR 0517). */
  lab_courses_behind: async (job, { sql }) => coursesBehindJob(sql, job.payload),
  lab_courses_move: async (job, { sql, config }, log) =>
    moveCoursesJob(sql, job.payload, log, () => personalAcademy(sql, config.cell)),
  /** An organisation's open security findings of its own lab images, from the console's watch (ADR 0528). */
  lab_image_findings: async (job, { sql }) => orgImageFindingsJob(sql, job.payload),
} satisfies Record<string, Handler>;
