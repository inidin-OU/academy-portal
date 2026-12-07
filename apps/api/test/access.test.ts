// Signing in: email and password, email links, invitations, the closed beta (ADR 0401) and Google, Microsoft
// and GitHub. Account settings are in access-account.test.ts; the fake provider and helpers in access-fixtures.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createTestApp, uniqueSlug, type TestContext } from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { sessionTenant, accessFixtures } from "./access-fixtures.js";

let base = "";
let ctx: TestContext;
let mailer: MemoryMailer;
const { provider, codes, inject, signupWith, linkToken, oauthRoundTrip } = accessFixtures(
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

describe("email and password", () => {
  it("signs in with just email and password, without an organisation ID", async () => {
    const owner = await signupWith("Correct horse battery 7!");
    const ok = await inject("POST", "/v1/auth/login", {
      email: owner.email.toUpperCase(),
      password: "Correct horse battery 7!",
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user).toMatchObject({ id: owner.user.id, roles: ["global_admin", "trainer"] });
    expect((await inject("GET", "/v1/me", undefined, ok.json().token)).statusCode).toBe(200);

    const wrong = await inject("POST", "/v1/auth/login", { email: owner.email, password: "wrong password!!" });
    expect(wrong.statusCode).toBe(401);
    // Same answer for an address nobody uses.
    const nobody = await inject("POST", "/v1/auth/login", {
      email: "nobody@nowhere.test",
      password: "wrong password!!",
    });
    expect(nobody.json()).toEqual(wrong.json());
  });

  it("rejects guessable passwords and slows down guessing", async () => {
    const slug = uniqueSlug("weak");
    const weak = await inject("POST", "/v1/tenants", {
      tenantName: "Weak",
      tenantSlug: slug,
      ownerName: "W",
      ownerEmail: `jane.doe@${slug}.test`,
      ownerPassword: "jane.doe",
    });
    expect(weak.statusCode).toBe(400); // too short
    const likeEmail = await inject("POST", "/v1/tenants", {
      tenantName: "Weak",
      tenantSlug: slug,
      ownerName: "W",
      ownerEmail: `jane.doe.x1@${slug}.test`,
      ownerPassword: "Jane.Doe.X1",
    });
    expect(likeEmail.json().error).toBe("password_like_email");

    const owner = await signupWith("A long enough secret 7!");
    for (let i = 0; i < 10; i++)
      expect(
        (await inject("POST", "/v1/auth/login", { email: owner.email, password: `guess number ${i}` })).statusCode,
      ).toBe(401);
    expect(
      (await inject("POST", "/v1/auth/login", { email: owner.email, password: "A long enough secret 7!" })).statusCode,
    ).toBe(429);
  });

  it("gives each organisation its own account; one password opening several asks which (ADR 0023)", async () => {
    const email = `shared-${randomBytes(3).toString("hex")}@multi.test`;
    const a = await signupWith("Shared secret phrase 7!", email);
    // A second organisation with the same email gets its own account, whatever its password.
    const b = await signupWith("Shared secret phrase 7!", email);
    const c = await signupWith("Another pass phrase 7!", email);

    const both = await inject("POST", "/v1/auth/login", { email, password: "Shared secret phrase 7!" });
    expect(both.statusCode).toBe(409);
    expect(both.json().error).toBe("choose_account");
    const choices = both.json().accounts as { organisation: { slug: string } | null }[];
    expect(choices.map((x) => x.organisation?.slug).sort()).toEqual([a.slug, b.slug].sort());
    const inA = await inject("POST", "/v1/auth/login", {
      email,
      password: "Shared secret phrase 7!",
      tenantSlug: a.slug,
    });
    expect(inA.json().user.tenantId).toBe(a.user.tenantId);
    // Only one account opens with the other password.
    expect(
      (await inject("POST", "/v1/auth/login", { email, password: "Another pass phrase 7!" })).json().user.tenantId,
    ).toBe(c.user.tenantId);
    // An organisation's page signs in its own account only.
    expect(
      (await inject("POST", "/v1/auth/login", { email, password: "Another pass phrase 7!", tenantSlug: a.slug }))
        .statusCode,
    ).toBe(401);

    // Each account knows its organisation only, and has no session outside it.
    const orgs = (await inject("GET", "/v1/me/organisations", undefined, inA.json().token)).json().organisations;
    expect(orgs.map((o: { slug: string }) => o.slug)).toEqual([a.slug]);
    expect((await inject("POST", "/v1/auth/switch", { tenantSlug: b.slug }, inA.json().token)).statusCode).toBe(404);
    expect((await inject("POST", "/v1/auth/switch", {}, inA.json().token)).json().error).toBe("organisation_account");
  });

  it("keeps someone who registered another person's email out of that person's invitations", async () => {
    const victim = `victim-${randomBytes(3).toString("hex")}@example.com`;
    // Someone else founds an organisation with the victim's email (nothing proves the mailbox).
    const squatter = await signupWith("Squatter pass phrase 7!", victim);
    // Later, a real organisation invites the victim: an account of its own, which the squatter can't open.
    const school = await signupWith();
    const invited = (
      await inject("POST", "/v1/users", { email: victim, name: "Victim", roles: ["student"] }, school.token)
    ).json().user;
    const login = await inject("POST", "/v1/auth/login", {
      email: victim,
      password: "Squatter pass phrase 7!",
      tenantSlug: school.slug,
    });
    expect(login.statusCode).toBe(401);
    expect((await inject("POST", "/v1/auth/switch", { tenantSlug: school.slug }, squatter.token)).statusCode).toBe(404);
    // The person who reads the mail accepts it, with an own password.
    const accepted = await inject("POST", "/v1/auth/invite/accept", {
      token: linkToken(victim),
      password: "Victim own phrase 7!",
    });
    expect(accepted.json().user.id).toBe(invited.id);
    expect(
      (await inject("POST", "/v1/auth/login", { email: victim, password: "Victim own phrase 7!" })).json().user.id,
    ).toBe(invited.id);
    // The squatter still reaches only the organisation they founded.
    const squatted = await inject("POST", "/v1/auth/login", { email: victim, password: "Squatter pass phrase 7!" });
    expect(squatted.json().user.tenantId).toBe(squatter.user.tenantId);
  });

  it("sends a sign-in link for every account of an email, or one organisation's only", async () => {
    const email = `links-${randomBytes(3).toString("hex")}@multi.test`;
    const a = await signupWith("Links pass phrase 7!", email);
    const b = await signupWith("Links pass phrase 7!", email);
    const before = mailer.sent.filter((m) => m.to === email).length;
    expect((await inject("POST", "/v1/auth/magic-link", { email })).statusCode).toBe(202);
    const sent = mailer.sent.filter((m) => m.to === email).slice(before);
    expect(sent.map((m) => m.subject).length).toBe(2);
    await inject("POST", "/v1/auth/magic-link", { email, tenantSlug: b.slug });
    const res = await inject("POST", "/v1/auth/magic-link/verify", { token: linkToken(email) });
    expect(res.json().user.tenantId).toBe(b.user.tenantId);
    expect(res.json().user.tenantId).not.toBe(a.user.tenantId);
  });
});

describe("email links", () => {
  it("signs in with a one-time link, in the person's language", async () => {
    const owner = await signupWith();
    await inject("PATCH", "/v1/me", { locale: "fr" }, owner.token);
    expect((await inject("POST", "/v1/auth/magic-link", { email: owner.email })).statusCode).toBe(202);
    const mail = mailer.last(owner.email)!;
    expect(mail.subject).toContain("Votre lien de connexion");
    expect(mail.html).toContain("Se connecter");
    const token = linkToken(owner.email);
    const res = await inject("POST", "/v1/auth/magic-link/verify", { token });
    expect(res.json().user).toMatchObject({ id: owner.user.id, locale: "fr" });
    expect((await inject("POST", "/v1/auth/magic-link/verify", { token })).json().error).toBe("invalid_link"); // works once

    const before = mailer.sent.length;
    expect((await inject("POST", "/v1/auth/magic-link", { email: "nobody@nowhere.test" })).statusCode).toBe(202);
    expect(mailer.sent.length).toBe(before);
  });

  it("resets a forgotten password and signs out other devices", async () => {
    const owner = await signupWith("Old password phrase 7!");
    const oldSession = (
      await inject("POST", "/v1/auth/login", { email: owner.email, password: "Old password phrase 7!" })
    ).json();
    await new Promise((r) => setTimeout(r, 1100));
    await inject("POST", "/v1/auth/password-reset", { email: owner.email, locale: "de" });
    expect(mailer.last(owner.email)!.subject).toBe("Neues Passwort festlegen");
    const token = linkToken(owner.email);
    const res = await inject("POST", "/v1/auth/password-reset/confirm", { token, password: "Brand new passphrase 7!" });
    expect(res.statusCode).toBe(200);
    expect((await inject("GET", "/v1/me", undefined, res.json().token)).statusCode).toBe(200);
    expect((await inject("GET", "/v1/me", undefined, oldSession.token)).statusCode).toBe(401);
    expect(
      (await inject("POST", "/v1/auth/login", { email: owner.email, password: "Old password phrase 7!" })).statusCode,
    ).toBe(401);
    expect(
      (await inject("POST", "/v1/auth/login", { email: owner.email, password: "Brand new passphrase 7!" })).statusCode,
    ).toBe(200);
  });
});

describe("invitations", () => {
  it("emails an invitation; the person sets a password and is shown as active", async () => {
    const owner = await signupWith("Owner pass phrase 7!");
    const email = `newbie-${randomBytes(3).toString("hex")}@team.test`;
    const created = await inject(
      "POST",
      "/v1/users",
      { email, name: "Nina Newbie", roles: ["student"], locale: "es" },
      owner.token,
    );
    expect(created.json().invitation).toBe("sent");
    expect(mailer.last(email)!.subject).toBe(`Le han invitado a Org ${owner.slug}`);
    let people = (await inject("GET", "/v1/users", undefined, owner.token)).json().users;
    expect(people.find((p: { email: string }) => p.email === email).status).toBe("invited");

    const token = linkToken(email);
    const info = (await inject("GET", `/v1/auth/invite?token=${encodeURIComponent(token)}`)).json();
    expect(info).toMatchObject({
      email,
      name: "Nina Newbie",
      organisation: `Org ${owner.slug}`,
      invitedBy: "Olga Owner",
    });
    expect(info.methods.oauth).toEqual(["google", "microsoft", "github"]);

    const accepted = await inject("POST", "/v1/auth/invite/accept", {
      token,
      name: "Nina N.",
      password: "Nina's own secret 7!",
    });
    expect(accepted.json().user).toMatchObject({ name: "Nina N.", roles: ["student"] });
    expect(
      (await inject("POST", "/v1/auth/invite/accept", { token, password: "Nina's own secret 7!" })).statusCode,
    ).toBe(400);
    people = (await inject("GET", "/v1/users", undefined, owner.token)).json().users;
    expect(people.find((p: { email: string }) => p.email === email).status).toBe("active");
    expect((await inject("POST", "/v1/auth/login", { email, password: "Nina's own secret 7!" })).statusCode).toBe(200);
  });
});

describe("the closed beta (ADR 0401)", () => {
  it("opens no account by a provider, a sign-in link or a password reset; an organisation still invites without a code", async () => {
    // The organisation came about before; it vouches for whom it invites (ADR 0023).
    const owner = await signupWith("Owner pass phrase 7!");
    await ctx.services.sql`insert into platform_settings (key, value) values ('betaMode', 'true'::jsonb)
      on conflict (key) do update set value = excluded.value`;
    try {
      const stranger = `beta-stranger-${randomBytes(3).toString("hex")}@else.test`;
      const res = await oauthRoundTrip(
        "github",
        { sub: `gh-${randomBytes(4).toString("hex")}`, email: stranger, verified: true, name: "S" },
        "/v1/auth/oauth/github/start",
      );
      expect(res.fragment.get("error")).toBe("no_account");
      expect((await inject("POST", "/v1/auth/magic-link", { email: stranger })).statusCode).toBe(202);
      expect((await inject("POST", "/v1/auth/password-reset", { email: stranger })).statusCode).toBe(202);
      expect(mailer.last(stranger)).toBeUndefined();
      expect(await ctx.services.sql`select 1 from accounts where email = ${stranger}`).toHaveLength(0);

      const invited = `beta-invited-${randomBytes(3).toString("hex")}@team.test`;
      const created = await inject(
        "POST",
        "/v1/users",
        { email: invited, name: "Ivo Invited", roles: ["student"] },
        owner.token,
      );
      expect(created.json().invitation).toBe("sent");
      const accepted = await inject("POST", "/v1/auth/invite/accept", {
        token: linkToken(invited),
        password: "Ivo's own secret 7!",
      });
      expect(accepted.statusCode, accepted.body).toBe(200);
      const [account] = await ctx.services.sql<{ tenantId: string | null }[]>`
        select tenant_id from accounts where email = ${invited}`;
      expect(account!.tenantId).toBe(sessionTenant(owner.token));
    } finally {
      await ctx.services.sql`delete from platform_settings where key = 'betaMode'`;
    }
  });
});

describe("Google, Microsoft and GitHub", () => {
  it("signs in with a Google account whose verified email belongs to a person, then by account id", async () => {
    const owner = await signupWith();
    const sub = `g-${randomBytes(4).toString("hex")}`;
    const first = await oauthRoundTrip(
      "google",
      { sub, email: owner.email, verified: true, name: "Olga" },
      "/v1/auth/oauth/google/start",
    );
    expect(first.target.pathname).toBe("/auth/callback");
    const token = first.fragment.get("token")!;
    expect((await inject("GET", "/v1/me", undefined, token)).json().user.id).toBe(owner.user.id);
    // The state works once.
    codes.set("replay", { sub, email: owner.email, verified: true, name: "Olga" });
    const replay = await inject("GET", `/v1/auth/oauth/google/callback?code=replay&state=${first.state}`);
    expect(new URLSearchParams(new URL(replay.headers.location as string).hash.slice(1)).get("error")).toBe(
      "oauth_expired",
    );
    // Linked: works even after the Google address changes.
    const again = await oauthRoundTrip(
      "google",
      { sub, email: "renamed@gmail.example", verified: true, name: "Olga" },
      "/v1/auth/oauth/google/start",
    );
    expect(again.fragment.get("token")).toBeTruthy();
    const account = (await inject("GET", "/v1/me/account", undefined, again.fragment.get("token")!)).json();
    expect(account.connected).toMatchObject([{ provider: "google" }]);
    expect(account.hasPassword).toBe(false);
  });

  it("does not sign in strangers or unverified addresses", async () => {
    const owner = await signupWith();
    const stranger = await oauthRoundTrip(
      "github",
      { sub: "gh-1", email: "stranger@else.test", verified: true, name: "S" },
      "/v1/auth/oauth/github/start",
    );
    expect(stranger.fragment.get("error")).toBe("no_account");
    const unverified = await oauthRoundTrip(
      "google",
      { sub: "g-unverified", email: owner.email, verified: false, name: "X" },
      "/v1/auth/oauth/google/start",
    );
    expect(unverified.fragment.get("error")).toBe("no_account");
    // Microsoft's email claim is never trusted on its own.
    const ms = await oauthRoundTrip(
      "microsoft",
      { sub: "ms-x", email: owner.email, verified: true, name: "X" },
      "/v1/auth/oauth/microsoft/start",
    );
    expect(ms.fragment.get("error")).toBe("microsoft_not_connected");
  });

  it("accepts an invitation with a Microsoft account, which then signs the person in", async () => {
    const owner = await signupWith();
    const email = `ms-${randomBytes(3).toString("hex")}@team.test`;
    await inject("POST", "/v1/users", { email, name: "Mo", roles: ["trainer"] }, owner.token);
    const token = linkToken(email);
    const sub = `ms-${randomBytes(4).toString("hex")}`;
    const res = await oauthRoundTrip(
      "microsoft",
      { sub, email: "mo@contoso.example", verified: false, name: "Mo" },
      `/v1/auth/oauth/microsoft/start?intent=invite&token=${encodeURIComponent(token)}`,
    );
    const session = res.fragment.get("token")!;
    expect((await inject("GET", "/v1/me", undefined, session)).json().user).toMatchObject({
      email,
      roles: ["trainer"],
    });
    const later = await oauthRoundTrip(
      "microsoft",
      { sub, email: "mo@contoso.example", verified: false, name: "Mo" },
      "/v1/auth/oauth/microsoft/start",
    );
    expect(later.fragment.get("token")).toBeTruthy();
    expect((await inject("GET", `/v1/auth/invite?token=${encodeURIComponent(token)}`)).statusCode).toBe(400); // used up
  });

  it("connects and disconnects accounts from Account settings", async () => {
    const owner = await signupWith("Owner pass phrase 7!");
    const link = await inject("POST", "/v1/auth/oauth/github/link", {}, owner.token);
    const authorize = new URL(link.json().url);
    const code = randomBytes(6).toString("hex");
    codes.set(code, {
      sub: `gh-${randomBytes(3).toString("hex")}`,
      email: "octo@github.example",
      verified: true,
      name: "Octo",
    });
    const cb = await inject(
      "GET",
      `/v1/auth/oauth/github/callback?code=${code}&state=${authorize.searchParams.get("state")}`,
    );
    expect(cb.headers.location).toBe("https://web.example/account#connected=github");
    expect((await inject("GET", "/v1/me/account", undefined, owner.token)).json().connected).toMatchObject([
      { provider: "github", email: "octo@github.example" },
    ]);
    expect((await inject("DELETE", "/v1/me/connections/github", undefined, owner.token)).statusCode).toBe(204);
    expect((await inject("GET", "/v1/me/account", undefined, owner.token)).json().connected).toEqual([]);
  });

  it("signs a provider-verified email in to its account; invitations wait for their link", async () => {
    const email = `multi-${randomBytes(3).toString("hex")}@multi.test`;
    const a = await signupWith(undefined, email);
    const school = await signupWith();
    await inject("POST", "/v1/users", { email, name: "M", roles: ["student"] }, school.token);
    const res = await oauthRoundTrip(
      "google",
      { sub: `g-${randomBytes(4).toString("hex")}`, email, verified: true, name: "M" },
      "/v1/auth/oauth/google/start",
    );
    const token = res.fragment.get("token")!;
    expect(sessionTenant(token)).toBe(a.user.tenantId);
    // The invitation is another account (ADR 0023), entered through its link.
    const orgs = (await inject("GET", "/v1/me/organisations", undefined, token)).json().organisations;
    expect(orgs.map((o: { slug: string }) => o.slug)).toEqual([a.slug]);
    const accepted = await inject("POST", "/v1/auth/invite/accept", {
      token: linkToken(email),
      password: "Multi own phrase 7!",
    });
    const after = (await inject("GET", "/v1/me/organisations", undefined, accepted.json().token)).json().organisations;
    expect(after.map((o: { slug: string }) => o.slug)).toEqual([school.slug]);
    // Now two accounts can sign in with this address: Google can't tell which one is meant.
    const twice = await oauthRoundTrip(
      "google",
      { sub: `g-${randomBytes(4).toString("hex")}`, email, verified: true, name: "M" },
      "/v1/auth/oauth/google/start",
    );
    expect(twice.fragment.get("error")).toBe("choose_account");
  });
});
