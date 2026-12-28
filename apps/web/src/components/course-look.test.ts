/**
 * The course look's guard (course designs): the lesson room and the lessons it shows draw only with the design's
 * tokens (`course-*`, and the brand and turquoise scales the design sets), never with fixed colours. A fixed colour
 * in one of these files would stay the same whatever design a course has, and the course would stop looking like one.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const src = fileURLToPath(new URL("../", import.meta.url));

/** The files in the course's design, under apps/web/src. */
const COURSE_LOOK_FILES = [
  "components/live-room/shell.tsx",
  "components/lesson-room.tsx",
  "components/lesson-room/footer.tsx",
  "components/lesson-room/header.tsx",
  "components/lesson-room/leave.tsx",
  "components/lesson-room/stage.tsx",
  "components/course-look.tsx",
  "components/reading-page.tsx",
  "components/callout.tsx",
  "components/code-block.tsx",
  "components/question.tsx",
  "components/quiz/answers.tsx",
  "components/quiz/fields.tsx",
  "components/quiz/inline-text.tsx",
  "components/quiz/question-media.tsx",
  "components/quiz-runner.tsx",
  "components/assignments.tsx",
  "components/policies.tsx",
  "components/lab-runner.tsx",
];

/** A colour written out: #rgb, #rrggbb (with alpha too), rgb()/rgba()/hsl() with numbers. */
const FIXED = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(\s*\d/g;

describe("course look", () => {
  it.each(COURSE_LOOK_FILES)("%s uses only the design's colours", (file) => {
    const text = readFileSync(join(src, file), "utf8");
    const found = [...text.matchAll(FIXED)].map((m) => m[0]);
    expect(found, `fixed colours in ${file}: use course-* tokens instead`).toEqual([]);
  });
});
