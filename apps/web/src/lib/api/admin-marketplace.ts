// Payments and the marketplace: providers, payouts, sellers, tax rates, orders and vouchers.
import type {
  AdyenAccountView,
  CommissionInvoiceView,
  ConnectMangopay,
  ConnectedAccountView,
  CreateVoucherRequest,
  InvoicePaymentOptionsRequest,
  MangopayAccountView,
  MarketplaceProvider,
  MarketplaceSellerView,
  MarketplaceStatementView,
  MollieAccountView,
  OrderView,
  OrganisationPayoutView,
  OrganisationTaxRate,
  OwnAdyenView,
  PaymentSettingsView as OwnPaymentSettingsView,
  OwnProvider,
  OwnVivaView,
  PaymentRoute,
  PaymentSettingsRequest,
  PaymentSettingsView,
  SaveMarketplaceSeller,
  SaveOrganisationTaxRates,
  SaveOwnAdyen,
  SaveOwnViva,
  SellerReportView,
  VivaAccountView,
  VoucherView,
} from "@academy/contracts";
import { download, post, request } from "../api-core";

export const adminMarketplaceApi = {
  vouchers: (token: string, userId?: string) =>
    request<{ vouchers: VoucherView[] }>(`/v1/admin/vouchers${userId ? `?userId=${userId}` : ""}`, { token }),
  createVoucher: (token: string, body: CreateVoucherRequest) =>
    post<{ voucher: VoucherView }>("/v1/admin/vouchers", body, token),
  revokeVoucher: (token: string, id: string) =>
    request<{ voucher: VoucherView }>(`/v1/admin/vouchers/${id}`, { method: "DELETE", token }),
  paymentSettings: (token: string) => request<PaymentSettingsView>("/v1/admin/payments", { token }),
  /** Admin → Sales → Marktplatz-Abrechnung (ADR 0205). */
  marketplaceStatement: (token: string) =>
    request<MarketplaceStatementView>("/v1/admin/marketplace/statement", { token }),
  marketplaceStripe: (token: string) => request<ConnectedAccountView>("/v1/admin/marketplace/stripe", { token }),
  connectMarketplaceStripe: (token: string) =>
    request<{ url: string }>("/v1/admin/marketplace/stripe/connect", { method: "POST", token }),
  marketplaceStripeDashboard: (token: string) =>
    request<{ url: string }>("/v1/admin/marketplace/stripe/dashboard", { method: "POST", token }),
  marketplaceMollie: (token: string) => request<MollieAccountView>("/v1/admin/marketplace/mollie", { token }),
  connectMarketplaceMollie: (token: string) =>
    request<{ url: string }>("/v1/admin/marketplace/mollie/connect", { method: "POST", token }),
  disconnectMarketplaceMollie: (token: string) =>
    request<MollieAccountView>("/v1/admin/marketplace/mollie", { method: "DELETE", token }),
  /** Klarna on the organisation's own Mollie account (ADR 0268). */
  saveMollieOwnOptions: (token: string, body: { klarna: boolean }) =>
    request<MollieAccountView>("/v1/admin/marketplace/mollie/own", {
      method: "PUT",
      body: JSON.stringify(body),
      token,
    }),
  marketplaceMangopay: (token: string) => request<MangopayAccountView>("/v1/admin/marketplace/mangopay", { token }),
  connectMarketplaceMangopay: (token: string, body: ConnectMangopay) =>
    request<{ url: string | null; account: MangopayAccountView }>("/v1/admin/marketplace/mangopay/connect", {
      method: "POST",
      body: JSON.stringify(body),
      token,
    }),
  nextMarketplaceMangopay: (token: string) =>
    request<{ url: string | null; account: MangopayAccountView }>("/v1/admin/marketplace/mangopay/next", {
      method: "POST",
      token,
    }),
  disconnectMarketplaceMangopay: (token: string) =>
    request<MangopayAccountView>("/v1/admin/marketplace/mangopay", { method: "DELETE", token }),
  marketplaceAdyen: (token: string) => request<AdyenAccountView>("/v1/admin/marketplace/adyen", { token }),
  onboardMarketplaceAdyen: (token: string) =>
    request<{ url: string }>("/v1/admin/marketplace/adyen/onboarding", { method: "POST", token }),
  disconnectMarketplaceAdyen: (token: string) =>
    request<AdyenAccountView>("/v1/admin/marketplace/adyen", { method: "DELETE", token }),
  marketplaceViva: (token: string) => request<VivaAccountView>("/v1/admin/marketplace/viva", { token }),
  onboardMarketplaceViva: (token: string) =>
    request<{ url: string }>("/v1/admin/marketplace/viva/onboarding", { method: "POST", token }),
  disconnectMarketplaceViva: (token: string) =>
    request<VivaAccountView>("/v1/admin/marketplace/viva", { method: "DELETE", token }),
  /** The organisation's own Viva merchant account (ADR 0271). */
  ownViva: (token: string) => request<OwnVivaView>("/v1/admin/payments/viva", { token }),
  saveOwnViva: (token: string, body: SaveOwnViva) =>
    request<OwnVivaView>("/v1/admin/payments/viva", { method: "PUT", body: JSON.stringify(body), token }),
  saveOwnVivaOptions: (token: string, body: { klarna: boolean }) =>
    request<OwnVivaView>("/v1/admin/payments/viva/options", { method: "PUT", body: JSON.stringify(body), token }),
  disconnectOwnViva: (token: string) => request<OwnVivaView>("/v1/admin/payments/viva", { method: "DELETE", token }),
  /** The organisation's own Adyen merchant account (ADR 0273). */
  ownAdyen: (token: string) => request<OwnAdyenView>("/v1/admin/payments/adyen", { token }),
  saveOwnAdyen: (token: string, body: SaveOwnAdyen) =>
    request<OwnAdyenView>("/v1/admin/payments/adyen", { method: "PUT", body: JSON.stringify(body), token }),
  saveOwnAdyenOptions: (token: string, body: { klarna: boolean }) =>
    request<OwnAdyenView>("/v1/admin/payments/adyen/options", { method: "PUT", body: JSON.stringify(body), token }),
  disconnectOwnAdyen: (token: string) => request<OwnAdyenView>("/v1/admin/payments/adyen", { method: "DELETE", token }),
  /** The provider on the organisation's own account, and its own tax rates for Academy's invoices (ADR 0259). */
  saveOwnProvider: (token: string, provider: OwnProvider) =>
    request<{ ownProvider: OwnPaymentSettingsView["ownProvider"] }>("/v1/admin/payments/own-provider", {
      method: "PUT",
      body: JSON.stringify({ provider }),
      token,
    }),
  organisationTaxRates: (token: string) => request<{ rates: OrganisationTaxRate[] }>("/v1/admin/tax-rates", { token }),
  saveOrganisationTaxRates: (token: string, body: SaveOrganisationTaxRates) =>
    request<{ rates: OrganisationTaxRate[] }>("/v1/admin/tax-rates", {
      method: "PUT",
      body: JSON.stringify(body),
      token,
    }),
  saveMarketplacePayoutProvider: (token: string, provider: MarketplaceProvider | null) =>
    request<ConnectedAccountView>("/v1/admin/marketplace/payout-provider", {
      method: "PUT",
      body: JSON.stringify({ provider }),
      token,
    }),
  marketplaceCommissionInvoices: (token: string) =>
    request<{ invoices: CommissionInvoiceView[] }>("/v1/admin/marketplace/commission-invoices", { token }),
  /** Without a year: the company's year before this one (the server's default). */
  marketplaceSellerReport: (token: string, year: number | null) =>
    request<SellerReportView>(`/v1/admin/marketplace/seller-report${year === null ? "" : `?year=${year}`}`, { token }),
  marketplacePayouts: (token: string) =>
    request<{ payouts: OrganisationPayoutView[] }>("/v1/admin/marketplace/payouts", { token }),
  /** A file the API serves for download (statements, SEPA file, CSV). */
  file: (token: string, path: string) => download(path, token),
  marketplaceSeller: (token: string) => request<MarketplaceSellerView>("/v1/admin/marketplace/seller", { token }),
  saveMarketplaceSeller: (token: string, body: SaveMarketplaceSeller) =>
    request<MarketplaceSellerView>("/v1/admin/marketplace/seller", {
      method: "PUT",
      body: JSON.stringify(body),
      token,
    }),
  marketplaceSelfBilling: (token: string, agree: boolean) =>
    request<MarketplaceSellerView>("/v1/admin/marketplace/seller/self-billing", {
      method: "PUT",
      body: JSON.stringify({ agree }),
      token,
    }),
  saveInvoicePayment: (token: string, body: InvoicePaymentOptionsRequest) =>
    request<{ ok: true }>("/v1/admin/payments/invoice", { method: "PUT", body: JSON.stringify(body), token }),
  savePaymentSettings: (token: string, body: PaymentSettingsRequest) =>
    request<{ ok: true; account?: { id: string | null; name: string | null } }>("/v1/admin/payments", {
      method: "PUT",
      body: JSON.stringify(body),
      token,
    }),
  disconnectPayments: (token: string) => request<{ ok: true }>("/v1/admin/payments", { method: "DELETE", token }),
  /** Own Stripe or the platform's marketplace, while the platform allows both (ADR 0200). */
  savePaymentRoute: (token: string, route: PaymentRoute) =>
    request<{ ok: true }>("/v1/admin/payments/route", { method: "PUT", body: JSON.stringify({ route }), token }),
  orders: (token: string) => request<{ orders: OrderView[]; payments: boolean }>("/v1/admin/orders", { token }),
};
