"use client";

import { ToSite } from "@/components/require-session";

/** The withdrawal information is the website's, at /legal/withdrawal (ADR 0283): not found there while unpublished. */
export default function Page() {
  return <ToSite path="/legal/withdrawal" />;
}
