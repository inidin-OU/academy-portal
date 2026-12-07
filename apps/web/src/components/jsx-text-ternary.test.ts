import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { READ_SOURCES_TIMEOUT_MS, readSourceFiles } from "@/test/source-files";

/*
 * A condition written as a child of an element without braces,
 *   <div>
 *     guest ? <p>…</p> : <Panel />
 *   </div>
 * shows "guest ?" and ":" as text and both branches. Such a line follows a line that opens an
 * element (ends with ">"); in an expression it follows "(", "{", "=" or "?" instead.
 */
const src = fileURLToPath(new URL("..", import.meta.url));

/** The last line before line `i` that isn't blank. */
function lineBefore(lines: string[], i: number): string | undefined {
  for (let j = i - 1; j >= 0; j--) if (lines[j]!.trim()) return lines[j];
  return undefined;
}

describe("conditions inside elements", () => {
  it(
    "are written in braces, so the condition isn't shown as text",
    async () => {
      const found: string[] = [];
      for (const { name, text } of await readSourceFiles(src, (f) => f.endsWith(".tsx"))) {
        const lines = text.split("\n");
        lines.forEach((line, i) => {
          if (!/^\s+!?[\w.]+ \? </.test(line)) return;
          const before = lineBefore(lines, i);
          if (before && /<[A-Za-z][^>]*>\s*$/.test(before) && !/=>\s*$/.test(before)) found.push(`${name}:${i + 1}`);
        });
      }
      expect(found).toEqual([]);
    },
    READ_SOURCES_TIMEOUT_MS,
  );
});
