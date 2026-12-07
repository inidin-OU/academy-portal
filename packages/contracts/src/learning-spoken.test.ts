import { describe, expect, it } from "vitest";
import { gradeQuestion, isPracticeQuestion, QuizQuestion, toPublicQuestion } from "./learning";

const dictation = QuizQuestion.parse({
  id: "d",
  type: "dictation",
  language: "es",
  say: "¿Dónde está la estación?",
  prompt: "Schreiben Sie, was Sie hören.",
  options: [],
  correctOptionIds: [],
});

describe("spoken questions (ADR 0204)", () => {
  it("grades dictation by its words, never shows what is heard, and leaves practice out", () => {
    expect(gradeQuestion(dictation, ["donde está la estación"])).toBe(false);
    expect(gradeQuestion(dictation, ["  ¿DÓNDE está la estación  "])).toBe(true);
    expect(toPublicQuestion(dictation)).toMatchObject({ type: "dictation", audio: true, language: "es", options: [] });
    expect(toPublicQuestion(dictation).say).toBeUndefined();
    const repeat = QuizQuestion.parse({
      id: "r",
      type: "repeat",
      language: "es",
      say: "Buenos días",
      prompt: "Sprechen Sie nach.",
      options: [],
      correctOptionIds: [],
    });
    expect(toPublicQuestion(repeat).say).toBe("Buenos días");
    expect(isPracticeQuestion(repeat)).toBe(true);
    expect(isPracticeQuestion(dictation)).toBe(false);
  });

  it("needs a language, what is said, and a role play's card", () => {
    expect(
      QuizQuestion.safeParse({
        id: "x",
        type: "listen",
        say: "Hola",
        prompt: "?",
        options: [
          { id: "a", text: "a" },
          { id: "b", text: "b" },
        ],
        correctOptionIds: ["a"],
      }).success,
    ).toBe(false);
    expect(
      QuizQuestion.safeParse({
        id: "x",
        type: "dictation",
        language: "es",
        prompt: "?",
        options: [],
        correctOptionIds: [],
      }).success,
    ).toBe(false);
    expect(
      QuizQuestion.safeParse({
        id: "x",
        type: "roleplay",
        language: "es",
        prompt: "?",
        options: [],
        correctOptionIds: [],
      }).success,
    ).toBe(false);
    expect(
      QuizQuestion.safeParse({
        id: "x",
        type: "speak",
        language: "es",
        prompt: "Erzählen Sie.",
        options: [],
        correctOptionIds: [],
      }).success,
    ).toBe(true);
  });
});
