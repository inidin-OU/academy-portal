/** The shape of one language's notice and statement lines, shared by the language files and the picking module. */
import type { NoticeCategory, NoticeDecision, NoticeEnteredKind, StatementAction } from "@academy/contracts";

/** The lines of the notice and statement mails in one language: fixed labels and the sentences built around a value. */
export interface Lines {
  categories: Record<NoticeCategory, string>;
  decisions: Record<NoticeDecision, string>;
  actions: Record<StatementAction, string>;
  reported: (c: string) => string;
  number: (n: number) => string;
  decision: (d: string) => string;
  reasons: (f: string) => string;
  law: (r: string) => string;
  terms: (r: string) => string;
  termsDefault: string;
  automated: { none: string; detection: string; decision: string; both: string };
  notice: (n: number) => string;
  ownInitiative: string;
  until: (d: string) => string;
  permanent: string;
  scope: string;
  /** The scope of a block on an organisation's own mascot (ADR 0375). */
  mascotScope: string;
  redress: (courts: string | null, contact: string | null) => string;
  /** What a statement about an account names in its subject. */
  yourAccount: string;
  /** The kinds of content, for the mail to an organisation's administrators (ADR 0351). */
  kinds: Record<NoticeEnteredKind, string>;
  kind: (k: string) => string;
}
