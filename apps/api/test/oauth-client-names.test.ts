import { describe, expect, it } from "vitest";
import { reservedClientName } from "../src/modules/mcp/client-names.js";

// A registered agent may not take the platform's name (ADR 0343); only the server name our own pages give may
// follow a client's name in brackets, exactly as MCP clients append it (note of 01.12.2026).
describe("names a registered agent may take", () => {
  it("lets through ordinary names and our server name appended to them", () => {
    for (const name of [
      "Claude Code (academy)",
      "Claude Code (akademie)",
      "Claude Code (plugin:academy:academy)",
      "Codex",
      "Claude",
      "ChatGPT",
      "Claude Code (lms)",
      "Wiki3D helper",
    ])
      expect(reservedClientName(name), name).toBe(false);
  });

  it("refuses the platform's names, also with our server name after them", () => {
    for (const name of [
      "Learning Companion",
      "Learning companion",
      "Learning-Companion",
      "My Academy app",
      "Akademie Helfer",
      "Academy tools",
      "Academy (academy)",
      "academy (academy)",
      "Learning Companion (plugin:academy:academy)",
      "Helper (Learning Companion)",
      "Academy (helper)",
    ])
      expect(reservedClientName(name), name).toBe(true);
  });

  it("refuses the ways around it: look-alike letters, spacing, accents, other brackets", () => {
    for (const name of [
      "Аcademy",
      "Аcademy (academy)",
      "Claude Code (аcademy)",
      "Αcademy",
      "A c a d e m y",
      "A.c.a.d.e.m.y helper",
      "Acadёmy",
      "Académy",
      "Aca​demy",
      "Ａｃａｄｅｍｙ",
      "Claude Code ((academy))",
      "Claude Code (academy) (academy)",
      "Claude Code (Academy app)",
      "Claude Code (academy)x",
      "Claude Code [academy]",
      "(academy)",
      " (academy)",
      "Claude Code (ACADEMY)",
      "Academy (plugin:academy:academy)",
      "Аcademy (plugin:academy:academy)",
      "(plugin:academy:academy)",
      " (plugin:academy:academy)",
      "Claude Code ((plugin:academy:academy))",
      "Claude Code (plugin:аcademy:academy)",
    ])
      expect(reservedClientName(name), name).toBe(true);
  });
});
