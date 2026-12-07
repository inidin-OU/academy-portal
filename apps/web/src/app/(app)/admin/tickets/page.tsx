"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { TicketList } from "@/components/tickets";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** The organisation's support tickets: what its members asked, for its administrators to handle. */
export default function OrganisationTicketsPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const allowed = can(session?.user, "manageOrg");
  useEffect(() => {
    if (session && !allowed) router.replace("/home");
  }, [session, allowed, router]);
  if (!session || !allowed) return null;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t("nav.tickets")}</h1>
        <p className="mt-1 max-w-2xl text-slate-600 dark:text-slate-400">{t("tickets.organisationHint")}</p>
      </div>
      <TicketList token={session.token} scope="organisation" base="/admin/tickets" />
    </div>
  );
}
