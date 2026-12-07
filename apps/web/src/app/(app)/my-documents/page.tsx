"use client";

import { DocumentsPanel, ProPage } from "@/components/pro";

/** Own documents (Pro, ADR 0100). */
export default function Page() {
  return <ProPage page="documents">{(token) => <DocumentsPanel token={token} />}</ProPage>;
}
