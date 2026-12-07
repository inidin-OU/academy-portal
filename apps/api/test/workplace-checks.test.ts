import { describe, expect, it } from "vitest";
import type { ExecResult } from "../src/labs/session-host.js";
import { fireWorkplaceEvent, workplaceChecks, workplaceEvents, workplaceTest } from "../src/labs/workplace-checks.js";
import { runMilestoneTests, type CheckTarget } from "../src/labs/milestone-tests.js";

/**
 * The workplace lab's checks and events as the portal reads them (ADR 0554, W3's contract of 03.12.2026), through
 * argument arrays with no shell in between (ADR 0558).
 */

const ran = (stdout: string, exitCode = 0, stderr = ""): ExecResult => ({
  exitCode,
  stdout,
  stderr,
  durationMs: 1,
  timedOut: false,
});

/** The app's answers by its arguments (joined with blanks here); what it was called with, item by item. */
function app(answers: Record<string, ExecResult>) {
  const commands: string[][] = [];
  const exec = async (argv: readonly string[]) => {
    commands.push([...argv]);
    return answers[argv.join(" ")] ?? ran("", 2, "unknown command");
  };
  return { exec, commands };
}

const checks = JSON.stringify({
  version: 1,
  scenario: "Posteingang",
  extra: { ignored: true },
  checks: [
    { key: "reply-sent", title: "Reply sent", passed: true, message: "", weight: 3 },
    { key: "no-leak", title: "Nothing left the company", passed: false, message: "1 mail in quarantine" },
    { title: "no key: dropped", passed: true },
  ],
});

describe("the workplace adapter", () => {
  it("hands every name to the app as an argument of its own", async () => {
    const { exec, commands } = app({
      "workplace checks --json reply-sent no-leak": ran(JSON.stringify({ version: 1, checks: [] })),
    });
    expect((await workplaceChecks(exec, ["reply-sent", "no-leak"])).ok).toBe(true);
    expect(commands).toEqual([["workplace", "checks", "--json", "reply-sent", "no-leak"]]);
  });

  it("reads the checks, tolerating unknown fields and noise before the JSON", async () => {
    const { exec, commands } = app({ "workplace checks --json": ran(`starting…\n${checks}\n`) });
    const got = await workplaceChecks(exec);
    expect(commands).toEqual([["workplace", "checks", "--json"]]);
    expect(got).toEqual({
      ok: true,
      scenario: "Posteingang",
      checks: [
        { key: "reply-sent", title: "Reply sent", passed: true, message: "" },
        { key: "no-leak", title: "Nothing left the company", passed: false, message: "1 mail in quarantine" },
      ],
    });
  });

  it("asks for named checks only with safe names, and says why the app couldn't run", async () => {
    const { exec, commands } = app({
      "workplace checks --json reply-sent": ran(JSON.stringify({ version: 1, checks: [] })),
    });
    expect((await workplaceChecks(exec, ["reply-sent"])).ok).toBe(true);
    expect(await workplaceChecks(exec, ["x; rm -rf /"])).toEqual({
      ok: false,
      reason: "not a check name: x; rm -rf /",
    });
    expect(commands).toEqual([["workplace", "checks", "--json", "reply-sent"]]);
    const down = app({ "workplace checks --json": ran("", 2, "the scenario has errors: line 4\n") });
    expect(await workplaceChecks(down.exec)).toEqual({ ok: false, reason: "the scenario has errors: line 4" });
  });

  it("passes a test by all checks, the named ones, or a count", async () => {
    const { exec } = app({
      "workplace checks --json": ran(checks),
      "workplace checks --json reply-sent": ran(
        JSON.stringify({ checks: [{ key: "reply-sent", title: "Reply sent", passed: true }] }),
      ),
    });
    const all = await workplaceTest(exec, {});
    expect(all).toMatchObject({ passed: false, detail: "not passing: Nothing left the company" });
    expect(all.output).toBe("✓ Reply sent\n✗ Nothing left the company: 1 mail in quarantine");
    expect(await workplaceTest(exec, { passed: ["reply-sent"] })).toMatchObject({ passed: true, detail: null });
    expect(await workplaceTest(exec, { minPassed: 1 })).toMatchObject({ passed: true });
    expect(await workplaceTest(exec, { minPassed: 2 })).toMatchObject({
      passed: false,
      detail: "1 of at least 2 checks pass",
    });
  });

  it("runs as a milestone test's adapter", async () => {
    const { exec } = app({ "workplace checks --json": ran(checks) });
    const target = { execArgv: exec, actions: {}, webPort: null, language: "workplace" } as unknown as CheckTarget;
    const [r] = await runMilestoneTests(target, [
      {
        key: "inbox",
        title: "Inbox handled",
        adapter: "workplace",
        expect: { contains: [], excludes: [], minPassed: 1 },
      } as never,
    ]);
    expect(r).toMatchObject({ key: "inbox", adapter: "workplace", passed: true });
  });

  it("lists the scenario's events and fires one by a checked name", async () => {
    const { exec, commands } = app({
      "workplace events --json": ran(
        JSON.stringify({
          version: 1,
          scenario: "Posteingang",
          events: [
            { name: "ceo-mail", title: "Mail from the CEO", manual: true, at: null, on: false, fired: false },
            { name: "Bad Name", title: "dropped", manual: true },
            { name: "late", title: "At minute 5", manual: false, at: 5 },
          ],
        }),
      ),
      "workplace event --json ceo-mail": ran(
        JSON.stringify({ ok: true, name: "ceo-mail", title: "Mail from the CEO" }),
      ),
    });
    const events = await workplaceEvents(exec);
    expect(events.ok && events.events.map((e) => [e.name, e.manual])).toEqual([
      ["ceo-mail", true],
      ["late", false],
    ]);
    expect(await fireWorkplaceEvent(exec, "ceo-mail")).toEqual({ ok: true, reason: null });
    // Only a manual event this session's scenario lists, compared exactly.
    const notListed = { ok: false, reason: "this session's scenario has no such manual event" };
    expect(await fireWorkplaceEvent(exec, "gone")).toEqual(notListed);
    expect(await fireWorkplaceEvent(exec, "late")).toEqual(notListed);
    expect(await fireWorkplaceEvent(exec, "ceo-mail2")).toEqual(notListed);
    // Hostile names never reach a command.
    for (const hostile of ["x; rm -rf /", "$(id)", "`id`", "ceo-mail\nreboot", "ceo-mail'", "../x", ""])
      expect(await fireWorkplaceEvent(exec, hostile)).toEqual({ ok: false, reason: "not an event name" });
    expect(commands.filter((c) => c[1] === "event")).toEqual([["workplace", "event", "--json", "ceo-mail"]]);
  });
});
