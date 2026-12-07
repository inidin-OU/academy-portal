import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { GraphMailer } from "../src/mail/mailer.js";
import { renderMail } from "../src/mail/templates.js";

// Fake Entra ID token endpoint + Microsoft Graph.
const requests: { path: string; auth?: string; body: string }[] = [];
let tokens = 0;
let graphStatus = 202;
let rejectTokenOnce = false;
const server: Server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    requests.push({ path: req.url!, auth: req.headers.authorization, body });
    if (req.url!.endsWith("/oauth2/v2.0/token")) {
      tokens++;
      return res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ access_token: `tok-${tokens}`, expires_in: 3599, token_type: "Bearer" }));
    }
    if (rejectTokenOnce) {
      rejectTokenOnce = false;
      return res
        .writeHead(401, { "content-type": "application/json" })
        .end(JSON.stringify({ error: { code: "InvalidAuthenticationToken", message: "expired" } }));
    }
    if (graphStatus !== 202)
      return res
        .writeHead(graphStatus, { "content-type": "application/json" })
        .end(JSON.stringify({ error: { code: "ErrorAccessDenied", message: "Access is denied." } }));
    res.writeHead(202).end();
  });
});
let base = "";
beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

const mailer = () =>
  new GraphMailer(
    {
      tenantId: "contoso-tenant",
      clientId: "app-id",
      clientSecret: "app-secret",
      sender: "no-reply@example.org",
      loginUrl: base,
      graphUrl: base,
    },
    "Academy <no-reply@example.org>",
  );
const mail = renderMail("invite", "de", "Lena@Example.com", {
  name: "Lena",
  organisation: "Pflegeschule",
  link: "https://academy.example/auth/invite#token=x",
});

describe("Microsoft 365 mail", () => {
  it("signs in as the app and sends through Graph sendMail, reusing the token", async () => {
    const m = mailer();
    await m.send(mail);
    await m.send(mail);
    const tokenReq = requests.find((r) => r.path.endsWith("/token"))!;
    expect(tokenReq.path).toBe("/contoso-tenant/oauth2/v2.0/token");
    const form = new URLSearchParams(tokenReq.body);
    expect(Object.fromEntries(form)).toEqual({
      grant_type: "client_credentials",
      client_id: "app-id",
      client_secret: "app-secret",
      scope: `${base}/.default`,
    });
    const sends = requests.filter((r) => r.path.includes("/sendMail"));
    expect(sends).toHaveLength(2);
    expect(sends[0]!.path).toBe("/v1.0/users/no-reply%40example.org/sendMail");
    expect(sends[0]!.auth).toBe("Bearer tok-1");
    expect(tokens).toBe(1); // cached
    const body = JSON.parse(sends[0]!.body);
    expect(body).toMatchObject({
      saveToSentItems: false,
      message: {
        subject: "Einladung zu Pflegeschule",
        body: { contentType: "HTML" },
        toRecipients: [{ emailAddress: { address: "lena@example.com" } }],
        from: { emailAddress: { address: "no-reply@example.org", name: "Academy" } },
      },
    });
    expect(body.message.body.content).toContain("Einladung annehmen");
  });

  it("gets a new token once when Graph rejects the current one, and reports failures clearly", async () => {
    const m = mailer();
    await m.send(mail);
    const before = tokens;
    rejectTokenOnce = true;
    await m.send(mail);
    expect(tokens).toBe(before + 1);
    graphStatus = 403;
    await expect(m.send(mail)).rejects.toThrow(/sendMail failed \(403 ErrorAccessDenied\): Access is denied/);
    graphStatus = 202;
  });
});
