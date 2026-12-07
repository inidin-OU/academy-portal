"use client";

import { useState } from "react";
import type { TicketDetail } from "@academy/contracts";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { Button, Card, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * "How did we do?" on one's ticket: one line with the stars given so far and a button; the stars
 * and the comment are given in a window (no forms in the page).
 */
export function TicketRating({
  token,
  ticket,
  disabled,
  onRated,
}: {
  token: string;
  ticket: TicketDetail;
  disabled: boolean;
  onRated: (ticket: TicketDetail) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rated = ticket.rating;
  function open() {
    setStars(ticket.rating ?? 0);
    setComment(ticket.ratingComment ?? "");
    setError(null);
    dialog.show();
  }
  return (
    <Card className="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="ticket-rating">
      <h2 className="font-semibold">{t("tickets.rating.title")}</h2>
      {rated !== null && (
        <span className="text-amber-600" aria-label={t("tickets.rating.stars", { count: rated })}>
          {"★".repeat(rated)}
          <span className="text-slate-300 dark:text-slate-600">{"★".repeat(5 - rated)}</span>
        </span>
      )}
      <Button variant="secondary" className="ml-auto" disabled={disabled} onClick={open}>
        {t(rated ? "tickets.rating.update" : "tickets.rating.rate")}
      </Button>
      <FormDialog
        {...dialog.props}
        testId="ticket-rating-dialog"
        size="sm"
        title={t("tickets.rating.title")}
        submitLabel={t(rated ? "tickets.rating.update" : "tickets.rating.send")}
        submitDisabled={!stars}
        error={error}
        dirty={stars !== (rated ?? 0) || comment !== (ticket.ratingComment ?? "")}
        onSubmit={async () => {
          setError(null);
          try {
            onRated((await api.tickets.rate(token, ticket.id, { stars, comment: comment.trim() || undefined })).ticket);
          } catch (e) {
            setError(errorText(e));
            return false;
          }
        }}
      >
        <div className="flex gap-1" role="radiogroup" aria-label={t("tickets.rating.title")}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={stars === n}
              aria-label={t("tickets.rating.stars", { count: n })}
              onClick={() => setStars(n)}
              className={`text-3xl leading-none ${n <= stars ? "text-amber-500" : "text-slate-300 hover:text-amber-400 dark:text-slate-600"}`}
            >
              ★
            </button>
          ))}
        </div>
        <Textarea
          rows={3}
          maxLength={2000}
          placeholder={t("tickets.rating.comment")}
          aria-label={t("tickets.rating.comment")}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </FormDialog>
    </Card>
  );
}
