"use client";

/** The top of one ticket's page: the way back, number, subject and badges, the due time and the notes on top. */
import Link from "next/link";
import type { TicketDetail, TicketPerson, TicketQueue } from "@academy/contracts";
import { Badge } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { PRIORITY_TONE } from "./common";
import { StatusBadge } from "./status-badge";

/** What the head of a ticket shows; `person` names someone the way the whole page does. */
export interface TicketHeadProps {
  ticket: TicketDetail;
  back: { href: string; label: string };
  handler: TicketQueue | null;
  fromServer: boolean;
  person: (p: TicketPerson | null) => string;
}

/**
 * The link back, the title with status, priority, category and who opened it; for those who handle it the due
 * time; a note when it was merged into another ticket or may only be read.
 */
export function TicketHead({ ticket, back, handler, fromServer, person }: TicketHeadProps) {
  const { t, dateTime, relative } = useI18n();
  const { access } = ticket;
  return (
    <>
      <Link href={back.href} className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
        ← {back.label}
      </Link>
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-brand-600">
          <span className="text-slate-400">#{ticket.number}</span> {ticket.subject}
        </h1>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge status={ticket.status} />
          <Badge tone={PRIORITY_TONE[ticket.priority]}>{t(`tickets.priorities.${ticket.priority}`)}</Badge>
          <Badge>{t(`tickets.categories.${ticket.category}`)}</Badge>
          {ticket.escalated && <Badge tone="brand">{t("tickets.escalated")}</Badge>}
          <span className="text-slate-500">
            {[
              t("tickets.openedBy", {
                name: fromServer ? t("tickets.serverReporter") : person(ticket.reporter),
                when: dateTime(ticket.createdAt),
              }),
              ticket.organisation?.name,
              ticket.queue === "platform" ? t("tickets.queues.platform") : t("tickets.queues.organisation"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
      </div>
      {handler && (ticket.sla.respondBy || ticket.sla.resolveBy) && (
        <p
          className={`text-sm ${ticket.sla.overdue ? "font-medium text-amber-700 dark:text-amber-300" : "text-slate-500"}`}
          data-testid="ticket-sla"
        >
          {ticket.sla.overdue
            ? t(`tickets.sla.overdue.${ticket.sla.overdue}`)
            : ticket.sla.respondBy
              ? t("tickets.sla.respondBy", { when: relative(ticket.sla.respondBy) })
              : t("tickets.sla.resolveBy", { when: relative(ticket.sla.resolveBy!) })}
        </p>
      )}
      {ticket.mergedInto && (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800">
          {t("tickets.merge.mergedInto")}{" "}
          <Link
            href={`${back.href}/${ticket.mergedInto.id}`}
            className="font-medium text-teal-700 hover:underline dark:text-teal-300"
          >
            #{ticket.mergedInto.number}
          </Link>
        </p>
      )}
      {access.readOnly && (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {t(ticket.escalated && !access.reporter ? "tickets.readOnlyEscalated" : "tickets.readOnly")}
        </p>
      )}
    </>
  );
}
