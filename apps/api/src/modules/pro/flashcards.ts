/** The Pro flashcards' routes: decks, cards, cards written by the platform's AI, the review and the Anki export. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  GenerateProCards,
  ReviewProCard,
  SaveProCard,
  SaveProDeck,
  scheduleCard,
  SetProDeckLanguage,
  type ProCard,
  type ProDeck,
} from "@academy/contracts";
import { admitPlatformAi } from "../../auth/premium.js";
import type { Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { attachmentDisposition } from "../../http/attachment.js";
import { trashForAccount } from "../../trash/trash.js";
import { Id, type ProContext } from "./shared.js";

/** The flashcard queries and the card's view, built once per registration on the given database. */
function flashcards(sql: Sql) {
  const decks = async (id: string): Promise<ProDeck[]> =>
    (
      await sql<{ id: string; title: string; cards: number; due: number; createdAt: Date; language: string | null }[]>`
    select d.id, d.title, d.created_at, d.language, (select count(*)::int from pro_cards c where c.deck_id = d.id) as cards,
      (select count(*)::int from pro_cards c where c.deck_id = d.id and c.due_at <= now()) as due
    from pro_decks d where d.account_id = ${id} and d.trashed_at is null order by d.created_at`
    ).map((d) => ({ ...d, createdAt: d.createdAt.toISOString() }));
  const cardView = (c: {
    id: string;
    deckId: string;
    front: string;
    back: string;
    dueAt: Date;
    intervalDays: number;
    repetitions: number;
  }): ProCard => ({
    id: c.id,
    deckId: c.deckId,
    front: c.front,
    back: c.back,
    dueAt: c.dueAt.toISOString(),
    intervalDays: c.intervalDays,
    repetitions: c.repetitions,
  });
  const deckOf = async (id: string, deck: string) => {
    const [d] = await sql<
      { id: string; title: string }[]
    >`select id, title from pro_decks where id = ${deck} and account_id = ${id} and trashed_at is null`;
    if (!d) throw notFound("deck");
    return d;
  };
  const cardsOf = async (deck: string) =>
    (
      await sql<Parameters<typeof cardView>[0][]>`select * from pro_cards where deck_id = ${deck} order by created_at`
    ).map(cardView);
  const addCards = async (id: string, deck: string, cards: { front: string; back: string }[]) => {
    const [n] = await sql<{ n: number }[]>`select count(*)::int as n from pro_cards where account_id = ${id}`;
    if (n!.n + cards.length > 5000) throw new HttpError(409, "pro_limit", "at most 5000 cards");
    if (cards.length)
      await sql`insert into pro_cards ${sql(cards.map((c) => ({ deck_id: deck, account_id: id, front: c.front.slice(0, 2000), back: c.back.slice(0, 4000) })))}`;
  };
  return { decks, cardView, deckOf, cardsOf, addCards };
}
type Flashcards = ReturnType<typeof flashcards>;

/** Flashcards: the deck routes first, then the card, review and export routes, on one set of queries. */
export function registerProFlashcards(app: FastifyInstance, ctx: ProContext) {
  const cards = flashcards(ctx.sql);
  registerDecks(app, ctx, cards);
  registerCards(app, ctx, cards);
}

/** The decks, their language, their cards and new cards, typed or written by the platform's AI. */
function registerDecks(
  app: FastifyInstance,
  { sql, redis, gateway, authed, pro }: ProContext,
  { decks, deckOf, cardsOf, addCards }: Flashcards,
) {
  app.get("/v1/pro/decks", authed, async (req) => ({ decks: await decks(await pro(req)) }));
  /** The language a deck's cards are read aloud in (vocabulary of a language course, ADR 0204). */
  app.put("/v1/pro/decks/:id/language", authed, async (req) => {
    const id = await pro(req);
    const deck = z.object({ id: z.uuid() }).parse(req.params).id;
    const { language } = parseBody(SetProDeckLanguage, req.body);
    await deckOf(id, deck);
    await sql`update pro_decks set language = ${language} where id = ${deck} and account_id = ${id}`;
    return { decks: await decks(id) };
  });
  app.post("/v1/pro/decks", authed, async (req) => {
    const id = await pro(req),
      body = parseBody(SaveProDeck, req.body);
    const [n] = await sql<
      { n: number }[]
    >`select count(*)::int as n from pro_decks where account_id = ${id} and trashed_at is null`;
    if (n!.n >= 100) throw new HttpError(409, "pro_limit", "at most 100 decks");
    await sql`insert into pro_decks (account_id, title) values (${id}, ${body.title})`;
    return { decks: await decks(id) };
  });
  app.delete("/v1/pro/decks/:id", authed, async (req) => {
    const id = await pro(req),
      { id: deck } = Id.parse(req.params);
    // To the trash (ADR 0325) with its cards: the person restores it for 30 days.
    const [d] = await sql<
      { title: string }[]
    >`select title from pro_decks where id = ${deck} and account_id = ${id} and trashed_at is null`;
    if (d) await trashForAccount(sql, { accountId: id, kind: "pro_deck", itemId: deck, title: d.title });
    return { decks: await decks(id) };
  });
  app.get("/v1/pro/decks/:id/cards", authed, async (req) => {
    const id = await pro(req),
      { id: deck } = Id.parse(req.params);
    await deckOf(id, deck);
    return { cards: await cardsOf(deck) };
  });
  app.post("/v1/pro/decks/:id/cards", authed, async (req) => {
    const id = await pro(req),
      { id: deck } = Id.parse(req.params),
      body = parseBody(SaveProCard, req.body);
    await deckOf(id, deck);
    await addCards(id, deck, [body]);
    return { cards: await cardsOf(deck) };
  });
  /** Cards from a pasted text, written by the platform's AI (free for everyone; the fair daily limit counts). */
  app.post("/v1/pro/decks/:id/generate", authed, async (req) => {
    const id = await pro(req),
      { id: deck } = Id.parse(req.params),
      body = parseBody(GenerateProCards, req.body);
    await deckOf(id, deck);
    const provider = await gateway.platformProvider("chat.flashcards");
    if (!provider) throw new HttpError(409, "platform_ai_off", "the platform's AI is switched off");
    await admitPlatformAi(sql, redis, id);
    const count = body.count ?? 10;
    const Cards = z.object({ cards: z.array(z.object({ front: z.string().min(1), back: z.string().min(1) })).max(30) });
    const result = await provider.generateJson({
      feature: "flashcards",
      system:
        "You write flashcards for spaced repetition from a learner's text. Each card asks one thing on the front and answers it briefly on the back, in the language of the text. Only use facts from the text.",
      prompt: `Write exactly ${count} flashcards from the text in the search result.`,
      sources: [{ title: "Text", uri: "pro:text", text: body.text }],
      schema: Cards,
    });
    await addCards(id, deck, result.value.cards.slice(0, count));
    return { cards: await cardsOf(deck) };
  });
}

/** One card's change and removal, the review of the cards due and a deck's export. */
function registerCards(
  app: FastifyInstance,
  { sql, authed, pro }: ProContext,
  { cardView, deckOf, cardsOf }: Flashcards,
) {
  app.patch("/v1/pro/cards/:id", authed, async (req) => {
    const id = await pro(req),
      { id: card } = Id.parse(req.params),
      body = parseBody(SaveProCard, req.body);
    const [c] = await sql<
      { deckId: string }[]
    >`update pro_cards set front = ${body.front}, back = ${body.back} where id = ${card} and account_id = ${id}
      and not exists (select 1 from pro_decks d where d.id = pro_cards.deck_id and d.trashed_at is not null) returning deck_id`;
    if (!c) throw notFound("card");
    return { cards: await cardsOf(c.deckId) };
  });
  app.delete("/v1/pro/cards/:id", authed, async (req) => {
    const id = await pro(req),
      { id: card } = Id.parse(req.params);
    const [c] = await sql<{ deckId: string }[]>`delete from pro_cards where id = ${card} and account_id = ${id}
      and not exists (select 1 from pro_decks d where d.id = pro_cards.deck_id and d.trashed_at is not null) returning deck_id`;
    if (!c) throw notFound("card");
    return { cards: await cardsOf(c.deckId) };
  });
  /** The cards due now, oldest first, from one deck or all. */
  app.get("/v1/pro/review", authed, async (req) => {
    const id = await pro(req),
      { deck } = z.object({ deck: z.uuid().optional() }).parse(req.query);
    const rows = await sql<
      Parameters<typeof cardView>[0][]
    >`select * from pro_cards where account_id = ${id} and due_at <= now()
      and not exists (select 1 from pro_decks d where d.id = pro_cards.deck_id and d.trashed_at is not null)
      ${deck ? sql`and deck_id = ${deck}` : sql``} order by due_at limit 50`;
    return { cards: rows.map(cardView) };
  });
  app.post("/v1/pro/cards/:id/review", authed, async (req) => {
    const id = await pro(req),
      { id: card } = Id.parse(req.params),
      { grade } = parseBody(ReviewProCard, req.body);
    const [c] = await sql<
      { ease: number; intervalDays: number; repetitions: number }[]
    >`select ease, interval_days, repetitions from pro_cards where id = ${card} and account_id = ${id}
      and not exists (select 1 from pro_decks d where d.id = pro_cards.deck_id and d.trashed_at is not null)`;
    if (!c) throw notFound("card");
    const next = scheduleCard(c, grade);
    const [u] = await sql<
      Parameters<typeof cardView>[0][]
    >`update pro_cards set ease = ${next.ease}, interval_days = ${next.intervalDays}, repetitions = ${next.repetitions},
      due_at = now() + make_interval(days => ${next.intervalDays}), reviewed_at = now() where id = ${card} returning *`;
    await sql`insert into pro_reviews (account_id, card_id, grade) values (${id}, ${card}, ${grade})`;
    return { card: cardView(u!) };
  });
  /** A deck for Anki: tab-separated front and back, one card per line. */
  app.get("/v1/pro/decks/:id/export", authed, async (req, reply) => {
    const id = await pro(req),
      { id: deck } = Id.parse(req.params);
    const d = await deckOf(id, deck);
    const clean = (s: string) => s.replace(/[\t\r]/g, " ").replace(/\n/g, "<br>");
    const title =
      Array.from(d.title.replace(/[^\p{L}\p{N} _-]/gu, ""))
        .slice(0, 80)
        .join("") || "deck";
    reply
      .header("content-type", "text/tab-separated-values; charset=utf-8")
      .header("content-disposition", attachmentDisposition(`${title}.txt`));
    return (await cardsOf(deck)).map((c) => `${clean(c.front)}\t${clean(c.back)}`).join("\n") + "\n";
  });
}
