// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/rating";
import type { Widen } from "../../types";

export default {
  summary: "{average} sur 5 étoiles, {count, plural, one {# avis} other {# avis}}",
  pick: "Votre note",
  stars: "{count, plural, one {# étoile} other {# étoiles}}",
  title: "Avez-vous aimé ce cours ?",
  hint: "Vous l’avez terminé – votre note aide les autres à choisir et vos formateurs à améliorer le cours.",
  comment: "Commentaire",
  commentPlaceholder:
    "Qu’est-ce qui était bien, qu’est-ce qui pourrait être mieux ? (facultatif, vos formateurs le voient sans votre nom)",
  save: "Enregistrer la note",
  yours: "Votre note",
  change: "Modifier",
  rate: "Évaluez la formation",
  panelTitle: "Avis",
  none: "Pas encore d’avis. Les apprenants peuvent noter le cours une fois qu’ils l’ont terminé.",
  anonymous: "Les commentaires sont affichés sans nom.",
  who: "Les évaluations proviennent uniquement des participants ayant terminé toutes les leçons.",
} satisfies Widen<typeof en>;
