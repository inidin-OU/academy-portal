import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, DpaSection, OrganisationContractsView } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { sendContractNotices } from "../src/modules/organisation/contract-duties.js";
import {
  COMPANION_INSTRUCTION,
  DPA_CHANGES,
  DPA_VERSION,
  IMPACT_ASSESSMENT_ASSISTANCE,
  RESTRICTION_INSTRUCTION,
  controllerOf,
  dpaSections,
  dpaText,
} from "../src/legal/dpa.js";
import { loadConfig } from "../src/config.js";
import { TERMS_VERSION, termsSections } from "../src/legal/terms.js";
import { operatorParty, type OperatorRow } from "../src/operator/operator.js";

/**
 * The data processing agreement's version 2026-11-3 (ADR 0329): the instruction for the learning
 * companion's vault, the provisional restriction as a standing instruction, and the template for
 * the organisation's own impact assessment.
 */

const operator: OperatorRow = {
  operationMode: "saas",
  productName: "Test Academy",
  description: null,
  companyName: "Test Operator OÜ",
  address: "Street 1\n10111 UTC",
  registrationNumber: "10000000",
  vatNumber: null,
  representative: "Tess Operator",
  email: "ops@operator.test",
  phone: null,
  privacyContact: "Tess Operator, privacy@operator.test",
  dpo: null,
  governingLaw: "the applicable law",
  courts: "the courts of UTC",
  websiteUrl: null,
  websiteLabel: null,
  botInfoUrl: null,
  sourceCodeUrl: null,
  logoType: null,
  logoWidth: null,
  logoHeight: null,
  logoAlt: null,
  hasLogo: false,
  dpaSubProcessors: [{ name: "Test Hosting", service: "Hosting", location: "EU", when: "always" }],
  dpaOtherRecipients: null,
  dpaMeasures: null,
  dpaRevision: null,
  dpaRevisionChanges: null,
  updatedAt: null,
  configured: true,
  providers: [],
};

const sections = (): DpaSection[] =>
  dpaSections({
    controller: controllerOf(null, "Sunrise Training"),
    processor: operatorParty(operator),
    details: null,
    globalAdmins: [],
    operator,
  });
const paragraphs = (title: string) =>
  sections()
    .find((s) => s.title === title)!
    .items.flatMap((i) => (i.kind === "p" ? [i.text] : []));

describe("data processing agreement 2026-12-1 (ADR 0329, 0374, 0476, 0482, 0486)", () => {
  it("is a new version, and says what changed for the notice", () => {
    expect(DPA_VERSION).toBe("2026-12-1");
    expect(DPA_CHANGES[DPA_VERSION]).toContain("Annex 2, no. 7");
    expect(DPA_CHANGES[DPA_VERSION]).toContain("separate order");
    expect(DPA_CHANGES[DPA_VERSION]).toContain("professional secrets");
    expect(DPA_CHANGES["2026-11-6"]).toContain("review model");
    expect(DPA_CHANGES["2026-11-5"]).toContain("placeholders");
    expect(DPA_CHANGES["2026-11-4"]).toContain("§ 7 (2)");
    expect(DPA_CHANGES["2026-11-4"]).toContain("OpenAI Realtime");
    const changes = DPA_CHANGES["2026-11-3"]!;
    expect(changes).toContain("§ 3 (9)");
    expect(changes).toContain("§ 3 (10)");
    expect(changes).toContain("§ 5 (3)");
    // The earlier version's note stays for organisations still on it.
    expect(DPA_CHANGES["2026-11-2"]).toBeTruthy();
  });

  it("Annex 2: a review model is the Controller's own or hosted on a separate order, secrecy follows the Controller's law", () => {
    const text = dpaText(sections());
    for (const words of [
      "(a) provided by the Controller on a server of its own",
      "(b) hosted by the Processor for the Controller as an additional service under a separate order, which sets out its terms, including any sub-processor it involves",
      "switches a review model under (b) on and off itself",
      "except calls to a review model the Processor hosts for the Controller under a separate order (no. 7)",
      "under the law that applies to it",
      "takes note of them only as far as the service requires",
      "any sub-processor that could take note of them, to the same in text form",
    ])
      expect(text).toContain(words);
    // No general promise about where a hosted review model runs or what it keeps: the order says so.
    expect(text).not.toContain("on a server of the Controller's own");
    expect(text).not.toMatch(/keeps no text of a document/);
    expect(text).not.toContain("outgoing requests only to public addresses");
  });

  it("§ 3 (9): the companion only for the person, the Controller waives access, Art. 28(3)(e) and breach notices", () => {
    const s3 = paragraphs("§ 3 Obligations and instructions");
    // Appended after (8): the paragraphs referred to elsewhere keep their numbers.
    expect(s3.map((t) => t.slice(0, 4))).toEqual([
      "(1) ",
      "(2) ",
      "(3) ",
      "(4) ",
      "(5) ",
      "(6) ",
      "(7) ",
      "(8) ",
      "(9) ",
      "(10)",
    ]);
    expect(s3[8]).toBe(COMPANION_INSTRUCTION);
    for (const words of [
      "only the person concerned sees their conversations",
      "exercises their rights over these data (access, export, correction, erasure, retention period) themselves in their account",
      "The Controller waives access to these data",
      "Art. 28(3)(e) GDPR",
      "§ 6 (notification of breaches) applies to them",
      "uses them for no purpose of its own",
    ])
      expect(COMPANION_INSTRUCTION).toContain(words);
    // No use of its own exists in the code, so no clause making the operator controller for one.
    expect(COMPANION_INSTRUCTION).not.toMatch(/controller for that part/i);
  });

  it("§ 3 (10): a declared restriction applies at once and provisionally, the Controller decides, lifting only after the person was told", () => {
    const s3 = paragraphs("§ 3 Obligations and instructions");
    expect(s3[9]).toBe(RESTRICTION_INSTRUCTION);
    for (const words of [
      "at once and provisionally",
      "tell the Controller of it without undue delay",
      "Art. 18(2) GDPR",
      "lifts the restriction only on the Controller's decision and only after the data subject has been told of the lifting (Art. 18(3) GDPR)",
      "never ends by the passing of time alone",
    ])
      expect(RESTRICTION_INSTRUCTION).toContain(words);
  });

  it("§ 5 (3): the template for the Controller's own impact assessment, as assistance under Art. 28(3)(f)", () => {
    const s5 = paragraphs("§ 5 Technical and organisational measures and their review");
    expect(s5[2]).toBe(IMPACT_ASSESSMENT_ASSISTANCE);
    expect(IMPACT_ASSESSMENT_ASSISTANCE).toContain(
      "As assistance under Art. 28(3)(f) GDPR, it provides a template for the Controller's own impact assessment",
    );
    expect(IMPACT_ASSESSMENT_ASSISTANCE).toContain("does not replace the Controller's own assessment");
  });

  it("keeps retrieval, erasure and earlier instructions distinct in the accepted contract text", () => {
    const dpa = dpaText(sections());
    const terms = dpaText(
      termsSections({
        organisation: controllerOf(null, "Sunrise Training"),
        provider: operatorParty(operator),
        webUrl: "https://academy.test",
        operator,
      }),
    );
    expect(TERMS_VERSION).toBe("2026-11-5");
    // § 8(8): changes of plan; yearly to a bigger monthly plan at once with a surcharge by days.
    expect(terms).toContain("pro rata by days for the rest of the paid year, on one invoice");
    // § 8(5) to (7): the add-ons that can be booked.
    expect(terms).toContain("(5) Add-ons are booked");
    expect(terms).toContain("charged from the day it is connected");
    expect(terms).toContain("valid for 12 months from the purchase");
    for (const text of [dpa, terms]) expect(text).toContain("30 calendar days after the retrieval period");
    expect(dpa).toContain("within 30 calendar days of receipt");
    expect(dpa).toContain("OpenAI Realtime receives the person's microphone audio");
    expect(dpa).toContain("LiveAvatar receives the generated speech");
    expect(dpa).toContain("Draft answers to open live questions");
    expect(dpa).toContain("at the latest after 12 months");
    expect(terms).toContain("a longer retrieval period must be expressly agreed and documented");
  });

  it("refuses configuration that could postpone erasure beyond the contractual maximum", () => {
    for (const days of [7, 30])
      expect(
        loadConfig({ NODE_ENV: "test", ORG_DELETE_AFTER_EXPORT_DAYS: String(days) }).orgDeleteAfterExportDays,
      ).toBe(days);
    for (const days of [6, 31, 365])
      expect(() => loadConfig({ NODE_ENV: "test", ORG_DELETE_AFTER_EXPORT_DAYS: String(days) })).toThrow();
  });

  it("the clauses are part of the text whose fingerprint an acceptance keeps", () => {
    const text = dpaText(sections());
    expect(text).toContain(COMPANION_INSTRUCTION);
    expect(text).toContain(RESTRICTION_INSTRUCTION);
    expect(text).toContain(IMPACT_ASSESSMENT_ASSISTANCE);
  });
});

describe("organisations on the earlier version", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });
  const call = (u: AuthResponse, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
  const URL = "/v1/admin/organisation/contracts";

  it("see the new version to accept, are told what changes and from when, and can accept it", async () => {
    const owner = await signup(ctx.app);
    // As if it had accepted the immediately preceding version 2026-11-3.
    await ctx.services
      .sql`update organisation_contracts set version = '2026-11-3' where tenant_id = ${owner.user.tenantId} and kind = 'dpa'`;
    const before = (await call(owner, "GET", URL))
      .json<OrganisationContractsView>()
      .contracts.find((c) => c.kind === "dpa")!;
    // The last accepted version is the older one; the current one waits for acceptance.
    expect(before.accepted).toMatchObject({ version: "2026-11-3" });
    expect(before.version.startsWith(DPA_VERSION)).toBe(true);
    expect(before.version).not.toBe(before.accepted!.version);

    await sendContractNotices(
      { sql: ctx.services.sql, mailer: ctx.services.mailer, config: ctx.config },
      { warn: () => undefined },
      10_000,
    );
    const mails = (ctx.services.mailer as MemoryMailer).sent.filter(
      (m) => m.to === owner.user.email && m.subject.includes("data processing agreement"),
    );
    expect(mails.map((m) => m.subject)).toEqual(["New version: data processing agreement"]);
    expect(mails[0]!.text).toContain("What changes: § 7 (2)");

    const dpa = (await call(owner, "GET", URL))
      .json<OrganisationContractsView>()
      .contracts.find((c) => c.kind === "dpa")!;
    expect(Math.round((Date.parse(dpa.notice!.effectiveAt) - Date.parse(dpa.notice!.sentAt)) / 86_400_000)).toBe(30);
    expect(dpa.accepted?.version).toBe("2026-11-3");
    expect(JSON.stringify(dpa.sections)).toContain("(9) Learning companion.");

    // Accepting needs the organisation's details saved.
    const saved = await call(owner, "PUT", `${URL}/details`, {
      legalName: "Sunrise Training OÜ",
      address: "Street 2\n10111 UTC\nEstonia",
      registrationNumber: "12345678",
      vatNumber: "",
      representativeName: "Ada Lovelace",
      representativeRole: "Managing director",
      privacyContactName: "Grace Hopper",
      privacyContactEmail: "privacy@sunrise.test",
    });
    expect(saved.statusCode).toBe(200);
    const accepted = (
      await call(owner, "POST", `${URL}/dpa/accept`, { version: dpa.version, confirm: true })
    ).json<OrganisationContractsView>();
    expect(accepted.contracts.find((c) => c.kind === "dpa")!.accepted).toMatchObject({ version: dpa.version });
  });
});
