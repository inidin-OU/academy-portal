import type { ReactNode } from "react";
import { RequireSession } from "@/components/require-session";

/** Organisations' pages, courses and events in the portal: signed in only (ADR 0282); the public catalogue is the website's. */
export default function OrganisationLayout({ children }: { children: ReactNode }) {
  return <RequireSession>{children}</RequireSession>;
}
