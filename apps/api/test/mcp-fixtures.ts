// The MCP tests' shared fixtures (ADR 0175, 0371): an access token for a session, JSON-RPC requests to the MCP
// server, a tool call and the tool list. mcp*.test.ts are one topic in two files (each builds its own app).
import { expect } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { bearer, OPERATOR_PASSWORD, type TestContext } from "./helpers.js";

/** The MCP helpers on a test file's app (JSON-RPC ids counted per file): `ctx` gives the app once made. */
export function mcpFixtures(ctx: () => TestContext) {
  async function tokenFor(session: AuthResponse, name = "Claude", extra: object = {}) {
    // A token needs the person's confirmation (ADR 0371): accounts with a password give it, the others signed in just now.
    const make = (more: object) =>
      ctx().app.inject({
        method: "POST",
        url: "/v1/me/tokens",
        headers: bearer(session.token),
        payload: { name, ...extra, ...more },
      });
    let res = await make({});
    if (res.json().error === "wrong_password") res = await make({ password: OPERATOR_PASSWORD });
    expect(res.statusCode).toBe(201);
    return res.json() as { secret: string; token: { id: string; prefix: string }; mcpUrl: string };
  }

  let rpcId = 0;
  async function rpc(
    secret: string,
    method: string,
    params?: object,
    extra: Record<string, string> = {},
    url = "/v1/mcp",
  ) {
    const res = await ctx().app.inject({
      method: "POST",
      url,
      headers: {
        authorization: `Bearer ${secret}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...extra,
      },
      payload: { jsonrpc: "2.0", id: ++rpcId, method, ...(params ? { params } : {}) },
    });
    return res;
  }
  const call = async (secret: string, name: string, args: object = {}) => {
    const res = await rpc(secret, "tools/call", { name, arguments: args });
    expect(res.statusCode).toBe(200);
    return res.json().result as {
      content: { type: string; text: string }[];
      structuredContent?: Record<string, unknown>;
      isError?: boolean;
    };
  };
  const toolNames = async (secret: string) =>
    ((await rpc(secret, "tools/list")).json().result.tools as { name: string }[]).map((t) => t.name);
  return { tokenFor, rpc, call, toolNames };
}
