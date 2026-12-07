"use client";

/** A ticket's status as a coloured badge, shared by the ticket list and the ticket page. */
import type { TicketStatus } from "@academy/contracts";
import { Badge } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { STATUS_TONE } from "./common";

/** The status of a ticket in words, coloured by STATUS_TONE. */
export function StatusBadge({ status }: { status: TicketStatus }) {
  const { t } = useI18n();
  return <Badge tone={STATUS_TONE[status]}>{t(`tickets.status.${status}`)}</Badge>;
}
