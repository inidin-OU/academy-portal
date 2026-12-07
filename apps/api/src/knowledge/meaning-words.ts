/**
 * Words that turn, narrow or bind a statement (ADR 0508): a negation ("nicht", "never"), a modal
 * ("muss", "may"), a condition or exception ("wenn", "unless", "sauf"), a bound ("mindestens",
 * "until") or a comparison ("mehr", "less"). Two passages that differ in one of them, or in a
 * number, say something else, however many of their other words they share.
 *
 * The languages the platform works in and their neighbours; lower case, as the search splits words
 * (so "don't" is "don" and "t", "jusqu'à" is "jusqu" and "à"). A word missing here only means that
 * two passages differing in it may still count as the same text, as before.
 */
const WORDS = `
not no nor never none nothing nobody without cannot don doesn didn isn aren wasn weren won wouldn shouldn
mustn needn haven hasn hadn can could must may might shall should only unless except if when before after
until till within least most more less fewer max min maximum minimum all each every any either neither
nicht nie niemals nichts niemand ohne weder muss müssen musst darf dürfen kann können soll sollen sollte
sollten nur außer ausser ausgenommen wenn falls sofern sobald vor nach bis innerhalb mindestens höchstens
spätestens frühestens mehr weniger alle jede jeder jedes
ne n pas jamais aucun aucune sans rien ni non doit doivent peut peuvent seulement uniquement sauf si avant
après jusqu moins plus tous toutes chaque
nunca jamás ningún ninguno ninguna sin nada tampoco debe deben puede pueden solo sólo salvo excepto antes
después hasta mínimo máximo menos más todos cada
mai nessun nessuno nessuna senza niente nulla né deve devono può possono soltanto tranne se prima dopo fino
almeno massimo meno più tutti ogni
niet geen nooit zonder moet moeten mag mogen alleen tenzij behalve voor tot minstens hoogstens meer minder
não nenhum nenhuma sem deve devem pode podem apenas exceto até
nie bez nigdy żaden musi może tylko oprócz jeśli przed po najmniej najwyżej
`;

const SET = new Set(WORDS.split(/\s+/).filter(Boolean));
/** Words that come in many endings: "kein", "keine", "keinem", "keinen", "keiner", "keines". */
const STEMS = ["kein"];

/** Whether a word (lower case) carries a number or turns, narrows or binds what it stands in. */
export function bearsMeaning(word: string): boolean {
  return /\p{N}/u.test(word) || SET.has(word) || STEMS.some((s) => word.startsWith(s));
}
