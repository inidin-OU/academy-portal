import { describe, expect, it } from "vitest";
import { accountChoices, offersNewAccount } from "./account-choices";

// The way to a new account (sign-in page → "Create an account" → student or organisation account).
describe("the choice of a new account", () => {
  it("offers what the platform allows: students only when they may sign up, organisations unless they may not", () => {
    expect(accountChoices({ signup: true, studentSignup: true })).toEqual({ student: true, organisation: true });
    expect(accountChoices({ signup: false, studentSignup: true })).toEqual({ student: true, organisation: false });
    expect(accountChoices({ signup: true, studentSignup: false })).toEqual({ student: false, organisation: true });
    expect(accountChoices({ signup: false, studentSignup: false })).toEqual({ student: false, organisation: false });
  });

  it("shows both without an answer from the server, which checks each sign-up itself", () => {
    expect(accountChoices(null)).toEqual({ student: true, organisation: true });
  });

  it("is offered on the sign-in page only with a way open, and never on an organisation's own sign-in", () => {
    expect(offersNewAccount({ signup: true, studentSignup: true }, false)).toBe(true);
    expect(offersNewAccount({ signup: false, studentSignup: true }, false)).toBe(true);
    expect(offersNewAccount({ signup: false, studentSignup: false }, false)).toBe(false);
    expect(offersNewAccount(null, false)).toBe(true);
    expect(offersNewAccount({ signup: true, studentSignup: true }, true)).toBe(false);
  });
});
