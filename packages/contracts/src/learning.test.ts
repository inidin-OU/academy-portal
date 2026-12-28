import { describe, expect, it } from "vitest";
import { QuizContent, gradeQuestion, toPublicQuestion, type QuizQuestion } from "./learning";

const q: QuizQuestion = {
  id: "q1",
  prompt: "Which are L4 services?",
  options: [
    { id: "a", text: "ClusterIP" },
    { id: "b", text: "NodePort" },
    { id: "c", text: "Ingress" },
  ],
  correctOptionIds: ["a", "b"],
  explanation: "Ingress is L7.",
};

describe("gradeQuestion", () => {
  it("requires exactly the correct option set", () => {
    expect(gradeQuestion(q, ["b", "a"])).toBe(true);
    expect(gradeQuestion(q, ["a"])).toBe(false);
    expect(gradeQuestion(q, ["a", "b", "c"])).toBe(false);
    expect(gradeQuestion(q, undefined)).toBe(false);
  });
});

describe("toPublicQuestion", () => {
  it("strips answers and flags multi-select", () => {
    const pub = toPublicQuestion(q);
    expect(pub).not.toHaveProperty("correctOptionIds");
    expect(pub).not.toHaveProperty("explanation");
    expect(pub.multiple).toBe(true);
  });

  it("passes on what a question shows and its answers' pictures, nothing about the right answer (ADR 0594)", () => {
    const url = `/v1/lesson-pictures/${"1".repeat(8)}-1111-1111-1111-${"1".repeat(12)}/${"2".repeat(8)}-2222-2222-2222-${"2".repeat(12)}/abcdefghijklmnop.png`;
    const shown = QuizContent.parse({
      questions: [
        {
          ...q,
          media: { kind: "code", language: "python", code: "print(1)" },
          options: [
            { id: "a", text: "1", picture: { url, alt: "A one" } },
            { id: "b", text: "2" },
          ],
          correctOptionIds: ["a"],
        },
      ],
    }).questions[0]!;
    const pub = toPublicQuestion(shown);
    expect(pub.media).toEqual({ kind: "code", language: "python", code: "print(1)" });
    expect(pub.options[0]).toEqual({ id: "a", text: "1", picture: { url, alt: "A one" } });
    expect(pub.options[1]).not.toHaveProperty("picture");
    expect(() =>
      QuizContent.parse({
        questions: [{ ...q, media: { kind: "picture", url: "https://elsewhere.test/x.png", alt: "" } }],
      }),
    ).toThrow();
  });
});

describe("QuizContent", () => {
  it("rejects answers that point at missing options and duplicate ids", () => {
    expect(QuizContent.safeParse({ questions: [{ ...q, correctOptionIds: ["z"] }] }).success).toBe(false);
    expect(QuizContent.safeParse({ questions: [q, q] }).success).toBe(false);
    expect(QuizContent.parse({ questions: [q] }).passThreshold).toBe(0.7);
  });
});

describe("question kinds", () => {
  const order: QuizQuestion = {
    id: "o",
    type: "order",
    prompt: "Order",
    options: [
      { id: "x", text: "1" },
      { id: "y", text: "2" },
      { id: "z", text: "3" },
    ],
    correctOptionIds: ["x", "y", "z"],
    explanation: "",
  };
  const match: QuizQuestion = {
    id: "m",
    type: "match",
    prompt: "Match",
    options: [
      { id: "a", text: "DE", match: "Berlin" },
      { id: "b", text: "FR", match: "Paris" },
    ],
    correctOptionIds: [],
    explanation: "",
  };
  const num: QuizQuestion = {
    id: "n",
    type: "number",
    prompt: "Pi",
    options: [],
    correctOptionIds: [],
    number: { value: 3.14, tolerance: 0.01 },
    explanation: "",
  };
  const text: QuizQuestion = {
    id: "t",
    type: "text",
    prompt: "Capital of Germany",
    options: [],
    correctOptionIds: [],
    accepted: ["Berlin"],
    explanation: "",
  };

  it("grades order, match, number and text", () => {
    expect(gradeQuestion(order, ["x", "y", "z"])).toBe(true);
    expect(gradeQuestion(order, ["y", "x", "z"])).toBe(false);
    expect(gradeQuestion(match, ["a=berlin", "b= Paris "])).toBe(true);
    expect(gradeQuestion(match, ["a=Paris", "b=Berlin"])).toBe(false);
    expect(gradeQuestion(num, ["3,145"])).toBe(true);
    expect(gradeQuestion(num, ["3.2"])).toBe(false);
    expect(gradeQuestion(num, [""])).toBe(false);
    expect(gradeQuestion(text, ["  berlin "])).toBe(true);
    expect(gradeQuestion(text, ["Hamburg"])).toBe(false);
  });

  it("keeps answers out of what learners see", () => {
    const m = toPublicQuestion(match);
    expect(JSON.stringify(m.options)).not.toContain("Berlin");
    expect(m.matches?.sort()).toEqual(["Berlin", "Paris"]);
    expect(toPublicQuestion(num)).toMatchObject({ options: [] });
    expect(JSON.stringify(toPublicQuestion(text))).not.toContain("Berlin");
    expect(
      toPublicQuestion(order)
        .options.map((o) => o.id)
        .sort(),
    ).toEqual(["x", "y", "z"]);
  });

  it("validates each kind and allows quizzes made only of drawn questions", () => {
    expect(QuizContent.safeParse({ questions: [{ ...order, correctOptionIds: ["x"] }] }).success).toBe(false);
    expect(QuizContent.safeParse({ questions: [{ ...num, number: undefined }] }).success).toBe(false);
    expect(
      QuizContent.safeParse({
        questions: [
          {
            ...match,
            options: [
              { id: "a", text: "DE" },
              { id: "b", text: "FR" },
            ],
          },
        ],
      }).success,
    ).toBe(false);
    expect(QuizContent.safeParse({ questions: [] }).success).toBe(false);
    expect(
      QuizContent.safeParse({ questions: [], draw: { bankIds: ["00000000-0000-4000-8000-000000000000"], count: 3 } })
        .success,
    ).toBe(true);
  });
});
