"use client";

import { useParams } from "next/navigation";
import { ToSite } from "@/components/require-session";

/** /legal/<document> is the website's (ADR 0282, ADR 0283): it shows what is published, the rest is not found there. */
export default function LegalDocumentRoute() {
  const { doc } = useParams<{ doc: string }>();
  return <ToSite path={`/legal/${encodeURIComponent(doc)}`} />;
}
