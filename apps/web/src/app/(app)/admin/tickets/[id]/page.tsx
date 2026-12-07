"use client";

import { useParams } from "next/navigation";
import { TicketView } from "@/components/tickets";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** A ticket of the organisation's members, for its administrators. */
export default function OrganisationTicketPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t } = useI18n();
  if (!session) return null;
  return <TicketView token={session.token} id={id} back={{ href: "/admin/tickets", label: t("nav.tickets") }} />;
}
