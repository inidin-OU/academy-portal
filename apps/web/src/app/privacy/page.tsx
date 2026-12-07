"use client";

import { ToSite } from "@/components/require-session";

/** The privacy notice is the website's, at /legal/privacy (ADR 0282, ADR 0283). */
export default function Page() {
  return <ToSite path="/legal/privacy" />;
}
