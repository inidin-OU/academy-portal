/** The notice and statement mail lines in six languages, and the decision and statement details built from them. */
import {
  textLocale,
  type DecisionGround,
  type Locale,
  type NoticeDecision,
  type StatementAction,
  type TextLocale,
} from "@academy/contracts";
import { mailDayIn } from "../time/recipient.js";
import { de } from "./texts/de.js";
import { en } from "./texts/en.js";
import { es } from "./texts/es.js";
import { et } from "./texts/et.js";
import { fr } from "./texts/fr.js";
import { it } from "./texts/it.js";
import type { Lines } from "./texts/lines.js";

/*
 * The lines of the notice and statement mails (ADR 0332), in the six languages of the mails: the
 * receipt (Art. 16(4) DSA), the decision to the reporter (Art. 16(5)) and the statement of reasons
 * to the person concerned (Art. 17(3): the measure and its scope and duration, the facts and
 * whether a notice led to it, the use of automated means, the ground in law or the terms, redress).
 */

const L: Record<TextLocale, Lines> = { en, de, fr, es, it, et };

/** The lines of the notice and statement mails in a person's language (English when none is known). */
export const noticeLines = (locale: Locale | null | undefined): Lines => L[textLocale(locale ?? "en")];

/** The date, and the day with the time, a mail names: in the recipient's language and zone (ADR 0535 addendum Z6). */
export { mailDayIn as mailDay, mailTimeIn as mailTime } from "../time/recipient.js";

/** What a statement of reasons states: the measure, its ground and duration, and the means used to reach it. */
export interface StatementLines {
  action: StatementAction;
  facts: string;
  ground: DecisionGround;
  rule: string;
  until: Date | null;
  noticeRef: number | null;
  automatedDetection: boolean;
  automatedDecision: boolean;
  /** Only a lasting measure has a duration to state; a removal is simply done. */
  lasting: boolean;
  courts: string | null;
  contact: string | null;
  /** A block on an organisation's own mascot (ADR 0375): its own scope line. */
  mascotBlock?: boolean;
}

/**
 * The parts of a statement of reasons (Art. 17(3)), one line each. `z`: the recipient's zone, which the end of a
 * measure is named in (ADR 0535 addendum Z6).
 */
export function statementDetails(locale: Locale | null | undefined, z: string, s: StatementLines): string[] {
  const l = noticeLines(locale);
  const rule = s.rule.trim() || (s.ground === "terms" ? l.termsDefault : "");
  const automated =
    s.automatedDetection && s.automatedDecision
      ? l.automated.both
      : s.automatedDecision
        ? l.automated.decision
        : s.automatedDetection
          ? l.automated.detection
          : l.automated.none;
  const until = s.until && l.until(mailDayIn(s.until, locale, z));
  return [
    l.reasons(s.facts),
    s.noticeRef ? l.notice(s.noticeRef) : l.ownInitiative,
    s.ground === "law" ? l.law(rule) : l.terms(rule),
    automated,
    s.mascotBlock ? l.mascotScope : s.lasting ? until || l.permanent : l.scope,
    l.redress(s.courts, s.contact),
  ];
}

/**
 * The decision's lines to the reporter (Art. 16(5)): what was decided and why, and whether automated means
 * were used.
 */
export function decisionDetails(
  locale: Locale | null | undefined,
  d: {
    decision: NoticeDecision;
    facts: string;
    ground: DecisionGround | null;
    rule: string;
    automated: boolean;
    ref: number;
    courts: string | null;
  },
): string[] {
  const l = noticeLines(locale);
  return [
    l.number(d.ref),
    l.decision(l.decisions[d.decision]),
    l.reasons(d.facts),
    ...(d.ground ? [d.ground === "law" ? l.law(d.rule || "") : l.terms(d.rule || l.termsDefault)] : []),
    d.automated ? l.automated.decision : l.automated.none,
    l.redress(d.courts, null),
  ];
}
