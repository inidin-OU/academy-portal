import type en from "../en/badges";
import type { Widen } from "../../types";

export default {
  loading: "Abzeichen wird geladen …",
  notFound:
    "Dieses Abzeichen existiert nicht. Möglicherweise wurde es zurückgezogen oder die Daten der Inhaberin bzw. des Inhabers wurden gelöscht.",
  issuedBy: "Ausgestellt von {issuer} am {date}",
  issuedByNoDate: "Ausgestellt von {issuer}",
  unknownIssuer: "einer unbekannten Stelle",
  achievement: "Leistung",
  course: "Kurs abgeschlossen",
  titles: {
    course: "{course}: Kurs abgeschlossen",
    training: "{course}: Pflichtschulung abgeschlossen",
  },
  verified: "Bestätigt",
  verifiedHint: "Dieses Abzeichen ist echt: Es wurde von der ausstellenden Stelle signiert und nicht zurückgezogen.",
  notValid: "Ungültig",
  reasons: {
    expired: "Dieses Zertifikat ist abgelaufen: Die Schulung ist wieder fällig.",
    revoked: "Die ausstellende Stelle hat dieses Abzeichen zurückgezogen.",
    unknown: "Die ausstellende Stelle kennt dieses Abzeichen nicht.",
    signature: "Die Signatur des Abzeichens stimmt nicht. Möglicherweise wurde es verändert.",
    other: "Dieses Abzeichen konnte nicht überprüft werden.",
  },
  checkTitle: "Prüfen, wer es erhalten hat",
  checkHint:
    "Geben Sie eine E-Mail-Adresse ein, um zu prüfen, ob dieses Abzeichen an sie ausgestellt wurde. Die Adresse selbst wird nie im Abzeichen gespeichert.",
  check: "Prüfen",
  isOwner: "Ja, dieses Abzeichen wurde an diese E-Mail-Adresse ausgestellt.",
  notOwner: "Nein, dieses Abzeichen wurde nicht an diese E-Mail-Adresse ausgestellt.",
  copy: "Abzeichen für eine digitale Brieftasche kopieren",
  copied: "Kopiert",
  standard:
    "Open Badges 3.0: Sie können es zu jeder Brieftasche und jedem Profil hinzufügen, die digitale Nachweise unterstützen.",
  validUntil: "Gültig bis {date}",
  certificate: {
    title: "Zertifikat",
    certifies: "Hiermit wird bestätigt, dass",
    completed: "die Pflichtschulung erfolgreich abgeschlossen hat",
    completedOn: "Abgeschlossen am",
    validUntil: "Gültig bis",
    result: "Ergebnis",
    team: "Team",
    pdf: "PDF herunterladen",
    print: "Drucken oder als PDF speichern",
    verify: "Online prüfen",
    verifyAt: "Dieses Zertifikat prüfen unter {url}",
    link: "Zertifikat",
  },
} satisfies Widen<typeof en>;
