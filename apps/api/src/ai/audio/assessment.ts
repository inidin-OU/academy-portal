/** Pronunciation assessment (ADR 0202): the routing over a task's providers, which are Azure's. */
import { azureAssess } from "../azure-speech.js";
import type { ChainLink } from "../connections.js";
import { gaveUp } from "../fell-back.js";
import type { OnOutage } from "../outages.js";
import type { FellBack } from "../provider.js";
import { fallbackCode, type Breaker } from "../routed.js";
import { served, type AudioServed } from "./common.js";

/**
 * A task's pronunciation assessment behind its providers (Azure), like the others: the next steps in
 * when one fails.
 */
export class RoutedPronunciation {
  constructor(
    readonly links: ChainLink[],
    private readonly breaker: Breaker,
    private readonly onServed?: (s: AudioServed) => void | Promise<void>,
    /** Every provider failed (ADR 0547): only the platform's chains report it. */
    private readonly onOutage?: OnOutage,
  ) {}

  async assess(audio: Buffer, referenceText: string, language: string) {
    const ready = this.links.filter((l) => !l.overBudget && !this.breaker.paused(l.modelId));
    let last: unknown;
    const fellBack: FellBack[] = [];
    for (const link of [...ready, ...this.links.filter((l) => !ready.includes(l))]) {
      try {
        const { seconds, ...result } = await azureAssess(link, audio, referenceText, language);
        await this.onServed?.(
          served(link, link.inputPrice === null ? null : (seconds / 60) * link.inputPrice, { seconds }, fellBack),
        );
        return result;
      } catch (err) {
        this.breaker.trip(link.modelId, err);
        fellBack.push(gaveUp(link, fallbackCode(err), err));
        last = err;
      }
    }
    this.onOutage?.("pronunciation", fellBack);
    throw last;
  }
}
