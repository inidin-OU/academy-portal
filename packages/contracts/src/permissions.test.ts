import { describe, expect, it } from "vitest";
import type { Role } from "./api";
import { seesCompliance } from "./permissions";

const as = (...roles: Role[]) => ({ roles });

describe("compliance of required trainings (ADR 0135)", () => {
  // The page once asked for trainers or administrators while the API let in trainers and HR: HR saw
  // the menu item and was turned away, administrators saw a page whose calls failed.
  it("opens to trainers and HR, on their own or together with other duties", () => {
    for (const who of [as("trainer"), as("hr"), as("accounting", "hr"), as("hr", "trainer"), as("global_admin")]) {
      expect(seesCompliance(who), who.roles.join("+")).toBe(true);
    }
  });

  it("stays closed to administrators, accounting and learners without HR or teaching", () => {
    for (const who of [
      as("org_admin"),
      as("accounting"),
      as("org_admin", "accounting"),
      as("student"),
      as("mentor", "mentee"),
      null,
    ]) {
      expect(seesCompliance(who), who?.roles.join("+") ?? "nobody").toBe(false);
    }
  });
});
