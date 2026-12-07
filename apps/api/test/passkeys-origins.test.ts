import { describe, expect, it } from "vitest";
import { Passkeys } from "../src/auth/passkeys.js";

// The constructor only reads its settings; nothing touches the database or Redis.
const deps = {} as ConstructorParameters<typeof Passkeys>[0];

describe("passkeys' relying party and origins", () => {
  it("defaults to the web address", () => {
    const p = new Passkeys(deps, "https://academy.example.com/", "Academy");
    expect(p.rpId).toBe("academy.example.com");
    expect(p.origins).toEqual(["https://academy.example.com"]);
  });

  it("keeps the parent domain when the web app moves to a subdomain", () => {
    const p = new Passkeys(deps, "https://portal.academy.example.com", "Academy", {
      rpId: "academy.example.com",
      origins: ["https://portal.academy.example.com/", "https://academy.example.com"],
    });
    expect(p.rpId).toBe("academy.example.com");
    expect(p.origins).toEqual(["https://portal.academy.example.com", "https://academy.example.com"]);
  });

  it("refuses an origin that isn't on the relying party", () => {
    expect(
      () =>
        new Passkeys(deps, "https://portal.academy.example.com", "Academy", {
          rpId: "academy.example.com",
          origins: ["https://evil.example.com"],
        }),
    ).toThrow(/not on academy\.example\.com/);
    expect(
      () => new Passkeys(deps, "https://academy.example.com", "Academy", { rpId: "portal.academy.example.com" }),
    ).toThrow(/not on portal/);
    // A look-alike suffix is not a parent domain.
    expect(
      () => new Passkeys(deps, "https://notacademy.example.com", "Academy", { rpId: "academy.example.com" }),
    ).toThrow();
  });
});
