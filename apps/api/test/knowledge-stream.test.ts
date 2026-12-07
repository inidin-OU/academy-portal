import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contentHash, splitMarkdown } from "../src/knowledge/chunks.js";
import { checkFileAt } from "../src/knowledge/file-check-path.js";
import { DEFAULT_FILE_LIMITS } from "../src/knowledge/file-check.js";
import { ContentHasher, MarkdownSplitter, fileLines, type Passage } from "../src/knowledge/markdown-stream.js";
import { zip } from "./file-fixtures.js";

/** Reading in blocks (ADR 0472): the same passages and hash as reading whole, and a checkpoint that goes on. */

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "knowledge-stream-"));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

function table(rows: number): string {
  const lines = ["| Kunde | Anlage | Ereignis |", "|---|---|---|"];
  for (let i = 1; i <= rows; i++) lines.push(`| Kunde ${i} | A-${i % 97} | Filter gewechselt, Druck ${i % 9},2 bar |`);
  return lines.join("\n");
}

const doc = (rows: number) =>
  [
    "# Anlagen",
    "",
    "Vorwort zur Liste, ohne Satzende",
    "",
    table(rows),
    "",
    "## Wartung",
    "",
    "Öl alle 500 Stunden wechseln. ".repeat(4000),
    "",
    table(3),
  ].join("\r\n");

describe("the streaming splitter", () => {
  it("gives the passages of splitMarkdown for a small document", () => {
    const md = "# A\n\nText.\n\n| x | y |\n|---|---|\n| 1 | 2 |\n\n## B\n\n![pic](x.png)\nMehr Text.\n| a |";
    const s = new MarkdownSplitter();
    const out: Passage[] = [];
    for (const line of md.split("\n")) {
      s.push(line);
      out.push(...s.drain());
    }
    out.push(...s.end());
    expect(out).toEqual(splitMarkdown(md));
    expect(out.map((p) => p.text)).toContain("| x | y |\n|---|---|\n| 1 | 2 |");
  });

  it("keeps every row of a table far past one block, each passage under its header", () => {
    const passages = splitMarkdown(doc(20_000));
    const rows = passages.filter((p) => p.text.startsWith("| Kunde | Anlage | Ereignis |\n|---|---|---|\n"));
    const body = rows.flatMap((p) => p.text.split("\n").slice(2));
    expect(body).toHaveLength(20_003);
    expect(body[19_999]).toContain("Kunde 20000");
    for (const p of passages) expect(p.text.length).toBeLessThanOrEqual(1800);
  });

  it("goes on from a checkpoint as if it hadn't stopped", async () => {
    const md = doc(9_000);
    const file = join(dir, "doc.md");
    await writeFile(file, md);
    const whole: Passage[] = [];
    let checkpoint: { offset: number; count: number; state: MarkdownSplitter["state"] } | null = null;
    const s = new MarkdownSplitter();
    for await (const { line, next } of fileLines(file)) {
      s.push(line);
      whole.push(...s.drain());
      if (!checkpoint && whole.length > 300 && s.settled)
        checkpoint = { offset: next, count: whole.length, state: s.state };
    }
    whole.push(...s.end());
    expect(whole).toEqual(splitMarkdown(md));
    expect(checkpoint).not.toBeNull();
    const again = new MarkdownSplitter(checkpoint!.state);
    const rest: Passage[] = [];
    for await (const { line } of fileLines(file, checkpoint!.offset)) {
      again.push(line);
      rest.push(...again.drain());
    }
    rest.push(...again.end());
    expect([...whole.slice(0, checkpoint!.count), ...rest]).toEqual(whole);
  });
});

describe("reading a file in blocks", () => {
  it("gives its lines with the offset after each, across CRLF at a block's end and a byte-order mark", async () => {
    const file = join(dir, "lines.txt");
    // A CR right at the end of the first 1 MB block, its LF in the next.
    const first = "a".repeat((1 << 20) - 4);
    await writeFile(
      file,
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(`${first}\r\nzwei\rdrei\nvier`)]),
    );
    const lines = [];
    for await (const l of fileLines(file)) lines.push(l);
    expect(lines.map((l) => l.line)).toEqual([first, "zwei", "drei", "vier"]);
    const fromSecond = [];
    for await (const l of fileLines(file, lines[0]!.next)) fromSecond.push(l.line);
    expect(fromSecond).toEqual(["zwei", "drei", "vier"]);
  });

  it("hashes text fed in pieces as contentHash hashes it whole", () => {
    const text = "  # Titel\r\n\r\nZeile  eins\n\tZeile zwei  \n\n";
    const h = new ContentHasher();
    for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
      h.update(line);
      h.update("\n");
    }
    expect(h.digest()).toBe(contentHash(text));
  });

  it("checks text and Office files on disk without reading them whole", async () => {
    const text = join(dir, "t.csv");
    await writeFile(text, "a;b\n1;2\n");
    expect(await checkFileAt(text, "csv", DEFAULT_FILE_LIMITS)).toBeNull();
    const binary = join(dir, "b.csv");
    await writeFile(binary, Buffer.concat([Buffer.from("a;b\n"), Buffer.alloc(3), Buffer.from("x")]));
    expect(await checkFileAt(binary, "csv", DEFAULT_FILE_LIMITS)).toBe("file_type_mismatch");
    const office = join(dir, "s.xlsx");
    const part = (name: string) => ({ name, data: Buffer.from("<x/>") });
    await writeFile(office, zip([part("[Content_Types].xml"), part("xl/workbook.xml")]));
    expect(await checkFileAt(office, "xlsx", DEFAULT_FILE_LIMITS)).toBeNull();
    const macro = join(dir, "m.xlsx");
    await writeFile(macro, zip([part("[Content_Types].xml"), part("xl/workbook.xml"), part("xl/vbaProject.bin")]));
    expect(await checkFileAt(macro, "xlsx", DEFAULT_FILE_LIMITS)).toBe("active_content");
    const renamed = join(dir, "r.xlsx");
    await writeFile(renamed, "not a zip at all");
    expect(await checkFileAt(renamed, "xlsx", DEFAULT_FILE_LIMITS)).toBe("file_type_mismatch");
  });
});
