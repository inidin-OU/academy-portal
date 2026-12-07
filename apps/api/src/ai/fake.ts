/**
 * The fake model for tests and development: tutor answers that quote the passages given, and the JSON answers
 * of fake-json.ts and fake-knowledge.ts, looked up by feature.
 */
import {
  InvalidOutputError,
  countSearchResults,
  type JsonRequest,
  type JsonResult,
  type LlmProvider,
  type RawCitation,
  type TutorRequest,
  type TutorResult,
} from "./provider.js";
import { knowledgeFakes } from "./fake-knowledge.js";
import { CHECKED_FAKES, firstSentence, groundedAnswer, LATER_CHECKED_FAKES, UNCHECKED_FAKES } from "./fake-json.js";
import { fakeRawChat } from "./fake-raw.js";
import type { RawChatRequest, RawChatResult } from "./raw-chat.js";

const ZERO = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

/**
 * A checked feature's answer, looked up in this order: the first table of fake-json.ts, the knowledge features, the
 * second table of fake-json.ts; else a grounded one.
 */
function checkedFake(req: JsonRequest<unknown>): unknown {
  const early = CHECKED_FAKES.get(req.feature);
  if (early) return early(req);
  if (Object.hasOwn(knowledgeFakes, req.feature)) return knowledgeFakes[req.feature]?.(req.prompt);
  const later = LATER_CHECKED_FAKES.get(req.feature);
  if (later) return later(req);
  return groundedAnswer(req);
}

/**
 * Deterministic stand-in for the model: answers by quoting the first sentence
 * of the top two passages it was given (with citations to them), and says
 * plainly when it was given none. It exercises the whole pipeline (retrieval,
 * citations, streaming, storage) without network access or an API key. It
 * does not understand anything: never use it in production.
 */
export class FakeProvider implements LlmProvider {
  readonly name = "fake" as const;
  readonly model = "fake-mentor";

  async check(): Promise<void> {}

  chatRaw(req: RawChatRequest): Promise<RawChatResult> {
    return fakeRawChat(req);
  }

  async streamTutor(
    req: TutorRequest,
    onText: (d: string) => void,
    onCitation: (c: RawCitation) => void,
  ): Promise<TutorResult> {
    const offset = countSearchResults(req.history);
    const passages = req.turn.flatMap((b) =>
      b.type === "search_result"
        ? [{ title: b.title, source: b.source, text: b.content.map((c) => c.text).join(" ") }]
        : [],
    );
    const content: unknown[] = [];
    const citations: RawCitation[] = [];
    let text = "";
    const emit = async (chunk: string, citation?: RawCitation) => {
      for (const word of chunk.split(/(?<=\s)/)) {
        if (req.signal?.aborted) throw new DOMException("aborted", "AbortError");
        onText(word);
        await new Promise((r) => setTimeout(r, 2));
      }
      text += chunk;
      if (citation) {
        citations.push(citation);
        onCitation(citation);
      }
      // Same wire format as the Messages API (snake_case), so history replay is tested as it really is.
      const cited = citation && passages[citation.searchResultIndex - offset];
      content.push({
        type: "text",
        text: chunk,
        ...(citation
          ? {
              citations: [
                {
                  type: "search_result_location",
                  search_result_index: citation.searchResultIndex,
                  start_block_index: 0,
                  end_block_index: 0,
                  cited_text: citation.citedText,
                  source: cited?.source ?? "",
                  title: cited?.title ?? null,
                },
              ],
            }
          : {}),
      });
    };

    // A language partner asked to mark its passages (ADR 0219): one in the practice language.
    const asked = [req.system, ...req.turn.map((b) => (b.type === "text" ? b.text : ""))].join(" ");
    const marked = /as ⟦([a-z]{2})⟧/.exec(asked)?.[1];
    // Asked for a mood line (ADR 0368): it opens the answer, as a model writes it.
    if (req.system.includes("<<mood")) await emit(passages.length ? "<<mood aha>>\n" : "<<mood pondering>>\n");
    if (marked && passages.length === 0) {
      await emit(`Gut gemacht. ⟦${marked}⟧Bonjour ! Qu'est-ce que vous prenez ?⟦/${marked}⟧ Antworte auf Französisch.`);
    } else if (passages.length === 0) {
      await emit("I couldn't find this in your course material. Try rephrasing, or ask your instructor.");
    } else {
      await emit("Here is what the course material says. ");
      for (const [i, p] of passages.slice(0, 2).entries()) {
        await emit(`${firstSentence(p.text)} `, { searchResultIndex: offset + i, citedText: p.text });
      }
    }
    return { content, text, citations, stopReason: "end_turn", model: this.model, usage: ZERO };
  }

  async generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    const unchecked = UNCHECKED_FAKES.get(req.feature);
    if (unchecked) return { value: unchecked(req) as T, model: this.model, usage: ZERO, stopReason: "end_turn" };
    const value = checkedFake(req);
    const parsed = req.schema.safeParse(value);
    if (!parsed.success) throw new InvalidOutputError("fake output did not match the schema");
    return { value: parsed.data, model: this.model, usage: ZERO, stopReason: "end_turn" };
  }
}
