import { readFileSync } from "node:fs";

/**
 * Rows of the provider register (columns as in migration 0404) and the block for {providers} they
 * must give (ADR 0359). The website tests against the same rows and strings (its
 * apps/web/src/lib/provider-register.fixture.ts): both sides render byte for byte the same block.
 */
export const providerRows = [
  {
    position: 1,
    name: "OpenAI",
    legal_name: "OpenAI Ireland Ltd",
    address: null,
    country: "US",
    area: "ai_language",
    purpose: { en: "Answers & <hints>" },
    transfer: "dpf_scc",
    retention_days: 30,
    no_training: true,
    privacy_url: 'https://openai.com/policies/?a=1&b="2"',
  },
  {
    position: 0,
    name: "Zeta <Test>",
    legal_name: 'Zeta "Q" OÜ',
    address: null,
    country: null,
    area: "other",
    purpose: { de: "Nur Deutsch" },
    transfer: "adequacy",
    retention_days: 1,
    no_training: false,
    privacy_url: null,
  },
  {
    position: 0,
    name: "Mailer B",
    legal_name: "Mail B AB",
    address: null,
    country: "SE",
    area: "email",
    purpose: { en: "Sending emails", de: "Versand von E-Mails" },
    transfer: "eea",
    retention_days: null,
    no_training: false,
    privacy_url: null,
  },
  {
    position: 0,
    name: "Anthropic",
    legal_name: "Anthropic Ireland, Limited",
    address: null,
    country: "EU",
    area: "ai_language",
    purpose: {},
    transfer: "scc",
    retention_days: 0,
    no_training: false,
    privacy_url: null,
  },
  {
    position: 0,
    name: "Mailer A",
    legal_name: "Mail A GmbH",
    address: null,
    country: "DE",
    area: "email",
    purpose: { en: "Sending emails", de: "Versand von E-Mails" },
    transfer: "eea",
    retention_days: null,
    no_training: false,
    privacy_url: null,
  },
  {
    position: 0,
    name: "OVH",
    legal_name: "OVH SAS",
    address: "2 rue Kellermann, 59100 Roubaix, France",
    country: "FR",
    area: "hosting",
    purpose: { en: "Servers and storage", de: "Server und Speicher" },
    transfer: "eea",
    retention_days: null,
    no_training: false,
    privacy_url: "https://www.ovhcloud.com/en/personal-data-protection/",
  },
];

export const providerBlocks: Record<"en" | "de", string> = {
  en: [
    "<p>The service providers that receive personal data from us, with the company we have the contract with:</p>",
    "<table><thead><tr><th>Service</th><th>Company</th><th>Where the data is processed</th><th>Safeguard for transfers</th><th>Kept by the provider</th></tr></thead><tbody>",
    '<tr><td><strong><a href="https://www.ovhcloud.com/en/personal-data-protection/" rel="noopener noreferrer">OVH</a></strong><br>Hosting: Servers and storage</td><td>OVH SAS<br>2 rue Kellermann, 59100 Roubaix, France</td><td>France</td><td>None needed: processing in the EU/EEA</td><td>As its data processing terms allow</td></tr>',
    "<tr><td><strong>Mailer A</strong><br>Email: Sending emails</td><td>Mail A GmbH</td><td>Germany</td><td>None needed: processing in the EU/EEA</td><td>As its data processing terms allow</td></tr>",
    "<tr><td><strong>Mailer B</strong><br>Email: Sending emails</td><td>Mail B AB</td><td>Sweden</td><td>None needed: processing in the EU/EEA</td><td>As its data processing terms allow</td></tr>",
    "<tr><td><strong>Anthropic</strong><br>AI language models</td><td>Anthropic Ireland, Limited</td><td>European Union</td><td>Standard contractual clauses of the European Commission</td><td>Not stored</td></tr>",
    '<tr><td><strong><a href="https://openai.com/policies/?a=1&amp;b=&quot;2&quot;" rel="noopener noreferrer">OpenAI</a></strong><br>AI language models: Answers &amp; &lt;hints&gt; Not used to train its models.</td><td>OpenAI Ireland Ltd</td><td>United States</td><td>EU-US Data Privacy Framework and standard contractual clauses</td><td>Up to 30 days</td></tr>',
    "<tr><td><strong>Zeta &lt;Test&gt;</strong><br>Other</td><td>Zeta &quot;Q&quot; OÜ</td><td></td><td>Adequacy decision of the European Commission</td><td>Up to 1 days</td></tr>",
    "</tbody></table>",
  ].join("\n"),
  de: [
    "<p>Die Dienstleister, die personenbezogene Daten von uns erhalten, jeweils mit dem Unternehmen, mit dem wir den Vertrag haben:</p>",
    "<table><thead><tr><th>Dienst</th><th>Unternehmen</th><th>Wo die Daten verarbeitet werden</th><th>Garantie für Übermittlungen</th><th>Speicherung beim Anbieter</th></tr></thead><tbody>",
    '<tr><td><strong><a href="https://www.ovhcloud.com/en/personal-data-protection/" rel="noopener noreferrer">OVH</a></strong><br>Hosting: Server und Speicher</td><td>OVH SAS<br>2 rue Kellermann, 59100 Roubaix, France</td><td>Frankreich</td><td>Nicht erforderlich: Verarbeitung in der EU/im EWR</td><td>So lange, wie seine Bedingungen zur Datenverarbeitung es erlauben</td></tr>',
    "<tr><td><strong>Mailer A</strong><br>E-Mail: Versand von E-Mails</td><td>Mail A GmbH</td><td>Deutschland</td><td>Nicht erforderlich: Verarbeitung in der EU/im EWR</td><td>So lange, wie seine Bedingungen zur Datenverarbeitung es erlauben</td></tr>",
    "<tr><td><strong>Mailer B</strong><br>E-Mail: Versand von E-Mails</td><td>Mail B AB</td><td>Schweden</td><td>Nicht erforderlich: Verarbeitung in der EU/im EWR</td><td>So lange, wie seine Bedingungen zur Datenverarbeitung es erlauben</td></tr>",
    "<tr><td><strong>Anthropic</strong><br>KI-Sprachmodelle</td><td>Anthropic Ireland, Limited</td><td>Europäische Union</td><td>Standardvertragsklauseln der Europäischen Kommission</td><td>Keine Speicherung</td></tr>",
    '<tr><td><strong><a href="https://openai.com/policies/?a=1&amp;b=&quot;2&quot;" rel="noopener noreferrer">OpenAI</a></strong><br>KI-Sprachmodelle: Answers &amp; &lt;hints&gt; Nicht für das Training seiner Modelle verwendet.</td><td>OpenAI Ireland Ltd</td><td>Vereinigte Staaten</td><td>EU-US-Datenschutzrahmen (Data Privacy Framework) und Standardvertragsklauseln</td><td>Bis zu 30 Tage</td></tr>',
    "<tr><td><strong>Zeta &lt;Test&gt;</strong><br>Sonstiges: Nur Deutsch</td><td>Zeta &quot;Q&quot; OÜ</td><td></td><td>Angemessenheitsentscheidung der Europäischen Kommission</td><td>Bis zu 1 Tage</td></tr>",
    "</tbody></table>",
  ].join("\n"),
};

/** The sub-processors as migration 0328 put them into platform_operator on our own server. */
export function subProcessorsOf0328(): { name: string; service: string; location: string; when: string }[] {
  const text = readFileSync(new URL("../../migrations/0328_our_operator_data.sql", import.meta.url), "utf8");
  const start = text.indexOf(`'[{"name": `);
  const end = text.indexOf(`}]'`, start);
  return JSON.parse(text.slice(start + 1, end + 2).replace(/''/g, "'"));
}
