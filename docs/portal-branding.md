# Portalgestaltung und eigene Domain

Unter **Verwaltung → Organisation → Portalgestaltung** (ADR 0403) legen Global-Admins fest, wie das Portal für alle angemeldeten Personen der Organisation aussieht:

- **Schalter:** „Diese Gestaltung für unsere Organisation verwenden“. Erst nach dem Speichern mit eingeschaltetem Schalter sehen die Mitarbeitenden die Gestaltung; ausgeschaltet gilt wieder der Plattformauftritt. Ein Abzeichen oben in der Karte zeigt den Stand.
- **Logo im Portal:** eigenes Portal-Logo (JPEG, PNG oder WebP bis 2 MB, am besten breit). Ohne eigenes Portal-Logo nimmt das Portal das Logo der öffentlichen Seite; ohne beide bleibt das Plattformlogo, die Farben gelten trotzdem.
- **Farben:** Hauptfarbe (Schaltflächen, Links, Überschriften; mindestens 4,5:1 Kontrast zu Weiß), Akzentfarbe (Fortschritt, Hervorhebungen; ersetzt das Türkis), Menüfarbe und Kopfzeilenfarbe. Die Schriftfarbe auf Menü und Kopfzeile wählt das Portal selbst (weiß oder dunkel); Farben, auf denen keine Schrift lesbar ist, werden abgelehnt. Leere Felder behalten die Plattformfarbe; „Alle Farben auf die der Plattform zurücksetzen“ setzt alles zurück.
- **Vorschau** von Menü, Kopfzeile, Schaltfläche, Fortschritt und Link, bevor gespeichert wird.
- Portalname, Begrüßung und E-Mail-Fußzeile wie bisher.

Anmeldeseite (außer auf eigener Domain), Plattformbereiche, die rechtlichen Hinweise im Footer, KI-Kennzeichnung und Maskottchen behalten immer die Gestaltung des Betreibers.

## Eigene Domain einrichten

1. Einen vollständigen Hostnamen ohne Protokoll oder Pfad hinzufügen, etwa lernen.firma.de.
2. Die angezeigten TXT- und CNAME-Einträge beim DNS-Anbieter anlegen. Alternativ A/AAAA direkt auf dieselben öffentlichen IP-Adressen wie die Hauptdomain setzen. Proxy/CDN-Funktionen ausschalten.
3. **DNS prüfen und aktivieren** wählen. Der TXT-Eintrag muss dauerhaft bestehen bleiben.
4. Nach der automatischen HTTPS-Einrichtung den Status aktualisieren. Erst **Aktiv** erlaubt das Öffnen des Portals. Bei HTTPS-Fehlern DNS, Port 80/443 und die Zertifikatsausstellung prüfen; erneutes Bestätigen startet einen weiteren Versuch.
5. **Domain entfernen** schaltet den eigenen Host sofort ab. Danach kann ein anderer Host eingerichtet werden. Das Standardportal bleibt erreichbar.

Die Anmeldung läuft kurz über den zentralen Login und führt danach zurück zur eigenen Domain. So funktionieren auch bestehende Passkeys und SAML-/OIDC-Verbindungen. Beide Origins benötigen Browserspeicher. Die öffentliche Startseite zeigt den Organisationskatalog, wenn das Profil veröffentlicht ist, sonst die Anmeldung.

## Betrieb

Der reguläre Deploy installiert academy-portals.service und academy-portals.timer. Der Timer prüft alle zwei Minuten und erstellt ausschließlich eigene Proxydateien. Caddy verwaltet Zertifikate selbst. Bei nginx nutzt Certbot den Webroot /var/lib/academy/portal-acme; ein Erneuerungshook lädt nginx nach erfolgreicher Zertifikatserneuerung neu. Der Installer aktiviert den vorhandenen Certbot-Timer oder legt ersatzweise einen zweimal täglichen Erneuerungstimer an.

Kontrolle: systemctl status academy-portals.timer und journalctl -u academy-portals.service. Die API zeigt den letzten Prüfzeitpunkt und die Fehlerstufe DNS, Zieladresse, Domainanspruch oder HTTPS. Für Caddys Zertifikatsausstellung im Hintergrund wiederholt der Worker die HTTPS-Prüfung bis zu 90 Sekunden lang, bevor er einen Bereitstellungsfehler meldet. Bereitstellungsfehler werden spätestens nach einer Stunde wieder versucht; ein fehlender Worker kann die aktive Freigabe nicht über 24 Stunden hinaus verlängern.

Eigene Caddy-Dateien liegen unter /etc/caddy/academy-portals/academy-portal-<hostname>.caddy, nginx-Dateien unter /etc/nginx/conf.d/academy-portal-<hostname>.conf. Andere Konfigurationen und Zertifikatdateien werden nicht entfernt. Nach Domainlöschung zeigt eine noch vorhandene Proxyroute bereits keine Portalansicht mehr.

Jede Datei leitet zwei Wege weiter: `/v1/` an die API (Port `PORT`, WebSockets eingeschlossen) und alles andere an die Web-App (`PORTAL_WEB_PORT`). Die Web-App ruft die API auf einer eigenen Domain unter derselben Adresse auf; so bleibt ihr Sitzungs-Cookie ein Cookie der eigenen Website, das Browser nicht als Drittanbieter-Cookie sperren (ADR 0371). Ältere Dateien ohne `/v1/` schreibt die nächste Prüfung neu.

Die Webanwendung fragt die lokale API auf http://127.0.0.1:4000 ab. Bei abweichender lokaler Topologie setzt der Betreiber ACADEMY_INTERNAL_API_URL im Webdienst. Dies ist keine vom Kunden wählbare URL.

E-Mail-Branding ändert weder das technische Absenderkonto noch Sicherheitslinks. Eigene Maildomains/DKIM und zusätzliche Domains pro Organisation gehören nicht zu dieser Version. Kundenabhängiger DNS-/ACME-Nachweis wird im Einrichtungsstatus geführt; der Release legt keine produktive Testdomain an.

