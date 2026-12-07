// Pro, premium, purchases, vouchers and contract acceptances.
import type {
  ContractAcceptancesView,
  ContractDeclaration,
  ContractDocumentKey,
  ContractDocumentTextView,
  GenerateProCards,
  MyPurchase,
  MyVoucher,
  PremiumTerminationReceipt,
  PremiumView,
  ProCard,
  ProDeck,
  ProDocument,
  ProInsights,
  ProPlanner,
  ProStatus,
  PurchaseDocument,
  SaveProCard,
  SaveProGoal,
  SaveProStudyBlock,
  StartPremiumCheckout,
  UpdateProGoal,
  VoucherPreview,
  VoucherPreviewRequest,
} from "@academy/contracts";
import { post, put, request } from "../api-core";

export const proApi = {
  setDeckLanguage: (token: string, deckId: string, language: string | null) =>
    put<{ decks: ProDeck[] }>(`/v1/pro/decks/${deckId}/language`, { language }, token),
  myPurchases: (token: string) => request<{ purchases: MyPurchase[] }>("/v1/me/purchases", { token }),
  myVouchers: (token: string) => request<{ vouchers: MyVoucher[] }>("/v1/me/vouchers", { token }),
  /** What a voucher takes off before buying (ADR 0286), with the checkout's own errors. */
  previewVoucher: (token: string, body: VoucherPreviewRequest) =>
    post<VoucherPreview>("/v1/vouchers/preview", body, token),
  /** The person's contracts with the versions of the texts they were made under (ADR 0286). */
  contractAcceptances: (token: string) => request<ContractAcceptancesView>("/v1/me/contract-acceptances", { token }),
  contractAcceptanceDocument: (token: string, id: string, doc: ContractDocumentKey) =>
    request<ContractDocumentTextView>(`/v1/me/contract-acceptances/${encodeURIComponent(id)}/documents/${doc}`, {
      token,
    }),
  purchaseDocument: (token: string, orderId: string) =>
    request<PurchaseDocument>(`/v1/me/purchases/${orderId}/document`, { token }),
  // Pro for learners (ADR 0100).
  pro: {
    status: (token: string) => request<ProStatus>("/v1/pro", { token }),
    planner: (token: string) => request<ProPlanner>("/v1/pro/planner", { token }),
    addGoal: (token: string, body: SaveProGoal) => post<ProPlanner>("/v1/pro/goals", body, token),
    updateGoal: (token: string, id: string, body: UpdateProGoal) =>
      request<ProPlanner>(`/v1/pro/goals/${id}`, { method: "PATCH", body: JSON.stringify(body), token }),
    deleteGoal: (token: string, id: string) => request<ProPlanner>(`/v1/pro/goals/${id}`, { method: "DELETE", token }),
    addBlock: (token: string, body: SaveProStudyBlock) => post<ProPlanner>("/v1/pro/blocks", body, token),
    deleteBlock: (token: string, id: string) =>
      request<ProPlanner>(`/v1/pro/blocks/${id}`, { method: "DELETE", token }),
    documents: (token: string) => request<{ documents: ProDocument[] }>("/v1/pro/documents", { token }),
    uploadDocument: (token: string, file: File) =>
      request<{ documents: ProDocument[] }>("/v1/pro/documents", {
        token,
        method: "POST",
        body: file,
        headers: { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name) },
      }),
    deleteDocument: (token: string, id: string) =>
      request<{ documents: ProDocument[] }>(`/v1/pro/documents/${id}`, { method: "DELETE", token }),
    decks: (token: string) => request<{ decks: ProDeck[] }>("/v1/pro/decks", { token }),
    addDeck: (token: string, title: string) => post<{ decks: ProDeck[] }>("/v1/pro/decks", { title }, token),
    deleteDeck: (token: string, id: string) =>
      request<{ decks: ProDeck[] }>(`/v1/pro/decks/${id}`, { method: "DELETE", token }),
    cards: (token: string, deck: string) => request<{ cards: ProCard[] }>(`/v1/pro/decks/${deck}/cards`, { token }),
    addCard: (token: string, deck: string, body: SaveProCard) =>
      post<{ cards: ProCard[] }>(`/v1/pro/decks/${deck}/cards`, body, token),
    generateCards: (token: string, deck: string, body: GenerateProCards) =>
      post<{ cards: ProCard[] }>(`/v1/pro/decks/${deck}/generate`, body, token),
    deleteCard: (token: string, id: string) =>
      request<{ cards: ProCard[] }>(`/v1/pro/cards/${id}`, { method: "DELETE", token }),
    review: (token: string, deck?: string) =>
      request<{ cards: ProCard[] }>(`/v1/pro/review${deck ? `?deck=${deck}` : ""}`, { token }),
    reviewCard: (token: string, id: string, grade: number) =>
      post<{ card: ProCard }>(`/v1/pro/cards/${id}/review`, { grade }, token),
    insights: (token: string) => request<ProInsights>("/v1/pro/insights", { token }),
    saveReport: (token: string, monthlyEmail: boolean) =>
      put<ProInsights>("/v1/pro/insights/settings", { monthlyEmail }, token),
  },
  /** The operator's own legal text with its details filled in (ADR 0269). */
  // The learner's own Premium (ADR 0089).
  premium: {
    get: (token: string) => request<PremiumView>("/v1/premium", { token }),
    sync: (token: string) => post<PremiumView>("/v1/premium/sync", {}, token),
    checkout: (token: string, body: StartPremiumCheckout) =>
      post<{ url: string | null }>("/v1/premium/checkout", body, token),
    cancel: (token: string) => post<PremiumView>("/v1/premium/cancel", {}, token),
    resume: (token: string) => post<PremiumView>("/v1/premium/resume", {}, token),
    portal: (token: string) => post<{ url: string | null }>("/v1/premium/portal", {}, token),
    /** A platform voucher on the running subscription (ADR 0222). */
    voucher: (token: string, code: string) => post<PremiumView>("/v1/premium/voucher", { code }, token),
    /** Signed in: cancel or withdraw from one of the account's contracts (ADR 0281). */
    terminate: (token: string, body: ContractDeclaration) =>
      post<PremiumTerminationReceipt>("/v1/contracts/terminate", body, token),
  },
};
