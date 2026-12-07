/** Pin the password format used in both sign-in services and reject records outside that contract. */
import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/auth/passwords.js";

// Independently derived from the historical production profile, a fixed public salt and a test-only phrase.
const legacyRecord = "scrypt$32768$8$3$AAECAwQFBgcICQoLDA0ODw==$ZX7NuiT9WMb3raA+EwOEyzwjV897BPZVcirvXCp74I4=";

describe("stored password records", () => {
  it("verifies the historical profile and rejects a different phrase", async () => {
    expect(await verifyPassword("academy fixture", legacyRecord)).toBe(true);
    expect(await verifyPassword("different phrase", legacyRecord)).toBe(false);
  });

  it("round-trips a fresh record across Unicode normalization forms", async () => {
    const stored = await hashPassword("Café");
    expect(await verifyPassword("Cafe\u0301", stored)).toBe(true);
  });

  it("rejects unavailable credentials", async () => {
    expect(await verifyPassword("academy fixture", null)).toBe(false);
  });

  it.each([
    ["unregistered cost profile", legacyRecord.replace("$32768$", "$32769$")],
    ["incomplete digest", legacyRecord.slice(0, -4)],
    ["noncanonical salt", legacyRecord.replace("Dw==", "Dx==")],
    ["noncanonical digest", legacyRecord.replace("4I4=", "4I5=")],
    ["extra field", legacyRecord + "$unused"],
  ])("rejects a record with %s", async (_reason, record) => {
    expect(await verifyPassword("academy fixture", record)).toBe(false);
  });
});
