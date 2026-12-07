// The catalogue, public pages, legal texts, enrolment and checkout.
import type {
  ContractKind,
  CourseAccessState,
  DpaSection,
  InvoiceBooking,
  InvoicePaymentRequest,
  KlarnaPayer,
  LegalDocumentsView,
  OrganisationCard,
  PaymentOptions,
  PlatformCourse,
  PublicCatalog,
  PublicCourseDetail,
  PublicLiveEventDetail,
  PublicPage,
  PublicPlatform,
  PublicTrainerDetail,
  SourceCodeView,
} from "@academy/contracts";
import { post, qs, request } from "../api-core";

export const catalogApi = {
  /** A contract's text before an organisation exists, for the sign-up page. */
  publicContract: (kind: ContractKind) =>
    request<{ kind: ContractKind; version: string; sections: DpaSection[] }>(`/v1/public/contracts/${kind}`),

  // ── Catalogue and organisations' pages (signed in, ADR 0337), registration, payments ──
  publicHome: (token: string) => request<PublicCatalog>("/v1/public/home", { token }),
  publicPlatform: (token: string) => request<PublicPlatform>("/v1/public/platform", { token }),
  publicDocs: (token: string) => request<{ siteUrl: string | null }>("/v1/public/docs", { token }),
  publicCourses: (token: string, q: string, offset: number) =>
    request<PublicPage<PlatformCourse>>(`/v1/public/courses${qs({ q: q || undefined, offset: String(offset) })}`, {
      token,
    }),
  publicOrganisations: (token: string, q: string, offset: number) =>
    request<PublicPage<OrganisationCard>>(
      `/v1/public/organisations${qs({ q: q || undefined, offset: String(offset) })}`,
      { token },
    ),
  publicCatalog: (token: string, slug: string) =>
    request<PublicCatalog>(`/v1/public/orgs/${encodeURIComponent(slug)}`, { token }),
  publicTrainer: (token: string, slug: string, id: string) =>
    request<PublicTrainerDetail>(`/v1/public/orgs/${encodeURIComponent(slug)}/trainers/${id}`, { token }),
  publicCourse: (token: string, slug: string, id: string) =>
    request<PublicCourseDetail>(`/v1/public/orgs/${encodeURIComponent(slug)}/courses/${id}`, { token }),
  publicEvent: (token: string, slug: string, id: string, invite?: string | null) =>
    request<PublicLiveEventDetail>(
      `/v1/public/orgs/${encodeURIComponent(slug)}/events/${id}${invite ? `?invite=${encodeURIComponent(invite)}` : ""}`,
      { token },
    ),
  enroll: (token: string, courseId: string) => post<{ ok: true }>(`/v1/courses/${courseId}/enroll`, {}, token),
  checkout: (token: string, courseId: string, voucher?: string, waiver?: boolean, waiverAcknowledged?: boolean) =>
    post<{ checkoutUrl: string }>(
      `/v1/courses/${courseId}/checkout`,
      {
        ...(voucher ? { voucher } : {}),
        ...(waiver ? { waiver } : {}),
        ...(waiverAcknowledged ? { waiverAcknowledged } : {}),
      },
      token,
    ),
  courseAccess: (token: string, courseId: string) =>
    request<CourseAccessState>(`/v1/courses/${courseId}/access`, { token }),
  paymentOptions: (token: string) => request<PaymentOptions>("/v1/payments/options", { token }),
  /** Booking on invoice: a course, a live session or a mentoring package. */
  invoiceBooking: (token: string, kind: "course" | "live" | "mentoring", id: string, body: InvoicePaymentRequest) =>
    post<InvoiceBooking>(
      `/v1/${kind === "course" ? "courses" : kind === "live" ? "live-sessions" : "mentoring/packages"}/${id}/invoice`,
      body,
      token,
    ),
  /** Paying with Klarna where the provider needs the payer's address from Academy (ADR 0205). */
  klarnaCheckout: (
    token: string,
    kind: "course" | "live" | "mentoring",
    id: string,
    body: { klarna: KlarnaPayer; voucher?: string; invite?: string; waiver?: boolean; waiverAcknowledged?: boolean },
  ) =>
    post<{ checkoutUrl: string }>(
      `/v1/${kind === "course" ? "courses" : kind === "live" ? "live-sessions" : "mentoring/packages"}/${id}/checkout`,
      body,
      token,
    ),
  /** The published legal documents from Termly (ADR 0094); public. */
  legal: () => request<LegalDocumentsView>("/v1/legal", {}),
  sourceCode: () => request<SourceCodeView>("/v1/source", {}),
};
