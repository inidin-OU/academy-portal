// The replay decision for earlier answers after a source changes visibility (ADR 0509).
import { describe, expect, it } from "vitest";
import { searchResultBlocks, type MessageParam } from "../src/ai/provider.js";
import { replayHistory, WITHHELD_ANSWER, type StoredTurn } from "../src/modules/mentor/history-access.js";

const sources = [
  { title: "First lesson", uri: "academy:course:first", text: "The first lesson starts on Monday." },
  { title: "Second lesson", uri: "academy:course:second", text: "The second lesson starts on Friday." },
] as const;
const withdrawn = new Set<string>([sources[0].uri]);
const withheld = [{ type: "text", text: WITHHELD_ANSWER }];
const question: StoredTurn = { role: "user", apiContent: searchResultBlocks([...sources]), sources: [] };
const text = (value: string) => ({ type: "text" as const, text: value });

function answerAfterReplay(content: MessageParam["content"], removed: Set<string>) {
  const reply: StoredTurn = { role: "assistant", apiContent: content, sources: [] };
  return replayHistory([question, reply], removed).history[1]?.content;
}

function cited(index: number) {
  const source = sources[index] ?? sources[1];
  return {
    ...text(source.text),
    citations: [
      {
        type: "search_result_location" as const,
        search_result_index: index,
        source: source.uri,
        title: source.title,
        start_block_index: 0,
        end_block_index: 1,
        cited_text: source.text,
      },
    ],
  };
}

describe("replaying an answer when a source is withdrawn", () => {
  const cases: [string, MessageParam["content"]][] = [
    ["legacy string", "Monday"],
    ["single text block", [text("Monday")]],
    ["several text blocks", [text("The first lesson"), text(" starts on Monday.")]],
    ["empty citation list", [{ ...text("Monday"), citations: [] }]],
    ["citation outside the results", [cited(2)]],
    ["negative citation index", [cited(-1)]],
    ["fractional citation index", [cited(0.5)]],
  ];
  it.each(cases)("withholds a %s only when the turn used a withdrawn source", (_label, content) => {
    expect(answerAfterReplay(content, withdrawn)).toEqual(withheld);
    expect(answerAfterReplay(content, new Set())).toEqual(content);
  });

  it("uses a valid citation to distinguish the withdrawn and retained passages", () => {
    expect(answerAfterReplay([cited(0)], withdrawn)).toEqual(withheld);
    expect(answerAfterReplay([cited(1)], withdrawn)).toEqual([cited(1)]);
  });
});
