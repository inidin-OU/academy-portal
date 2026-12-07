import { describe, expect, it } from "vitest";
import { apiUrlFor } from "./api-base";

describe("default API address", () => {
  it("uses the api. subdomain of a real domain", () => {
    expect(apiUrlFor("https:", "academy.example.org")).toBe("https://api.academy.example.org");
  });
  it("uses port 4000 for localhost and IP addresses", () => {
    expect(apiUrlFor("http:", "localhost")).toBe("http://localhost:4000");
    expect(apiUrlFor("http:", "203.0.113.10")).toBe("http://203.0.113.10:4000");
    expect(apiUrlFor("http:", "[::1]")).toBe("http://[::1]:4000");
  });
});
