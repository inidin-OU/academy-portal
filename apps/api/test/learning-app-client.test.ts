import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEARNING_APP_CLIENT_ID } from "@academy/contracts";
import {
  addUser,
  bearer,
  createTestApp,
  pairLearningApp,
  platformAccountSession,
  signup,
  type TestContext,
} from "./helpers.js";
import { hashToken } from "../src/modules/mcp/tokens.js";
import { clientAddress } from "./client-address.js";

// Its own address for registering agents: the limit per address is not shared with other files.
const ADDRESS = clientAddress(import.meta.url);

/** The learning app's own OAuth client (ADR 0343), which connects only by pairing (ADR 0387). */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({
    learningApp: {
      androidPackage: "eu.example.learning",
      androidCertSha256: ["AB:CD:EF"],
      iosAppIds: ["TEAM123.eu.example.learning"],
    },
  });
}, 60_000);
afterAll(() => ctx.close());

const authorizeUrl = (redirect: string, extra: Record<string, string> = {}) =>
  `/v1/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: LEARNING_APP_CLIENT_ID, redirect_uri: redirect, code_challenge: "a".repeat(43), code_challenge_method: "S256", ...extra })}`;

describe("the learning app's own client", () => {
  it("is never asked for on the consent page: the app connects only by pairing (ADR 0387)", async () => {
    const learner = await platformAccountSession(ctx);
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/oauth/clients/${LEARNING_APP_CLIENT_ID}`,
          headers: bearer(learner.token),
        })
      ).statusCode,
    ).toBe(404);
    // No address answers any more: the loopback address, the app link, anything.
    for (const uri of [
      "http://127.0.0.1:51234/app/oauth/callback",
      "http://[::1]:8080/app/oauth/callback",
      `${ctx.config.webUrl}/app/oauth/callback`,
    ]) {
      const res = await ctx.app.inject({ method: "GET", url: authorizeUrl(uri) });
      expect(res.statusCode, uri).toBe(400);
      expect(res.headers.location, uri).toBeUndefined();
      expect(res.body).toContain("pairing");
    }
    const verifier = randomBytes(32).toString("base64url");
    const consent = await ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/authorize",
      headers: bearer(learner.token),
      payload: {
        clientId: LEARNING_APP_CLIENT_ID,
        redirectUri: "http://127.0.0.1:40111/app/oauth/callback",
        codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
        allow: true,
      },
    });
    expect(consent.statusCode).toBe(400);
    const code = await ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/token",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: new URLSearchParams({
        grant_type: "authorization_code",
        code: "x",
        client_id: LEARNING_APP_CLIENT_ID,
        redirect_uri: "http://127.0.0.1:40111/app/oauth/callback",
        code_verifier: verifier,
      }).toString(),
    });
    expect(code.json().error).toBe("unauthorized_client");
  });

  it("ends a connection of the old browser sign-in at its next refresh; a paired device gets no purchase", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const old = randomBytes(32).toString("base64url");
    await ctx.services.sql`
      insert into oauth_refresh_tokens (token_hash, tenant_id, user_id, client_id, expires_at, scopes)
      values (${hashToken(old)}, ${student.user.tenantId}, ${student.user.id}, ${LEARNING_APP_CLIENT_ID}, now() + interval '30 days', ${["learn:read", "purchase"]})
    `;
    const refused = await ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/token",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: old,
        client_id: LEARNING_APP_CLIENT_ID,
      }).toString(),
    });
    expect(refused.json().error).toBe("invalid_grant");
    const paired = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, student);
    expect(paired.scope).toBe("learn:read learn:write messages voice");
  });

  it("keeps registered agents to their exact addresses and away from the app's name", async () => {
    // The consent page reads the client signed in (ADR 0337).
    const learner = await platformAccountSession(ctx);
    const reg = await ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/register",
      remoteAddress: ADDRESS,
      payload: { client_name: "Helper", redirect_uris: ["http://localhost:33418/callback"] },
    });
    const id = reg.json().client_id as string;
    const other = `/v1/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: id, redirect_uri: "http://localhost:40000/callback", code_challenge: "a".repeat(43), code_challenge_method: "S256" })}`;
    expect((await ctx.app.inject({ method: "GET", url: other })).statusCode).toBe(400);
    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/oauth/clients/${id}`, headers: bearer(learner.token) })).json()
        .client.firstParty,
    ).toBe(false);

    for (const name of [
      "Learning Companion",
      "Learning companion",
      "My Academy app",
      "Akademie Helfer",
      "Academy tools",
      "Academy (academy)",
    ]) {
      const res = await ctx.app.inject({
        method: "POST",
        url: "/v1/oauth/register",
        remoteAddress: ADDRESS,
        payload: { client_name: name, redirect_uris: ["https://agent.example/cb"] },
      });
      expect(res.statusCode, name).toBe(400);
    }
  });

  it("lets an MCP client append the server name our pages give, and still shows it as an outside agent", async () => {
    // Claude Code registers as "Claude Code (<server name>)"; the page, the plugin and the skills call the server
    // "academy" (the plugin's is "plugin:academy:academy"). The other names are in oauth-client-names.test.ts.
    const learner = await platformAccountSession(ctx);
    for (const name of ["Claude Code (academy)", "Claude Code (plugin:academy:academy)", "Codex"]) {
      const res = await ctx.app.inject({
        method: "POST",
        url: "/v1/oauth/register",
        remoteAddress: ADDRESS,
        payload: { client_name: name, redirect_uris: ["http://localhost:33418/callback"] },
      });
      expect(res.statusCode, name).toBe(201);
      expect(res.json().client_name).toBe(name);
      // The consent page reads this: the line for the platform's own app needs firstParty.
      const shown = (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/oauth/clients/${res.json().client_id}`,
          headers: bearer(learner.token),
        })
      ).json().client;
      expect(shown, name).toMatchObject({ name, firstParty: false });
    }
  });

  it("publishes the app links the installation names", async () => {
    const links = (await ctx.app.inject({ method: "GET", url: "/v1/oauth/app-links" })).json();
    expect(links.android).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "eu.example.learning",
          sha256_cert_fingerprints: ["AB:CD:EF"],
        },
      },
    ]);
    // Only the pairing link (ADR 0363); the browser sign-in's answer is gone (ADR 0387).
    expect(links.apple.applinks.details).toEqual([
      { appIDs: ["TEAM123.eu.example.learning"], components: [{ "/": "/app/pair" }], paths: ["/app/pair"] },
    ]);
  });
});
