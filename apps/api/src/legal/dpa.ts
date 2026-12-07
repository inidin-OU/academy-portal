/** The data processing agreement (Annex B of the Terms): its text, its versions and the operator's facts in it. */
import type { DataProcessingDetails, DpaItem, DpaParty, DpaSection } from "@academy/contracts";
import { operatorParty, type OperatorRow } from "../operator/operator.js";
import { annexSubProcessors } from "../operator/providers.js";

export { controllerOf, dpaText } from "./dpa-text.js";

/**
 * The data processing agreement between an organisation (controller) and the operator of the
 * Academy (processor, Art. 28 GDPR, ADR 0257). Built on the model agreement of the German Federal
 * Commissioner for Data Protection (BfDI, version 2.1), adapted to a platform service: English only,
 * accepted electronically in the Academy (Art. 28(9) GDPR).
 *
 * The model text is here; every detail of the operator comes from platform_operator (ADR 0269): its
 * party, its sub-processors (from the provider register when it has any, ADR 0359) and the measures
 * only it can state. While one of those is missing, the agreement lists it in `openPoints`, marks it
 * "to be confirmed" and cannot be accepted.
 *
 * A change of the text is a new DPA_VERSION; a change of the operator's facts raises its
 * dpa_revision, which is appended. Organisations then see it as not yet accepted.
 */
export const DPA_VERSION = "2026-12-1";

/** The agreement's version with the operator's revision of its facts. */
export const dpaVersion = (o: Pick<OperatorRow, "dpaRevision">) =>
  o.dpaRevision ? `${DPA_VERSION}.${o.dpaRevision}` : DPA_VERSION;

/** The code's version a full version stands on: "2026-11-4.1" → "2026-11-4". */
export const dpaBaseVersion = (version: string) => version.split(".")[0]!;

/**
 * What the operator's current revision changes, as it wrote it (ADR 0377): the entry for its
 * dpa_revision in dpa_revision_changes, or null (no revision, nothing written, not a text).
 */
export function dpaRevisionChanges(o: Pick<OperatorRow, "dpaRevision" | "dpaRevisionChanges">): string | null {
  if (!o.dpaRevision) return null;
  const text = o.dpaRevisionChanges?.[o.dpaRevision];
  return typeof text === "string" && text.trim() ? text.trim() : null;
}

/** Versions and revisions in their order: "2026-11-3" before "2026-11-10", "r2" before "r10". */
export const versionOrder = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

/**
 * The operator's notes on every revision after `acceptedRevision` up to the current one, oldest
 * first (ADR 0377 §2: what changed since the version the organisation accepted). Null: none written.
 */
export function dpaRevisionChangesSince(
  o: Pick<OperatorRow, "dpaRevision" | "dpaRevisionChanges">,
  acceptedRevision: string | null,
): string | null {
  if (!o.dpaRevision) return null;
  const current = o.dpaRevision;
  const notes = Object.entries(o.dpaRevisionChanges ?? {})
    .filter(
      ([r, text]) =>
        typeof text === "string" &&
        text.trim() &&
        versionOrder(r, current) <= 0 &&
        (acceptedRevision === null || versionOrder(acceptedRevision, r) < 0),
    )
    .sort(([a], [b]) => versionOrder(a, b))
    .map(([, text]) => (text as string).trim());
  return notes.length ? notes.join(" ") : null;
}

/** What each version changed, for the notice to organisations (ADR 0267); English, like the text. */
export const DPA_CHANGES: Record<string, string> = {
  "2026-12-1":
    "Annex 2, no. 7: a review model is either provided by the Controller or hosted by the Processor for it as an additional service under a separate order, which sets out its terms; the Controller switches the latter on and off itself. No. 6: calls to such a hosted review model are the only ones to a private address. The duty to keep professional secrets now follows the law that applies to the Controller once it has told the Processor of it, limits taking note to what the service requires, and also binds sub-processors that could take note of them.",
  "2026-11-6":
    "Annex 2, no. 7: of documents about people whose layout is worth knowing (a payslip, a shift plan) only a description of their structure is kept, without values or people; a review model on a server of the Controller's own may read documents first, and with the protection mode the Controller asked for (for holders of professional secrets) documents are read only through it and what is derived from case files is used only after the Controller's approval; raw passages wait for their analysis seven days at most; secrets of the Controller's profession learnt in this processing are kept and the persons the Processor engages are bound to keep them.",
  "2026-11-5":
    "Annex 2, no. 7: documents of the Controller's knowledge sources that are about people (an application, a personnel file, a review) keep no text, summary or topics; in other documents, people the analysis is not sure of are replaced by placeholders before the text is searched or used, and passages on special categories (Art. 9 GDPR) are removed whole; names are found by a name finder on the Processor's own server, so no further recipient is involved; only the counts of what was replaced are kept. Large files are read in blocks on the Processor's server and deleted once read.",
  "2026-11-4":
    "§ 7 (2): distinguishes the agreed data-retrieval period after the end of the Main Agreement or switching transition from erasure, completed no later than 30 days after that period; earlier documented erasure instructions and statutory retention remain separate. Annex 3 explains the separate OpenAI Realtime and LiveAvatar LITE data flows. Earlier accepted versions are not replaced without acceptance.",
  "2026-11-2":
    "§ 8: a change of sub-processors is announced at least 14 days ahead even at short notice (before: 10), and it takes effect only after the 14 days for an objection have passed.",
  "2026-11-3":
    "§ 3 (9): the Controller instructs the Processor to run the learning companion so that only the person sees their conversations, notes and summaries and exercises their rights over them in their account; the Controller waives access, and breaches concerning these data are notified too. § 3 (10): a restriction a person declares in their account applies at once and provisionally, the Controller is told and decides, and it is lifted only on the Controller's decision after the person was told. § 5 (3): the template for the Controller's own data protection impact assessment as assistance under Art. 28(3)(f) GDPR.",
};

const TBC = "[to be confirmed by the operator]";

/**
 * § 3 (9), the learning companion's vault (ADR 0138, 0139, 0329): processing on the Controller's
 * behalf, with its express instruction that only the person sees and decides. The operator uses none
 * of these data for purposes of its own (the course radar across organisations and
 * the cross-organisation memory concern platform accounts only); a use of its own would need a
 * new version naming the operator as controller for that part.
 */
export const COMPANION_INSTRUCTION =
  "(9) Learning companion. The Controller instructs the Processor to operate the learning companion for the Controller's members so that only the person concerned sees their conversations with it, its notes and summaries about them, their wishes and its notices to them, and exercises their rights over these data (access, export, correction, erasure, retention period) themselves in their account. The Controller waives access to these data: no administrator, manager or other person of the Controller, and no one of the Processor's staff, can read or export them in the Academy, and the Controller's retention rules and keys do not reach them. This instruction is the Controller's consent under paragraph 5 to the person's access to their own data. The Controller keeps the decision whether the companion is available to its members and which AI service runs it (Annex 3, part C), and receives figures without persons (number of answers and ratings per day). The Processor thereby assists the Controller with appropriate technical and organisational measures in responding to requests of data subjects (Art. 28(3)(e) GDPR); a request about these data that reaches the Controller can be answered by pointing the person to these tools, and the Processor helps where they are not enough. These data remain data processed for the Controller under this agreement: the Processor uses them for no purpose of its own, § 6 (notification of breaches) applies to them, and they are erased under § 7 (2) at the end of the Main Agreement and with the erasure of the person's account; until then the person can export them. Platform accounts of learners outside the organisation that learn in the Controller's courses use the Processor's own companion, for which the Processor is controller (§ 1 (2)).";

/** § 3 (10), the provisional restriction as a standing instruction (ADR 0297, open question 1; ADR 0329). */
export const RESTRICTION_INSTRUCTION =
  "(10) Restriction of processing. The Controller instructs the Processor to apply a restriction of processing (Art. 18 GDPR) that a data subject declares in their account at once and provisionally, for the purposes the person names, and to tell the Controller of it without undue delay (a request in the Academy, with the ground and the purposes). The Controller reviews the request. While it is restricted, the Processor processes the data concerned, apart from storing them, only where the Controller records an exception for a purpose with its ground under Art. 18(2) GDPR in the Academy. The Processor lifts the restriction only on the Controller's decision and only after the data subject has been told of the lifting (Art. 18(3) GDPR); the Academy tells the person by email first, and the lifting takes effect after a notice period stated in the Academy. The data subject may also lift or narrow their restriction themselves. A restriction never ends by the passing of time alone.";

/** § 5 (3), help with the Controller's own data protection impact assessment (Art. 28(3)(f) GDPR; ADR 0329). */
export const IMPACT_ASSESSMENT_ASSISTANCE =
  "(3) The Processor makes available all information necessary to demonstrate compliance with this agreement and Art. 28 GDPR, and supports the Controller in a data protection impact assessment (Art. 35 GDPR) and in a prior consultation (Art. 36 GDPR). As assistance under Art. 28(3)(f) GDPR, it provides a template for the Controller's own impact assessment: the description of the Academy's learning and AI functions with their data, recipients, storage periods, risks and measures from the Processor's own assessment, what the Controller adds and decides, the settings it controls in the Academy, and an outline for its assessment. The Processor makes the template available on request and updates it when functions change materially. The template does not replace the Controller's own assessment and decisions.";

/** Services that receive no personal data by design, or act on their own account (Annex 3, part B). */
const OTHER_RECIPIENTS: string[][] = [
  [
    "Payment services: Stripe Payments Europe Ltd (Ireland), Mollie B.V. (Netherlands), Mangopay S.A. (Luxembourg), Adyen N.V. (Netherlands), Viva.com (Greece)",
    "Payments of course buyers; they act as controllers of their own under financial law, and an organisation selling with its own account contracts with them itself",
  ],
  [
    "Web proxies: Oxylabs, UAB (Vilnius, Lithuania), ProxyEmpire (Bulgaria)",
    "Re-reading public web pages the Academy could not load directly (course factory, link previews, shop links); they receive web addresses only",
  ],
  [
    "Sign-in providers chosen by a person: Google, Microsoft, GitHub",
    "Sign-in with an existing account; the provider acts on its own account for that person",
  ],
  [
    "Content delivery for the browser video editor (jsDelivr, unpkg, Google)",
    "Program files loaded by the browser when the editor is first used; they see the browser's IP address only",
  ],
];

/** Services the organisation connects with its own account and key: its own processors, not the operator's (Annex 3, part C). */
const OWN_SERVICES = [
  "AI services (language models, embeddings, speech, images) under Admin → Integrations, including the learning companion, practice questions and the canvas assistant for the organisation's members",
  "Video and avatar services (HeyGen, Synthesia, LiveAvatar), translation (DeepL) and picture libraries the organisation connects",
  "The organisation's own payment account (e.g. its own Stripe account)",
  "Directory and calendar connections (Microsoft Entra / Graph, Google Workspace), single sign-on and SCIM, chat apps (Microsoft Teams, Slack) and knowledge sources (SharePoint, Confluence, Google Drive, S3)",
];

/**
 * Technical and organisational measures (Annex 2), numbered as in the BfDI model: what the software
 * does. The operator's own practice (null here: backups, reviews, its data centres, its governance,
 * certification) comes from platform_operator.dpa_measures, which may also replace any other text.
 */
const MEASURES: [string, string, string | null][] = [
  [
    "1",
    "Pseudonymisation and encryption",
    "Connections only over HTTPS (TLS 1.2 or 1.3, HSTS). Sensitive fields (keys, tokens, addresses, companion data) encrypted with AES-256-GCM under a data key per organisation, with key rotation and the option of the organisation's own key; companion data under a key per person. Before text goes to an AI service, email addresses and phone numbers are masked. Erasure of a person pseudonymises their records.",
  ],
  [
    "2",
    "Confidentiality, integrity, availability and resilience",
    "Each organisation's data is separated in the database by row-level security bound to the organisation of every request. Roles with separate permissions; administrative permissions pause until a required second sign-in step is set up. Rate limits on sign-in, registration, invitations and AI use. Learners' code runs isolated (gVisor, no network, no privileges, resource limits).",
  ],
  ["3", "Restoring availability after an incident", null],
  ["4", "Regular review of the measures", null],
  [
    "5",
    "Identification and authorisation of users",
    "Passwords hashed with scrypt and checked against guessable ones; two-step sign-in with an authenticator app, recovery codes or passkeys, which the platform can require for administrators; single sign-on (OIDC with PKCE, SAML) and SCIM; sessions of 8 hours, ended at once when roles change or an account is erased.",
  ],
  [
    "6",
    "Protection during transmission",
    "HTTPS only, for the Academy and for its calls to sub-processors. Outgoing requests go only to public addresses, except calls to a review model the Processor hosts for the Controller under a separate order (no. 7), which use HTTPS too.",
  ],
  [
    "7",
    "Protection during storage",
    "Encryption of sensitive fields as under no. 1; files stored on the server, not on removable media. Knowledge sources: documents about people whose layout is of no use without them (an application, a review, a sick note) keep no extracted text, summary or topics; in other documents, people the analysis is not sure of are replaced by placeholders ([Person 1], [email], [phone]) in every passage before the text is searched or used, and passages on health, beliefs, union membership and the other special categories (Art. 9 GDPR) are removed whole. Names are found by a name finder on the Processor's own server, without a further recipient; which name stood for which placeholder is never kept, only the counts. Received files are read in blocks on the Processor's server and deleted once read. Of documents about people whose layout is worth knowing (a payslip, a shift plan) only a description of their structure is kept: their values are taken out by where they stand, and the description is checked against the original before it is kept. Raw passages wait for their analysis seven days at most and are deleted then. Documents may be read first by a review model, which is either (a) provided by the Controller on a server of its own that it sets in the Academy, or (b) hosted by the Processor for the Controller as an additional service under a separate order, which sets out its terms, including any sub-processor it involves. The Controller switches a review model under (b) on and off itself in the Academy at any time; while it is off, a review model under (a), if any, is used. With the protection mode on (the Controller asks for it, the Processor switches it on), documents are read only through the review model in use, no other model receives their raw text, and what is derived from case files is used only after a person of the Controller approved it. Where the Controller is bound by a duty of professional secrecy under the law that applies to it (for example § 203 of the German Criminal Code together with the professional rules of the Controller's profession, or the secrecy rules of another Member State) and has told the Processor so, in particular in its request for the protection mode, the Processor: (i) keeps the secrets it learns in this processing and discloses them to no one, unless Union or Member State law requires it; (ii) takes note of them only as far as the service requires; (iii) binds the persons it engages for this processing, and any sub-processor that could take note of them, to the same in text form, and informs them of the consequences a breach may have under that law. The Processor confirms these commitments to the Controller on request.",
  ],
  ["8", "Physical security", null],
  [
    "9",
    "Logging",
    "An audit log per organisation that can only be added to and is chained by hashes, so that changes would show; administrators can check its integrity.",
  ],
  [
    "10",
    "System configuration",
    "Production refuses to start with development sign-in or development secrets; security headers and a content security policy with reporting; the lab refuses to run without isolation in production.",
  ],
  ["11", "Internal governance of IT and IT security", null],
  ["12", "Certification and quality assurance", null],
  [
    "13",
    "Data minimisation",
    "No tracking or advertising cookies; AI features receive only what the request needs; the course factory keeps no knowledge between runs; badges carry only a salted hash of the email address.",
  ],
  [
    "14",
    "Data quality",
    "Members correct their own profile; administrators correct their organisation's data; changes are recorded in the audit log.",
  ],
  [
    "15",
    "Limited storage",
    "Retention rules set by the organisation with a daily deletion job and legal holds; companion chats of minors are deleted after 90 days; erasure of a person on request.",
  ],
  [
    "16",
    "Accountability",
    "This agreement, the records of processing activities (Art. 30(2) GDPR), the audit log and the record of who accepted which version of this agreement.",
  ],
  [
    "17",
    "Data portability and deletion",
    "Each person can download their data as JSON; administrators can export their members' data; deletion of accounts and of an organisation's keys (crypto-shredding) on request or at the end of the Main Agreement.",
  ],
  [
    "18",
    "Support of the Controller",
    "Tools in the Academy for the requests of data subjects (export, correction, erasure, restriction), retention rules, the audit log and the list of sub-processors in this agreement.",
  ],
];

/** Measures the operator states itself; without them the agreement is a draft. */
const OPERATOR_MEASURES = MEASURES.filter((m) => m[2] === null).map((m) => m[0]);

/** The operator's facts for the agreement, and what is still missing. */
export function dpaFacts(o: OperatorRow): {
  subProcessors: string[][];
  otherRecipients: string[][];
  measures: string[][];
  openPoints: string[];
} {
  const own = o.dpaMeasures ?? {};
  const measures = MEASURES.map(([no, title, text]) => [no, title, own[no]?.trim() || text || TBC]);
  // Annex 3 part A: the provider register's sub-processors (ADR 0359), else the list in platform_operator.
  const register = annexSubProcessors(o.providers);
  const subProcessors = register.length
    ? register
    : (o.dpaSubProcessors ?? []).map((r) => [r.name, r.service, r.location, r.when]);
  const party = operatorParty(o);
  const openPoints = [
    ...(party.legalName ? [] : ["the operator's legal name (company_name)"]),
    ...(party.address.length ? [] : ["the operator's address (address)"]),
    ...(party.privacyContact ? [] : ["the contact for data protection (privacy_contact)"]),
    ...(subProcessors.length ? [] : ["the sub-processors (dpa_sub_processors)"]),
    ...(o.governingLaw && o.courts ? [] : ["the governing law and the courts (governing_law, courts)"]),
    ...OPERATOR_MEASURES.filter((no) => !own[no]?.trim()).map(
      (no) => `measure ${no}: ${MEASURES.find((m) => m[0] === no)![1]} (dpa_measures)`,
    ),
  ];
  return {
    subProcessors: subProcessors.length ? subProcessors : [[TBC, TBC, TBC, TBC]],
    otherRecipients: o.dpaOtherRecipients ? o.dpaOtherRecipients.map((r) => [r.name, r.reason]) : OTHER_RECIPIENTS,
    measures,
    openPoints,
  };
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const party = (p: DpaParty): string[] =>
  [
    p.legalName,
    ...p.address,
    p.registrationNumber ? `Registration number: ${p.registrationNumber}` : null,
    p.vatNumber ? `VAT number: ${p.vatNumber}` : null,
    p.representative ? `Represented by: ${p.representative}` : null,
  ].filter((l): l is string => !!l);

const p = (text: string): DpaItem => ({ kind: "p", text });
const list = (...items: string[]): DpaItem => ({ kind: "list", items });

/** The agreement in the current version, with both parties filled in. */
export function dpaSections(input: {
  controller: DpaParty;
  processor: DpaParty;
  details: DataProcessingDetails | null;
  globalAdmins: { name: string; email: string }[];
  operator: OperatorRow;
}): DpaSection[] {
  const { controller, processor, details } = input;
  const facts = dpaFacts(input.operator);
  const version = dpaVersion(input.operator);
  const special = details?.specialCategories ?? false;
  const instructors = [
    ...input.globalAdmins.map((a) => `${a.name} (${a.email}), global administrator`),
    ...(details?.instructionContacts ?? []).map((c) => `${c.name} (${c.email})`),
  ];
  const ctx: DpaContext = { input, controller, processor, facts, version, special, instructors };
  return [...dpaPart1(ctx), ...dpaPart2(ctx), ...dpaPart3(ctx), ...dpaPart4(ctx)];
}

/** The values the parts of the agreement fill in, worked out once per rendering. */
type DpaContext = {
  input: Parameters<typeof dpaSections>[0];
  controller: DpaParty;
  processor: DpaParty;
  facts: ReturnType<typeof dpaFacts>;
  version: string;
  special: boolean;
  instructors: string[];
};

/** The title, the parties, the preamble and §§ 1 and 2: scope and subject of the processing. */
function dpaPart1(c: DpaContext): DpaSection[] {
  const { input, controller, processor, version, special } = c;
  return [
    {
      title: "Data Processing Agreement",
      items: [
        p(
          `Version ${version}. Between the parties below, for the use of ${input.operator.productName} (the "Academy") by the Controller.`,
        ),
        {
          kind: "table",
          head: ["Controller", "Processor"],
          rows: [[party(controller).join("\n"), party(processor).join("\n")]],
        },
        p(
          'Both together the "Parties". The use of the Academy under its terms of use and the plan the Controller has chosen is the "Main Agreement".',
        ),
      ],
    },
    {
      title: "Preamble",
      items: [
        p(
          'Under the Main Agreement the Processor processes personal data on behalf of the Controller. To set out the rights and obligations arising from this under Regulation (EU) 2016/679 (General Data Protection Regulation, "GDPR"), the Parties conclude the following agreement.',
        ),
      ],
    },
    {
      title: "§ 1 Scope",
      items: [
        p(
          "(1) This agreement applies to all processing (Art. 4(2) GDPR) of personal data (\"data\") that the Processor carries out for the Controller under the Main Agreement: the Controller's staff, members and learners in the Academy, their courses, progress, assessments, trainings, teams, mentoring, live sessions, messages, community posts within the organisation, files and the Controller's emails to them.",
        ),
        p(
          "(2) It does not apply where the Processor decides on its own account: platform accounts of learners outside an organisation, the Processor's own billing of the Controller, sales in which the Processor is itself the seller (marketplace resale), the security of the platform and the data of the Processor's own staff.",
        ),
        p(
          "(3) Services the Controller connects with its own account (Annex 3, part C) are its own processors; the Processor passes data to them only on the Controller's instruction given by connecting them.",
        ),
        p(
          "(4) On data protection this agreement takes precedence over the Main Agreement and other arrangements between the Parties, unless the Parties expressly agree otherwise.",
        ),
      ],
    },
    {
      title: "§ 2 Subject of the processing",
      items: [
        p(
          "(1) The subject, duration, nature and purpose of the processing follow from the Main Agreement: providing the Academy as a learning platform (courses, assessments, certificates, trainings and their tracking, live sessions, mentoring, messages, community, course sales) for the term of the Main Agreement.",
        ),
        p("(2) Types of data:"),
        list(
          "Identity and contact data: name, email address, optional phone number, postal address where given, profile picture, language and time zone",
          "Organisational data: roles, teams, job and employment data that the Controller enters or synchronises",
          "Learning data: enrolments, progress, answers, scores, certificates, badges, trainings due and completed, attendance",
          "Content: messages, posts, comments, files, canvas boards, recordings of live sessions where switched on",
          "Usage and security data: sign-ins, the audit log, IP addresses in logs for a limited time",
          "Purchase data where the Controller sells courses: order, price, buyer's contact data",
        ),
        p(
          "(3) Data subjects: the Controller's employees and other staff, its learners and members (including apprentices from the age of 14), trainers and mentors, external participants and buyers of its courses, and contact persons.",
        ),
        p(
          special
            ? "(4) The Controller has stated that it processes special categories of data (Art. 9 GDPR) in the Academy. It decides which and is responsible for their lawfulness; the Processor applies the measures in Annex 2 to them."
            : "(4) No special categories of data (Art. 9 GDPR) are intended to be processed. If the Controller wishes to process them in the Academy, it updates its details in the Academy first.",
        ),
        p(`(5) The data have a ${special ? "high" : "normal"} need for protection.`),
      ],
    },
  ];
}

/** §§ 3 to 6: instructions, confidentiality, technical and organisational measures and breaches. */
function dpaPart2(c: DpaContext): DpaSection[] {
  const { controller, processor } = c;
  return [
    {
      title: "§ 3 Obligations and instructions",
      items: [
        p(
          "(1) The Parties comply with the obligations data protection law places on them. The Controller may at any time require the data to be handed over, corrected, adapted, erased or restricted; the Academy provides the tools for this.",
        ),
        p(
          "(2) The Processor supports the Controller in protecting the rights of data subjects, in particular through appropriate technical and organisational measures. If a data subject addresses the Processor directly about the Controller's data, the Processor forwards the request to the Controller without undue delay.",
        ),
        p(
          "(3) The Processor processes data only on documented instructions of the Controller, unless Union or Member State law to which the Processor is subject requires otherwise; in that case it informs the Controller before processing unless that law prohibits it on important grounds of public interest (Art. 28(3)(a) GDPR). The instructions are this agreement, the Main Agreement and the settings and actions of the Controller's administrators in the Academy; individual instructions are given in text form by the persons named in Annex 1.",
        ),
        p(
          "(4) The Processor informs the Controller without undue delay if it considers an instruction to infringe data protection law, and may suspend it until the Controller confirms or changes it.",
        ),
        p(
          "(5) The Processor gives information to third parties or data subjects only with the Controller's prior consent in text form, unless Union or Member State law obliges it to. It uses the data for no other purpose, does not pass them on and makes no copies without the Controller's knowledge, except backups needed for the service.",
        ),
        p(
          "(6) The Controller keeps its records of processing activities (Art. 30(1) GDPR); the Processor provides the information needed for them on request and keeps its own records (Art. 30(2) GDPR).",
        ),
        p(
          "(7) The data are processed in the European Union or the European Economic Area. A transfer to a third country or an international organisation takes place only on documented instructions of the Controller, as listed in Annex 3, or where Union or Member State law requires it, and always in accordance with Chapter V GDPR.",
        ),
        p(
          "(8) Persons acting under the Processor's authority process the data only on instructions. They may work remotely when the measures in Annex 2 apply to it (encrypted devices, access only through the Academy's secured access).",
        ),
        p(COMPANION_INSTRUCTION),
        p(RESTRICTION_INSTRUCTION),
      ],
    },
    {
      title: "§ 4 Confidentiality and contact",
      items: [
        p(
          "(1) The Processor ensures that the persons authorised to process the data have committed themselves to confidentiality or are under an appropriate statutory obligation of confidentiality, and that they know the instructions and the purpose limitation of this agreement.",
        ),
        p(
          "(2) The Parties support each other in demonstrating compliance with their accountability (Art. 5(2), 24(1) GDPR). The Processor provides the Controller with the information needed for this on request.",
        ),
        p(
          `(3) ${processor.dpo ? `The Processor's data protection officer: ${processor.dpo}.` : "The Processor has not designated a data protection officer, as it is not required to."} Contact for data protection: ${processor.privacyContact ?? TBC}.${controller.dpo ? ` The Controller's data protection officer: ${controller.dpo}.` : ""}${controller.privacyContact ? ` The Controller's contact for data protection: ${controller.privacyContact}.` : ""}`,
        ),
        p(
          "(4) The Processor informs the Controller without undue delay of inspections and measures by supervisory authorities, or enquiries of a supervisory authority, that concern the Controller's data.",
        ),
      ],
    },
    {
      title: "§ 5 Technical and organisational measures and their review",
      items: [
        p(
          "(1) The Parties agree on the technical and organisational measures in Annex 2; it forms part of this agreement.",
        ),
        p(
          "(2) The measures follow technical progress. The Processor may replace them with adequate alternatives that do not fall below the level of security in Annex 2, and documents material changes.",
        ),
        p(IMPACT_ASSESSMENT_ASSISTANCE),
        p(
          "(4) Reviews take place first on the basis of documents: this agreement and its annexes, current reports of security reviews, and the certifications and audit reports of the sub-processors. The Processor informs the Controller without undue delay if a certification or report it relies on is withdrawn or materially changed.",
        ),
        p(
          "(5) Where documents are not sufficient for a specific reason, the Controller or an auditor bound to confidentiality whom it appoints may inspect on site, announced at least 30 days in advance, during business hours and without disrupting operations; the Controller bears its own costs unless the inspection reveals a material breach by the Processor. Rights of supervisory authorities remain unaffected. The data centres of sub-processors are reviewed through their certifications.",
        ),
        p(
          "(6) In agreement with the Controller, the Processor takes all measures needed to secure the data and the processing, considering the state of the art, and to mitigate possible adverse effects for data subjects.",
        ),
      ],
    },
    {
      title: "§ 6 Notification of breaches",
      items: [
        p(
          "The Processor notifies the Controller without undue delay, and no later than 48 hours after becoming aware of it, of a personal data breach concerning the Controller's data, of serious disruptions of operations and of suspected breaches of this agreement or of data protection law. The notification contains, as far as known, the information under Art. 33(3) GDPR and is completed as more becomes known. The Processor supports the Controller in its obligations under Art. 33 and 34 GDPR. It makes notifications to supervisory authorities or data subjects on the Controller's behalf only on the Controller's instruction.",
        ),
      ],
    },
  ];
}

/** §§ 7 to 10: erasure and return, sub-processors, liability and final provisions. */
function dpaPart3(c: DpaContext): DpaSection[] {
  const { input } = c;
  return [
    {
      title: "§ 7 Erasure and return of data",
      items: [
        p(
          "(1) The data remain the Controller's. During the term the Controller can export them with the Academy's tools.",
        ),
        p(
          "(2) After the end of the Main Agreement or the agreed switching transition, the Controller has the data-retrieval period under the Main Agreement (§ 11(3), normally 30 calendar days). During that period the Processor continues to protect the data and makes them available for export or return in a common machine-readable format. The Processor then erases all data processed for the Controller, including copies, without undue delay and no later than 30 calendar days after the retrieval period ends. An earlier documented instruction to erase data instead of retrieving them is handled without undue delay and within 30 calendar days of receipt; it does not require waiting for the standard retrieval and erasure schedule. The Controller's choice of return or erasure and any agreed extension of retrieval are recorded. Union or Member State statutory retention remains excepted and purpose-limited. Backups are overwritten within their regular cycle (Annex 2, no. 3), at the latest after 12 months; any incident recovery reapplies recorded erasures before normal access resumes. The Processor confirms erasure on request, identifying any legally retained data or outstanding provider/backup copies and their applicable deadlines.",
        ),
        p(
          "(3) Documentation that proves processing in line with the instructions may be kept by the Processor until the end of its retention periods, then (2) applies.",
        ),
      ],
    },
    {
      title: "§ 8 Sub-processors",
      items: [
        p(
          "(1) The Controller gives the Processor general authorisation to engage the sub-processors listed in Annex 3, part A.",
        ),
        p(
          "(2) The Processor informs the Controller in text form (email to the Controller's administrators and a notice in the Academy) of any intended addition or replacement of a sub-processor at least 30 days in advance; where a sub-processor of the Processor gives the Processor shorter notice, without undue delay after the Processor learns of it, and at least 14 days in advance. The notice gives the information the Controller needs to decide. A change takes effect for the Controller's data only after the period for an objection under paragraph 3 has passed.",
        ),
        p(
          "(3) The Controller may object within 14 days of the notice in text form for reasons of data protection. The Parties then seek a solution, such as switching off the feature concerned or using a service of the Controller's own. If none is found, the Controller may terminate the Main Agreement, or the part concerned, with effect from the change, without further costs.",
        ),
        p(
          "(4) The Processor imposes on every sub-processor by contract data protection obligations that are at least as protective as those in this agreement (Art. 28(4) GDPR), and remains fully liable to the Controller for the sub-processor's performance. On request it informs the Controller of the essential data protection content of these contracts.",
        ),
        p(
          "(5) Services the Processor uses only as an ancillary support, such as telecommunications, are not sub-processing; the Processor still takes appropriate contractual and control measures for them.",
        ),
      ],
    },
    {
      title: "§ 9 Liability",
      items: [
        p(
          "Liability towards data subjects follows Art. 82 GDPR. Between the Parties, the Main Agreement applies, unless this agreement or mandatory law provides otherwise.",
        ),
      ],
    },
    {
      title: "§ 10 Final provisions",
      items: [
        p(
          "(1) This agreement is concluded in electronic form (Art. 28(9) GDPR) when an authorised person of the Controller accepts it in the Academy; the Processor has made it available there for acceptance. It runs for as long as the Processor processes data for the Controller.",
        ),
        p(
          "(2) The Processor may offer a new version, for example for changes in the law or of sub-processors (§ 8). Changes to the Controller's disadvantage need its acceptance; until then the version accepted last applies, and the Controller may terminate the Main Agreement if it does not accept a version that the law requires.",
        ),
        p(
          `(3) This agreement is governed by ${input.operator.governingLaw ?? TBC}. ${capital(input.operator.courts ?? TBC)} have jurisdiction, unless mandatory law provides otherwise.`,
        ),
        p(
          "(4) Should a provision be invalid or unenforceable, the rest remains valid; the Parties replace it with a valid provision that comes closest to its purpose. The same applies to gaps.",
        ),
      ],
    },
  ];
}

/** Annexes 1 to 3: persons authorised for instructions, the measures and the sub-processors. */
function dpaPart4(c: DpaContext): DpaSection[] {
  const { processor, facts, instructors } = c;
  return [
    {
      title: "Annex 1: Persons authorised to give and receive instructions (§ 3)",
      items: [
        p("Persons of the Controller who may give instructions:"),
        list(...(instructors.length ? instructors : ["The Controller's global administrators in the Academy"])),
        p(`Persons of the Processor who receive instructions: ${processor.privacyContact ?? TBC}.`),
        p(
          "Channels: in text form by email or a support request in the Academy, and through the settings in the Academy. Instructions are documented by both Parties. Changes of these persons are communicated without undue delay; the Controller's global administrators in the Academy are always authorised.",
        ),
      ],
    },
    {
      title: "Annex 2: Technical and organisational measures (§ 5)",
      items: [
        p("The measures serve Art. 32 GDPR. The Parties review their effectiveness regularly."),
        { kind: "table", head: ["No.", "Measure", "How it is put into practice"], rows: facts.measures },
      ],
    },
    {
      title: "Annex 3: Sub-processors (§ 8)",
      items: [
        p("Part A: sub-processors engaged by the Processor, authorised by the Controller with this agreement."),
        {
          kind: "table",
          head: ["Sub-processor", "Service in the processing", "Location and transfer", "When"],
          rows: facts.subProcessors,
        },
        p(
          "Part B: other services, not sub-processors, because they receive no personal data of the Controller by design or act on their own account:",
        ),
        { kind: "table", head: ["Service", "Why it is not a sub-processor"], rows: facts.otherRecipients },
        p(
          "Part C: services the Controller connects with its own account; they are the Controller's processors, under its own contracts with them:",
        ),
        list(...OWN_SERVICES),
        p(
          "For a LiveAvatar LITE tutor or presenter, OpenAI Realtime receives the person's microphone audio and the authorised course or slide context through the Academy's relay. LiveAvatar receives the generated speech for rendering the avatar, not the person's microphone stream or course/slide context. An answer may itself contain personal or confidential information. LiveAvatar uses the connected organisation account; the voice model uses the organisation's AI for its members and the platform's AI for free platform learners (§ 1(2)). Draft answers to open live questions use the organisation's separately configured text-model provider and moderator approval. The applicable recipients, contracts and transfer safeguards must cover each of these flows.",
        ),
      ],
    },
  ];
}
