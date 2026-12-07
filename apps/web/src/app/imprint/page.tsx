"use client";

import { ToSite } from "@/components/require-session";

/** The imprint is the website's, at /legal/imprint (ADR 0282, ADR 0283). */
export default function Page() {
  return <ToSite path="/legal/imprint" />;
}
