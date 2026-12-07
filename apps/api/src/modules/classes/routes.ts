/**
 * The class routes: classes and their members, assigning courses, inviting many people at once and one student at a
 * glance. The route groups live in their own files; the bulk invitation stays here, as it uses the age area's
 * functions, which only the files listed in .oxlintrc.json may import from that area's routes.
 */
import type { AgeGroup, EngagementKind, OrganisationKind } from "@academy/contracts";
import { ageOptions, engagementOptions, importedAge, importedEngagement, setByOrganisation } from "../age/routes.js";
import { isMinor } from "../../policy/learner.js";
import { reserveInvites } from "../../auth/invite-quota.js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { BulkInviteRequest, BulkInviteRow, type BulkInviteResult, type Role, type Locale } from "@academy/contracts";
import { isUniqueViolation, withTenant } from "../../db/client.js";
import { notFound, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { can, mayChangeRoles, type Claims } from "../../auth/plugin.js";
import type { UserRow } from "../../auth/session.js";
import { sendLink } from "../../auth/invitations.js";
import { audit } from "../../compliance/audit.js";
import { registerAssignRoutes } from "./assign-routes.js";
import { registerClassMemberRoutes } from "./member-routes.js";
import { registerClassRoutes } from "./class-routes.js";
import { openClasses, type ClassContext, type ClassDeps } from "./context.js";
import { registerStudentRoutes } from "./student-routes.js";

export { assignToClass } from "./assignments.js";
export { addClassMembers, createClass } from "./class-store.js";
export { progressFor } from "./shared.js";

/** Role names from spreadsheets made before combinable roles. */
const LEGACY_ROLES: Record<string, string> = {
  learner: "student",
  instructor: "trainer",
  teacher: "trainer",
  admin: "org_admin",
  owner: "org_admin",
};

/** The class routes: classes, members, course assignments, students, then the bulk invite. */
export async function classRoutes(app: FastifyInstance, deps: ClassDeps) {
  const c = openClasses(app, deps);

  // ── Classes ──────────────────────────────────────────────────────────────
  registerClassRoutes(c);
  registerClassMemberRoutes(c);

  // ── Assigning courses ────────────────────────────────────────────────────
  registerAssignRoutes(c);

  // ── Bulk invitations ─────────────────────────────────────────────────────
  registerBulkInviteRoute(c);

  // ── One student at a glance ──────────────────────────────────────────────
  registerStudentRoutes(c);
}

function registerBulkInviteRoute(c: ClassContext) {
  const { app, admins } = c;
  /**
   * Invites many people at once (from a CSV/Excel sheet the web app reads). With dryRun
   * (the default) nothing changes: each row says what would happen, for a preview.
   */
  app.post("/v1/users/bulk-invite", admins, async (req) => {
    const body = parseBody(BulkInviteRequest, req.body);
    return bulkInvite(c, req.user, body);
  });
}

type ResultRow = BulkInviteResult["rows"][number];

/** A row that passed the checks: who, with which roles, and whether they are here already. */
interface Planned {
  line: number;
  name: string;
  email: string;
  roles: Role[];
  existingId?: string;
  ageGroup: AgeGroup | null;
  engagement: EngagementKind | null;
}

/** One bulk invitation: who sends it and what they sent. */
interface Run {
  user: Claims;
  body: BulkInviteRequest;
}

async function bulkInvite(c: ClassContext, user: Claims, body: BulkInviteRequest) {
  const { sql, redis, config } = c;
  const tenantId = user.tid;
  const out: BulkInviteResult["rows"] = [];

  const existing = await withTenant(sql, { tenantId }, async (tx) => {
    if (body.classId) {
      const [klass] = await tx`select id from classes where id = ${body.classId}`;
      if (!klass) throw notFound("class");
    }
    const rows = await tx<
      { id: string; email: string; erasedAt: Date | null }[]
    >`select id, email, erased_at from users`;
    return new Map(rows.filter((r) => !r.erasedAt).map((r) => [r.email, r.id]));
  });

  // Check every row first.
  const seen = new Set<string>();
  const plan: Planned[] = [];
  // Age groups and statuses this kind of organisation has (ADR 0216).
  const [t] = await sql<{ kind: OrganisationKind }[]>`select kind from tenants where id = ${tenantId}`;
  const kind = t?.kind ?? "business";
  const allowedAges = await ageOptions(sql, kind);
  const allowedStatus = new Set((await engagementOptions(sql, kind)).map((e) => e.key));
  const checks: RowChecks = { user, existing, allowedAges, allowedStatus, seen };
  body.rows.forEach((raw, i) => {
    const checked = checkRow(raw, i + 1, checks);
    if ("planned" in checked) plan.push(checked.planned);
    else out.push(checked.row);
  });

  // All or none: a new organisation's daily invitations either cover the list or nothing is sent.
  if (!body.dryRun) await reserveInvites({ sql, redis, config }, tenantId, plan.filter((p) => !p.existingId).length);
  for (const p of plan) {
    if (body.dryRun) {
      out.push({
        line: p.line,
        name: p.name,
        email: p.email,
        outcome: p.existingId ? "existing" : "invite",
        ...about(p),
      });
      continue;
    }
    out.push(await applyRow(c, { user, body }, p));
  }

  out.sort((a, b) => a.line - b.line);
  const summary = {
    invite: out.filter((r) => r.outcome === "invite" || r.outcome === "invited" || r.outcome === "mail_failed").length,
    existing: out.filter((r) => r.outcome === "existing" || r.outcome === "added_to_class").length,
    invalid: out.filter((r) => r.outcome === "invalid" || r.outcome === "duplicate").length,
  };
  if (!body.dryRun) {
    await withTenant(sql, { tenantId }, (tx) =>
      audit(tx, {
        tenantId,
        actorId: user.sub,
        action: "users.bulk_invited",
        target: `tenant:${tenantId}`,
        details: { ...summary, classId: body.classId ?? null },
      }),
    );
  }
  return { rows: out, summary } satisfies BulkInviteResult;
}

/** What each row is checked against; `seen` collects the emails planned so far. */
interface RowChecks {
  user: Claims;
  existing: Map<string, string>;
  allowedAges: AgeGroup[];
  allowedStatus: Set<EngagementKind>;
  seen: Set<string>;
}

/** Checks one row of the sheet: either what to do with it, or the result that leaves it out. */
function checkRow(
  raw: BulkInviteRequest["rows"][number],
  line: number,
  { user, existing, allowedAges, allowedStatus, seen }: RowChecks,
): { planned: Planned } | { row: ResultRow } {
  // Several roles in one cell: "trainer; mentor". Names from before combinable roles still work.
  const roles = raw.role?.trim()
    ? raw.role
        .split(/[;|/+]/)
        .map((r) => r.trim().toLowerCase())
        .filter(Boolean)
        .map((r) => LEGACY_ROLES[r] ?? r)
    : undefined;
  const parsed = BulkInviteRow.safeParse({ name: raw.name, email: raw.email, roles });
  const email = raw.email.trim().toLowerCase();
  if (!parsed.success) {
    // The spreadsheet column is "role", even when it holds several.
    const path = String(parsed.error.issues[0]?.path[0] ?? "row");
    const field = path === "roles" ? "role" : path;
    return { row: { line, name: raw.name.trim(), email, outcome: "invalid", problem: field } };
  }
  if (!z.email().safeParse(email).success) {
    return { row: { line, name: parsed.data.name, email, outcome: "invalid", problem: "email" } };
  }
  // Global administrator, accounting and HR only from a global administrator (ADR 0135).
  if (!mayChangeRoles(user, [], parsed.data.roles)) {
    return { row: { line, name: parsed.data.name, email, outcome: "invalid", problem: "role" } };
  }
  const ageGroup = importedAge(raw.ageGroup);
  if (ageGroup === "invalid" || (ageGroup && !allowedAges.includes(ageGroup))) {
    return { row: { line, name: parsed.data.name, email, outcome: "invalid", problem: "ageGroup" } };
  }
  const engagement = importedEngagement(raw.status);
  if (engagement === "invalid" || (engagement && !allowedStatus.has(engagement))) {
    return { row: { line, name: parsed.data.name, email, outcome: "invalid", problem: "status" } };
  }
  if (seen.has(email)) {
    return { row: { line, name: parsed.data.name, email, outcome: "duplicate" } };
  }
  seen.add(email);
  return {
    planned: {
      line,
      name: parsed.data.name,
      email,
      roles: parsed.data.roles,
      existingId: existing.get(email),
      ageGroup,
      engagement,
    },
  };
}

const about = (p: Planned) => ({
  ...(p.ageGroup ? { ageGroup: p.ageGroup, minor: isMinor(p.ageGroup) } : {}),
  ...(p.engagement ? { engagement: p.engagement } : {}),
});

/** Carries out one checked row: an existing person gets the list's details (and the class), a new one is invited. */
async function applyRow(c: ClassContext, { user, body }: Run, p: Planned): Promise<ResultRow> {
  const { sql, identities, directory, mail } = c;
  const tenantId = user.tid;
  // What the list gives is set; what it leaves out stays as it is.
  const setAge = async (userId: string) => {
    try {
      await setByOrganisation(
        sql,
        userId,
        { ageGroup: p.ageGroup, engagement: p.engagement },
        { actorId: user.sub, source: "import" },
      );
      return true;
    } catch {
      return false;
    }
  };
  if (p.existingId) {
    if (!(await setAge(p.existingId))) {
      return { line: p.line, name: p.name, email: p.email, outcome: "invalid", problem: "status" };
    }
    if (body.classId) {
      await withTenant(
        sql,
        { tenantId },
        (tx) => tx`
            insert into class_members (tenant_id, class_id, user_id) values (${tenantId}, ${body.classId!}, ${p.existingId!})
            on conflict do nothing
          `,
      );
    }
    return { line: p.line, name: p.name, email: p.email, outcome: body.classId ? "added_to_class" : "existing" };
  }
  let created: UserRow;
  try {
    created = await createUser(c, { user, body }, p);
  } catch (err) {
    // Someone with this email was added since the check.
    if (isUniqueViolation(err)) {
      return { line: p.line, name: p.name, email: p.email, outcome: "existing" };
    }
    throw err;
  }
  await identities.add(p.email, { tenantId, userId: created.id, cellId: directory.self.id });
  await setAge(created.id);
  const sent = await sendLink(mail, "invite", {
    tenantId,
    userId: created.id,
    locale: (body.locale ?? null) as Locale | null,
    inviter: user.name,
  });
  return { line: p.line, name: p.name, email: p.email, outcome: sent ? "invited" : "mail_failed", ...about(p) };
}

/** Makes the new person, and puts them in the class when the list names one. */
async function createUser(c: ClassContext, { user, body }: Run, p: Planned): Promise<UserRow> {
  const tenantId = user.tid;
  return withTenant(c.sql, { tenantId }, async (tx) => {
    const [u] = await tx<UserRow[]>`
      insert into users (tenant_id, email, name, roles, account_id)
      values (${tenantId}, ${p.email}, ${p.name}, ${p.roles}, link_org_account(${tenantId}, ${p.email}, ${p.name}, ${body.locale ?? null})) returning *
    `;
    await appendEvent(
      tx,
      tenantId,
      "user.created",
      { userId: u!.id, email: p.email, roles: p.roles },
      `users/${u!.id}`,
    );
    // Trainers and administrators join the class as its teachers.
    if (body.classId) {
      const classRole = can(p, "teach") ? "teacher" : "learner";
      await tx`insert into class_members (tenant_id, class_id, user_id, role) values (${tenantId}, ${body.classId}, ${u!.id}, ${classRole})`;
    }
    return u!;
  });
}
