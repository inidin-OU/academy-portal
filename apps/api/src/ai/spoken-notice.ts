/**
 * Whoever talks with the AI by voice hears, as its first words, that it is an AI (Art. 50 (1) AI
 * Act; ADR 0321, worded anew by ADR 0368). A voice has no label a person could see while listening,
 * and a live stream can carry no machine-readable mark: the spoken sentence is what tells. It is
 * said once per conversation, in the person's own language, also where the conversation itself is in
 * another one (a language course): the notice is for the person, not part of the practice.
 *
 * Since ADR 0368 the assistant introduces itself, plainly and with confidence: with the operator's
 * mascot by its name ("Hello, I'm <name>, the AI learning assistant of <product>."), without one as
 * "the AI learning assistant of <product>". "AI" in the sentence is what Art. 50 (1) asks for; when
 * someone asks whether it is a person, it says no (the prompts' rule).
 */

/** Who speaks: the mascot's name (null without one) and the product's, from the operator's settings. */
export interface Speaker {
  name: string | null;
  product: string;
}

/** French elides before a vowel ("d’Academy"). */
const vowel = (s: string) => /^[aeiouhyàâäéèêëîïôöùûüœæ]/i.test(s);

const SENTENCES: Record<string, (s: Speaker) => string> = {
  en: ({ name, product }) =>
    name
      ? `Hello, I'm ${name}, the AI learning assistant of ${product}.`
      : `Hello, I'm the AI learning assistant of ${product}.`,
  de: ({ name, product }) =>
    name
      ? `Hallo, ich bin ${name}, der KI-Lernassistent der ${product}.`
      : `Hallo, ich bin der KI-Lernassistent der ${product}.`,
  fr: ({ name, product }) => {
    const of = vowel(product) ? `d’${product}` : `de ${product}`;
    return name
      ? `Bonjour, je suis ${name}, l’assistant d’apprentissage IA ${of}.`
      : `Bonjour, je suis l’assistant d’apprentissage IA ${of}.`;
  },
  es: ({ name, product }) =>
    name
      ? `Hola, soy ${name}, el asistente de aprendizaje con IA de ${product}.`
      : `Hola, soy el asistente de aprendizaje con IA de ${product}.`,
  it: ({ name, product }) =>
    name
      ? `Ciao, sono ${name}, l’assistente di apprendimento IA di ${product}.`
      : `Ciao, sono l’assistente di apprendimento IA di ${product}.`,
  et: ({ name, product }) =>
    name
      ? `Tere, mina olen ${name}, ${product} tehisintellektil põhinev õpiabiline.`
      : `Tere, mina olen ${product} tehisintellektil põhinev õpiabiline.`,
};

/** The languages the portal has the sentence in. */
export const SPOKEN_NOTICE_LANGUAGES = Object.keys(SENTENCES);

/** A name or product name as it may stand in the sentence: one line, no markup, not too long. */
const plain = (s: string | null, max: number) =>
  s
    ?.replace(/[<>"\n\r]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max) || null;

/** The sentence in a person's language; English where the portal has none in theirs (the model then says it in their language). */
export function spokenAiNotice(language: string, speaker: Speaker): string {
  const say = SENTENCES[language.slice(0, 2).toLowerCase()] ?? SENTENCES.en!;
  return say({ name: plain(speaker.name, 40), product: plain(speaker.product, 80) ?? "Academy" });
}

/**
 * The instruction that makes the model open with the sentence. `languageName`: the person's
 * language by name, for a language the portal has no sentence in. Where the model's words are
 * heard (always here), `speaker.name` is the spoken name.
 */
export function spokenNoticeBlock(language: string, languageName: string, speaker: Speaker): string {
  const fixed = SENTENCES[language.slice(0, 2).toLowerCase()] ? spokenAiNotice(language, speaker) : null;
  const say = fixed
    ? `exactly this sentence: "${fixed}"`
    : `this sentence, translated into ${languageName}: "${spokenAiNotice("en", speaker)}"`;
  return `<opening>This is the start of a spoken conversation. The very first thing you say, before anything else and whatever language the conversation is in, is ${say} Say it once, then go on with the conversation as instructed. Never leave it out, and never say you are anything but an AI.</opening>`;
}

/** How long a conversation counts as going on: a voice turn or session within this time brings no new notice. */
export const SPOKEN_NOTICE_SECONDS = 40 * 60;
