import { describe, expect, it } from "vitest";
import { COPY_WORDS, copiedFrom, copyNote, takesOver } from "../src/kits/originality.js";

const PAGE = "https://www.php.net/manual/en/language.variables.basics.php";
const page = [
  "# Basics",
  "Variables in PHP are represented by a dollar sign followed by the name of the variable. The variable name is case-sensitive.",
  "## Naming",
  "A valid variable name starts with a letter or underscore, followed by any number of letters, numbers, or underscores.",
  "## Assignment",
  "By default, variables are always assigned by value.",
  "## References",
  "PHP also offers another way to assign values to variables: assign by reference.",
  "## Predefined variables",
  "    $result = $pdo->query('SELECT name, email FROM users ORDER BY name');",
].join("\n");

describe("the copy check (ADR 0244)", () => {
  it("finds runs of the same words, the same code and a page's outline, and names place and page without the words", () => {
    const found = copiedFrom(
      [
        // Twelve words and more of the page in a row.
        {
          part: "explanation",
          text: "In short: variables in PHP are represented by a dollar sign followed by the name of the variable, as everywhere.",
        },
        { part: "exercise:names", text: "Write a name that PHP accepts and explain your choice." },
        { part: "outline", text: "## Basics\n## Naming\n## Assignment\n## References\nown text" },
      ],
      [
        {
          part: "example:query",
          text: "<?php\n$result = $pdo->query('SELECT name, email FROM users ORDER BY name');\nprint_r($result);",
        },
        {
          part: "example:own",
          text: "<?php\n$names = ['Ada', 'Grace'];\nforeach ($names as $n) echo \"Hello, $n!\\n\";",
        },
      ],
      [{ url: PAGE, text: page }],
    );
    expect(found.map((f) => [f.part, f.kind])).toEqual([
      ["explanation", "words"],
      ["example:query", "code"],
      ["outline", "outline"],
    ]);
    expect(found[0]!.size).toBeGreaterThanOrEqual(COPY_WORDS);
    const notes = found.map(copyNote);
    expect(notes[0]).toContain(PAGE);
    // The note never repeats the words it found.
    expect(notes.join(" ")).not.toContain("dollar sign");
    expect(notes.join(" ")).not.toContain("SELECT");
  });

  it("lets the platform's own words through: the same facts, said differently", () => {
    const own = copiedFrom(
      [
        {
          part: "explanation",
          text: "Every PHP variable starts with $, and its name tells upper and lower case apart: $Name and $name are two variables.",
        },
      ],
      [{ part: "example:own", text: "<?php\n$greeting = 'Hello';\necho $greeting;" }],
      [{ url: PAGE, text: page }],
    );
    expect(own).toEqual([]);
  });

  it("drops a source's summary that takes over the page's words", () => {
    expect(
      takesOver("The manual explains naming rules and value versus reference assignment for beginners.", page),
    ).toBe(false);
    expect(
      takesOver(
        "A valid variable name starts with a letter or underscore, followed by any number of letters, numbers, or underscores.",
        page,
      ),
    ).toBe(true);
  });
});
