// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/maintenance";
import type { Widen } from "../../types";

export default {
  title: "L’Academy est en maintenance",
  body: "Nous travaillons actuellement sur l’Academy. Il n’est pas possible de se connecter tant que nous n’avons pas terminé ; tous les utilisateurs ont été déconnectés au début de la maintenance.",
  until: "Prévue jusqu’à {time}.",
  overrun:
    "La maintenance prend plus de temps que prévu. Nous y travaillons et rouvrirons l’Academy dès que tout fonctionnera à nouveau.",
  checking: "Cette page vérifie toutes les minutes si l’Academy est de nouveau accessible.",
  back: "L’Academy est à nouveau disponible.",
  signIn: "Se connecter",
  noteLabel: "L’équipe de l’Academy",
  banner:
    "Maintenance planifiée : de {from} à environ {until}, l’Academy sera inaccessible et tous les utilisateurs seront déconnectés en début de maintenance.",
  hide: "Masquer",
  warning:
    "La maintenance débutera dans {minutes} minutes, à {time}. Enregistrez votre travail : tout ce qui n'aura pas été enregistré sera perdu. Les nouvelles éditions de cours, les sessions de travaux pratiques et les sessions en direct reprendront après la maintenance.",
  understood: "Compris",
  dialog:
    "Dans 15 minutes, à {time}, la maintenance commencera et vous serez déconnecté. Tout ce qui n'aura pas été enregistré à ce moment-là sera perdu. Enregistrez votre travail dès maintenant, ou déconnectez-vous dès maintenant.",
  signOutNow: "Déconnectez-vous maintenant",
  countdown: "La maintenance commence dans {left} : vous serez déconnecté. Enregistrez votre travail dès maintenant.",
} satisfies Widen<typeof en>;
