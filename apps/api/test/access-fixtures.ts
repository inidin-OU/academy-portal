// The sign-in tests' shared fixtures: a fake OAuth provider with Google-, Microsoft- and GitHub-shaped endpoints,
// requests, an organisation signed up and confirmed, the link of the last email and an OAuth round trip.
// access*.test.ts are one topic in two files (each builds its own app and provider).
import { expect } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AuthResponse } from "@academy/contracts";
import { bearer, uniqueSlug, type TestContext, signupWith as signupAndConfirm } from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";

/** A person as the fake provider knows them. */
export interface FakeProfile {
  sub: string;
  email: string;
  verified: boolean;
  name: string;
}
/** The organisation a session token is for. */
export const sessionTenant = (token: string) =>
  JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()).tid as string;

/**
 * One test file's sign-in fixtures: the fake provider (a server the file's beforeAll listens on) with its codes,
 * tokens and verifiers, and the helpers. `ctx` and `mailer` give the file's app and mailer once made.
 */
export function accessFixtures(ctx: () => TestContext, mailer: () => MemoryMailer) {
  const codes = new Map<string, FakeProfile>();
  const tokens = new Map<string, FakeProfile>();
  const verifiers = new Map<string, string>();
  const provider: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const url = new URL(req.url!, "http://x");
      const json = (status: number, v: unknown) =>
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v));
      if (url.pathname === "/token") {
        const form = new URLSearchParams(body);
        const profile = codes.get(form.get("code")!);
        if (!profile || form.get("client_secret") !== "secret") return json(400, { error: "invalid_grant" });
        codes.delete(form.get("code")!);
        const access = randomBytes(8).toString("hex");
        tokens.set(access, profile);
        verifiers.set(profile.sub, form.get("code_verifier")!);
        return json(200, { access_token: access, token_type: "Bearer" });
      }
      const profile = tokens.get((req.headers.authorization ?? "").replace("Bearer ", ""));
      if (!profile) return json(401, {});
      if (url.pathname === "/userinfo")
        return json(200, {
          sub: profile.sub,
          email: profile.email,
          email_verified: profile.verified,
          name: profile.name,
        });
      if (url.pathname === "/user")
        return json(200, {
          id: Number(profile.sub.replace(/\D/g, "").slice(0, 9) || 1),
          login: "octo",
          name: profile.name,
        });
      if (url.pathname === "/user/emails")
        return json(200, [{ email: profile.email, primary: true, verified: profile.verified }]);
      json(404, {});
    });
  });

  const inject = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object, token?: string) =>
    ctx().app.inject({ method, url, ...(payload ? { payload } : {}), ...(token ? { headers: bearer(token) } : {}) });

  async function signupWith(password?: string, email?: string) {
    const slug = uniqueSlug("acc");
    const ownerEmail = email ?? `owner@${slug}.test`;
    const res = await signupAndConfirm(ctx().app, {
      tenantName: `Org ${slug}`,
      tenantSlug: slug,
      ownerName: "Olga Owner",
      ownerEmail,
      // With outside participants: some of these tests publish its page (ADR 0485).
      audience: "external",
      ...(password ? { ownerPassword: password } : {}),
    });
    expect(res.statusCode).toBe(201);
    return { ...(res.json() as AuthResponse), slug, email: ownerEmail };
  }

  const linkToken = (to: string) => {
    const mail = mailer().last(to);
    expect(mail).toBeDefined();
    return decodeURIComponent(/#token=([^\s"<]+)/.exec(mail!.text)![1]!);
  };

  /** Runs an OAuth round trip: start → (provider) → callback. Returns the web redirect's fragment. */
  async function oauthRoundTrip(p: "google" | "microsoft" | "github", profile: FakeProfile, start: string) {
    const res = await inject("GET", start);
    expect(res.statusCode).toBe(302);
    const authorize = new URL(res.headers.location as string);
    expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
    const code = randomBytes(6).toString("hex");
    codes.set(code, profile);
    const state = authorize.searchParams.get("state")!;
    const cb = await inject("GET", `/v1/auth/oauth/${p}/callback?code=${code}&state=${state}`);
    expect(cb.statusCode).toBe(302);
    const target = new URL(cb.headers.location as string);
    // PKCE: the provider saw the verifier matching the challenge we sent.
    if (verifiers.has(profile.sub)) {
      expect(createHash("sha256").update(verifiers.get(profile.sub)!).digest("base64url")).toBe(
        authorize.searchParams.get("code_challenge"),
      );
    }
    return { target, fragment: new URLSearchParams(target.hash.slice(1)), state, code };
  }
  return { provider, codes, tokens, verifiers, inject, signupWith, linkToken, oauthRoundTrip };
}
