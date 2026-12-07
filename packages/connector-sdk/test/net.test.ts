import { describe, expect, it } from "vitest";
import { checkReach, isPrivateAddress } from "../src/net";

describe("where a connector the portal runs may reach", () => {
  it("knows every spelling of a private address", () => {
    for (const ip of [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.5.4",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "::",
      "::ffff:7f00:1",
      "::ffff:127.0.0.1",
      "fc00::1",
      "fe80::1",
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ["93.184.216.34", "2606:4700::1111"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it("refuses private addresses when only public ones are allowed", async () => {
    await expect(checkReach("https://[::ffff:7f00:1]/x", { publicOnly: true })).rejects.toThrow(/public/);
    await expect(checkReach("https://127.0.0.1/x", { publicOnly: true })).rejects.toThrow(/public/);
    await expect(checkReach("http://example.org/x", { publicOnly: true })).rejects.toThrow(/https/);
    expect((await checkReach("http://10.0.0.5/x", { publicOnly: false })).host).toBe("10.0.0.5");
  });
});
