import { describe, expect, it } from "vitest";
import { adminConsoleOf } from "../src/config.js";

// The support team's mails link to the console (ADR 0264). Without ADMIN_CONSOLE_URL, the address the
// installers give it: admin.<base> beside portal.<base>, not admin.portal.<base>.
describe("the admin console's address by default", () => {
  it("is admin.<base> for a web app at portal.<base>, keeping scheme and port", () => {
    expect(adminConsoleOf("https://portal.academy.example.com")).toBe("https://admin.academy.example.com");
    expect(adminConsoleOf("https://portal.academy.example.com:8443/")).toBe("https://admin.academy.example.com:8443");
  });

  it("is admin.<host> for a web app on another name", () => {
    expect(adminConsoleOf("https://academy.example.org")).toBe("https://admin.academy.example.org");
    expect(adminConsoleOf("https://learn.portal.example.org")).toBe("https://admin.learn.portal.example.org");
  });
});
