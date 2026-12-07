"use client";

import { PlannerPanel, ProPage } from "@/components/pro";

/** Learning planner (Pro, ADR 0100). */
export default function Page() {
  return <ProPage page="planner">{(token) => <PlannerPanel token={token} />}</ProPage>;
}
