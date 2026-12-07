/** The Terms for Organisations: their text, their version and what each version changed. */
import type { DpaItem, DpaParty, DpaSection } from "@academy/contracts";
import type { OperatorRow } from "../operator/operator.js";

const TBC = "[to be confirmed by the operator]";
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The Terms for Organisations: the main agreement between an organisation and the operator of the
 * Academy (ADR 0260). The data processing agreement (ADR 0257) is its Annex B. Written for
 * businesses only, under the operator's law (platform_operator, ADR 0269), with the duties of the P2B Regulation (EU) 2019/1150, the
 * Data Act (EU) 2023/2854 Chapter VI and the Digital Services Act (EU) 2022/2065 built in.
 *
 * The text lives here as a versioned template; English only;
 * no availability promise during the beta, a 99.5 % monthly target afterwards; liability capped at
 * the fees of the last 12 months, at least EUR 500; no switching charges; 6 weeks' notice of price
 * changes; no mediators while the operator is a small enterprise. A change of the text is a new VERSION.
 */
export const TERMS_VERSION = "2026-11-5";

/** What each version changed, for the notice to organisations (ADR 0267); English, like the text. */
export const TERMS_CHANGES: Record<string, string> = {
  "2026-11-5":
    "§ 8(8): changes of plan. A bigger plan applies at once and the difference is charged for the rest of the paid period; a smaller plan and a change from yearly to monthly billing apply at the end of the paid period, nothing paid is credited. Paying yearly, the Organisation may move to a bigger plan at once: it pays the difference pro rata by days for the rest of the year on one invoice, and the plan is billed monthly from the end of that year. Nothing else changes.",
  "2026-11-4":
    "§ 8(5) to (7): add-ons. What each add-on includes and costs is what the plan page shows when it is booked; one-off add-ons are billed at booking, recurring ones with the plan; a lab node is charged from the day it is connected, pro rata, and a cancelled one runs to the end of the paid term; course factory runs from packs are valid 12 months. Nothing else changes.",
  "2026-11-3":
    "§ 11(3) and § 16(3): separates the 30-day retrieval period from erasure without undue delay, completed no later than 30 further days under Annex B § 7; extensions and earlier erasure instructions are documented.",
  "2026-11-2":
    "Annex E names the complete export of the organisation's data under Admin → Organisation → Contracts; Annex F points to the public page on the ranking in the catalogue. Nothing else changes.",
};

const p = (text: string): DpaItem => ({ kind: "p", text });
const list = (...items: string[]): DpaItem => ({ kind: "list", items });

const party = (x: DpaParty): string[] =>
  [
    x.legalName,
    ...x.address,
    x.registrationNumber ? `Registration number: ${x.registrationNumber}` : null,
    x.vatNumber ? `VAT number: ${x.vatNumber}` : null,
    x.representative ? `Represented by: ${x.representative}` : null,
  ].filter((l): l is string => !!l);

/** The Terms in the current version, with both parties filled in. */
export function termsSections(input: {
  organisation: DpaParty;
  provider: DpaParty;
  webUrl: string;
  operator: OperatorRow;
}): DpaSection[] {
  const { organisation, provider, webUrl } = input;
  const law = input.operator.governingLaw ?? TBC;
  const courts = input.operator.courts ?? TBC;
  const c: TermsContext = { input, organisation, provider, webUrl, law, courts };
  return [...termsPart1(c), ...termsPart2(c), ...termsPart3(), ...termsPart4(c), ...termsPart5(c)];
}

/** The values the parts of the text fill in, worked out once per rendering. */
type TermsContext = {
  input: Parameters<typeof termsSections>[0];
  organisation: DpaParty;
  provider: DpaParty;
  webUrl: string;
  law: string;
  courts: string;
};

/** The title, the parties and §§ 1 to 5: scope, definitions, the service, accounts and duties. */
function termsPart1(c: TermsContext): DpaSection[] {
  const { input, organisation, provider } = c;
  return [
    {
      title: "Terms for Organisations",
      items: [
        p(
          `Version ${TERMS_VERSION}. The agreement between the parties below for the use of ${input.operator.productName} (the "Academy").`,
        ),
        {
          kind: "table",
          head: ["Organisation", "Provider"],
          rows: [[party(organisation).join("\n"), party(provider).join("\n")]],
        },
        p('Both together the "Parties". The Organisation\'s global administrators act for it in the Academy.'),
      ],
    },
    {
      title: "§ 1 Scope and order of documents",
      items: [
        p(
          "(1) These Terms govern the use of the Academy by organisations: companies, schools, public bodies, associations and other entities acting for their trade, business, craft or profession or in their public task. They do not apply to consumers. In accepting them, the Organisation confirms that it does not act as a consumer.",
        ),
        p(
          "(2) Part of these Terms are: Annex A (plans and prices), Annex B (data processing agreement), Annex C (selling through the marketplace, where the Organisation does so), Annex D (acceptable use), Annex E (service and data export) and Annex F (ranking in the catalogue).",
        ),
        p(
          "(3) If documents differ, the following order applies: the plan the Organisation has booked, then these Terms with Annexes A, C to F; on data protection, Annex B takes precedence. The Organisation's own general terms do not apply, even if the Provider does not object to them.",
        ),
        p(
          "(4) The Academy's terms of use and privacy policy apply to every person who uses it, including the Organisation's members. They stay in force beside these Terms.",
        ),
      ],
    },
    {
      title: "§ 2 Definitions",
      items: [
        list(
          '"Members": the Organisation\'s staff, learners, trainers, mentors and other persons it admits to the Academy.',
          '"Administrators": members with an administrative role in the Organisation; "global administrators" hold all of them.',
          '"Content": everything the Organisation or its members put into the Academy: courses, files, posts, messages, settings and data.',
          "\"Catalogue\": the Organisation's public page and its courses, and the Academy's directory of organisations and courses.",
          "\"Marketplace\": selling the Organisation's courses through the Provider's payment account (Annex C).",
          '"Beta": the period until the Provider announces the final launch of the Academy.',
        ),
      ],
    },
    {
      title: "§ 3 The service",
      items: [
        p(
          "(1) The Provider makes the Academy available as an online service with the functions of the Organisation's plan (Annex A and Annex E): courses and learning, assessments and certificates, mandatory trainings and their tracking, live sessions, mentoring, messages and community, the public catalogue and course sales, and the integrations the plan includes.",
        ),
        p(
          "(2) The Academy is in Beta. During the Beta functions may be added, changed or removed. The Provider does not reduce the functions of a booked plan materially without telling the Organisation at least 30 days in advance; the Organisation may then terminate with effect from the change.",
        ),
        p(
          "(3) AI functions run on the AI connection the Organisation sets up with its own provider and key, or, where the Academy offers it, on the Provider's own AI. Services the Organisation connects with its own account (AI, video, translation, payment, directory and chat services) are provided by those third parties under their own contracts with the Organisation; the Provider passes data to them on the Organisation's instruction (Annex B).",
        ),
        p(
          "(4) The software of the Academy is open source under the GNU Affero General Public License v3. These Terms govern the service the Provider runs, not the licence of the code.",
        ),
      ],
    },
    {
      title: "§ 4 Accounts and administration",
      items: [
        p(
          "(1) The Organisation decides who becomes a member and which roles they hold. It keeps the sign-in of its administrators secure and uses two-step sign-in where the Academy requires it for administrators.",
        ),
        p(
          "(2) The Organisation is responsible for what its administrators do in the Academy, for its single sign-on and directory connections, and for the accounts of its members, including members under 18; it uses the Academy's age settings and protections for minors.",
        ),
        p(
          "(3) The Organisation tells the Provider without undue delay if it suspects misuse of an account or a security incident.",
        ),
      ],
    },
    {
      title: "§ 5 Duties of the Organisation",
      items: [
        p(
          "(1) The Organisation uses the Academy only lawfully and in line with the acceptable use rules (Annex D). It does not resell or sublicense access to the Academy, does not test its security without the Provider's prior consent, and does not try to reach other organisations' data.",
        ),
        p(
          "(2) Where the Organisation acts towards the public, it provides its own legal texts in the Academy: an imprint, a privacy notice for its own processing, and when it sells to consumers its terms of sale and withdrawal information. It obtains the consents of its members it needs.",
        ),
        p(
          "(3) The Organisation is the deployer of the AI functions it uses (Regulation (EU) 2024/1689). It ensures sufficient AI literacy of the staff who use them, informs the persons concerned where the law requires it, and reviews AI-generated content before relying on it. AI marks the Academy adds to content must not be removed.",
        ),
      ],
    },
  ];
}

/** §§ 6 to 10: content, selling courses, prices, availability and data protection. */
function termsPart2(c: TermsContext): DpaSection[] {
  const { webUrl, law } = c;
  return [
    {
      title: "§ 6 Content and rights",
      items: [
        p(
          "(1) The Content remains the Organisation's or its members'. The Organisation grants the Provider a non-exclusive, worldwide right, free of charge, limited to the term of these Terms, to store, copy, process, translate, adapt in format and show the Content as far as needed to run the Academy, including showing published Content in the Catalogue.",
        ),
        p(
          "(2) The Organisation warrants that it holds the rights needed for its Content and indemnifies the Provider against third-party claims arising from Content that infringes their rights, unless the Provider is responsible for the infringement.",
        ),
        p(
          "(3) Content made with the Academy's AI functions belongs to the Organisation as far as the law allows; it carries the Academy's permanent AI marks.",
        ),
        p(
          "(4) Suggestions the Organisation makes for improving the Academy may be used by the Provider without obligation.",
        ),
      ],
    },
    {
      title: "§ 7 Selling courses",
      items: [
        p(
          "(1) The Organisation may offer its courses, live sessions and mentoring packages publicly and sell them, by default through its own payment account. Unless the Provider resells under Annex C, the Organisation is the seller: the contract with the buyer is between them, and the Organisation carries the seller's duties under consumer, tax and other law, including its terms of sale, its withdrawal information, invoices and taxes.",
        ),
        p(
          "(2) The Academy supports these duties: it names the seller and its texts at the purchase, asks consumers for the waiver of the right of withdrawal or the early start of a service before they pay, and sends the confirmation of the purchase. The Organisation remains responsible for the content of its texts.",
        ),
        p(
          "(3) Courses for the German market with supervision of learning success may need approval under the German Distance Learning Protection Act (FernUSG); the Organisation checks this for its courses.",
        ),
        p(
          "(4) Selling through the marketplace requires the Organisation to have accepted these Terms; Annex C applies to it.",
        ),
      ],
    },
    {
      title: "§ 8 Prices and payment",
      items: [
        p(
          `(1) The prices of the plans and options follow Annex A (${webUrl}/pricing) as booked. Prices are net; VAT is added where it applies. Within the EU the reverse charge procedure applies to Organisations with a valid VAT number.`,
        ),
        p(
          "(2) Paid plans are billed in advance per month or year through the Provider's payment service. Additional packs and options are billed with the plan.",
        ),
        p(
          "(3) The Provider announces changes of prices at least 6 weeks before they take effect, by email and in the Academy. The Organisation may terminate the plan with effect from the change; otherwise the new prices apply from the next billing period.",
        ),
        p(
          `(4) If the Organisation is in default of payment, interest applies under ${law}. The Provider may restrict paid functions after a reminder with a period of at least 14 days; the Organisation's data and its access to export them remain.`,
        ),
        p(
          `(5) Add-ons are booked with a plan or during its term, on the plan page of the Academy (Annex A, ${webUrl}/pricing). What an add-on includes, its quantity limits and its price are those shown when it is booked. One-off add-ons (for example onboarding, services, packs of course factory runs) are billed when they are booked; recurring add-ons (for example a lab node or more storage) are billed with the plan for each billing period.`,
        ),
        p(
          "(6) A lab node of the Organisation's own is set up by the Provider after the order; it is charged from the day it is connected, pro rata for the rest of the current billing period, and then with the plan. A cancelled recurring add-on runs until the end of the paid period; nothing already paid is credited.",
        ),
        p(
          "(7) Course factory runs from a pack are valid for 12 months from the purchase; runs left after that lapse without refund. A run paid for by a pack that fails for reasons on the Provider's side is given back.",
        ),
        p(
          "(8) The Organisation changes its plan in the Academy. A bigger plan or more packs apply at once; the difference is charged for the rest of the paid billing period. A smaller plan, fewer packs and a change from yearly to monthly billing apply at the end of the paid billing period; until then the booked plan stays, and nothing already paid is credited. An Organisation billed yearly may move to a bigger plan at once and to monthly billing: it pays the difference between the two yearly prices pro rata by days for the rest of the paid year, on one invoice, and from the end of that year the new plan is billed monthly. The plan changes only once that invoice is paid.",
        ),
      ],
    },
    {
      title: "§ 9 Availability and support",
      items: [
        p(
          "(1) During the Beta the Provider makes the Academy available with reasonable care, without a promise of availability.",
        ),
        p(
          "(2) After the final launch the Provider aims for an availability of 99.5 % per calendar month, measured at the Academy's public address, not counting announced maintenance and disruptions outside the Provider's control. Falling short of the target gives no credits or claims beyond § 13.",
        ),
        p(
          "(3) The Provider announces planned maintenance in advance where possible and informs about disruptions in the Academy. Support is given through support requests in the Academy and by email.",
        ),
      ],
    },
    {
      title: "§ 10 Data protection and confidentiality",
      items: [
        p(
          "(1) For the data of its members the Organisation is the controller, and the Provider processes them on its behalf under the data processing agreement (Annex B). Where the Provider decides itself (for example platform accounts, its own billing, the security of the platform), its privacy policy applies.",
        ),
        p(
          "(2) Each Party keeps confidential the other's information that is not public and that it receives under these Terms, uses it only for these Terms, and protects it at least as it protects its own. This applies for 3 years after the end of these Terms and does not apply to information a Party must disclose by law.",
        ),
      ],
    },
  ];
}

/** §§ 11 to 14: data export, measures by the Provider, liability and changes of the Terms. */
function termsPart3(): DpaSection[] {
  return [
    {
      title: "§ 11 Data export and switching (Data Act)",
      items: [
        p(
          "(1) The Organisation can export its data and digital assets in common machine-readable formats at any time (Annex E). The Provider charges nothing for exporting or switching.",
        ),
        p(
          "(2) The Organisation may ask at any time to switch to another provider or to its own systems, with a notice of up to 2 months. After the notice, a transition period of 30 days begins, which the Organisation may extend once to the period it needs. During it the Provider supports the switch, keeps the service running and makes all exportable data available.",
        ),
        p(
          "(3) After the agreed transition period the Organisation has a further 30 calendar days to retrieve its data; a longer retrieval period must be expressly agreed and documented. The Provider then erases the data without undue delay, no later than 30 calendar days after the retrieval period ends, under Annex B, § 7, and confirms erasure on request. An earlier documented erasure instruction is handled under Annex B, § 7(2).",
        ),
        p(
          "(4) Where a complete export of the Organisation's data is not yet available as a function of the Academy, the Provider provides it on request within 30 days.",
        ),
      ],
    },
    {
      title: "§ 12 Moderation, restriction, suspension and termination by the Provider",
      items: [
        p(
          "(1) Anyone can report content in the Academy that they consider illegal or against Annex D, through the reporting function. The Provider decides on reports with care, without undue delay and objectively, by persons and where useful by automated tools; it tells the reporting person and the Organisation the outcome.",
        ),
        p(
          "(2) The Provider may restrict content, functions or the Organisation's visibility in the Catalogue, or suspend the Organisation, where content is illegal or breaches Annex D, where the Organisation is in default of payment (§ 8(4)), where there is a risk to the security of the Academy or of other users, or where an authority or court orders it. The measure is proportionate to the reason.",
        ),
        p(
          "(3) The Provider gives the Organisation a statement of reasons on a durable medium at the latest when the measure takes effect, naming the facts, the rule and how the Organisation can respond. The Organisation can clarify the facts and complain (§ 15).",
        ),
        p(
          "(4) The Provider may terminate these Terms for the whole service with at least 30 days' notice and a statement of reasons. It may terminate without notice only where the law obliges it to, or where the Organisation has repeatedly breached these Terms or an important reason makes continuing unreasonable.",
        ),
      ],
    },
    {
      title: "§ 13 Liability",
      items: [
        p(
          "(1) Each Party is liable without limit for damage caused by intent or gross negligence, for injury to life, body or health, and where mandatory law provides.",
        ),
        p(
          "(2) Otherwise each Party's liability under these Terms is limited per calendar year to the fees the Organisation paid to the Provider in the 12 months before the event, and at least EUR 500. Neither Party is liable for loss of profit or other indirect damage.",
        ),
        p(
          "(3) The Provider is not liable for services the Organisation connects with its own account, for the Content, or for decisions the Organisation takes on the basis of AI-generated content.",
        ),
        p("(4) Liability towards data subjects follows Art. 82 GDPR; between the Parties, (1) to (3) apply."),
      ],
    },
    {
      title: "§ 14 Changes of these Terms",
      items: [
        p(
          "(1) The Provider may change these Terms for good reason, such as changes of the law, of the Academy's functions or of its sub-processors. It sends the Organisation's global administrators the new version on a durable medium at least 15 days before it takes effect, and shows it in the Academy; changes that require the Organisation to adapt its offers technically or commercially are announced with a longer, reasonable period.",
        ),
        p(
          "(2) The Organisation may terminate before the change takes effect, with effect from it. Changes never apply retroactively. Changes to Annex B follow its own § 8 and § 10.",
        ),
      ],
    },
  ];
}

/** §§ 15 to 17 and Annexes A to D: complaints, term, final provisions and the first annexes. */
function termsPart4(c: TermsContext): DpaSection[] {
  const { webUrl, law, courts } = c;
  return [
    {
      title: "§ 15 Complaints",
      items: [
        p(
          'The Organisation can complain about a decision of the Provider, about the technical functioning of the Academy, or about the Provider\'s compliance with these Terms through a support request of the kind "complaint" in the Academy or by email. The Provider confirms receipt, deals with the complaint without undue delay, and tells the Organisation its decision with reasons. The Parties then seek an amicable solution before going to court.',
        ),
      ],
    },
    {
      title: "§ 16 Term and termination",
      items: [
        p(
          "(1) These Terms run for an indefinite period. A free plan can be ended at any time. A paid plan renews by its billing period; the Organisation may terminate it in the Academy at any time with effect from the end of the current period.",
        ),
        p("(2) The right of each Party to terminate for an important reason without notice remains unaffected."),
        p(
          "(3) After the end the Organisation has 30 calendar days to retrieve its data as in § 11(3); erasure follows under Annex B, § 7(2), without undue delay and no later than 30 calendar days after that retrieval period.",
        ),
      ],
    },
    {
      title: "§ 17 Final provisions",
      items: [
        p(
          "(1) These Terms are concluded in electronic form when a global administrator of the Organisation accepts them in the Academy. The Provider keeps the accepted version; the Organisation can download it at any time.",
        ),
        p(
          "(2) Notices to the Organisation go by email to its global administrators and in the Academy; notices to the Provider by email or support request.",
        ),
        p(
          "(3) The Organisation may transfer rights under these Terms only with the Provider's consent. The Provider may transfer these Terms to a company that takes over the Academy, with notice to the Organisation, which may then terminate.",
        ),
        p(
          `(4) These Terms are governed by ${law}, excluding the UN Convention on Contracts for the International Sale of Goods. ${capital(courts)} have exclusive jurisdiction.`,
        ),
        p(
          "(5) The language of the Terms is English. Should a provision be invalid, the rest remains valid; the Parties replace it with a valid provision that comes closest to its purpose.",
        ),
      ],
    },
    {
      title: "Annex A: Plans and prices",
      items: [
        p(
          `The plans, their quotas and prices are shown at ${webUrl}/pricing and, for the Organisation, under Admin → Plan & usage. The plan booked, with its price at the time of booking, applies; § 8 governs changes.`,
        ),
      ],
    },
    {
      title: "Annex B: Data processing agreement",
      items: [
        p(
          "The data processing agreement under Art. 28 GDPR between the Organisation as controller and the Provider as processor, in the version accepted under Admin → Organisation → Contracts.",
        ),
      ],
    },
    {
      title: "Annex C: Selling through the marketplace",
      items: [
        p("Applies only where the Organisation sells through the Provider's payment account."),
        list(
          "Sale model: the Provider's settings, shown to the Organisation under Admin → Sales, decide whether the Organisation sells and the Provider arranges the sale for a commission (agency), or the Provider sells in its own name and buys the course from the Organisation (resale). With resale the Provider is the seller towards the buyer, invoices and owes the tax; the Organisation supplies the Provider.",
          "Payment services: the Organisation opens an account with the payment service the Provider offers, through that service's own onboarding and terms, and gives the seller data the Academy asks for.",
          "Commission and fees: as shown under Admin → Sales at the time of the sale (a percentage of the net price, an optional fixed amount per sale, who bears the payment service's fees).",
          "Payouts: the Organisation's share becomes available after the holding period shown (for a live session not before its date) and is paid out on the schedule shown. Refunds and disputes are handled as shown there; a negative balance is set off against later payouts.",
          "Statements and invoices: the Academy produces a statement per payout; a self-billing arrangement applies only where the Organisation has agreed to it separately.",
          "Changes of these settings are announced to the Organisation at least 15 days in advance (§ 14) and apply to sales made after they take effect.",
        ),
      ],
    },
    {
      title: "Annex D: Acceptable use",
      items: [
        p(
          `The Academy's acceptable use policy at ${webUrl}/legal/acceptableUse applies to the Organisation and its members.`,
        ),
      ],
    },
  ];
}

/** Annexes E and F: the service and data export, and the ranking in the catalogue. */
function termsPart5(c: TermsContext): DpaSection[] {
  const { webUrl } = c;
  return [
    {
      title: "Annex E: Service and data export",
      items: [
        p(
          "The functions of each plan are described on the pricing page (Annex A) and in the Academy's help. Data can be exported as follows:",
        ),
        {
          kind: "table",
          head: ["What", "How", "Format"],
          rows: [
            ["A person's own data", "Account → My data", "JSON"],
            ["A member's data", "Administration, per member", "JSON"],
            [
              "Courses",
              "Course export in the course editor",
              "cmi5 package (xAPI), and further formats the editor offers",
            ],
            [
              "Trainings, teams and their status; attendance of live sessions",
              "Reports and attendance lists in the administration",
              "CSV",
            ],
            ["The audit log", "Security & log, and the Academy's API", "JSON"],
            [
              "Everything of the Organisation in one package",
              "Admin → Organisation → Contracts → Export (global administrators)",
              "ZIP: one JSON file per table and the stored files up to 100 MB; files beyond that are listed and sent on request (§ 11(4))",
            ],
          ],
        },
      ],
    },
    {
      title: "Annex F: Ranking in the catalogue",
      items: [
        list(
          "The directory of courses shows the courses of all published organisations that match the search words in title, summary or organisation name, newest published first.",
          "The directory of organisations shows published organisations that match the search words in name or tagline, in alphabetical order.",
          "Where the Academy's start page shows one organisation's catalogue and none is set by the Provider, it is the organisation with the most public courses.",
          "Nobody can pay for a better position. The Provider's own offers are not placed ahead of the Organisations' courses.",
        ),
        p(
          `The same parameters are published at ${webUrl}/legal/organisations/ranking. Changes are announced under § 14.`,
        ),
      ],
    },
  ];
}
