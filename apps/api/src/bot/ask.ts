/**
 * The knowledge bot (ADR 0090): people ask the organisation's knowledge in a personal chat with the
 * academy in Teams or Slack. The bot asks the companion's "company knowledge" exactly as the web app
 * does, as the person, through a session minted for this one question (like MCP): the same
 * permissions per document, the same AI, budgets and switches. The chat continues one companion
 * conversation per person and channel, so it also shows in the web app.
 */

import type { FastifyInstance } from "fastify";
import { contractEnded } from "../modules/organisation/contract-end.js";
import {
  textLocale,
  type KnowledgeLocation,
  type Locale,
  type MentorCitation,
  type MentorStreamEvent,
  type Role,
  type TextLocale,
} from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import { mascotPersona, organisationMascot } from "../mascot/mascot.js";

/** The chats the bot answers in. */
export type BotChannel = "teams" | "slack";

/** What the bot answers: the text and the documents it cites. */
export interface BotAnswer {
  text: string;
  /**
   * Documents the answer cites, once each, with the link to the original where the source gives one,
   * the places of the cited passages and whether the document was read only in part (ADR 0533).
   */
  sources: { title: string; link: string | null; places?: KnowledgeLocation[]; partial?: boolean }[];
  /**
   * Written by the AI (Art. 50 (1) AI Act): the answer carries a short label, so nobody takes it for a
   * colleague's words. The bot's own messages (help, errors) don't; its help says it is an AI assistant.
   */
  ai?: boolean;
}

/** A chat goes on in one conversation until it rests this long. */
const IDLE_MS = 8 * 3600_000;
/** Words that start a new conversation. */
const RESET = new Set(["neu", "new", "nouveau", "nuevo", "nuovo", "uus", "reset", "/new", "/neu", "/uus"]);
const HELP = new Set(["hilfe", "help", "aide", "ayuda", "aiuto", "abi", "?", "/help", "/hilfe", "/abi"]);

const words = {
  en: {
    aiLabel: "AI answer",
    help: "I’m an AI assistant. Ask me anything about your organisation's documents: policies, guides, processes. I answer from what you may read and link the sources. Write “new” to start a fresh conversation.",
    helpNamed:
      "I’m {name}, an AI assistant. Ask me anything about your organisation's documents: policies, guides, processes. I answer from what you may read and link the sources. Write “new” to start a fresh conversation.",
    reset: "Started a new conversation. What would you like to know?",
    sources: "Sources",
    noSources: "I found nothing in the documents you may read that answers this.",
    unknown:
      "I don't know you yet: your account here isn't a member of this organisation in the academy. Ask your administrator.",
    ageRequired: "Please sign in to the portal once and tell us your age group and status; then I can answer here too.",
    notOffered:
      "Your organisation doesn't offer questions about its knowledge, or the AI companion isn't switched on for you.",
    busy: "I'm still answering your previous question. Please wait a moment.",
    unavailable: "I can't answer right now. Please try again later.",
    personalOnly: "I answer only in a personal chat, so nobody sees documents they may not read. Write to me directly.",
    placePage: "p. {n}",
    placePages: "pp. {from}–{to}",
    placeSlide: "slide {n}",
    placeSheet: "sheet “{sheet}”",
    placeRow: "row {n}",
    placeRows: "rows {from}–{to}",
    partial: "read in part",
    senderChecked:
      "The answer was signed as a person from the documents. I put a placeholder for the sender there: fill in who sends it.",
    figuresChecked:
      "Not every figure of this answer is in the sources or was calculated by the system: {figures}. Please check them.",
  },
  de: {
    aiLabel: "KI-Antwort",
    help: "Ich bin ein KI-Assistent. Fragen Sie mich alles zu den Dokumenten Ihrer Organisation: Richtlinien, Anleitungen, Abläufe. Ich antworte aus dem, was Sie lesen dürfen, und verlinke die Quellen. Mit „neu“ beginnen Sie ein neues Gespräch.",
    helpNamed:
      "Ich bin {name}, ein KI-Assistent. Fragen Sie mich alles zu den Dokumenten Ihrer Organisation: Richtlinien, Anleitungen, Abläufe. Ich antworte aus dem, was Sie lesen dürfen, und verlinke die Quellen. Mit „neu“ beginnen Sie ein neues Gespräch.",
    reset: "Neues Gespräch begonnen. Was möchten Sie wissen?",
    sources: "Quellen",
    noSources: "In den Dokumenten, die Sie lesen dürfen, habe ich dazu nichts gefunden.",
    unknown:
      "Ich kenne Sie noch nicht: Ihr Konto hier ist kein Mitglied dieser Organisation in der Akademie. Wenden Sie sich an Ihre Administration.",
    ageRequired:
      "Bitte melden Sie sich einmal im Portal an und geben Sie Ihre Altersgruppe und Ihren Status an; danach antworte ich auch hier.",
    notOffered:
      "Ihre Organisation bietet Fragen an ihr Wissen nicht an, oder der KI-Begleiter ist für Sie nicht eingeschaltet.",
    busy: "Ich beantworte noch Ihre vorige Frage. Bitte einen Moment Geduld.",
    unavailable: "Ich kann gerade nicht antworten. Bitte versuchen Sie es später noch einmal.",
    personalOnly:
      "Ich antworte nur im persönlichen Chat, damit niemand Dokumente sieht, die er nicht lesen darf. Schreiben Sie mir direkt.",
    placePage: "S. {n}",
    placePages: "S. {from}–{to}",
    placeSlide: "Folie {n}",
    placeSheet: "Blatt „{sheet}“",
    placeRow: "Zeile {n}",
    placeRows: "Zeilen {from}–{to}",
    partial: "teilweise gelesen",
    senderChecked:
      "Die Antwort war mit einer Person aus den Dokumenten unterschrieben. Dort steht jetzt ein Platzhalter für den Absender: Tragen Sie ein, wer sie sendet.",
    figuresChecked:
      "Nicht jede Zahl dieser Antwort steht in den Quellen oder wurde vom System berechnet: {figures}. Bitte prüfen Sie sie.",
  },
  fr: {
    aiLabel: "Réponse de l’IA",
    help: "Je suis un assistant d’IA. Posez-moi vos questions sur les documents de votre organisation : règles, guides, processus. Je réponds à partir de ce que vous pouvez lire et je cite les sources. Écrivez « nouveau » pour commencer une nouvelle conversation.",
    helpNamed:
      "Je suis {name}, un assistant d’IA. Posez-moi vos questions sur les documents de votre organisation : règles, guides, processus. Je réponds à partir de ce que vous pouvez lire et je cite les sources. Écrivez « nouveau » pour commencer une nouvelle conversation.",
    reset: "Nouvelle conversation commencée. Que voulez-vous savoir ?",
    sources: "Sources",
    noSources: "Je n’ai rien trouvé à ce sujet dans les documents que vous pouvez lire.",
    unknown:
      "Je ne vous connais pas encore : votre compte ici n’est pas membre de cette organisation dans l’académie. Adressez-vous à votre administration.",
    ageRequired:
      "Connectez-vous une fois au portail et indiquez votre tranche d’âge et votre statut ; ensuite je pourrai répondre ici aussi.",
    notOffered:
      "Votre organisation ne propose pas de questions sur ses connaissances, ou l’assistant IA n’est pas activé pour vous.",
    busy: "Je réponds encore à votre question précédente. Un instant, s’il vous plaît.",
    unavailable: "Je ne peux pas répondre pour le moment. Réessayez plus tard.",
    personalOnly:
      "Je réponds uniquement en conversation privée, pour que personne ne voie des documents qu’il ne peut pas lire. Écrivez-moi directement.",
    placePage: "p. {n}",
    placePages: "p. {from}–{to}",
    placeSlide: "diapositive {n}",
    placeSheet: "feuille « {sheet} »",
    placeRow: "ligne {n}",
    placeRows: "lignes {from}–{to}",
    partial: "lu en partie",
    senderChecked:
      "La réponse était signée au nom d’une personne des documents. J’y ai mis un espace réservé pour l’expéditeur : indiquez qui l’envoie.",
    figuresChecked:
      "Tous les chiffres de cette réponse ne figurent pas dans les sources ni n’ont été calculés par le système : {figures}. Veuillez les vérifier.",
  },
  es: {
    aiLabel: "Respuesta de IA",
    help: "Soy un asistente de IA. Pregúnteme lo que quiera sobre los documentos de su organización: normas, guías, procesos. Respondo a partir de lo que puede leer y enlazo las fuentes. Escriba «nuevo» para empezar una conversación nueva.",
    helpNamed:
      "Soy {name}, un asistente de IA. Pregúnteme lo que quiera sobre los documentos de su organización: normas, guías, procesos. Respondo a partir de lo que puede leer y enlazo las fuentes. Escriba «nuevo» para empezar una conversación nueva.",
    reset: "Conversación nueva. ¿Qué quiere saber?",
    sources: "Fuentes",
    noSources: "No encontré nada sobre esto en los documentos que puede leer.",
    unknown:
      "Aún no le conozco: su cuenta aquí no es miembro de esta organización en la academia. Consulte a su administración.",
    ageRequired:
      "Inicie sesión una vez en el portal e indique su grupo de edad y su situación; después podré responder también aquí.",
    notOffered:
      "Su organización no ofrece preguntas sobre su conocimiento, o el asistente de IA no está activado para usted.",
    busy: "Todavía estoy respondiendo a su pregunta anterior. Un momento, por favor.",
    unavailable: "Ahora no puedo responder. Inténtelo más tarde.",
    personalOnly:
      "Solo respondo en un chat personal, para que nadie vea documentos que no puede leer. Escríbame directamente.",
    placePage: "pág. {n}",
    placePages: "págs. {from}–{to}",
    placeSlide: "diapositiva {n}",
    placeSheet: "hoja «{sheet}»",
    placeRow: "fila {n}",
    placeRows: "filas {from}–{to}",
    partial: "leído en parte",
    senderChecked:
      "La respuesta estaba firmada como una persona de los documentos. He puesto ahí un marcador para el remitente: indique quién la envía.",
    figuresChecked:
      "No todas las cifras de esta respuesta figuran en las fuentes ni las ha calculado el sistema: {figures}. Compruébelas, por favor.",
  },
  it: {
    aiLabel: "Risposta dell’IA",
    help: "Sono un assistente di IA. Mi chieda qualsiasi cosa sui documenti della Sua organizzazione: regole, guide, processi. Rispondo da ciò che può leggere e collego le fonti. Scriva «nuovo» per iniziare una nuova conversazione.",
    helpNamed:
      "Sono {name}, un assistente di IA. Mi chieda qualsiasi cosa sui documenti della Sua organizzazione: regole, guide, processi. Rispondo da ciò che può leggere e collego le fonti. Scriva «nuovo» per iniziare una nuova conversazione.",
    reset: "Nuova conversazione iniziata. Che cosa vuole sapere?",
    sources: "Fonti",
    noSources: "Nei documenti che può leggere non ho trovato nulla su questo.",
    unknown:
      "Non La conosco ancora: il Suo account qui non è membro di questa organizzazione nell’accademia. Si rivolga alla Sua amministrazione.",
    ageRequired:
      "Acceda una volta al portale e indichi la Sua fascia d’età e la Sua posizione; poi potrò rispondere anche qui.",
    notOffered:
      "La Sua organizzazione non offre domande sulle sue conoscenze, oppure l’assistente IA non è attivo per Lei.",
    busy: "Sto ancora rispondendo alla Sua domanda precedente. Un momento, per favore.",
    unavailable: "Ora non posso rispondere. Riprovi più tardi.",
    personalOnly:
      "Rispondo solo in chat personale, così nessuno vede documenti che non può leggere. Mi scriva direttamente.",
    placePage: "p. {n}",
    placePages: "pp. {from}–{to}",
    placeSlide: "diapositiva {n}",
    placeSheet: "foglio «{sheet}»",
    placeRow: "riga {n}",
    placeRows: "righe {from}–{to}",
    partial: "letto in parte",
    senderChecked:
      "La risposta era firmata come una persona dei documenti. Al suo posto ho messo un segnaposto per il mittente: indichi chi la invia.",
    figuresChecked:
      "Non tutte le cifre di questa risposta sono nelle fonti o sono state calcolate dal sistema: {figures}. La preghiamo di verificarle.",
  },
  et: {
    aiLabel: "Tehisintellekti vastus",
    help: "Olen tehisintellektil põhinev assistent. Küsige minult mida tahes oma organisatsiooni dokumentide kohta: poliitikad, juhendid, protsessid. Vastan selle põhjal, mida teil on lubatud lugeda, ja lisan lingid allikatele. Uue vestluse alustamiseks kirjutage „uus“.",
    helpNamed:
      "Olen {name}, tehisintellektil põhinev assistent. Küsige minult mida tahes oma organisatsiooni dokumentide kohta: poliitikad, juhendid, protsessid. Vastan selle põhjal, mida teil on lubatud lugeda, ja lisan lingid allikatele. Uue vestluse alustamiseks kirjutage „uus“.",
    reset: "Alustasin uut vestlust. Mida soovite teada?",
    sources: "Allikad",
    noSources: "Dokumentidest, mida teil on lubatud lugeda, ei leidnud ma sellele vastust.",
    unknown:
      "Ma ei tunne teid veel: teie konto siin ei ole Academys selle organisatsiooni liige. Pöörduge oma administraatori poole.",
    ageRequired:
      "Palun logige üks kord portaali sisse ja märkige oma vanuserühm ja staatus; seejärel saan vastata ka siin.",
    notOffered:
      "Teie organisatsioon ei paku küsimusi oma teadmiste kohta või pole AI-õppekaaslane teie jaoks sisse lülitatud.",
    busy: "Vastan veel teie eelmisele küsimusele. Palun oodake hetk.",
    unavailable: "Praegu ei saa ma vastata. Palun proovige hiljem uuesti.",
    personalOnly:
      "Vastan ainult isiklikus vestluses, et keegi ei näeks dokumente, mida tal pole lubatud lugeda. Kirjutage mulle otse.",
    placePage: "lk {n}",
    placePages: "lk {from}–{to}",
    placeSlide: "slaid {n}",
    placeSheet: "leht „{sheet}“",
    placeRow: "rida {n}",
    placeRows: "read {from}–{to}",
    partial: "osaliselt loetud",
    senderChecked:
      "Vastus oli allkirjastatud dokumentides nimetatud isiku nimel. Panin saatja kohale kohatäite: märkige, kes selle saadab.",
    figuresChecked:
      "Kõik selle vastuse arvud ei ole allikates ega ole süsteemi arvutatud: {figures}. Palun kontrollige neid.",
  },
} satisfies Record<TextLocale, Record<string, string>>;
/** The bot's fixed words, by key. */
export type BotWord = keyof (typeof words)["en"];
/** One of the bot's fixed words in the person's language, English where there is none. */
export const botWord = (locale: Locale | null | undefined, w: BotWord) =>
  (words[textLocale(locale ?? "en")] ?? words.en)[w];

/**
 * The bot's help, introducing itself by the mascot's name when the person sees a set (ADR 0373): the
 * operator's, or their organisation's own, as in the web app. Without one: "I'm an AI assistant."
 * Either way it says it is an AI (Art. 50 (1) AI Act). No pictures in bot messages.
 */
export function botHelp(locale: Locale | null | undefined, name: string | null): string {
  return name ? botWord(locale, "helpNamed").replace("{name}", name) : botWord(locale, "help");
}

/** A name as plain text in a chat: letters, digits, spaces, apostrophes and hyphens; nothing Markdown or a link reads. */
const plainName = (name: string | null | undefined): string | null => {
  const clean = (name ?? "")
    .normalize("NFC")
    .replace(/[^\p{L}\p{N} '’-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
  return clean || null;
};

/**
 * The mascot's name for the bot's help: the person's set when the bot knows who writes, else the set
 * the organisation's members see (the greeting when the app is installed). Null without one.
 */
export async function botName(sql: Sql, p: { tenantId: string; userId?: string }): Promise<string | null> {
  try {
    if (p.userId)
      return plainName(
        (await mascotPersona(sql, { sub: p.userId, tid: p.tenantId, roles: [], name: "", email: "" }))?.name,
      );
    return plainName((await organisationMascot(sql, p.tenantId))?.row.name);
  } catch {
    return null;
  }
}

/** A member of the organisation, as the bot acts for them. */
export interface BotPerson {
  tenantId: string;
  userId: string;
  locale: Locale | null;
}

interface Member {
  id: string;
  tenantId: string;
  roles: Role[];
  name: string;
  email: string;
  accountId: string | null;
  locale: Locale | null;
}
async function member(sql: Sql, p: { tenantId: string; userId: string }): Promise<Member | null> {
  const [u] = await withTenant(
    sql,
    { tenantId: p.tenantId },
    (tx) => tx<Member[]>`
    select id, tenant_id, roles, name, email, account_id, locale from users
    where id = ${p.userId} and tenant_id = ${p.tenantId} and erased_at is null and suspended_at is null`,
  );
  return u ?? null;
}

const parseEvents = (body: string): MentorStreamEvent[] =>
  body
    .split("\n\n")
    .filter((l) => l.startsWith("data: "))
    .flatMap((l) => {
      try {
        return [JSON.parse(l.slice(6)) as MentorStreamEvent];
      } catch {
        return [];
      }
    });

/**
 * The minted session's headers: the chat's language stands in where the account keeps none, as a
 * browser's would, so a sender's placeholder (ADR 0540) is in the language of the bot's note on it.
 */
const sessionHeaders = (jwt: string, locale: Locale | null): Record<string, string> =>
  locale ? { authorization: `Bearer ${jwt}`, "accept-language": locale } : { authorization: `Bearer ${jwt}` };

/**
 * The answer, with a note where the server put a placeholder for a sender of the documents (ADR 0540) and
 * one naming figures it found no ground for (ADR 0542): the answer itself stays as it is.
 */
const withSenderNote = (
  m: { text: string; senderChecked?: boolean; figuresChecked?: { figure: string }[] },
  locale: Locale | null,
): string =>
  [
    m.text,
    m.senderChecked ? botWord(locale, "senderChecked") : "",
    m.figuresChecked?.length
      ? botWord(locale, "figuresChecked").replace("{figures}", m.figuresChecked.map((f) => f.figure).join(", "))
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

/** Where a bot answers from: the app (asked as the person), the database and this cell's id. */
export interface BotHost {
  app: FastifyInstance;
  sql: Sql;
  cellId: string;
}

/** The word for a message the companion refused: busy, age group missing, not offered, or unavailable. */
function refusedWord(status: number, code: string | undefined): BotWord {
  if (code === "busy") return "busy";
  // Age group and status not given yet (ADR 0216): once in the portal.
  if (code === "age_required") return "ageRequired";
  if (status === 403 || status === 409) return "notOffered";
  return "unavailable";
}

/**
 * Answers one message of a person's chat. Commands ("help", "new") are answered without the AI.
 * Never throws for what the person can't do: the answer says so in their language.
 */
export async function answer(host: BotHost, p: BotPerson, channel: BotChannel, raw: string): Promise<BotAnswer> {
  const { app, sql, cellId } = host;
  const text = raw.trim().slice(0, 2000);
  const say = (w: BotWord): BotAnswer => ({ text: botWord(p.locale, w), sources: [] });
  const command = text.toLowerCase();
  if (!text || HELP.has(command)) return { text: botHelp(p.locale, await botName(sql, p)), sources: [] };
  const u = await member(sql, p);
  if (!u) return say("unknown");
  // Once the organisation's contract ended, the bots stop too.
  if (await contractEnded(sql, u.tenantId)) return say("notOffered");
  if (RESET.has(command)) {
    await withTenant(
      sql,
      { tenantId: u.tenantId, userId: u.id },
      (tx) => tx`delete from bot_conversations where user_id = ${u.id} and channel = ${channel}`,
    );
    return say("reset");
  }
  // A short session for this question, with the person's current roles (as for MCP).
  const jwt = app.jwt.sign(
    {
      sub: u.id,
      tid: u.tenantId,
      roles: u.roles,
      name: u.name,
      email: u.email,
      ...(u.accountId ? { acc: u.accountId } : {}),
      cid: cellId,
      via: "access_token",
    },
    { expiresIn: "5m" },
  );
  const headers = sessionHeaders(jwt, p.locale);
  const start = async (): Promise<string | null> => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/mentor/conversations",
      headers,
      payload: { scope: "knowledge" },
    });
    if (res.statusCode !== 201 && res.statusCode !== 200) return null;
    const id = (res.json() as { conversation: { id: string } }).conversation.id;
    await withTenant(
      sql,
      { tenantId: u.tenantId, userId: u.id },
      (tx) => tx`
      insert into bot_conversations (tenant_id, user_id, channel, conversation_id) values (${u.tenantId}, ${u.id}, ${channel}, ${id})
      on conflict (tenant_id, user_id, channel) do update set conversation_id = excluded.conversation_id, last_at = now()`,
    );
    return id;
  };
  const [kept] = await withTenant(
    sql,
    { tenantId: u.tenantId, userId: u.id },
    (tx) => tx<{ conversationId: string; lastAt: Date }[]>`
    select conversation_id, last_at from bot_conversations where user_id = ${u.id} and channel = ${channel}`,
  );
  let conversationId = kept && Date.now() - kept.lastAt.getTime() < IDLE_MS ? kept.conversationId : await start();
  if (!conversationId) return say("notOffered");

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await app.inject({
      method: "POST",
      url: `/v1/mentor/conversations/${conversationId}/messages`,
      headers,
      payload: { text },
    });
    if (res.statusCode !== 200) {
      const code = (res.json() as { error?: string }).error;
      // Gone or full: once more in a new conversation.
      if (attempt === 0 && (res.statusCode === 404 || code === "conversation_full")) {
        conversationId = await start();
        if (!conversationId) return say("notOffered");
        continue;
      }
      return say(refusedWord(res.statusCode, code));
    }
    const events = parseEvents(res.body);
    const done = events.find((e): e is Extract<MentorStreamEvent, { type: "done" }> => e.type === "done");
    if (!done) return say(events.some((e) => e.type === "error" && e.code === "refused") ? "noSources" : "unavailable");
    await withTenant(
      sql,
      { tenantId: u.tenantId, userId: u.id },
      (tx) => tx`update bot_conversations set last_at = now() where user_id = ${u.id} and channel = ${channel}`,
    );
    return { text: withSenderNote(done.message, p.locale), sources: documents(done.message.citations), ai: true };
  }
  return say("unavailable");
}

/** Places named per document at most: the first few, in the order they were cited. */
const MAX_PLACES = 5;

/** The documents an answer cites, once each, without the passage headings, with their cited places (ADR 0533). */
function documents(citations: MentorCitation[]): BotAnswer["sources"] {
  const seen = new Map<string, Required<BotAnswer["sources"][number]>>();
  for (const c of citations) {
    if (c.kind !== "document") continue;
    const key = c.documentId ?? c.title;
    let doc = seen.get(key);
    if (!doc)
      seen.set(key, (doc = { title: c.title.split(" — ")[0]!, link: c.link ?? null, places: [], partial: false }));
    doc.partial ||= Boolean(c.partial);
    const at = c.location;
    if (at && doc.places.length < MAX_PLACES && !doc.places.some((p) => JSON.stringify(p) === JSON.stringify(at)))
      doc.places.push(at);
  }
  return [...seen.values()].slice(0, 8);
}

/** A place in the person's language: "S. 4", "Folie 3", "Blatt „Preise“, Zeilen 2–7". */
export function botPlace(locale: Locale | null | undefined, at: KnowledgeLocation): string | null {
  const say = (w: BotWord, values: Record<string, string | number>) =>
    Object.entries(values).reduce((text, [k, v]) => text.replaceAll(`{${k}}`, String(v)), botWord(locale, w));
  if (at.pages)
    return at.pages[0] === at.pages[1]
      ? say("placePage", { n: at.pages[0] })
      : say("placePages", { from: at.pages[0], to: at.pages[1] });
  if (at.slide) return say("placeSlide", { n: at.slide });
  if (at.sheet !== undefined) {
    const sheet = say("placeSheet", { sheet: at.sheet.replace(/[[\]()*_`\r\n]+/g, " ").trim() });
    if (!at.rows) return sheet;
    const rows =
      at.rows[0] === at.rows[1]
        ? say("placeRow", { n: at.rows[0] })
        : say("placeRows", { from: at.rows[0], to: at.rows[1] });
    return `${sheet}, ${rows}`;
  }
  return null;
}

/** What follows a source's title: its places, and that it was read in part. */
function sourceNote(locale: Locale | null | undefined, s: BotAnswer["sources"][number]): string {
  const parts = (s.places ?? []).map((p) => botPlace(locale, p)).filter((p): p is string => Boolean(p));
  if (s.partial) parts.push(botWord(locale, "partial"));
  return parts.length ? ` (${parts.join("; ")})` : "";
}

/** The answer as Markdown, which Teams and Slack's markdown block both show. */
export function markdown(a: BotAnswer, locale: Locale | null | undefined): string {
  const label = a.ai ? `\n\n_${botWord(locale, "aiLabel")}_` : "";
  if (!a.sources.length) return `${a.text}${label}`;
  const list = a.sources
    .map((s) =>
      s.link && /^https?:\/\//.test(s.link)
        ? `- [${s.title.replace(/[[\]]/g, "")}](${s.link})${sourceNote(locale, s)}`
        : `- ${s.title}${sourceNote(locale, s)}`,
    )
    .join("\n");
  return `${a.text}\n\n**${botWord(locale, "sources")}**\n${list}${label}`;
}
