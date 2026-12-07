/** Admin → Organisation → Contracts: the Terms and the DPA, their details, acceptance and PDF. */
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import postgres from "postgres";
import { z } from "zod";
import {
  AcceptContractRequest,
  CONTRACT_KINDS,
  DataProcessingDetails,
  can,
  type ContractKind,
  type ContractState,
  type DpaParty,
  type DpaSection,
  type OrganisationContractsView,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import { marketplaceSettings } from "../../payments/marketplace.js";
import { controllerOf, dpaSections, dpaText } from "../../legal/dpa.js";
import { termsSections } from "../../legal/terms.js";
import { operatorParty, operatorSettings, productName, type OperatorRow } from "../../operator/operator.js";
import { contractPdf } from "../../legal/dpa-pdf.js";
import { contractMeta } from "../../legal/contract-meta.js";
import type { Mailer } from "../../mail/mailer.js";
import type { ObjectStore } from "../../storage/store.js";
import { contractDutyRoutes, exportsOf, noticesOf, restrictionsOf, switchingOf } from "./contract-duties.js";

const KindParams = z.object({ kind: z.enum(CONTRACT_KINDS) });
const PdfQuery = z.object({ version: z.string().max(40).optional() });

const TITLES: Record<ContractKind, string> = { terms: "Terms for Organisations", dpa: "Data Processing Agreement" };
const FILES: Record<ContractKind, string> = { terms: "terms-for-organisations", dpa: "data-processing-agreement" };

/**
 * The operator as provider and processor: its data from platform_operator (ADR 0269), overridden by
 * the platform's issuer settings (Admin console → Finances) where those are set.
 */
export async function providerOf(sql: Sql): Promise<DpaParty> {
  const base = operatorParty(await operatorSettings(sql));
  const i = (await marketplaceSettings(sql)).payouts.issuer;
  if (!i?.name) return base;
  const address = (i.address ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return {
    ...base,
    legalName: i.name,
    address: address.length ? address : base.address,
    registrationNumber: i.registrationNumber || base.registrationNumber,
    vatNumber: i.vatNumber || base.vatNumber,
  };
}

/** What the Academy already knows: the seller data for sales, the profile's email, the person asking. */
async function suggestion(
  tx: Tx,
  tenantId: string,
  me: { name: string; email: string },
): Promise<DataProcessingDetails> {
  const [t] = await tx<{ name: string; email: string | null }[]>`
    select t.name, p.email from tenants t left join organisation_profiles p on p.tenant_id = t.id where t.id = ${tenantId}`;
  const [s] = await tx<
    {
      legalName: string | null;
      addressLine1: string | null;
      addressLine2: string | null;
      postalCode: string | null;
      city: string | null;
      country: string | null;
      vatNumber: string | null;
      registrationNumber: string | null;
    }[]
  >`
    select legal_name, address_line1, address_line2, postal_code, city, country, vat_number, registration_number from marketplace_sellers where tenant_id = ${tenantId}`;
  return {
    legalName: s?.legalName ?? t?.name ?? "",
    address: [s?.addressLine1, s?.addressLine2, [s?.postalCode, s?.city].filter(Boolean).join(" "), s?.country]
      .filter(Boolean)
      .join("\n"),
    registrationNumber: s?.registrationNumber ?? "",
    vatNumber: s?.vatNumber ?? "",
    representativeName: me.name,
    representativeRole: "",
    privacyContactName: me.name,
    privacyContactEmail: t?.email ?? me.email,
    dpoName: "",
    dpoEmail: "",
    instructionContacts: [],
    specialCategories: false,
  };
}

const globalAdmins = (tx: Tx) => tx<{ name: string; email: string }[]>`
  select name, email from users where 'global_admin' = any(roles) and erased_at is null and suspended_at is null order by name`;

const sha = (sections: DpaSection[]) => createHash("sha256").update(dpaText(sections)).digest("hex");

/** The accepted version of a contract the organisation asks for, else its newest accepted one. */
async function acceptedContract(sql: Sql, tenantId: string, kind: ContractKind, version: string | undefined) {
  const [row] = await withTenant(
    sql,
    { tenantId },
    (tx) => tx<
      {
        version: string;
        acceptedAt: Date;
        signer: string;
        processor: DpaParty;
        sections: DpaSection[];
        textSha256: string;
      }[]
    >`
    select version, accepted_at, signer, processor, sections, text_sha256 from organisation_contracts
    where kind = ${kind} and ${version ? tx`version = ${version}` : tx`true`} order by accepted_at desc limit 1`,
  );
  return row;
}

/** Both contracts in their current versions, filled in with these parties. */
function sectionsOf(
  kind: ContractKind,
  input: {
    organisation: DpaParty;
    provider: DpaParty;
    details: DataProcessingDetails | null;
    globalAdmins: { name: string; email: string }[];
    webUrl: string;
    operator: OperatorRow;
  },
) {
  return kind === "terms"
    ? termsSections({
        organisation: input.organisation,
        provider: input.provider,
        webUrl: input.webUrl,
        operator: input.operator,
      })
    : dpaSections({
        controller: input.organisation,
        processor: input.provider,
        details: input.details,
        globalAdmins: input.globalAdmins,
        operator: input.operator,
      });
}

/** Keeps an accepted version as it was accepted: both parties, the details, the text and its fingerprint. */
async function record(
  tx: Tx,
  a: {
    tenantId: string;
    kind: ContractKind;
    version: string;
    userId: string;
    signer: string;
    organisation: DpaParty;
    provider: DpaParty;
    details: DataProcessingDetails;
    sections: DpaSection[];
  },
) {
  const rows = await tx`
    insert into organisation_contracts (tenant_id, kind, version, accepted_by, signer, controller, processor, details, sections, text_sha256)
    values (${a.tenantId}, ${a.kind}, ${a.version}, ${a.userId}, ${a.signer}, ${tx.json(a.organisation as unknown as postgres.JSONValue)},
            ${tx.json(a.provider as unknown as postgres.JSONValue)}, ${tx.json(a.details as unknown as postgres.JSONValue)},
            ${tx.json(a.sections as unknown as postgres.JSONValue)}, ${sha(a.sections)})
    on conflict (tenant_id, kind, version) do nothing returning id`;
  if (rows.length)
    await audit(tx, {
      tenantId: a.tenantId,
      actorId: a.userId,
      action: "contract.accepted",
      target: `tenant:${a.tenantId}`,
      details: { kind: a.kind, version: a.version },
    });
  return rows.length > 0;
}

/** Whether contracts are in use: not in a single instance, where the operator and its organisation are one company (ADR 0269). */
export const contractsInUse = async (sql: Sql) => (await operatorSettings(sql)).operationMode !== "single";

/** The organisation has accepted the Terms for Organisations in some version (needed to sell through the marketplace); always in a single instance. */
export async function termsAccepted(sql: Sql, tenantId: string): Promise<boolean> {
  if (!(await contractsInUse(sql))) return true;
  const [row] = await withTenant(
    sql,
    { tenantId },
    (tx) => tx`select 1 from organisation_contracts where kind = 'terms' limit 1`,
  );
  return row !== undefined;
}

/*
 * Who accepted a contract, as stored with it (organisation_contracts.signer) and printed in its PDF:
 * English like the contracts. The view gives the parts too, so the page names them in the reader's
 * language; the stored text stays as accepted.
 */
const AT_SIGNUP = /^(.*), global administrator \(accepted by (\S+) when creating the organisation\)$/s;
const ACCEPTED = /^(.*) \(accepted by (\S+)\)$/s;
/** The signer of a contract accepted when the organisation was created. */
export const signerAtSignup = (name: string, email: string) =>
  `${name}, global administrator (accepted by ${email} when creating the organisation)`;
/** The signer of a contract accepted later, in Admin → Organisation → Contracts. */
export const signerAccepted = (who: string, email: string) => `${who} (accepted by ${email})`;
/** The parts of a stored signer (who, by which address, at signup or later); null for any other text. */
export function signerParts(signer: string): { who: string; email: string; atSignup: boolean } | null {
  const signup = AT_SIGNUP.exec(signer);
  if (signup) return { who: signup[1]!, email: signup[2]!, atSignup: true };
  const accepted = ACCEPTED.exec(signer);
  return accepted ? { who: accepted[1]!, email: accepted[2]!, atSignup: false } : null;
}

/**
 * Accepting both contracts when the organisation is created (ADR 0260): its name as legal name, the
 * owner as representative and contact; the details can be completed later, the versions stay as accepted.
 */
export async function acceptAtSignup(
  tx: Tx,
  deps: { sql: Sql; config: Pick<Config, "webUrl"> },
  a: { tenantId: string; tenantName: string; user: { id: string; name: string; email: string } },
) {
  const operator = await operatorSettings(deps.sql);
  if (operator.operationMode === "single") return;
  const provider = await providerOf(deps.sql);
  const { versions, open } = contractMeta(operator);
  const details = DataProcessingDetails.parse({
    legalName: a.tenantName,
    address: "not given when the organisation was created",
    representativeName: a.user.name,
    representativeRole: "global administrator",
    privacyContactName: a.user.name,
    privacyContactEmail: a.user.email,
  });
  const organisation = { ...controllerOf(details, a.tenantName), address: [] };
  const admins = [{ name: a.user.name, email: a.user.email }];
  const signer = signerAtSignup(a.user.name, a.user.email);
  for (const kind of CONTRACT_KINDS) {
    if (open[kind].length) continue;
    await record(tx, {
      tenantId: a.tenantId,
      kind,
      version: versions[kind],
      userId: a.user.id,
      signer,
      organisation,
      provider,
      details,
      sections: sectionsOf(kind, {
        organisation,
        provider,
        details,
        globalAdmins: admins,
        webUrl: deps.config.webUrl,
        operator,
      }),
    });
  }
}

/**
 * Admin → Organisation → Contracts (ADR 0257, 0260): the Terms for Organisations and the data
 * processing agreement with the operator (ADR 0269), filled in from what the Academy knows, completed by the
 * organisation and accepted by a global administrator; each accepted version is kept as accepted
 * and can be downloaded as a PDF.
 */
export async function contractRoutes(
  app: FastifyInstance,
  { sql, config, mailer, store }: { sql: Sql; config: Config; mailer: Mailer; store: ObjectStore },
) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const state = contractStateOf(sql, config);

  const view = async (tenantId: string, user: FastifyRequest["user"]): Promise<OrganisationContractsView> => {
    const s = await state(tenantId, user);
    const inUse = await contractsInUse(sql);
    return {
      details: s.shown,
      saved: s.details !== null,
      provider: s.provider,
      organisation: s.organisation,
      contracts: inUse ? s.contracts : [],
      inUse,
      canAccept: can(user, "grantRoles"),
      restrictions: s.restrictions,
      exports: s.exports,
      switching: s.switching,
    };
  };
  await contractDutyRoutes(app, { sql, config, mailer, store, view: (req) => view(req.user.tid, req.user) });

  const ctx: ContractRoutesContext = { sql, config, admins, state, view };
  registerContractReads(app, ctx);
  registerContractChanges(app, ctx);
  registerContractPdf(app, ctx);
}

/** What the contract routes share: built once per registration. */
interface ContractRoutesContext {
  sql: Sql;
  config: Config;
  admins: { preHandler: FastifyInstance["authenticate"][] };
  state: ReturnType<typeof contractStateOf>;
  view: (tenantId: string, user: FastifyRequest["user"]) => Promise<OrganisationContractsView>;
}

/**
 * The contracts of one organisation as the Academy knows them: the parties, the details it saved, the
 * sections of each contract in the current version, what was accepted, and its other contract duties.
 */
function contractStateOf(sql: Sql, config: Config) {
  async function state(tenantId: string, user: FastifyRequest["user"]) {
    const provider = await providerOf(sql);
    const operator = await operatorSettings(sql);
    const meta = contractMeta(operator);
    return withTenant(sql, { tenantId }, async (tx) => {
      const [me] = await tx<{ name: string; email: string }[]>`select name, email from users where id = ${user.sub}`;
      const [row] = await tx<{ details: Record<string, unknown> | null; name: string }[]>`
        select p.contract_details as details, t.name from tenants t left join organisation_profiles p on p.tenant_id = t.id where t.id = ${tenantId}`;
      const parsed = row?.details ? DataProcessingDetails.safeParse(row.details) : null;
      const details = parsed?.success ? parsed.data : null;
      const shown = details ?? (await suggestion(tx, tenantId, me ?? { name: "", email: "" }));
      const organisation = controllerOf(details, row?.name ?? "");
      const input = {
        organisation,
        provider,
        details,
        globalAdmins: await globalAdmins(tx),
        webUrl: config.webUrl,
        operator,
      };
      const accepted = await tx<{ kind: ContractKind; version: string; acceptedAt: Date; signer: string }[]>`
        select distinct on (kind) kind, version, accepted_at, signer from organisation_contracts order by kind, accepted_at desc`;
      const notices = await noticesOf(tx, meta.versions);
      const contracts: ContractState[] = CONTRACT_KINDS.map((kind) => {
        const a = accepted.find((r) => r.kind === kind);
        return {
          kind,
          version: meta.versions[kind],
          openPoints: meta.open[kind],
          sections: sectionsOf(kind, input),
          accepted: a
            ? {
                version: a.version,
                acceptedAt: a.acceptedAt.toISOString(),
                signer: a.signer,
                signedBy: signerParts(a.signer),
              }
            : null,
          notice: notices[kind] ?? null,
        };
      });
      return {
        provider,
        organisation,
        details,
        shown,
        contracts,
        meta,
        restrictions: await restrictionsOf(tx),
        exports: await exportsOf(tx),
        switching: await switchingOf(tx),
      };
    });
  }
  return state;
}

/** The organisation's contracts, and the contracts as anyone can read them before creating an organisation. */
function registerContractReads(app: FastifyInstance, ctx: ContractRoutesContext) {
  const { sql, config, admins, view } = ctx;
  app.get("/v1/admin/organisation/contracts", admins, async (req) => view(req.user.tid, req.user));

  /** The contracts as anyone can read them before creating an organisation: the provider filled in, the organisation a placeholder. */
  app.get(
    "/v1/public/contracts/:kind",
    async (req): Promise<{ kind: ContractKind; version: string; sections: DpaSection[] }> => {
      const { kind } = KindParams.parse(req.params);
      if (!(await contractsInUse(sql))) throw notFound("contract");
      const organisation: DpaParty = {
        legalName: "[The Organisation]",
        address: [],
        registrationNumber: null,
        vatNumber: null,
        representative: null,
        privacyContact: null,
        dpo: null,
      };
      const provider = await providerOf(sql);
      const operator = await operatorSettings(sql);
      return {
        kind,
        version: contractMeta(operator).versions[kind],
        sections: sectionsOf(kind, {
          organisation,
          provider,
          details: null,
          globalAdmins: [],
          webUrl: config.webUrl,
          operator,
        }),
      };
    },
  );
}

/** Saving the organisation's details and accepting a contract. */
function registerContractChanges(app: FastifyInstance, ctx: ContractRoutesContext) {
  const { sql, admins, state, view } = ctx;
  app.put("/v1/admin/organisation/contracts/details", admins, async (req) => {
    const body = parseBody(DataProcessingDetails, req.body);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await tx`insert into organisation_profiles (tenant_id) values (${req.user.tid}) on conflict (tenant_id) do nothing`;
      await tx`update organisation_profiles set contract_details = ${tx.json(body as unknown as postgres.JSONValue)}, updated_at = now() where tenant_id = ${req.user.tid}`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "contract.details_saved",
        target: `tenant:${req.user.tid}`,
      });
    });
    return view(req.user.tid, req.user);
  });

  /** Accepting is signing for the organisation: only its global administrators (grantRoles). */
  app.post(
    "/v1/admin/organisation/contracts/:kind/accept",
    { preHandler: [app.authenticate, requirePermission("grantRoles")] },
    async (req) => {
      const { kind } = KindParams.parse(req.params);
      if (!(await contractsInUse(sql)))
        throw new HttpError(
          409,
          "contracts_not_used",
          "this Academy is its operator's own: there are no contracts to accept",
        );
      const body = parseBody(AcceptContractRequest, req.body);
      const s = await state(req.user.tid, req.user);
      if (body.version !== s.meta.versions[kind])
        throw new HttpError(
          409,
          "contract_version_changed",
          "the contract has changed: read the current version first",
        );
      if (s.meta.open[kind].length)
        throw new HttpError(409, "contract_not_ready", "the contract is still being finalised");
      if (kind === "terms" && !body.business)
        throw new HttpError(400, "business_required", "confirm that the organisation does not act as a consumer");
      if (!s.details) throw new HttpError(409, "contract_details_missing", "save the organisation's details first");
      const details = s.details;
      const signer = signerAccepted(`${details.representativeName}, ${details.representativeRole}`, req.user.email);
      const sections = s.contracts.find((c) => c.kind === kind)!.sections;
      const done = await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
        record(tx, {
          tenantId: req.user.tid,
          kind,
          version: s.meta.versions[kind],
          userId: req.user.sub,
          signer,
          organisation: s.organisation,
          provider: s.provider,
          details,
          sections,
        }),
      );
      if (!done) throw new HttpError(409, "contract_already_accepted", "this version is accepted already");
      return view(req.user.tid, req.user);
    },
  );
}

/** A contract as a PDF. */
function registerContractPdf(app: FastifyInstance, ctx: ContractRoutesContext) {
  const { sql, admins, state } = ctx;
  /** A contract as a PDF: an accepted version as accepted, otherwise the current text as a draft. */
  app.get("/v1/admin/organisation/contracts/:kind/document.pdf", admins, async (req, reply) => {
    const { kind } = KindParams.parse(req.params);
    const { version } = PdfQuery.parse(req.query);
    const row = await acceptedContract(sql, req.user.tid, kind, version);
    if (version && !row) throw notFound("contract");
    const s = await state(req.user.tid, req.user);
    const current = row && (version || row.version === s.meta.versions[kind]);
    const product = await productName(sql);
    const bytes = current
      ? await contractPdf({
          title: TITLES[kind],
          product,
          sections: row.sections,
          version: row.version,
          acceptance: {
            signer: row.signer,
            acceptedAt: row.acceptedAt,
            processor: row.processor.legalName,
            sha256: row.textSha256,
          },
        })
      : await contractPdf({
          title: TITLES[kind],
          product,
          sections: s.contracts.find((c) => c.kind === kind)!.sections,
          version: s.meta.versions[kind],
          acceptance: null,
        });
    const name = `${FILES[kind]}-${current ? row.version : `${s.meta.versions[kind]}-draft`}.pdf`;
    return reply
      .header("content-type", "application/pdf")
      .header("content-disposition", `attachment; filename="${name}"`)
      .header("cache-control", "private, no-store")
      .send(Buffer.from(bytes));
  });
}
