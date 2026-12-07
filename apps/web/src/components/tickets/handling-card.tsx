"use client";

/** The card beside a ticket for those who handle it: status, priority, assignee, merging, rating, handing on. */
import {
  ticketPriorities,
  ticketStatuses,
  type TicketAssignee,
  type TicketDetail,
  type TicketPriority,
  type TicketStatus,
} from "@academy/contracts";
import { Button, Card, Field, Input, Select } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";
import { FormDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { TicketRun } from "./common";

/** The ticket, the people it can go to and the page's merge window state; every change goes through `run`. */
export interface TicketHandlingProps {
  token: string;
  id: string;
  ticket: TicketDetail;
  assignees: TicketAssignee[];
  busy: boolean;
  run: TicketRun;
  merging: boolean;
  setMerging: (open: boolean) => void;
  mergeInto: string;
  setMergeInto: (value: string) => void;
}

/**
 * Status, priority and who is on it, each saved on change; merging into another ticket in a window; the
 * reporter's stars; and, for the organisation while the ticket is theirs, handing it on to the platform.
 */
export function TicketHandling(props: TicketHandlingProps) {
  const { token, id, ticket, assignees, busy, run, merging, setMerging, mergeInto, setMergeInto } = props;
  const { t } = useI18n();
  const { access } = ticket;
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">{t("tickets.handling")}</h2>
      <Field label={t("tickets.statusLabel")}>
        <Select
          value={ticket.status}
          disabled={busy}
          onChange={(e) => void run(() => api.tickets.update(token, id, { status: e.target.value as TicketStatus }))}
        >
          {ticketStatuses.map((s) => (
            <option key={s} value={s}>
              {t(`tickets.status.${s}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("tickets.priority")}>
        <Select
          value={ticket.priority}
          disabled={busy}
          onChange={(e) =>
            void run(() => api.tickets.update(token, id, { priority: e.target.value as TicketPriority }))
          }
        >
          {ticketPriorities.map((p) => (
            <option key={p} value={p}>
              {t(`tickets.priorities.${p}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("tickets.assignee")}>
        <Select
          value={ticket.assignee?.accountId ?? ""}
          disabled={busy}
          onChange={(e) => void run(() => api.tickets.update(token, id, { assigneeAccountId: e.target.value || null }))}
        >
          <option value="">{t("tickets.unassigned")}</option>
          {assignees.map((a) => (
            <option key={a.accountId} value={a.accountId}>
              {a.name || a.email}
            </option>
          ))}
        </Select>
      </Field>
      {!ticket.mergedInto && (
        <Button variant="ghost" className="px-2 py-1" onClick={() => setMerging(true)}>
          {t("tickets.merge.action")}
        </Button>
      )}
      {/* Merging into another ticket in a window (no forms open at the side). */}
      {!ticket.mergedInto && (
        <FormDialog open={merging} onClose={() => setMerging(false)} size="sm" title={t("tickets.merge.action")}>
          <form
            className="flex items-end gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const into = Number(mergeInto.replace(/^#/, ""));
              if (into > 0 && (await askConfirm(t("tickets.merge.confirm", { number: into })))) {
                setMerging(false);
                void run(() => api.tickets.merge(token, id, into), t("tickets.merge.done", { number: into }));
              }
            }}
          >
            <Field label={t("tickets.merge.label")} hint={t("tickets.merge.hint")}>
              <Input
                inputMode="numeric"
                value={mergeInto}
                onChange={(e) => setMergeInto(e.target.value)}
                placeholder="#"
              />
            </Field>
            <Button type="submit" variant="secondary" disabled={busy || !mergeInto.trim()}>
              {t("tickets.merge.action")}
            </Button>
          </form>
        </FormDialog>
      )}
      {ticket.rating !== null && (
        <div className="text-sm">
          <p className="font-medium">{t("tickets.rating.received")}</p>
          <p className="text-amber-600" aria-label={t("tickets.rating.stars", { count: ticket.rating })}>
            {"★".repeat(ticket.rating)}
            <span className="text-slate-300 dark:text-slate-600">{"★".repeat(5 - ticket.rating)}</span>
          </p>
          {ticket.ratingComment && (
            <p className="mt-1 whitespace-pre-wrap text-slate-600 dark:text-slate-300">{ticket.ratingComment}</p>
          )}
        </div>
      )}
      {access.canEscalate && (
        <Button
          variant="secondary"
          disabled={busy}
          onClick={async () =>
            (await askConfirm(t("tickets.escalateConfirm"))) &&
            void run(() => api.tickets.escalate(token, id), t("tickets.escalatedDone"))
          }
        >
          {t("tickets.escalate")}
        </Button>
      )}
    </Card>
  );
}
