"use client";

import { MyTickets } from "@/components/help/my-tickets";

/**
 * Opening a support ticket: the list of one's tickets with the "New ticket" window open, so links in
 * mails and notices (`?category=complaint`, `?from=`) keep working.
 */
export default function NewTicketPage() {
  return <MyTickets startNew />;
}
