/**
 * The colours and texts the ticket list, the ticket page and its parts share, in a module of their own so the
 * parts never import the page.
 */
import type { TicketAssignee, TicketDetail, TicketMessage, TicketPriority, TicketStatus } from "@academy/contracts";
import type { I18n } from "@/lib/i18n";

/** The badge colour of each status: new ones stand out, finished ones are green or grey. */
export const STATUS_TONE: Record<TicketStatus, "slate" | "green" | "amber" | "brand"> = {
  new: "amber",
  open: "brand",
  waiting: "slate",
  resolved: "green",
  closed: "slate",
};

/** The badge colour of each priority: only high and urgent ones are coloured. */
export const PRIORITY_TONE: Record<TicketPriority, "slate" | "amber" | "brand"> = {
  low: "slate",
  normal: "slate",
  high: "amber",
  urgent: "amber",
};

/** The frame of a message by the side that wrote it, so a thread shows at a glance who said what. */
export const SIDE_STYLE: Record<TicketMessage["side"], string> = {
  reporter: "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900",
  organisation: "border-teal-200 bg-teal-50/60 dark:border-teal-900 dark:bg-teal-950/40",
  platform: "border-brand-100 bg-brand-50/60 dark:border-brand-700/40 dark:bg-brand-700/10",
};

/** Runs one change to a ticket, shows the ticket it returns and, when given, the notice for success. */
export type TicketRun = (fn: () => Promise<{ ticket: TicketDetail }>, done?: string) => Promise<void>;

/** The name of the side that wrote a message: the reporter, the organisation or the platform's support. */
export function sideLabel(t: I18n["t"], side: TicketMessage["side"]): string {
  return side === "reporter"
    ? t("tickets.sides.reporter")
    : side === "organisation"
      ? t("tickets.sides.organisation")
      : t("tickets.sides.platform");
}

/** One line of a ticket's history in words; an assignment names the person when they are still among `assignees`. */
export function eventText(t: I18n["t"], e: TicketDetail["events"][number], assignees: TicketAssignee[]): string {
  if (e.kind === "status")
    return t("tickets.events.status", { status: t(`tickets.status.${e.value as TicketStatus}`) });
  if (e.kind === "priority")
    return t("tickets.events.priority", { priority: t(`tickets.priorities.${e.value as TicketPriority}`) });
  if (e.kind === "assigned") {
    const who = assignees.find((a) => a.accountId === e.value);
    return e.value
      ? t("tickets.events.assigned", { name: who ? who.name || who.email : t("tickets.someone") })
      : t("tickets.events.unassigned");
  }
  if (e.kind === "opened")
    return t(e.value === "organisation" ? "tickets.events.openedOrganisation" : "tickets.events.openedPlatform");
  if (e.kind === "merged") return t("tickets.events.merged", { number: e.value ?? "" });
  if (e.kind === "rated") return t("tickets.events.rated", { count: Number(e.value) });
  return t("tickets.events.escalated");
}
