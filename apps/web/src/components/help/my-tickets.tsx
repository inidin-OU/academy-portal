"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { HelpTabs } from "@/components/help-tabs";
import { NewTicketDialog } from "@/components/help/new-ticket-dialog";
import { TicketList } from "@/components/tickets";
import { Button } from "@/components/ui";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/**
 * One's own support tickets: open ones first, with their status; "New ticket" opens a window over
 * the list. `/help/tickets/new` (links in mails and notices) shows the same list with the window
 * open; closing it goes back to `/help/tickets`.
 */
export function MyTickets({ startNew = false }: { startNew?: boolean }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const [creating, setCreating] = useState(startNew);
  if (!session) return null;
  // Members reach their organisation's administrators; administrators and learners the platform.
  const toOrganisation = session.kind === "organisation" && !can(session.user, "manageOrg");
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t("help.title")}</h1>
          <p className="mt-1 max-w-2xl text-slate-600 dark:text-slate-400">
            {t(toOrganisation ? "tickets.mineHintOrganisation" : "tickets.mineHintPlatform")}
          </p>
        </div>
        <Button onClick={() => setCreating(true)} data-testid="new-ticket-open">
          {t("tickets.new")}
        </Button>
      </div>
      <HelpTabs />
      <TicketList token={session.token} scope="mine" base="/help/tickets" />
      {creating && (
        <NewTicketDialog
          token={session.token}
          base="/help/tickets"
          open
          onClose={() => {
            setCreating(false);
            if (startNew) router.replace("/help/tickets");
          }}
        />
      )}
    </div>
  );
}
