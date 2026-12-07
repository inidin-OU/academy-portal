// The organisation: profile, contracts, mascot, logo, branding, plan, to-dos and course offers.
import type {
  AddonOrderView,
  BrandingView,
  ChangeOrganisationPlan,
  ContractKind,
  CourseOffer,
  CourseOfferPurchase,
  CreateCourseOffer,
  DataProcessingDetailsInput,
  MascotTextOrigin,
  MascotTranslateRequest,
  MascotTranslateResponse,
  OrganisationAudienceView,
  OrganisationContractsView,
  OrganisationMascot,
  OrganisationMascotView,
  OrganisationPlanView,
  OrganisationProfileView,
  OrganisationTodosView,
  PortalBrand,
  PublicCourseOffers,
  RecurringAddonView,
  RequestAddon,
  SaveBranding,
  SetOrganisationAudienceRequest,
  StartAddonCheckout,
  StartOrganisationCheckout,
  UpdateOrganisationProfileRequest,
} from "@academy/contracts";
import { apiDownload, post, put, request, uploadWithProgress } from "../api-core";

export const adminOrganisationApi = {
  portal: {
    get: (token: string) => request<BrandingView>("/v1/admin/branding", { token }),
    save: (token: string, body: SaveBranding) =>
      request<BrandingView>("/v1/admin/branding", { token, method: "PUT", body: JSON.stringify(body) }),
    domain: (token: string, hostname: string) =>
      request<BrandingView>("/v1/admin/branding/domain", { token, method: "PUT", body: JSON.stringify({ hostname }) }),
    verify: (token: string) => request<BrandingView>("/v1/admin/branding/domain/verify", { token, method: "POST" }),
    remove: (token: string) => request<BrandingView>("/v1/admin/branding/domain", { token, method: "DELETE" }),
    /** The portal's own logo (ADR 0403). */
    uploadLogo: (token: string, image: Blob) =>
      uploadWithProgress<BrandingView>("/v1/admin/branding/logo", token, image),
    removeLogo: (token: string) => request<BrandingView>("/v1/admin/branding/logo", { token, method: "DELETE" }),
    mine: (token: string) => request<{ branding: PortalBrand }>("/v1/me/branding", { token }),
    publicBrand: (slug: string) =>
      request<{ branding: PortalBrand }>("/v1/public/orgs/" + encodeURIComponent(slug) + "/branding"),
    handoff: (token: string, body: { hostname: string; challenge: string }) =>
      request<{ url: string }>("/v1/portal/handoff", { token, method: "POST", body: JSON.stringify(body) }),
    redeem: (body: { ticket: string; verifier: string }) =>
      request<{ token: string; sessionAccount?: string | null; sessionExpiresAt?: string }>("/v1/portal/redeem", {
        method: "POST",
        body: JSON.stringify(body),
      }),
  },
  courseOffers: {
    admin: (token: string) =>
      request<{ offers: CourseOffer[]; courses: { id: string; title: string }[]; purchases: CourseOfferPurchase[] }>(
        "/v1/admin/course-offers",
        { token },
      ),
    create: (token: string, body: CreateCourseOffer) =>
      post<{ offer: CourseOffer }>("/v1/admin/course-offers", body, token),
    status: (token: string, id: string, status: "published" | "archived") =>
      put<{ offer: CourseOffer }>(`/v1/admin/course-offers/${id}/status`, { status }, token),
    public: (token: string, slug: string) =>
      request<PublicCourseOffers>(`/v1/public/orgs/${encodeURIComponent(slug)}/course-offers`, { token }),
    checkout: (token: string, id: string, voucher?: string, waiver?: boolean, waiverAcknowledged?: boolean) =>
      post<{ checkoutUrl: string; purchaseId: string }>(
        `/v1/course-offers/${id}/checkout`,
        {
          ...(voucher ? { voucher } : {}),
          ...(waiver ? { waiver } : {}),
          ...(waiverAcknowledged ? { waiverAcknowledged } : {}),
        },
        token,
      ),
    /** The organisation's voucher on a running course subscription (ADR 0223). */
    voucher: (token: string, id: string, code: string) =>
      post<{ ok: true; purchases: CourseOfferPurchase[] }>(`/v1/me/course-offers/${id}/voucher`, { code }, token),
    mine: (token: string) => request<{ purchases: CourseOfferPurchase[] }>("/v1/me/course-offers", { token }),
    action: (token: string, id: string, action: "refresh" | "cancel" | "billing") =>
      post<{ ok: true; url?: string; purchases: CourseOfferPurchase[] }>(
        `/v1/me/course-offers/${id}/${action}`,
        {},
        token,
      ),
  },
  organisationProfile: (token: string) => request<OrganisationProfileView>("/v1/admin/organisation", { token }),
  /** The organisation's contracts with the operator: Terms for Organisations and data processing agreement (ADR 0257, 0260, 0269). */
  organisationContracts: (token: string) =>
    request<OrganisationContractsView>("/v1/admin/organisation/contracts", { token }),
  saveContractDetails: (token: string, body: DataProcessingDetailsInput) =>
    request<OrganisationContractsView>("/v1/admin/organisation/contracts/details", {
      method: "PUT",
      body: JSON.stringify(body),
      token,
    }),
  acceptContract: (token: string, kind: ContractKind, version: string) =>
    post<OrganisationContractsView>(
      `/v1/admin/organisation/contracts/${kind}/accept`,
      { version, confirm: true, ...(kind === "terms" ? { business: true } : {}) },
      token,
    ),
  contractPdf: (token: string, kind: ContractKind, version: string | null, filename: string) =>
    apiDownload(
      token,
      `/v1/admin/organisation/contracts/${kind}/document.pdf${version ? `?version=${encodeURIComponent(version)}` : ""}`,
      filename,
    ),
  /** All the organisation's data as one package, made in the background (ADR 0267). */
  exportOrganisation: (token: string) => post<OrganisationContractsView>("/v1/admin/organisation/exports", {}, token),
  downloadOrganisationExport: (token: string, id: string, filename: string) =>
    apiDownload(token, `/v1/admin/organisation/exports/${id}/download`, filename),
  /** A file the export's package left out for its size (ADR 0276). */
  downloadOrganisationExportFile: (token: string, id: string, key: string) =>
    apiDownload(
      token,
      `/v1/admin/organisation/exports/${id}/files?key=${encodeURIComponent(key)}`,
      key.split("/").pop() ?? "file",
    ),
  /** Switching to another provider (Data Act Art. 25). */
  startSwitch: (token: string, switchAt: string) =>
    post<OrganisationContractsView>("/v1/admin/organisation/switching", { switchAt }, token),
  extendSwitch: (token: string, days: number) =>
    post<OrganisationContractsView>("/v1/admin/organisation/switching/extend", { days }, token),
  withdrawSwitch: (token: string) =>
    request<OrganisationContractsView>("/v1/admin/organisation/switching", { method: "DELETE", token }),
  updateOrganisation: (token: string, body: UpdateOrganisationProfileRequest) =>
    request<OrganisationProfileView>("/v1/admin/organisation", { method: "PATCH", body: JSON.stringify(body), token }),
  /** Manage → Organisation → Mascot (ADR 0370): the choice and the organisation's own set; `lang` for the preview's alt texts. */
  organisationMascot: (token: string, lang: string) =>
    request<OrganisationMascotView>(`/v1/admin/organisation/mascot?lang=${encodeURIComponent(lang)}`, { token }),
  chooseOrganisationMascot: (token: string, mascot: OrganisationMascot, lang: string) =>
    put<OrganisationMascotView>(
      `/v1/admin/organisation/mascot/choice?lang=${encodeURIComponent(lang)}`,
      { mascot },
      token,
    ),
  saveOrganisationMascotNames: (token: string, body: { name: string; spokenName: string }, lang: string) =>
    put<OrganisationMascotView>(`/v1/admin/organisation/mascot?lang=${encodeURIComponent(lang)}`, body, token),
  /** The text about the figure per language, with where each came from (ADR 0376). */
  saveOrganisationMascotAbout: (
    token: string,
    body: { about: Record<string, string>; origin?: MascotTextOrigin },
    lang: string,
  ) =>
    put<OrganisationMascotView>(`/v1/admin/organisation/mascot/persona?lang=${encodeURIComponent(lang)}`, body, token),
  saveOrganisationMascotAlt: (
    token: string,
    slot: string,
    body: { alt: Record<string, string>; origin?: MascotTextOrigin },
    lang: string,
  ) =>
    put<OrganisationMascotView>(
      `/v1/admin/organisation/mascot/slots/${encodeURIComponent(slot)}/alt?lang=${encodeURIComponent(lang)}`,
      body,
      token,
    ),
  /** A mascot text into other languages by the organisation's own DeepL; nothing is stored (ADR 0376). */
  translateOrganisationMascotText: (token: string, body: MascotTranslateRequest) =>
    post<MascotTranslateResponse>("/v1/admin/organisation/mascot/translate", body, token),
  removeOrganisationMascotSlot: (token: string, slot: string, lang: string) =>
    request<OrganisationMascotView>(
      `/v1/admin/organisation/mascot/slots/${encodeURIComponent(slot)}?lang=${encodeURIComponent(lang)}`,
      { method: "DELETE", token },
    ),
  removeOrganisationMascotSpeech: (token: string, variant: string, lang: string) =>
    request<OrganisationMascotView>(
      `/v1/admin/organisation/mascot/speech/${encodeURIComponent(variant)}?lang=${encodeURIComponent(lang)}`,
      { method: "DELETE", token },
    ),
  /** One slot's picture, with the confirmation that the organisation holds its rights; `draft`: into the folder being sent. */
  uploadOrganisationMascotSlot: (token: string, slot: string, picture: Blob, draft = false) =>
    uploadWithProgress<OrganisationMascotView | { slot: string; ok: true }>(
      `/v1/admin/organisation/mascot/${draft ? "draft/" : ""}slots/${encodeURIComponent(slot)}?rights=confirmed`,
      token,
      new Blob([picture], { type: "application/octet-stream" }),
    ),
  /** One speech loop from its prepared files (Base64), with the rights confirmation. */
  uploadOrganisationMascotSpeech: (
    token: string,
    variant: string,
    body: { timing: unknown; webm: string; sprite: string },
    draft = false,
  ) =>
    put<OrganisationMascotView | { variant: string; ok: true }>(
      `/v1/admin/organisation/mascot/${draft ? "draft/" : ""}speech/${encodeURIComponent(variant)}`,
      { ...body, rights: true },
      token,
    ),
  startOrganisationMascotDraft: (token: string) =>
    post<OrganisationMascotView>("/v1/admin/organisation/mascot/draft", { rights: true }, token),
  finishOrganisationMascotDraft: (token: string, skipped: string[], lang: string) =>
    post<OrganisationMascotView>(
      `/v1/admin/organisation/mascot/draft/live?lang=${encodeURIComponent(lang)}`,
      { skipped, rights: true },
      token,
    ),
  dropOrganisationMascotDraft: (token: string) =>
    request<OrganisationMascotView>("/v1/admin/organisation/mascot/draft", { method: "DELETE", token }),
  removeOrganisationMascot: (token: string, lang: string) =>
    request<OrganisationMascotView>(`/v1/admin/organisation/mascot?lang=${encodeURIComponent(lang)}`, {
      method: "DELETE",
      token,
    }),
  uploadOrganisationLogo: (token: string, image: Blob) =>
    uploadWithProgress<OrganisationProfileView>("/v1/admin/organisation/logo", token, image),
  removeOrganisationLogo: (token: string) =>
    request<OrganisationProfileView>("/v1/admin/organisation/logo", { method: "DELETE", token }),
  /** Who the organisation serves: only its own people, or outsiders too (ADR 0485). */
  organisationAudience: (token: string) =>
    request<OrganisationAudienceView>("/v1/admin/organisation/audience", { token }),
  setOrganisationAudience: (token: string, body: SetOrganisationAudienceRequest) =>
    put<OrganisationAudienceView>("/v1/admin/organisation/audience", body, token),
  /** The administrators' to-dos (ADR 0312). */
  organisationTodos: (token: string) => request<OrganisationTodosView>("/v1/admin/todos", { token }),
  // Administration → Plan and usage (ADR 0098).
  organisationPlan: {
    get: (token: string) => request<OrganisationPlanView>("/v1/admin/plan", { token }),
    sync: (token: string) => post<OrganisationPlanView>("/v1/admin/plan/sync", {}, token),
    checkout: (token: string, body: StartOrganisationCheckout) =>
      post<{ url: string | null }>("/v1/admin/plan/checkout", body, token),
    change: (token: string, body: ChangeOrganisationPlan) =>
      post<OrganisationPlanView>("/v1/admin/plan/change", body, token),
    cancel: (token: string) => post<OrganisationPlanView>("/v1/admin/plan/cancel", {}, token),
    resume: (token: string) => post<OrganisationPlanView>("/v1/admin/plan/resume", {}, token),
    /** Takes back a smaller plan chosen for the next term (ADR 0412). */
    withdrawChange: (token: string) => post<OrganisationPlanView>("/v1/admin/plan/change/withdraw", {}, token),
    /** Add-ons bought once or asked for (ADR 0413). */
    addonCheckout: (token: string, body: StartAddonCheckout) =>
      post<{ url: string | null }>("/v1/admin/addons/checkout", body, token),
    addonSync: (token: string) => post<OrganisationPlanView>("/v1/admin/addons/sync", {}, token),
    addonRequest: (token: string, body: RequestAddon) =>
      post<{ order: AddonOrderView }>("/v1/admin/addons/request", body, token),
    /** A lab node of the organisation's own on the plan (ADR 0415). */
    orderLabNode: (token: string) => post<{ addon: RecurringAddonView }>("/v1/admin/addons/lab-node", {}, token),
    cancelRecurring: (token: string, id: string) =>
      post<{ addon: RecurringAddonView }>(`/v1/admin/addons/recurring/${encodeURIComponent(id)}/cancel`, {}, token),
    keepRecurring: (token: string, id: string) =>
      post<{ addon: RecurringAddonView }>(`/v1/admin/addons/recurring/${encodeURIComponent(id)}/keep`, {}, token),
    portal: (token: string) => post<{ url: string | null }>("/v1/admin/plan/portal", {}, token),
    /** A platform voucher on the running plan (ADR 0222). */
    voucher: (token: string, code: string) => post<OrganisationPlanView>("/v1/admin/plan/voucher", { code }, token),
  },
};
