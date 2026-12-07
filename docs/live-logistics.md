# Wartelisten und Ressourcenplanung

## Einrichtung

1. Als Organisationsadministrator unter Live → Räume und Ausstattung die Räume und einzelnen Geräte anlegen. Eine Kapazität ist bei Räumen sinnvoll; ohne Kapazität entsteht keine zusätzliche Obergrenze.
2. Beim Planen unter Termin die Ressourcen auswählen und unter Zielgruppe die Teilnehmergrenze und Warteliste setzen. Ein belegter Raum verlangt eine Teilnehmergrenze bis zu seiner Kapazität.
3. Die Belegungsübersicht zeigt den gewählten Zeitraum in der Browser-Zeitzone. Angrenzende Termine sind möglich; Überschneidungen werden beim Speichern abgewiesen.
4. Interessierte melden sich auf der Terminseite zur Warteliste an. Live → Meine Wartelisten zeigt den Stand. Veranstalter finden die Verwaltung auf der Termin-Detailseite.

## Betrieb

Der vorhandene API-Worker übernimmt Nachrücken, Angebotsablauf und Nachrichten jede Minute. Mehrere Instanzen koordinieren sich über Datenbanksperren. Es sind keine zusätzlichen Dienste, Schlüssel oder DNS-Einstellungen nötig. Migration 0157 läuft mit dem regulären Deploy.

Bei ausbleibenden Nachrichten nach Fehlern im API-Log nach `waitlist mail failed` oder `waitlist sweep failed` suchen. Die Versandversuche werden automatisch wiederholt, mit einem Abstand bis zu einer Stunde. Keine Zustände direkt in der Produktionsdatenbank umschreiben.

Eine offene Zahlung blockiert den Platz bis zur Bestätigung oder zum terminalen Fehler/Ablauf des Zahlungsanbieters. Bei lang offenen Zahlungen zuerst die bestehenden Zahlungs-Webhooks und deren Zustellung prüfen. Wartelistenabmeldung ist keine Zahlungsstornierung. Rückerstattungen erfolgen über den bestehenden Zahlungsablauf.

Eine Warteliste einer Serie erfordert freie Plätze in allen ausstehenden Terminen. Eine Kapazitätserhöhung nur eines Teiltermins genügt gegebenenfalls nicht. Nach Beginn werden keine neuen Wartelistenplätze für diesen Termin vergeben. Beim Deaktivieren einer Warteliste eines ausstehenden Teiltermins wird die gemeinsame Warteliste geschlossen.

## Abnahme ohne echte Zahlungen

CI verwendet PostgreSQL mit RLS sowie einen lokalen Zahlungsanbieter-Testserver. Für die manuelle Abnahme in einer Testorganisation einen kostenlosen Termin mit Kapazität 1, zwei Lernkonten und einen Raum anlegen. Ein Konto anmelden, das zweite auf die Warteliste setzen und die erste Anmeldung stornieren. Das zweite Konto muss angemeldet sein und eine Bestätigung mit Kalenderdatei erhalten. Eine zweite gleichzeitige Raumbuchung muss scheitern; nach Absage der ersten muss sie gelingen.

Der produktive Smoke nach Deploy ist lesend: Versionsnachweis, Bereitschaft und erreichbare Seiten; geschützte Ressourcen- und Wartelisten-APIs müssen ohne Anmeldung abweisen. Dabei werden keine produktiven Teilnehmer oder Testzahlungen angelegt.
