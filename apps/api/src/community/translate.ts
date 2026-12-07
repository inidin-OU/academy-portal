import type { Config } from "../config.js";
import type { Keyring } from "../crypto/keyring.js";
import type { PlatformKms } from "../crypto/kms.js";
import { withTenant, type Sql } from "../db/client.js";
import { markdownParts, type DeepL } from "../integrations/deepl.js";
import { credentials, deeplClient } from "../integrations/settings.js";
import type { CommunityActor } from "./access.js";
import type { RichNode } from "./rich.js";
import { isLocale, LANGUAGES } from "@academy/contracts";

/**
 * Who may translate community posts, and with whose DeepL key (ADR 0087): members of an organisation
 * with its key (when it connected DeepL and didn't switch translating off), Premium learners with the
 * platform's. Everyone else: nobody pays, so no button.
 */
export async function communityTranslator(
  sql: Sql,
  deps: { keyring: Keyring; kms: PlatformKms; config: Config },
  a: CommunityActor,
): Promise<DeepL | null> {
  if (a.tenantId && !a.external) {
    const [s] = await sql<
      { translate: boolean }[]
    >`select translate from community_org_settings where tenant_id = ${a.tenantId}`;
    if (s && !s.translate) return null;
    const creds = await withTenant(sql, { tenantId: a.tenantId }, (tx) =>
      credentials(tx, a.tenantId!, deps.keyring, "deepl"),
    );
    return creds ? deeplClient(deps.config, creds.apiKey) : null;
  }
  // The platform's own learners translate with the platform's key, free (ADR 0095).
  const [p] = await sql<{ apiKey: Buffer }[]>`select api_key from platform_deepl`;
  return p ? deeplClient(deps.config, deps.kms.openSecret(p.apiKey)) : null;
}

/** DeepL's target for the person's portal language. */
export async function targetLanguage(sql: Sql, a: CommunityActor): Promise<string> {
  const [r] = a.userId
    ? await sql<
        { locale: string | null }[]
      >`select coalesce(u.locale, ac.locale) as locale from users u join accounts ac on ac.id = u.account_id where u.id = ${a.userId}`
    : await sql<{ locale: string | null }[]>`select locale from accounts where id = ${a.accountId}`;
  const l = (r?.locale ?? "de").toLowerCase();
  return isLocale(l) ? LANGUAGES[l].deepl : "EN-GB";
}

/** A rich document, text node by text node: its structure and formatting stay as they are. */
export async function translateDoc(deepl: DeepL, doc: RichNode, target: string): Promise<RichNode> {
  const nodes: RichNode[] = [];
  const collect = (n: RichNode) => {
    if (n.type === "text" && n.text?.trim() && !n.marks?.some((m) => m.type === "code")) nodes.push(n);
    n.content?.forEach(collect);
  };
  const copy = structuredClone(doc);
  collect(copy);
  if (!nodes.length) return copy;
  const out = await deepl.translate(
    nodes.map((n) => n.text!),
    { target },
  );
  nodes.forEach((n, i) => {
    n.text = out[i]!.text;
  });
  return copy;
}

export async function translateMarkdownText(deepl: DeepL, markdown: string, target: string): Promise<string> {
  const { parts, join } = markdownParts(markdown);
  if (!parts.length) return markdown;
  const out = await deepl.translate(parts, { target, xml: true });
  return join(out.map((o) => o.text));
}
