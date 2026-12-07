/**
 * Translates single texts with the run's rules (ADR 0240), for the server's text tables in code (mails,
 * documents, bot messages): reads a JSON array of English strings from a file, writes the translations
 * in the same order. `${…}` template expressions and `{placeholders}` are kept as they are.
 *
 *   corepack pnpm exec tsx scripts/i18n/text.ts --locale et --in texts.json --out et.json [--context "…"]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { existsSync } from "node:fs";
import { isPrepared } from "@academy/contracts";
import { readJson, TRANSLATION } from "./catalog.js";
import { translate, type DeepLRun } from "./deepl.js";
import { protect, unprotect } from "./protect.js";

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

function key(): string {
  if (process.env.DEEPL_API_KEY) return process.env.DEEPL_API_KEY.trim();
  for (let dir = resolve(TRANSLATION, "../../../../../.."); ; dir = dirname(dir)) {
    const path = join(dir, ".local", "deepl");
    if (existsSync(path)) return readFileSync(path, "utf8").trim();
    if (dirname(dir) === dir) throw new Error("no DeepL key: set DEEPL_API_KEY or put it in .local/deepl");
  }
}

async function main() {
  const locale = option("locale") ?? "";
  if (!isPrepared(locale) || locale === "en") throw new Error("--locale: a prepared target language, e.g. et");
  const texts = JSON.parse(readFileSync(option("in")!, "utf8")) as string[];
  const keep = readJson<{ keep: string[] }>(join(TRANSLATION, "config.json"), { keep: [] }).keep;
  const context =
    option("context") ??
    "Server-written messages of an online learning portal: emails, documents and chat messages to learners and organisations.";
  const run: DeepLRun = { key: key(), billed: 0 };
  // `${expr}` becomes a placeholder for the trip, and comes back as it was.
  const sent = texts.map((t) => {
    const exprs: string[] = [];
    const text = t.replace(/\$\{[^}]*\}/g, (m) => `{__${exprs.push(m) - 1}}`);
    return { xml: protect(text, keep), exprs };
  });
  const out: string[] = [];
  for (let i = 0; i < sent.length; i += 40)
    out.push(
      ...(await translate(
        run,
        sent.slice(i, i + 40).map((s) => s.xml),
        locale,
        context,
      )),
    );
  const result = out.map((xml, i) =>
    unprotect(xml).replace(/\{__(\d+)\}/g, (_, n: string) => sent[i]!.exprs[Number(n)]!),
  );
  writeFileSync(option("out")!, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`${locale}: ${texts.length} texts, ${run.billed} characters`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
