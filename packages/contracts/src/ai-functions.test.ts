import { describe, expect, it } from "vitest";
import { aiPurposes } from "./ai-connections";
import { aiSystemCards, informDataKinds, informServices } from "./ai-functions";

/** The processing list of the text that informs employees comes from the system cards (ADR 0318). */
describe("the processing list per AI function", () => {
  it("says for every function what it processes and where it goes", () => {
    for (const card of aiSystemCards) {
      expect(card.data.length, card.key).toBeGreaterThan(0);
      for (const p of card.purposes) expect(aiPurposes, `${card.key}: ${p}`).toContain(p);
      // Only the function on the server alone sends nothing to a provider or service.
      if (card.serves === "local") expect([...card.purposes, ...card.services], card.key).toEqual([]);
      else expect(card.purposes.length + card.services.length, card.key).toBeGreaterThan(0);
    }
  });

  it("uses every kind of data and every service it knows, so none is left without a function", () => {
    const data = new Set<string>(aiSystemCards.flatMap((c) => [...c.data]));
    const services = new Set<string>(aiSystemCards.flatMap((c) => [...c.services]));
    expect([...informDataKinds].filter((d) => !data.has(d))).toEqual([]);
    expect([...informServices].filter((s) => !services.has(s))).toEqual([]);
  });
});
