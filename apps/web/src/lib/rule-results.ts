import type { Values } from "./i18n/format";

/**
 * What a rule's action did, in words: the engine stores a code ("added", "sent:3", …,
 * apps/api/src/modules/rules/engine.ts); a code without a text stays as it is.
 */
export function ruleResultText(maybe: (key: string, values?: Values) => string | undefined, result: string): string {
  const [code, n] = result.split(":");
  if (code === "sent" && n !== undefined && /^\d+$/.test(n))
    return maybe("rules.results.sent", { count: Number(n) }) ?? result;
  return (n === undefined && maybe(`rules.results.${code}`)) || result;
}
