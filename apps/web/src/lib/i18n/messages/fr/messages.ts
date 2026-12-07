// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/messages";
import type { Widen } from "../../types";

export default {
  platform: "Plateforme",
  platformTeam: "Équipe plateforme",
  teamMember: "{name} (équipe plateforme)",
  withTeam: "Avec l’équipe de la plateforme",
  subtitlePlatform: "Messages de l’équipe de la plateforme. Répondez ici.",
  readOnly: "Votre rôle permet de lire ces conversations ; les administrateurs et l’assistance y répondent.",
  typingTeam: "{name} (équipe plateforme) écrit…",
  seen: "Lu",
  report: "Signaler",
  reportReason: "Qu’est-ce qui ne va pas avec ce message ? (facultatif)",
  reportSend: "Envoyer le signalement",
  reported: "Signalé. Les responsables de votre organisation ont maintenant un ticket à ce sujet.",
  reportedPlatform: "Signalé aux administrateurs de la plateforme.",
  block: "Bloquer {name}",
  unblock: "Débloquer {name}",
  blockConfirm:
    "Bloquer {name} ? Cette personne ne pourra plus ouvrir de conversation avec vous, et ses messages n’apparaîtront plus dans votre boîte.",
  blocked: "{name} est bloqué.",
  unblocked: "{name} n’est plus bloqué.",
} satisfies Widen<typeof en>;
