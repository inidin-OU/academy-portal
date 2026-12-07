// Account settings of a signed-in person. Its own file to keep access.test.ts small; each test signs up its own
// organisation (fixtures in access-fixtures.ts).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { LEGAL_TEXTS, createTestApp, type TestContext } from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { accessFixtures } from "./access-fixtures.js";

let base = "";
let ctx: TestContext;
let mailer: MemoryMailer;
const { provider, inject, signupWith, linkToken } = accessFixtures(
  () => ctx,
  () => mailer,
);
beforeAll(async () => {
  await new Promise<void>((r) => provider.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
  const endpoints = { authorize: `${base}/authorize`, token: `${base}/token`, userinfo: `${base}/userinfo` };
  ctx = await createTestApp({
    webUrl: "https://web.example",
    oauth: {
      google: { clientId: "g", clientSecret: "secret", endpoints },
      microsoft: { clientId: "m", clientSecret: "secret", endpoints },
      github: {
        clientId: "gh",
        clientSecret: "secret",
        endpoints: { ...endpoints, userinfo: `${base}/user`, emails: `${base}/user/emails` },
      },
    },
  });
  mailer = ctx.services.mailer as MemoryMailer;
});
afterAll(async () => {
  await ctx.close();
  // fetch keeps connections alive; close them so shutdown doesn't wait for their idle timeout.
  provider.closeAllConnections();
  await new Promise((r) => provider.close(r));
});

describe("account settings", () => {
  it("changes name, language and password; signs out everywhere", async () => {
    const owner = await signupWith("First pass phrase 7!");
    const updated = (await inject("PATCH", "/v1/me", { name: "Olga O.", locale: "it" }, owner.token)).json();
    expect(updated.user).toMatchObject({ name: "Olga O.", locale: "it" });
    expect(
      (
        await inject(
          "PUT",
          "/v1/me/password",
          { current: "nope nope nope", password: "Second pass phrase 7!" },
          owner.token,
        )
      ).json().error,
    ).toBe("wrong_password");
    const changed = await inject(
      "PUT",
      "/v1/me/password",
      { current: "First pass phrase 7!", password: "Second pass phrase 7!" },
      owner.token,
    );
    expect(changed.statusCode).toBe(200);
    const fresh = changed.json().token as string;
    expect(
      (await inject("POST", "/v1/auth/login", { email: owner.email, password: "Second pass phrase 7!" })).statusCode,
    ).toBe(200);
    await new Promise((r) => setTimeout(r, 1100));
    expect((await inject("POST", "/v1/me/sign-out-everywhere", {}, fresh)).statusCode).toBe(204);
    expect((await inject("GET", "/v1/me", undefined, fresh)).statusCode).toBe(401);
  });

  it("keeps first and last name apart and stores what learners tell the AI mentor", async () => {
    const owner = await signupWith("Profile pass phrase 7!");
    // Names given in one field are split at the last space.
    expect((await inject("GET", "/v1/me/account", undefined, owner.token)).json().profile).toEqual({
      firstName: "Olga",
      lastName: "Owner",
      level: null,
      interests: "",
      background: "",
    });
    const updated = (
      await inject(
        "PATCH",
        "/v1/me",
        {
          firstName: "Anna Maria",
          lastName: "van der Berg",
          level: "intermediate",
          interests: "Projektmanagement, Fotografie",
          background: "Teamleitung in der Logistik",
        },
        owner.token,
      )
    ).json();
    expect(updated.user.name).toBe("Anna Maria van der Berg");
    expect(updated.profile).toEqual({
      firstName: "Anna Maria",
      lastName: "van der Berg",
      level: "intermediate",
      interests: "Projektmanagement, Fotografie",
      background: "Teamleitung in der Logistik",
    });
    // Partial updates keep the rest.
    const partial = (await inject("PATCH", "/v1/me", { lastName: "Berg", level: null }, owner.token)).json();
    expect(partial.user.name).toBe("Anna Maria Berg");
    expect(partial.profile).toMatchObject({
      firstName: "Anna Maria",
      lastName: "Berg",
      level: null,
      interests: "Projektmanagement, Fotografie",
    });
    expect((await inject("PATCH", "/v1/me", { level: "guru" }, owner.token)).statusCode).toBe(400);
    expect((await inject("PATCH", "/v1/me", { firstName: " " }, owner.token)).statusCode).toBe(400);
    expect((await inject("PATCH", "/v1/me", { interests: "x".repeat(501) }, owner.token)).statusCode).toBe(400);
    const exported = (await inject("GET", "/v1/me/export", undefined, owner.token)).json();
    expect(exported.profile).toMatchObject({ firstName: "Anna Maria", lastName: "Berg" });
    expect(exported.learnerProfile).toMatchObject({
      interests: "Projektmanagement, Fotografie",
      background: "Teamleitung in der Logistik",
    });
  });

  it("lets admins rename the organisation; the slug stays", async () => {
    const owner = await signupWith("Rename pass phrase 7!");
    const other = await signupWith("Other pass phrase 7!");
    const email = `learner-${randomBytes(3).toString("hex")}@team.test`;
    await inject("POST", "/v1/users", { email, name: "Lea Learner", roles: ["student"] }, owner.token);
    const learner = (
      await inject("POST", "/v1/auth/invite/accept", { token: linkToken(email), password: "Learner pass phrase 7!" })
    ).json();
    expect((await inject("PATCH", "/v1/admin/organisation", { name: "Acme Lernwerk" }, learner.token)).statusCode).toBe(
      403,
    );
    expect((await inject("PATCH", "/v1/admin/organisation", { name: "  " }, owner.token)).statusCode).toBe(400);
    const renamed = (await inject("PATCH", "/v1/admin/organisation", { name: " Acme Lernwerk " }, owner.token)).json();
    expect(renamed.organisation).toMatchObject({ slug: owner.slug, name: "Acme Lernwerk" });
    await inject("PATCH", "/v1/admin/organisation", { published: true, legal: LEGAL_TEXTS }, owner.token);
    expect(
      (await inject("GET", `/v1/public/orgs/${owner.slug}`, undefined, other.token)).json().organisation.name,
    ).toBe("Acme Lernwerk");
    expect((await inject("GET", "/v1/me/account", undefined, other.token)).json().organisation.name).not.toBe(
      "Acme Lernwerk",
    );
    const log = (await inject("GET", "/v1/admin/audit", undefined, owner.token)).json();
    expect(JSON.stringify(log)).toContain("organisation.renamed");
  });

  it("forgets erased people everywhere sign-in looks", async () => {
    const owner = await signupWith("Owner pass phrase 7!");
    const email = `gone-${randomBytes(3).toString("hex")}@team.test`;
    const created = (
      await inject("POST", "/v1/users", { email, name: "Gone", roles: ["student"] }, owner.token)
    ).json();
    const accepted = await inject("POST", "/v1/auth/invite/accept", {
      token: linkToken(email),
      password: "Gone person pass 7!",
    });
    expect(accepted.statusCode).toBe(200);
    expect((await inject("DELETE", `/v1/admin/users/${created.user.id}`, undefined, owner.token)).statusCode).toBe(200);
    expect((await inject("POST", "/v1/auth/login", { email, password: "Gone person pass 7!" })).statusCode).toBe(401);
    const before = mailer.sent.length;
    await inject("POST", "/v1/auth/magic-link", { email });
    expect(mailer.sent.length).toBe(before);
    expect(await ctx.services.identities.find(email)).toEqual([]);
  });

  it("describes the available sign-in methods", async () => {
    expect((await inject("GET", "/v1/auth/methods")).json()).toEqual({
      password: true,
      magicLink: true,
      passkeys: true,
      signup: true,
      studentSignup: true,
      betaCode: false,
      companySignIn: true,
      oauth: ["google", "microsoft", "github"],
      devLogin: true,
      // No docs site in the tests: no link to its sign-in page (help audit H14).
      signInHelp: null,
    });
  });
});
