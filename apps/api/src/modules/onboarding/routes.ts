import type { FastifyInstance } from "fastify";
import {
  UpdateOnboardingRequest,
  type OnboardingGoal,
  type OnboardingState,
  type SensitiveNoticeState,
} from "@academy/contracts";
import { accountIdOf } from "../../auth/accounts.js";
import type { Claims } from "../../auth/plugin.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { personActs } from "../../compliance/consents.js";

/** The welcome wizard's state for the signed-in person. */
export async function onboardingRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const authed = { preHandler: [app.authenticate] };

  app.get("/v1/me/onboarding", authed, async (req): Promise<OnboardingState> => {
    const [row] = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<{ onboardedAt: Date | null; onboardingGoal: OnboardingGoal | null }[]>`
      select onboarded_at, onboarding_goal from users where id = ${req.user.sub}
    `,
    );
    return { done: Boolean(row?.onboardedAt), goal: row?.onboardingGoal ?? null };
  });

  app.put("/v1/me/onboarding", authed, async (req): Promise<OnboardingState> => {
    const body = parseBody(UpdateOnboardingRequest, req.body);
    const [row] = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<{ onboardedAt: Date | null; onboardingGoal: OnboardingGoal | null }[]>`
      update users set
        onboarded_at = ${body.done ? tx`coalesce(onboarded_at, now())` : null},
        onboarding_goal = ${body.goal === undefined ? tx`onboarding_goal` : body.goal}
      where id = ${req.user.sub}
      returning onboarded_at, onboarding_goal
    `,
    );
    return { done: Boolean(row?.onboardedAt), goal: row?.onboardingGoal ?? null };
  });

  /**
   * The notice not to enter sensitive information (ADR 0349): the wizard asks for it, and a small
   * dialog after sign-in until it is confirmed. Kept with the person: their account (every session
   * kind, also without an organisation), or the membership of someone an LMS created without one.
   */
  async function noticeAt(user: Claims, confirm: boolean): Promise<Date | null> {
    const accountId = await accountIdOf(sql, user);
    if (accountId) {
      const [a] = confirm
        ? await sql<
            { at: Date | null }[]
          >`update accounts set sensitive_notice_at = coalesce(sensitive_notice_at, now()) where id = ${accountId} returning sensitive_notice_at as at`
        : await sql<{ at: Date | null }[]>`select sensitive_notice_at as at from accounts where id = ${accountId}`;
      if (!a) throw new HttpError(404, "not_found", "this person was not found");
      return a.at;
    }
    if (!user.tid) throw new HttpError(404, "not_found", "this person was not found");
    const [u] = await withTenant(sql, { tenantId: user.tid }, (tx) =>
      confirm
        ? tx<
            { at: Date | null }[]
          >`update users set sensitive_notice_at = coalesce(sensitive_notice_at, now()) where id = ${user.sub} returning sensitive_notice_at as at`
        : tx<{ at: Date | null }[]>`select sensitive_notice_at as at from users where id = ${user.sub}`,
    );
    if (!u) throw new HttpError(404, "not_found", "this person was not found");
    return u.at;
  }
  const signedIn = { preHandler: [app.authenticateAccount] };
  const view = (at: Date | null): SensitiveNoticeState => ({ confirmedAt: at ? at.toISOString() : null });

  app.get("/v1/me/sensitive-notice", signedIn, async (req): Promise<SensitiveNoticeState> =>
    view(await noticeAt(req.user, false)),
  );

  /** Only the person confirms, in their own session: an agent or app with an access token can't. The first time stays. */
  app.post("/v1/me/sensitive-notice", signedIn, async (req): Promise<SensitiveNoticeState> => {
    if (!personActs(req.user))
      throw new HttpError(
        403,
        "notice_needs_person",
        "only you can confirm this notice, signed in yourself; an access token can't",
      );
    return view(await noticeAt(req.user, true));
  });
}
