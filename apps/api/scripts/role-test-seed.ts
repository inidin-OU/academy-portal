// The cast for the role tests (docs/testing/role-scenarios.md): two organisations with every role
// alone and the combinations that change what someone sees, free learners with and without Pro,
// and one free account that must replace its start password. The platform team is the admin console's, not
// seeded here. Local only (AUTH_MODE=dev), against a running API.
//
//   pnpm --filter @academy/api exec tsx --env-file-if-exists=.env scripts/role-test-seed.ts [apiUrl]
//
// Organisation accounts sign in at /login with development sign-in (organisation and email, no
// password); free learners with their email and PASSWORD below.
import { createHash, randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../src/config.js";
import { createSql, type Sql } from "../src/db/client.js";
import { hashPassword } from "../src/auth/passwords.js";

/** Every free learner's password. */
export const PASSWORD = "Rollen-Test 2026!";
/** The password the newest free account starts with and must replace. */
export const START_PASSWORD = "Start-Passwort 2026!";

/** The organisation "rollen": each role alone, then the pairs the menu treats differently. */
export const PEOPLE: { email: string; name: string; roles: string[] }[] = [
  { email: "global-admin@rollen.test", name: "Greta Global-Admin", roles: ["global_admin"] },
  { email: "admin@rollen.test", name: "Anna Admin", roles: ["org_admin"] },
  { email: "accounting@rollen.test", name: "Bernd Buchhaltung", roles: ["accounting"] },
  { email: "hr@rollen.test", name: "Hanna HR", roles: ["hr"] },
  { email: "trainer@rollen.test", name: "Tilo Trainer", roles: ["trainer"] },
  { email: "mentor@rollen.test", name: "Mara Mentorin", roles: ["mentor"] },
  { email: "mentee@rollen.test", name: "Max Mentee", roles: ["mentee"] },
  { email: "student@rollen.test", name: "Sina Student", roles: ["student"] },
  { email: "admin-trainer@rollen.test", name: "Alex Admin-Trainer", roles: ["org_admin", "trainer"] },
  { email: "admin-hr@rollen.test", name: "Ada Admin-HR", roles: ["org_admin", "hr"] },
  { email: "admin-accounting@rollen.test", name: "Arne Admin-Buchhaltung", roles: ["org_admin", "accounting"] },
  { email: "admin-student@rollen.test", name: "Asta Admin-Lernende", roles: ["org_admin", "student"] },
  { email: "hr-trainer@rollen.test", name: "Henrik HR-Trainer", roles: ["hr", "trainer"] },
  { email: "accounting-hr@rollen.test", name: "Bea Buchhaltung-HR", roles: ["accounting", "hr"] },
  { email: "trainer-mentor@rollen.test", name: "Toni Trainer-Mentor", roles: ["trainer", "mentor"] },
  { email: "mentor-mentee@rollen.test", name: "Mia Mentorin-Mentee", roles: ["mentor", "mentee"] },
  { email: "manager@rollen.test", name: "Malte Vorgesetzter", roles: ["student"] },
  { email: "lead@rollen.test", name: "Lea Teamleitung", roles: ["student"] },
];

/** Free learners on the platform; the second one gets Pro. */
export const LEARNERS = [
  { email: "frei@lernen.test", name: "Fritz Frei" },
  { email: "pro@lernen.test", name: "Petra Pro" },
];

type Session = { token: string; user: { id: string } };

/** The cast's public page: online only with an imprint and a privacy notice of its own (ADR 0485). */
const PAGE = {
  tagline: "Eine Organisation für die Rollentests.",
  legal: { imprint: "https://example.org/impressum", privacy: "https://example.org/datenschutz" },
  published: true,
};

/**
 * Creates the cast through the API at `api` (the free learners' accounts and Pro straight in the
 * database, as the admin console writes them). `tag` goes into every slug and email domain, so the cast can exist
 * more than once (tests); without it the slugs are "rollen" and "zweite". Returns false when it exists,
 * and fails when an earlier run stopped half-way.
 */
export async function seedRoleTests(api: string, sql: Sql, tag = ""): Promise<boolean> {
  const s = seedContext(api, sql, tag);
  const { at, rollen, call, devLogin, signUp } = s;

  const [exists] = await sql`select 1 from tenants where slug = ${rollen}`;
  if (exists) {
    // The last account made: without it an earlier run stopped half-way, and this one can't finish it.
    const [done] = await sql`select 1 from accounts where tenant_id is null and email = ${at("neu@lernen.test")}`;
    if (!done)
      throw new Error(
        `The cast in "${rollen}" is incomplete: an earlier run stopped half-way. Start again with an empty database (docs/testing/role-scenarios.md, Setting up).`,
      );
    return false;
  }
  await signUp({
    tenantName: "Rollen-Test GmbH",
    tenantSlug: rollen,
    ownerName: "Gustav Global-Admin",
    ownerEmail: at("owner@rollen.test"),
  });
  const owner = await devLogin(rollen, "owner@rollen.test");
  const ids: Record<string, string> = {};
  for (const p of PEOPLE)
    ids[p.email] = (await call("POST", "/v1/users", owner.token, { ...p, email: at(p.email) })).user.id;

  // A line manager for two people; the team with a lead and a required training follows the course.
  for (const email of ["student@rollen.test", "mentee@rollen.test"]) {
    await call("PATCH", `/v1/admin/employment/${ids[email]}`, owner.token, {
      managerId: ids["manager@rollen.test"],
      department: "Vertrieb",
    });
  }
  const trainer = await devLogin(rollen, "trainer@rollen.test");
  const course = await seedCourses(s, owner.token, trainer.token);
  await seedTeamAndClass(s, { owner: owner.token, trainer: trainer.token }, ids, course);
  await seedSecondOrganisation(s);
  await seedLearners(s, course);
  return true;
}

/** The seed's helpers: emails and slugs with the tag, API calls, development sign-in and organisation sign-up. */
function seedContext(api: string, sql: Sql, tag: string) {
  const at = (email: string) => email.replace(/\.test$/, `${tag}.test`);
  const rollen = `rollen${tag}`,
    zweite = `zweite${tag}`;
  const call = async <T = any>(method: string, path: string, token: string | null, body?: unknown): Promise<T> => {
    const res = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
    return (text ? JSON.parse(text) : null) as T;
  };
  const devLogin = (tenantSlug: string, email: string) =>
    call<Session>("POST", "/v1/auth/dev-login", null, { tenantSlug, email: at(email) });
  // An organisation's sign-up waits for the link in its email (ADR 0422). The seed has the database,
  // not the mailbox: it gives its waiting request a token of its own and opens that.
  const signUp = async (body: { tenantName: string; tenantSlug: string; ownerName: string; ownerEmail: string }) => {
    // With outside participants: the cast has a public page and free learners (ADR 0485).
    await call("POST", "/v1/tenants", null, { ...body, audience: "external" });
    // The link's token starts with the cell that keeps the request (this API's).
    const token = `${loadConfig().cell.id}.${randomBytes(32).toString("base64url")}`;
    await sql`update organisation_signups set token_hash = ${createHash("sha256").update(token).digest("hex")} where email = ${body.ownerEmail.toLowerCase()} and request->>'tenantSlug' = ${body.tenantSlug}`;
    await call("POST", "/v1/tenants/confirm", null, { token });
  };

  return { sql, at, rollen, zweite, call, devLogin, signUp };
}

type Seed = ReturnType<typeof seedContext>;

/** The trainer's published test course (listed on the public page) and an unpublished draft. */
async function seedCourses(s: Seed, ownerToken: string, trainerToken: string): Promise<{ id: string }> {
  const { call } = s;
  const course = (
    await call("POST", "/v1/courses", trainerToken, {
      title: "Rollen-Testkurs",
      summary: "Ein kurzer Kurs, an dem jede Rolle ihre Seiten prüft.",
    })
  ).course;
  const mod = (await call("POST", `/v1/courses/${course.id}/modules`, trainerToken, { title: "Grundlagen" })).module;
  await call("POST", `/v1/modules/${mod.id}/learning-objects`, trainerToken, {
    type: "reading",
    title: "Worum es geht",
    durationSeconds: 120,
    skillTags: [],
    content: { body: "Dieser Kurs dient den Rollentests." },
  });
  await call("POST", `/v1/modules/${mod.id}/learning-objects`, trainerToken, {
    type: "quiz",
    title: "Kurzer Check",
    durationSeconds: 120,
    skillTags: [],
    content: {
      passThreshold: 0.5,
      questions: [
        {
          id: "q1",
          prompt: "Wofür ist dieser Kurs?",
          options: [
            { id: "a", text: "Für Rollentests" },
            { id: "b", text: "Für nichts" },
          ],
          correctOptionIds: ["a"],
          explanation: "Er dient den Rollentests.",
        },
      ],
    },
  });
  await call("POST", `/v1/courses/${course.id}/publish`, trainerToken);
  // The public page and listing in its catalogue are the administrators' decision.
  await call("PATCH", "/v1/admin/organisation", ownerToken, PAGE);
  await call("PATCH", `/v1/courses/${course.id}/settings`, ownerToken, { listedPublicly: true });
  await call("POST", "/v1/courses", trainerToken, {
    title: "Entwurf eines Trainers",
    summary: "Unveröffentlicht: nur Lehrende sehen ihn.",
  });

  return course;
}

/** A team with a lead and a required training, a class, and a live session tomorrow. */
async function seedTeamAndClass(
  s: Seed,
  tokens: { owner: string; trainer: string },
  ids: Record<string, string>,
  course: { id: string },
): Promise<void> {
  const { call } = s;
  const team = (await call("POST", "/v1/teams", tokens.owner, { name: "Vertrieb" })).team;
  await call("POST", `/v1/teams/${team.id}/members`, tokens.owner, {
    userIds: ["student@rollen.test", "mentee@rollen.test", "lead@rollen.test"].map((e) => ids[e]),
  });
  await call("PUT", `/v1/teams/${team.id}/leads`, tokens.owner, {
    leads: [{ userId: ids["lead@rollen.test"], kind: "lead" }],
  });
  await call("POST", `/v1/teams/${team.id}/requirements`, tokens.owner, { courseId: course.id, kind: "mandatory" });

  const cls = (
    await call("POST", "/v1/classes", tokens.trainer, { name: "Testklasse", description: "Klasse für die Rollentests" })
  ).class;
  await call("POST", `/v1/classes/${cls.id}/members`, tokens.trainer, {
    userIds: ["student@rollen.test", "mentee@rollen.test"].map((e) => ids[e]),
  });
  const tomorrow = new Date(Date.now() + 24 * 3600_000);
  tomorrow.setHours(10, 0, 0, 0);
  await call("POST", "/v1/live-sessions", tokens.trainer, {
    title: "Live-Test",
    description: "Termin für die Rollentests.",
    scheduledStart: tomorrow.toISOString(),
    courseId: course.id,
  });
}

/** A second organisation, where the same email is a separate account. */
async function seedSecondOrganisation(s: Seed): Promise<void> {
  const { at, zweite, call, devLogin, signUp } = s;
  // A second organisation: the same email is a separate account there (ADR 0023).
  await signUp({
    tenantName: "Zweite Organisation",
    tenantSlug: zweite,
    ownerName: "Zora Zweit-Admin",
    ownerEmail: at("owner@zweite.test"),
  });
  const second = await devLogin(zweite, "owner@zweite.test");
  await call("POST", "/v1/users", second.token, {
    email: at("trainer@rollen.test"),
    name: "Tilo Trainer (zweite)",
    roles: ["trainer"],
  });
}

/** The free learners (one with Pro) and the account that must replace its start password. */
async function seedLearners(s: Seed, course: { id: string }): Promise<void> {
  const { sql, at, rollen, call } = s;
  // Free learners: a platform account each, signed in, that joins the organisation and enrols in its
  // course (ADR 0282: nothing in the portal works without a session).
  const hash = await hashPassword(PASSWORD);
  for (const l of LEARNERS) {
    await sql`insert into accounts (email, name, locale, password_hash, email_verified_at) values (${at(l.email)}, ${l.name}, 'de', ${hash}, now())`;
    const signedIn = await call<Session>("POST", "/v1/auth/login", null, { email: at(l.email), password: PASSWORD });
    // Free learners state that they are 18 or older before they enrol (ADR 0304).
    await call("PUT", "/v1/me/age", signedIn.token, { ageGroup: "18_plus" });
    const member = await call<Session>("POST", `/v1/public/orgs/${rollen}/join`, signedIn.token, {});
    await call("POST", `/v1/courses/${course.id}/enroll`, member.token, {});
  }

  // Pro for the second learner, as the console's team gives it (the team is the console's, ADR 0450).
  const [pro] = await sql<
    { id: string }[]
  >`select id from accounts where tenant_id is null and email = ${at("pro@lernen.test")}`;
  await sql`insert into platform_plans (account_id, until, note, set_by) values (${pro!.id}, null, ${"Rollentest"}, null)
    on conflict (account_id) do update set until = excluded.until, note = excluded.note, set_by = excluded.set_by, set_at = now()`;
  // A platform account that must replace its start password at the first sign-in.
  const start = await hashPassword(START_PASSWORD);
  await sql`
    insert into accounts (email, name, password_hash, password_changed_at, password_change_required)
    values (${at("neu@lernen.test")}, ${"Nele Neu"}, ${start}, now(), true)`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const config = loadConfig(process.env);
  if (config.env === "production" || config.authMode !== "dev")
    throw new Error("The role-test cast is for a local Academy with AUTH_MODE=dev only");
  const sql = createSql(config.databaseUrl, { max: 2 });
  seedRoleTests(process.argv[2] ?? "http://localhost:4000", sql)
    .then((made) => {
      if (!made) return console.log("The organisation 'rollen' exists already; nothing to do.");
      console.log(
        `Ready. Organisations "rollen" and "zweite" (development sign-in), platform accounts with "${PASSWORD}";`,
      );
      console.log(
        `neu@lernen.test starts with "${START_PASSWORD}" and must replace it. Cast: docs/testing/role-scenarios.md.`,
      );
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(() => sql.end());
}
