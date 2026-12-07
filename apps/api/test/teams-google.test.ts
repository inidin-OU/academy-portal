import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { exportPKCS8, generateKeyPair, jwtVerify } from "jose";
import type { SsoConnectionView, TeamDetail } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

// ── A fake Google token endpoint and Directory API ──────────────────────
interface Member {
  id: string;
  email: string;
  type: "USER" | "GROUP";
  status: "ACTIVE" | "SUSPENDED";
}
const groups = new Map<string, Member[]>();
let publicKey: CryptoKey;
let privatePem = "";
let base = "";
const google: Server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    void (async () => {
      const url = new URL(req.url!, "http://x");
      const json = (status: number, v: unknown) =>
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v));
      if (url.pathname === "/token") {
        const form = new URLSearchParams(body);
        try {
          const { payload } = await jwtVerify(form.get("assertion")!, publicKey, {
            audience: `${base}/token`,
            issuer: "reader@project.iam.gserviceaccount.com",
          });
          if (
            form.get("grant_type") !== "urn:ietf:params:oauth:grant-type:jwt-bearer" ||
            !String(payload.scope).includes("admin.directory.group.member.readonly")
          )
            throw new Error("bad");
          return json(200, { access_token: `tok-${payload.sub}`, expires_in: 3600 });
        } catch {
          return json(400, { error: "invalid_grant" });
        }
      }
      if (!(req.headers.authorization ?? "").startsWith("Bearer tok-")) return json(401, {});
      if (url.pathname === "/groups") {
        const q = /^name:(.*)\*$/.exec(url.searchParams.get("query") ?? "")?.[1] ?? "";
        return json(200, {
          groups: [...groups.keys()]
            .filter((g) => g.startsWith(q))
            .map((g) => ({ id: `id-${g}`, email: g, name: g.split("@")[0] })),
        });
      }
      const m = /^\/groups\/([^/]+)\/members$/.exec(url.pathname);
      if (m) {
        const key = decodeURIComponent(m[1]!);
        if (key.startsWith("forbidden"))
          return json(403, { error: { message: "Not Authorized to access this resource/api" } });
        const all = groups.get(key) ?? [];
        const second = url.searchParams.get("pageToken") === "p2";
        return json(200, {
          members: second ? all.slice(2) : all.slice(0, 2),
          ...(!second && all.length > 2 ? { nextPageToken: "p2" } : {}),
        });
      }
      json(404, {});
    })();
  });
});

let ctx: TestContext;
const txt = new Map<string, string[]>();
beforeAll(async () => {
  await new Promise<void>((r) => google.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(google.address() as AddressInfo).port}`;
  const keys = await generateKeyPair("RS256", { extractable: true });
  publicKey = keys.publicKey as CryptoKey;
  privatePem = await exportPKCS8(keys.privateKey);
  ctx = await createTestApp({ googleApis: { tokenUrl: `${base}/token`, directoryUrl: base } });
  ctx.services.dns.resolveTxt = async (name) => {
    const v = txt.get(name);
    if (!v) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return v.map((x) => [x]);
  };
});
afterAll(async () => {
  await ctx.close();
  google.closeAllConnections();
  await new Promise((r) => google.close(r));
});

const call = (method: "GET" | "POST" | "PUT", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

describe("teams from Google Workspace groups", () => {
  it("reads groups with a service account and follows them", async () => {
    const org = await signup(ctx.app);
    let c = (
      await call("POST", "/v1/admin/sso/connections", org.token, {
        provider: "google",
        name: "Workspace",
        clientId: "g",
        clientSecret: "google-secret-1",
      })
    ).json().connection as SsoConnectionView;
    const domain = `ws-${randomBytes(4).toString("hex")}.test`;
    const record = (await call("POST", `/v1/admin/sso/connections/${c.id}/domains`, org.token, { domain })).json()
      .connection.domains[0].record;
    txt.set(record.name, [record.value]);
    await call("POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`, org.token);

    expect(
      (
        await call("PUT", `/v1/admin/sso/connections/${c.id}/directory`, org.token, {
          key: "this is not a key file",
          admin: `admin@${domain}`,
        })
      ).json().error,
    ).toBe("invalid_key");
    const key = JSON.stringify({
      type: "service_account",
      client_email: "reader@project.iam.gserviceaccount.com",
      private_key: privatePem,
    });
    c = (
      await call("PUT", `/v1/admin/sso/connections/${c.id}/directory`, org.token, { key, admin: `admin@${domain}` })
    ).json().connection;
    expect(c.directory).toEqual({ serviceAccount: "reader@project.iam.gserviceaccount.com", admin: `admin@${domain}` });
    expect(JSON.stringify(c)).not.toContain("PRIVATE KEY");

    const group = `sales-${randomBytes(3).toString("hex")}@${domain}`;
    groups.set(group, [
      { id: "g-1", email: `ana@${domain}`, type: "USER", status: "ACTIVE" },
      { id: "g-2", email: `ben@${domain}`, type: "USER", status: "SUSPENDED" },
      { id: "g-3", email: "cleo@elsewhere.test", type: "USER", status: "ACTIVE" },
      { id: "g-4", email: `team@${domain}`, type: "GROUP", status: "ACTIVE" },
      { id: "g-5", email: `dan@${domain}`, type: "USER", status: "ACTIVE" },
    ]);
    const found = await call(
      "GET",
      `/v1/teams/entra-groups?${new URLSearchParams({ connectionId: c.id, q: "sales" })}`,
      org.token,
    );
    expect(found.json().groups).toContainEqual({ id: group, displayName: group.split("@")[0], mail: group });

    const team = (
      await call("POST", "/v1/teams", org.token, { name: "Sales", directory: { connectionId: c.id, groupId: group } })
    ).json().team as TeamDetail;
    expect(team).toMatchObject({ source: "google", syncError: null });
    expect(team.people.map((p) => p.email).sort()).toEqual([`ana@${domain}`, `dan@${domain}`]);

    // Dan leaves the group.
    groups.set(group, [{ id: "g-1", email: `ana@${domain}`, type: "USER", status: "ACTIVE" }]);
    const synced = (await call("POST", `/v1/teams/${team.id}/sync`, org.token)).json().team as TeamDetail;
    expect(synced.people.map((p) => p.email)).toEqual([`ana@${domain}`]);

    // Without delegation Google refuses; the team says what to fix.
    const locked = (
      await call("POST", "/v1/teams", org.token, {
        name: "Locked",
        directory: { connectionId: c.id, groupId: `forbidden@${domain}` },
      })
    ).json().team as TeamDetail;
    expect(locked.syncError).toContain("domain-wide delegation");
  });
});
