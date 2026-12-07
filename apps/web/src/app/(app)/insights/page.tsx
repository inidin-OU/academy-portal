"use client";

import { InsightsPanel, ProPage } from "@/components/pro";

/** Learning insights (Pro, ADR 0100). */
export default function Page() {
  return <ProPage page="insights">{(token) => <InsightsPanel token={token} />}</ProPage>;
}
