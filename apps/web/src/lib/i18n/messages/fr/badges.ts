// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/badges";
import type { Widen } from "../../types";

export default {
  loading: "Chargement du badge…",
  notFound: "Ce badge n’existe pas. Il a peut-être été retiré, ou les données de son titulaire ont été supprimées.",
  issuedBy: "Délivré par {issuer} le {date}",
  issuedByNoDate: "Délivré par {issuer}",
  unknownIssuer: "un émetteur inconnu",
  achievement: "Réussite",
  course: "Cours terminé",
  titles: {
    course: "{course} : cours terminé",
    training: "{course} : formation obligatoire terminée",
  },
  verified: "Vérifié",
  verifiedHint: "Ce badge est authentique : il a été signé par l’émetteur et n’a pas été retiré.",
  notValid: "Non valide",
  reasons: {
    expired: "Ce certificat a expiré : la formation est à refaire.",
    revoked: "L’émetteur a retiré ce badge.",
    unknown: "L’émetteur ne reconnaît pas ce badge.",
    signature: "La signature du badge ne correspond pas. Il a peut-être été modifié.",
    other: "Ce badge n’a pas pu être vérifié.",
  },
  checkTitle: "Vérifier qui l’a obtenu",
  checkHint:
    "Saisissez une adresse e-mail pour savoir si ce badge lui a été délivré. L’adresse elle-même n’est jamais enregistrée dans le badge.",
  check: "Vérifier",
  isOwner: "Oui, ce badge a été délivré à cette adresse e-mail.",
  notOwner: "Non, ce badge n’a pas été délivré à cette adresse e-mail.",
  copy: "Copier le badge pour un portefeuille numérique",
  copied: "Copié",
  standard:
    "Open Badges 3.0 : vous pouvez l’ajouter à tout portefeuille ou profil qui accepte les certificats numériques.",
  validUntil: "Valable jusqu’au {date}",
  certificate: {
    title: "Certificat",
    certifies: "Nous certifions que",
    completed: "a suivi avec succès la formation obligatoire",
    completedOn: "Terminée le",
    validUntil: "Valable jusqu’au",
    result: "Résultat",
    team: "Équipe",
    pdf: "Télécharger le PDF",
    print: "Imprimer ou enregistrer en PDF",
    verify: "Vérifier en ligne",
    verifyAt: "Vérifier ce certificat sur {url}",
    link: "Certificat",
  },
} satisfies Widen<typeof en>;
