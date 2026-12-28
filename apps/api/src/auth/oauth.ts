// Sign-in with Google, Microsoft and GitHub: the authorization-code flow with PKCE and the person's profile.
import { createHash, randomBytes } from "node:crypto";
import type { OAuthProvider } from "@academy/contracts";
import type { OAuthClientConfig, OAuthConfig } from "../config.js";
import { outboundFetch } from "../integrations/http.js";
import { unreadBody } from "../logging/ignored.js";

export interface OAuthProfile {
  subject: string;
  email: string | null;
  /** True only when the provider vouches that the person controls this address. */
  emailVerified: boolean;
  name: string | null;
}

interface Endpoints {
  authorize: string;
  token: string;
  userinfo: string;
  emails?: string;
  scope: string;
}

function defaults(provider: OAuthProvider, c: OAuthClientConfig): Endpoints {
  switch (provider) {
    case "google":
      return {
        authorize: "https://accounts.google.com/o/oauth2/v2/auth",
        token: "https://oauth2.googleapis.com/token",
        userinfo: "https://openidconnect.googleapis.com/v1/userinfo",
        scope: "openid email profile",
      };
    case "microsoft": {
      const tenant = c.tenant ?? "common";
      return {
        authorize: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
        token: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
        userinfo: "https://graph.microsoft.com/oidc/userinfo",
        scope: "openid email profile",
      };
    }
    case "github":
      return {
        authorize: "https://github.com/login/oauth/authorize",
        token: "https://github.com/login/oauth/access_token",
        userinfo: "https://api.github.com/user",
        emails: "https://api.github.com/user/emails",
        scope: "read:user user:email",
      };
  }
}

export const pkcePair = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

/**
 * Authorization-code flow with PKCE against Google, Microsoft (Entra ID) and
 * GitHub. Identity comes from the provider's userinfo endpoint over the
 * access token we just obtained server-to-server, so no id_token validation
 * (and no per-tenant Microsoft issuer handling) is needed.
 */
export class OAuthClients {
  constructor(private readonly config: OAuthConfig) {}

  enabled(): OAuthProvider[] {
    return (["google", "microsoft", "github"] as const).filter((p) => this.config[p]);
  }

  private endpoints(p: OAuthProvider): Endpoints & { client: OAuthClientConfig } {
    const client = this.config[p];
    if (!client) throw new Error(`${p} sign-in is not configured`);
    return { ...defaults(p, client), ...client.endpoints, client };
  }

  authorizeUrl(
    p: OAuthProvider,
    input: { state: string; challenge: string; redirectUri: string; loginHint?: string },
  ): string {
    const e = this.endpoints(p);
    const url = new URL(e.authorize);
    url.searchParams.set("client_id", e.client.clientId);
    url.searchParams.set("redirect_uri", input.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", e.scope);
    url.searchParams.set("state", input.state);
    url.searchParams.set("code_challenge", input.challenge);
    url.searchParams.set("code_challenge_method", "S256");
    if (p !== "github") url.searchParams.set("prompt", "select_account");
    if (input.loginHint) url.searchParams.set(p === "github" ? "login" : "login_hint", input.loginHint);
    return url.toString();
  }

  async profile(
    p: OAuthProvider,
    input: { code: string; verifier: string; redirectUri: string },
  ): Promise<OAuthProfile> {
    const e = this.endpoints(p);
    const tokenRes = await outboundFetch(e.token, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: input.code,
        redirect_uri: input.redirectUri,
        client_id: e.client.clientId,
        client_secret: e.client.clientSecret,
        code_verifier: input.verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const tok = (await tokenRes.json().catch(unreadBody("auth.oauth", {}))) as {
      access_token?: string;
      error?: string;
    };
    if (!tokenRes.ok || !tok.access_token)
      throw new Error(`${p} token exchange failed: ${tok.error ?? tokenRes.status}`);
    const get = async <T>(url: string): Promise<T> => {
      const res = await outboundFetch(url, {
        headers: { authorization: `Bearer ${tok.access_token}`, accept: "application/json", "user-agent": "Academy" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`${p} profile request failed: ${res.status}`);
      return res.json() as Promise<T>;
    };

    if (p === "github") {
      const user = await get<{ id: number; name: string | null; login: string }>(e.userinfo);
      const emails = await get<{ email: string; primary: boolean; verified: boolean }[]>(e.emails!);
      const primary = emails.find((m) => m.primary && m.verified) ?? emails.find((m) => m.verified);
      return {
        subject: String(user.id),
        email: primary?.email.toLowerCase() ?? null,
        emailVerified: Boolean(primary),
        name: user.name ?? user.login,
      };
    }
    const info = await get<{ sub: string; email?: string; email_verified?: boolean; name?: string }>(e.userinfo);
    return {
      subject: info.sub,
      email: info.email?.toLowerCase() ?? null,
      // Microsoft does not vouch for the email claim (it can be set by any directory admin),
      // so a Microsoft account is linked only from a verified context: an invitation or Account settings.
      emailVerified: p === "google" ? info.email_verified === true : false,
      name: info.name ?? null,
    };
  }
}
