// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/launch";
import type { Widen } from "../../types";

export default {
  openingCourse: "Ouverture de votre cours…",
  openingActivity: "Ouverture de votre activité…",
  courseFailed: "Impossible d’ouvrir le cours",
  activityFailed: "Impossible d’ouvrir l’activité",
  incomplete: "Ce lien est incomplet ou a expiré. Rouvrez l’activité depuis votre plateforme d’apprentissage.",
  deepLinkTitle: "Ajouter un cours à votre plateforme d’apprentissage",
  loadingCourses: "Chargement des cours…",
  noCourses: "Aucun cours publié pour le moment.",
  addCourse: "Ajouter",
  adding: "Ajout…",
  fromLms: "Vous avez ouvert cette page depuis votre plateforme d’apprentissage.",
  exit: "Terminé – revenir",
  exiting: "Retour…",
  lmsNotHere: "Cette partie n'est pas disponible lorsque vous ouvrez le cours depuis votre plateforme d'apprentissage.",
  lmsStartAgain: "Ouvrez à nouveau le cours depuis votre plateforme d'apprentissage.",
  lmsConfirmTitle: "Est-ce vous ?",
  lmsConfirmHint:
    "Cette plateforme d'apprentissage est liée à un compte Academy. Nous avons envoyé une demande à son titulaire : dès sa confirmation dans l'Academy, le cours s'ouvre avec sa propre progression. Sans réponse, il s'ouvre en tant qu'invité dans cinq minutes.",
  lmsLinkHint:
    "Vous avez un compte Academy ? Liez-y cette plateforme d'apprentissage : obtenez un code ici et saisissez-le dans l'Academy sous Mon compte → Sécurité → Plateformes d'apprentissage.",
  lmsLinkButton: "Obtenir un code de liaison",
  lmsLinkCode: "Votre code (valable 15 minutes) :",
} satisfies Widen<typeof en>;
