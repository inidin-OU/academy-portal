import { describe, expect, it } from "vitest";
import { CONNECTOR_MESSAGE_MAX, connectorMessageForPeople } from "../src/knowledge/connector-message.js";

describe("a connector's message as people may read it", () => {
  it("keeps the provider's code and reason", () => {
    const msg = "Microsoft sign-in failed: AADSTS90002: Tenant 'b7ec8fc4-6ff8-45a4-8bf9-1b08e663d811' not found.";
    expect(connectorMessageForPeople(msg)).toBe(msg);
  });

  it("drops tokens, signatures, query strings and e-mail addresses", () => {
    const jwt = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl";
    const out = connectorMessageForPeople(
      `Graph 403 for https://graph.microsoft.com/v1.0/drives/b!x/items?$filter=a&sig=Zm9vYmFy ` +
        `with Authorization: Bearer ${jwt}, token=abc123secret, owner anna.berg@contoso.com, ` +
        `key 3f9a1c0e7b2d4a6f8e1c3b5d7a9f0e2c4b6d8a0f`,
    );
    expect(out).toContain("Graph 403 for https://graph.microsoft.com/v1.0/drives/b!x/items");
    for (const secret of [jwt, "$filter", "Zm9vYmFy", "abc123secret", "anna.berg@contoso.com", "3f9a1c0e7b2d4a6f"])
      expect(out).not.toContain(secret);
    expect(out).toContain("Bearer [removed]");
    expect(out).toContain("[e-mail]");
  });

  it("is cut to a readable length", () => {
    const out = connectorMessageForPeople(`AADSTS7000215: ${"Invalid client secret provided. ".repeat(20)}`);
    expect(out.length).toBeLessThanOrEqual(CONNECTOR_MESSAGE_MAX);
    expect(out.startsWith("AADSTS7000215: Invalid client secret provided.")).toBe(true);
    expect(out.endsWith("…")).toBe(true);
  });

  it("leaves paths and ids without digits alone", () => {
    const msg = "not found in Microsoft 365: /sites/HumanResourcesDepartmentHandbookArchive/Shared Documents";
    expect(connectorMessageForPeople(msg)).toBe(msg);
  });
});
