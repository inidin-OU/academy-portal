// The Mangopay double and the account opening of marketplace-mangopay.test.ts. The API tests share imported
// modules across the files of a worker (isolate: false), so these helpers keep no state of their own: the test
// file holds the double's objects, its counter and the test app, and passes them in.
import { createServer, type Server } from "node:http";
import { expect } from "vitest";
import type { AuthResponse, MangopayAccountView } from "@academy/contracts";
import type { TestContext } from "./helpers.js";

/** A Mangopay object as the double keeps it: its fields by Mangopay's names. */
export type Obj = Record<string, any>;

/** The double's state: every object by id, what Academy asked it to create, refunds and disputes per pay-in. */
export type MangopayFake = {
  objects: Map<string, Obj>;
  created: { path: string; body: Obj }[];
  refunds: Map<string, Obj[]>;
  disputes: Map<string, Obj[]>;
  failWire: boolean;
};

/** What the double reads from the test file: its state, the id maker, the next id and the platform's credentials. */
export type MangopayServerDeps = {
  fake: MangopayFake;
  add: (prefix: string, o: Obj) => Obj;
  /** The id the fake's next `add` will hand out, read at request time. */
  nextId: () => number;
  CLIENT: string;
  KEY: string;
};

/** Mangopay's API as a local HTTP server, playing Mangopay's side on the test file's state. */
export function mangopayServer({ fake, add, nextId, CLIENT, KEY }: MangopayServerDeps): Server {
  return createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      const url = req.url!.split("?")[0]!;
      if (url === "/v2.01/oauth/token") {
        if (req.headers.authorization !== `Basic ${Buffer.from(`${CLIENT}:${KEY}`).toString("base64")}`)
          return json(401, { Message: "invalid credentials", Type: "invalid_credentials" });
        return json(200, { access_token: "token-1", token_type: "Bearer", expires_in: 1200 });
      }
      if (req.headers.authorization !== "Bearer token-1")
        return json(401, { Message: "The authorization credentials are not valid" });
      const prefix = `/v2.01/${CLIENT}/`;
      if (!url.startsWith(prefix)) return json(404, { Message: "not found" });
      const path = url.slice(prefix.length);
      const body = raw ? (JSON.parse(raw) as Obj) : {};
      if (req.method === "POST") fake.created.push({ path: path.replace(/\/[A-Za-z_]+_\d+\//, "/{id}/"), body });
      const get = (id: string) =>
        fake.objects.has(id) ? json(200, fake.objects.get(id)) : json(404, { Message: "not found" });
      let m: RegExpMatchArray | null;
      if (path === "sca/users/natural")
        return json(
          200,
          add("user_payer", { ...body, UserStatus: "ACTIVE", KYCLevel: "LIGHT", PendingUserAction: null }),
        );
      if (path === "sca/users/legal") {
        if (
          !body.LegalRepresentative?.Birthday ||
          body.ScaContext !== "USER_PRESENT" ||
          body.TermsAndConditionsAccepted !== true
        )
          return json(400, {
            Message: "One or several required parameters are missing",
            errors: { LegalRepresentative: "required" },
          });
        return json(
          200,
          add("user_owner", {
            ...body,
            UserStatus: "PENDING_USER_ACTION",
            KYCLevel: "LIGHT",
            PendingUserAction: { RedirectUrl: "https://sca.mangopay.test/?token=abc" },
          }),
        );
      }
      if ((m = path.match(/^sca\/users\/([^/]+)\/enrollment$/)))
        return json(200, { PendingUserAction: { RedirectUrl: `https://sca.mangopay.test/?token=again-${m[1]}` } });
      if ((m = path.match(/^sca\/users\/([^/]+)$/))) {
        const u = fake.objects.get(m[1]!);
        return u ? json(200, { ...u, PendingUserAction: null }) : json(404, {});
      }
      if (path === "wallets")
        return json(
          200,
          add("wlt", { ...body, Balance: { Currency: body.Currency, Amount: 0 }, FundsType: "DEFAULT" }),
        );
      if ((m = path.match(/^users\/([^/]+)\/identity-verifications$/)))
        return json(
          200,
          add("idnver", {
            ...body,
            UserId: m[1],
            Status: "PENDING",
            HostedUrl: "https://user-verification.mangopay.test/?sessionId=1",
          }),
        );
      if ((m = path.match(/^identity-verifications\/(.+)$/))) return get(m[1]!);
      if ((m = path.match(/^users\/([^/]+)\/recipients$/)))
        return json(
          201,
          add("rec", {
            ...body,
            UserId: m[1],
            Status: "PENDING",
            PendingUserAction: { RedirectUrl: "https://sca.mangopay.test/?token=rec" },
          }),
        );
      if ((m = path.match(/^recipients\/(.+)$/))) return get(m[1]!);
      if (path === "payins/card/web")
        return json(
          200,
          add("wt", {
            ...body,
            Status: "CREATED",
            RedirectURL: `https://pay.mangopay.test/${nextId()}`,
            CreditedFunds: body.DebitedFunds,
          }),
        );
      if (path === "payins/payment-methods/klarna")
        return json(
          200,
          add("wt", {
            ...body,
            PaymentType: "KLARNA",
            ExecutionType: "WEB",
            Status: "CREATED",
            RedirectURL: `https://klarna.mangopay.test/${nextId()}`,
            CreditedFunds: body.DebitedFunds,
          }),
        );
      if ((m = path.match(/^payins\/([^/]+)\/refunds$/))) return json(200, fake.refunds.get(m[1]!) ?? []);
      if ((m = path.match(/^payins\/([^/]+)\/disputes$/))) return json(200, fake.disputes.get(m[1]!) ?? []);
      if ((m = path.match(/^(payins|refunds|disputes|payouts)\/(.+)$/)) && req.method === "GET") return get(m[2]!);
      if (path === "transfers") return json(200, add("xfer", { ...body, Status: "SUCCEEDED", ResultCode: "000000" }));
      if (path === "payouts/bankwire")
        return json(
          200,
          add("po", {
            ...body,
            Status: fake.failWire ? "FAILED" : "CREATED",
            ResultMessage: fake.failWire ? "refused" : null,
          }),
        );
      if ((m = path.match(/^repudiations\/([^/]+)\/settlementtransfer$/)))
        return json(200, add("settle", { ...body, RepudiationId: m[1], Status: "SUCCEEDED", Nature: "SETTLEMENT" }));
      json(404, { Message: `not in the double: ${req.method} ${path}` });
    });
  });
}

const representative = {
  firstName: "Ada",
  lastName: "Seller",
  email: "ada+accept@seller.test",
  birthday: "1985-04-12",
  nationality: "de",
  countryOfResidence: "DE",
};
const seller = {
  legalName: "Seller GmbH",
  addressLine1: "Hauptstraße 1",
  postalCode: "10115",
  city: "Berlin",
  country: "DE",
  registrationNumber: "HRB 12345",
  iban: "DE89370400440532013000",
};

/** An answer of the test app, as the account opening reads it. */
export type Reply = { statusCode: number; json(): any };

/** What the account opening reads from the test file: the test app, its request helpers and the double. */
export type OpenAccountDeps = {
  ctx: TestContext;
  call: (
    u: AuthResponse | null,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    url: string,
    payload?: object,
  ) => Promise<Reply>;
  hook: (event: string, id: string) => Promise<Reply>;
  createdOf: (path: string) => { path: string; body: Obj }[];
  fake: MangopayFake;
};

/** The organisation opens its account at Mangopay and goes through every step, on the test file's app and double. */
export async function openAccountWith({ ctx, call, hook, createdOf, fake }: OpenAccountDeps, owner: AuthResponse) {
  expect(
    (
      await call(owner, "POST", "/v1/admin/marketplace/mangopay/connect", {
        legalPersonType: "BUSINESS",
        representative,
      })
    ).json().error,
  ).toBe("mangopay_seller_data");
  expect((await call(owner, "PUT", "/v1/admin/marketplace/seller", seller)).statusCode).toBe(200);
  const opened = (
    await call(owner, "POST", "/v1/admin/marketplace/mangopay/connect", { legalPersonType: "BUSINESS", representative })
  ).json() as { url: string; account: MangopayAccountView };
  const sca = new URL(opened.url);
  expect(sca.origin).toBe("https://sca.mangopay.test");
  expect(sca.searchParams.get("returnUrl")).toBe("https://academy.example.com/admin/sales?mangopay=back#payments");
  expect(opened.account).toMatchObject({
    connected: true,
    next: "authenticate",
    ready: { payments: false, payouts: false },
  });
  const legal = createdOf("sca/users/legal").at(-1)!.body;
  expect(legal).toMatchObject({
    UserCategory: "OWNER",
    LegalPersonType: "BUSINESS",
    Name: "Seller GmbH",
    CompanyNumber: "HRB 12345",
    HeadquartersAddress: { AddressLine1: "Hauptstraße 1", City: "Berlin", PostalCode: "10115", Country: "DE" },
    LegalRepresentative: { FirstName: "Ada", Nationality: "DE", Birthday: Date.UTC(1985, 3, 12) / 1000 },
  });
  const [row] = await ctx.services.sql<{ userId: string; walletId: string }[]>`
    select mangopay_user_id as user_id, mangopay_wallet_id as wallet_id from organisation_payments where tenant_id = ${owner.user.tenantId}`;
  // The representative's birthday and nationality went to Mangopay only.
  const [kept] = await ctx.services
    .sql`select 1 from organisation_payments where tenant_id = ${owner.user.tenantId} and mangopay_status::text like '%1985%'`;
  expect(kept).toBeUndefined();

  // Authenticated at Mangopay: the user is active, verification next.
  fake.objects.get(row!.userId)!.UserStatus = "ACTIVE";
  expect((await hook("USER_ACCOUNT_ACTIVATED", row!.userId)).json().outcome).toBe("account refreshed");
  let next = (await call(owner, "POST", "/v1/admin/marketplace/mangopay/next")).json() as {
    url: string;
    account: MangopayAccountView;
  };
  expect(next.url).toBe("https://user-verification.mangopay.test/?sessionId=1");
  const idv = [...fake.objects.values()].filter((o) => String(o.Id).startsWith("idnver_")).at(-1)!;
  expect(idv.ReturnUrl).toContain("/admin/sales?mangopay=back");
  // Verified: the business is at the regular level, the bank account next.
  Object.assign(idv, { Status: "VALIDATED" });
  fake.objects.get(row!.userId)!.KYCLevel = "REGULAR";
  await hook("IDENTITY_VERIFICATION_VALIDATED", idv.Id);
  next = (await call(owner, "POST", "/v1/admin/marketplace/mangopay/next")).json() as {
    url: string;
    account: MangopayAccountView;
  };
  expect(next.account).toMatchObject({
    next: "recipient",
    ready: { payments: true, payouts: false },
    status: { verification: "VALIDATED" },
  });
  expect(new URL(next.url).searchParams.get("returnUrl")).toContain("mangopay=back");
  const rec = createdOf("users/{id}/recipients").at(-1)!.body;
  expect(rec).toMatchObject({
    PayoutMethodType: "LocalBankTransfer",
    RecipientScope: "PAYOUT",
    Currency: "EUR",
    LocalBankTransfer: { EUR: { IBAN: seller.iban } },
    BusinessRecipient: { BusinessName: "Seller GmbH" },
  });
  const [rrow] = await ctx.services.sql<
    { recipientId: string }[]
  >`select mangopay_recipient_id as recipient_id from organisation_payments where tenant_id = ${owner.user.tenantId}`;
  const recipientId = rrow!.recipientId;
  fake.objects.get(recipientId)!.Status = "ACTIVE";
  await hook("RECIPIENT_ACTIVE", recipientId);
  const view = (await call(owner, "GET", "/v1/admin/marketplace/mangopay")).json() as MangopayAccountView;
  expect(view).toMatchObject({ next: null, ready: { payments: true, payouts: true } });
  return { userId: row!.userId, walletId: row!.walletId, recipientId };
}

/** The marketplace's payout settings for the given providers, as the Mangopay tests save them. */
export const payouts = (providers: string[]) => ({
  providers,
  stripe: { dashboard: "express", losses: "stripe", agencyCharge: "direct" },
  commission: { bps: 1000, fixedCents: 50, providerFeesBy: "platform" },
  holdDays: 0,
  interval: "monthly",
  minimumCents: 0,
  release: "approval",
  refundCommission: "proportional",
  disputeCostsBy: "organisation",
  claimDays: 60,
  statements: "organisation_invoices",
  sellerRequired: [],
  invoicing: "academy",
  issuer: { name: "Platform B.V.", address: "Keizersgracht 1, Amsterdam" },
});
