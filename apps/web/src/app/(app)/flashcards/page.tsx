"use client";

import { FlashcardsPanel, ProPage } from "@/components/pro";

/** Flashcards (Pro, ADR 0100). */
export default function Page() {
  return <ProPage page="flashcards">{(token) => <FlashcardsPanel token={token} />}</ProPage>;
}
