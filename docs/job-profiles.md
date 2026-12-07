# Stellenprofile und Kompetenzentwicklung

## Einrichtung und Bedienung

Im internen Portal den Menüpunkt **Kompetenzentwicklung** öffnen.

1. Als Organisationsadministrator unter **Stellenprofile verwalten** ein Profil anlegen, vorhandene Kompetenzen auswählen und fachliche Sollniveaus setzen. Fehlende Kompetenzen lassen sich darunter ergänzen; sie stehen anschließend auch für Lerninhalte bereit.
2. Unter **Teamabgleich** eine Person öffnen und ein aktives Profil ausdrücklich zuordnen. Führungskräfte sehen ihre aktuelle Zuständigkeit, Administratoren die Organisation. Team, Profil und Textsuche grenzen die Ansicht ein.
3. Unter **Beurteilen** ein fachliches Niveau, eine nachvollziehbare Beobachtung und bei Bedarf ein Ablaufdatum erfassen. Die eigene Person kann nicht beurteilt werden.
4. Lernende sehen unter **Mein Profil** die Erwartungen und ihren Beurteilungsverlauf. „Noch nicht beurteilt“ bedeutet unbekannt; die separat angezeigte Lernschätzung ist kein beruflicher Qualifikationsnachweis.
5. Fehlerhafte Beurteilungen über **Widerrufen** mit Begründung entkräften. Ein Widerruf ändert keine Zertifikate oder Schulungsabschlüsse. Eine neue fachliche Beurteilung wird als weiterer Eintrag gespeichert.

Ein Profil gehört zur Person unabhängig vom Beschäftigungsfeld „Stelle“. Änderungen an Sollniveaus gelten sofort für alle zugeordneten Personen. Deaktivieren archiviert ein Profil und setzt seine Anforderungen aus; vorhandene Beurteilungen werden erhalten. Eine entfernte Zuordnung löscht keine Beurteilungen. Es gibt ein Stellenprofil je Person; zusammengesetzte Rollen können als gemeinsames Profil mit ihren Kompetenzen angelegt werden.

Bei gleichzeitig geänderten Daten erscheint ein Konflikthinweis. **Aktualisieren** lädt den aktuellen Stand; anschließend das Profil erneut auswählen und die Änderung prüfen. Ablauf gilt bis einschließlich des angegebenen UTC-Tages. Beim abgelaufenen oder widerrufenen jüngsten Eintrag wird niemals eine ältere positive Bewertung reaktiviert.

## Betrieb und Abnahme

Migration 0158 läuft beim regulären Deploy. Zusätzliche Dienste oder Zugangsdaten sind nicht erforderlich. API-Antworten setzen no-store. Mandantentrennung, aktuelle Führungsrechte, Token- und MFA-Rechte sowie Datenauskunft/Löschung sind in CI abgedeckt.

Für eine manuelle Abnahme in einer Testorganisation ein Profil mit einer Kompetenz auf Niveau 3 zuordnen: Ohne Beurteilung erscheint „Noch nicht beurteilt“, nach Fremdbeurteilung mit Niveau 2 „Entwicklungsbedarf“, nach Niveau 3 „Erfüllt“. Widerruf des letzten Eintrags muss „Beurteilung widerrufen“ anzeigen. Entzug der Führungszuordnung muss den Zugriff mit derselben Sitzung sofort beenden.

Der produktive Smoke bleibt lesend: exakter Deploy-Commit, Gesundheit/Bereitschaft, erreichbare Portalseite und 401/no-store an den geschützten APIs. Keine produktiven Mitarbeiterbewertungen werden zu Testzwecken angelegt.
