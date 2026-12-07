"use client";

import { useState } from "react";
import type { ProCard } from "@academy/contracts";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { Button, Field, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Adding to an opened deck (no forms in the page): "Add card" and "Let the AI write
 * cards from a text" each open a window; on success it closes and the deck's cards come back.
 */
export function AddCardButton({
  token,
  deckId,
  disabled,
  onAdded,
}: {
  token: string;
  deckId: string;
  disabled: boolean;
  onAdded: (cards: ProCard[]) => Promise<void> | void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const [card, setCard] = useState({ front: "", back: "" });
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button
        disabled={disabled}
        onClick={() => {
          setError(null);
          dialog.show();
        }}
      >
        {t("pro.flashcards.addCard")}
      </Button>
      <FormDialog
        {...dialog.props}
        testId="flashcard-add"
        title={t("pro.flashcards.addCard")}
        submitLabel={t("pro.add")}
        submitDisabled={!card.front.trim() || !card.back.trim()}
        error={error}
        dirty={Boolean(card.front.trim() || card.back.trim())}
        onSubmit={async () => {
          setError(null);
          try {
            await onAdded((await api.pro.addCard(token, deckId, card)).cards);
            setCard({ front: "", back: "" });
          } catch (e) {
            setError(errorText(e));
            return false;
          }
        }}
      >
        <Field label={t("pro.flashcards.front")}>
          <Textarea
            required
            rows={2}
            maxLength={2000}
            value={card.front}
            onChange={(e) => setCard({ ...card, front: e.target.value })}
          />
        </Field>
        <Field label={t("pro.flashcards.back")}>
          <Textarea
            required
            rows={3}
            maxLength={4000}
            value={card.back}
            onChange={(e) => setCard({ ...card, back: e.target.value })}
          />
        </Field>
      </FormDialog>
    </>
  );
}

export function GenerateCardsButton({
  token,
  deckId,
  disabled,
  onAdded,
}: {
  token: string;
  deckId: string;
  disabled: boolean;
  onAdded: (cards: ProCard[]) => Promise<void> | void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button
        variant="secondary"
        disabled={disabled}
        onClick={() => {
          setError(null);
          dialog.show();
        }}
      >
        {t("pro.flashcards.fromText")}
      </Button>
      <FormDialog
        {...dialog.props}
        testId="flashcard-generate"
        size="lg"
        title={t("pro.flashcards.fromText")}
        submitLabel={t("pro.flashcards.generate")}
        submitDisabled={text.trim().length < 50}
        error={error}
        dirty={text.trim() !== ""}
        onSubmit={async () => {
          setError(null);
          try {
            await onAdded((await api.pro.generateCards(token, deckId, { text, count: 10 })).cards);
            setText("");
          } catch (e) {
            setError(errorText(e));
            return false;
          }
        }}
      >
        <Textarea
          rows={10}
          maxLength={20000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("pro.flashcards.textPlaceholder")}
          aria-label={t("pro.flashcards.fromText")}
        />
      </FormDialog>
    </>
  );
}
