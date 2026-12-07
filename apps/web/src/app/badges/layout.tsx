import type { ReactNode } from "react";
import { RequireSession } from "@/components/require-session";

/** A badge's page: signed in only (ADR 0282). */
export default function BadgeLayout({ children }: { children: ReactNode }) {
  return <RequireSession>{children}</RequireSession>;
}
