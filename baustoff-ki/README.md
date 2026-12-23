# Emca – LV- & Kalkulations-Arbeitsplatz für den Baustoffhandel

Web-App, die den Angebotsprozess im Baustoffhandel bündelt und weitgehend automatisiert:

**Kundenanfrage → LV/Plan → Materialermittlung → Lieferanten → Preise → Kalkulation → Angebot → PDF → Versand → Archiv → Nachfassen**

Emca ist auf **GaLaBau und Tiefbau** ausgelegt. Hochbau (Rechner, Warengruppen, Umschalter) ist vorhanden, aber ausgeblendet, bis er in den Einstellungen eingeschaltet wird.

## So wird damit gearbeitet

1. **Neues LV** (überall erreichbar, Datei auch einfach auf die Übersicht ziehen): Datei ablegen, Kunde eintippen, fertig.
2. **Preise**: EK eintippen, *Enter*, nächste Position. Zu jeder Position zeigt Emca den zuletzt bezahlten Preis derselben Leistung; ein Klick übernimmt ihn, oder alle bekannten Preise gesammelt.
3. **Lieferanten**: *Anfragen vorbereiten* ordnet die fehlenden Positionen den passenden Lieferanten zu und schreibt je Lieferant eine Anfrage. Gesendet wird immer von Hand.
4. **Angebot**: *Angebot erstellen* erzeugt das PDF (Deckblatt + LV) und öffnet direkt den Mail-Entwurf.
5. **Nachfassen**: Auftrag, später erinnern oder verloren – ein Klick, bei „verloren“ mit Grund.
6. **Auftrag**: *Bestellungen vorbereiten* sortiert das Material nach Lieferanten. Lieferung auf der Baustelle am Handy annehmen, unterschreiben lassen, fertig.

Die **Übersicht** zeigt für jedes laufende LV genau einen nächsten Schritt, das Dringendste zuerst.

## Schnellstart

Voraussetzung: **Node.js 22.13 oder neuer** (nutzt das eingebaute `node:sqlite`, keine Datenbank-Installation nötig).

```bash
cd baustoff-ki
npm install
npm run build      # Oberfläche bauen
npm start          # http://localhost:3000
```

Zum Ausprobieren: **Erst mit Beispielen ausprobieren** auf der leeren Übersicht oder *Einstellungen → Beispieldaten laden* (Lieferanten, Produkte, Preishistorie, Wissen und ein Beispielprojekt mit analysiertem LV). Beispieldateien zum Hochladen liegen in `samples/` (PDF-LV, Excel-LV, GAEB X83, Lieferantenangebot).

Entwicklung mit Hot-Reload: `npm run dev` (API auf :3000, Oberfläche auf http://localhost:5173). Tests: `npm test`.

| Umgebungsvariable | Bedeutung |
|---|---|
| `PORT` | Port (Standard 3000) |
| `DATA_DIR` | Ablage für Datenbank und Dokumente (Standard `./data`) |
| `TRUST_PROXY` | Anzahl der Proxys vor dem Server (Standard 1; bei direktem Zugriff ohne Proxy `0`) |
| `ANTHROPIC_API_KEY` | Claude-API-Key (alternativ in den Einstellungen hinterlegen) |
| `ANTHROPIC_MODEL` | Modell (Standard `claude-opus-5-5`) |

## Dauerhaft betreiben

Emca speichert alles (Datenbank, LVs, PDFs) in **einem Ordner** (`DATA_DIR`). Dieser Ordner muss auf einem dauerhaften Laufwerk liegen, sonst sind die Daten nach einem Neustart weg. Hoster, die den Speicher bei jedem Start leeren (z. B. Replit *Autoscale*), sind deshalb nur zum Ausprobieren geeignet.

```bash
docker build -t emca .
docker run -d --name emca --restart unless-stopped -p 3000:3000 -v emca-daten:/daten emca
```

Für den Zugriff von unterwegs gehört ein HTTPS-Proxy davor. Zustandsprüfung: `GET /api/health`. Eine Datensicherung lädt der Administrator unter *Einstellungen → Daten* herunter (Datenbank; die Dokumente liegen in `DATA_DIR`).

## Anmeldung & Team

Beim ersten Aufruf richtet die erste Person das **Firmenkonto** ein und wird Administrator. Weitere Mitarbeiter registrieren sich selbst (Rolle **Innendienst** oder **Außendienst**) mit dem **Firmen-Zugangscode**, den der Administrator unter *Einstellungen → Team* sieht und jederzeit erneuern kann. Dort lassen sich auch Mitarbeiter direkt anlegen, Rollen ändern, Konten sperren und **Links für ein neues Passwort** erzeugen. Passwörter werden mit scrypt gespeichert, die Anmeldung läuft über ein HttpOnly-Sitzungs-Cookie (30 Tage); nach 5 Fehlversuchen wird die E-Mail 5 Minuten gesperrt.

**Rechte je Mitarbeiter** (*Einstellungen → Team*): „sieht Einkaufspreise und Marge“ und „sieht alle Kunden und LVs, nicht nur die eigenen“. Geprüft wird auf dem Server, nicht nur in der Oberfläche; ohne Preisrecht ist alles gesperrt, was nicht ausdrücklich erlaubt ist. „Eigene“ sind Kunden, die man betreut, und LVs, für die man zuständig ist. Administratoren sehen immer alles.

**Passwort vergessen**: Mit eingerichtetem Mailserver (*Einstellungen → Mailversand*) kommt der Link per Mail, ohne ihn bekommen die Administratoren eine Meldung und geben den Link weiter. Links gelten einmal und nur kurz. Kommt gar kein Administrator mehr hinein: `npm run passwort -- name@firma.de` auf dem Server.

## Mehrere Betriebe

Unter *Einstellungen → Weitere Betriebe* legt der Administrator des Hauptbetriebs weitere Betriebe an. Jeder bekommt eine **eigene Datenbank und einen eigenen Ordner** (`DATA_DIR/betriebe/<name>/`), eine eigene Startadresse (`/b/<name>`) und einen Einrichtungslink für seinen Administrator. Kein Betrieb sieht Daten eines anderen. Abrechnung zwischen Betreiber und Betrieben ist nicht enthalten.

## Aufträge und Lieferungen

* **Bestellen**: je Lieferant eine Bestellung mit Mengen und Einkaufspreisen aus dem LV; Positionen ohne Lieferant laufen als „Eigenes Lager“. Bedarfs- und Alternativpositionen sowie Positionen ohne Menge werden nicht bestellt, sondern aufgelistet. Verschickt wird nur von Hand.
* **Lieferung annehmen**: am Handy je Position „Ist da“ oder kommt noch / fehlt / beschädigt / falsche Ware, dazu Fotos, Name und Unterschrift. Daraus entsteht ein Lieferschein als PDF, der unveränderlich in der Akte liegt.
* **Mängel** bleiben sichtbar, bis Ersatz angekündigt oder eine Gutschrift eingetragen ist; die Reklamation an den Lieferanten ist vorbereitet.
* Der **Kunde** sieht im Kundenbereich Termine, Stand und Lieferscheine, aber weder Lieferanten noch Einkaufspreise.

Die Unterschrift ist ein Bild auf dem Lieferschein, keine qualifizierte elektronische Signatur.

## Meldungen

Die Glocke sammelt Zusagen, neue Anfragen, Rückfragen, Mängel, überfällige Lieferungen und fällige Wiedervorlagen. **Mitteilungen aufs Display** schaltet jeder je Gerät ein. Sie brauchen HTTPS; auf dem iPhone (ab iOS 16.4) muss Emca auf dem Home-Bildschirm liegen. Die Schlüssel dafür erzeugt Emca selbst.

## Preislisten der Lieferanten

*Lieferanten → Preisliste einlesen* liest Excel, CSV und **DATANORM 4** (Artikel- und Preissätze, Rabattgruppen aus `DATANORM.RAB`, auch als ZIP). Vor dem Übernehmen zeigt Emca, wie die ersten Zeilen gelesen wurden; die Spalten lassen sich umstellen. Passende Preise erscheinen danach im LV als Vorschlag neben dem Eingabefeld. DATANORM 5 wird noch nicht gelesen. Der Aufbau folgt der Formatbeschreibung; mit echten Lieferantendateien ist er noch nicht erprobt.

## Auswertung

Trefferquote, Umsatz je Monat, Verlustgründe und Kunden nach Umsatz und kalkuliertem Rohertrag. Gezählt wird je LV das zuletzt gesendete Angebot. Es ist keine Buchhaltung.

## Kunden & Schnellerfassung

* **Kunden** sind der Einstieg: jede Kundenkarte zeigt laufende LVs, Aufträge, Umsatz (gewonnene Angebote) und offenes Volumen; die **Kundenakte** listet alle LVs getrennt nach *laufend*, *abgeschlossen (Auftrag)* und *verloren*.
* **Neues LV**: Kunde wählen oder neu anlegen → Bauvorhaben → Datei ablegen → direkt in die Preiserfassung.
* **Schnellerfassung**: EK eintippen, *Enter* springt zur nächsten Position; eine ganze Preisspalte aus Excel lässt sich mit *Strg+V* einfügen. Je Position kann ein **Text im Angebot** hinterlegt werden (z. B. „Angeboten: Fabrikat …“), der im Angebots-PDF unter der Position erscheint.
* Jedes Projekt hat einen **verantwortlichen Mitarbeiter**. Standardbereich ist GaLaBau; der Hochbau-Modus lässt sich in den Einstellungen zuschalten.

## Außendienst und Innendienst: Übergaben

Der Außendienst tippt auf **Ans Büro** und schickt Foto, Sprachnachricht, Datei oder kurzen Text; Kunde, Aufgabe und Termin sind freiwillig. Der Innendienst sieht das unter *Übergaben*, übernimmt, fragt zurück oder macht mit **LV daraus machen** ein LV mit eingelesenen Positionen. Fotos und Notiz liegen danach beim LV, der Außendienst sieht den Stand weiter mit. Beide Seiten bekommen dazu eine Meldung (siehe *Meldungen*). Sprachaufnahmen brauchen HTTPS und die Mikrofon-Freigabe.

## Kundenbereich

Kunden registrieren sich selbst (*Ich kaufe Material ein*) oder über den Einladungslink aus ihrer Kundenakte.

1. **LV prüfen**: Datei oder Foto hochladen, Liste eintippen oder Material aus Maßen berechnen. Fehlende Mengen werden markiert, nicht geraten.
2. **Händler**: Der eigene Betrieb bekommt das LV direkt als Projekt. Andere Händler bekommen einen Link (`/angebot/…`) und tragen dort Preise ohne Konto ein. Mail oder WhatsApp verschickt der Kunde selbst.
3. **Vergleich**: Preis je Position, fehlende Positionen, Fracht, günstigste Aufteilung, Rückfragen, Excel, Zusage.

Einkaufspreise und Aufschläge verlassen den Betrieb nie; der Kunde sieht Preise erst nach *Für den Kunden freigeben* oder nach dem Senden.

## Auftragsbörse

Kunden stellen Bauaufträge, Dienstleistungen oder Materialbedarf öffentlich ein (`/boerse`, ohne Anmeldung lesbar). Sichtbar sind Titel, PLZ/Ort, Beschreibung und Positionen. Name, Kontakt und genaue Baustelle erfährt nur der Betrieb mit der Zusage sowie der eigene Betrieb, wenn er die Anfrage übernimmt. Jeder Betrieb kann bieten, seine Angaben prüft niemand. Einträge lassen sich melden, der Admin kann sie sperren.

Beides lässt sich unter *Einstellungen → Kundenbereich und Auftragsbörse* abschalten. Vor einem öffentlichen Betrieb gehören Impressum, Datenschutzerklärung und Nutzungsbedingungen dazu.

## iPhone-App

Emca ist als **installierbare Web-App (PWA)** gebaut – kein App Store, kein Mac nötig:

1. Server starten (`npm start`); in der Konsole steht die WLAN-Adresse, z. B. `http://192.168.1.20:3000`.
2. Auf dem iPhone (im selben WLAN) unter **Einstellungen → iPhone-App einrichten** den QR-Code scannen oder die Adresse in **Safari** öffnen.
3. **Teilen → „Zum Home-Bildschirm“** – die App startet danach im Vollbild mit eigenem Icon.

Auf dem Handy gibt es eine eigene Oberfläche: untere Navigation (Start, Kunden, Neues LV, LVs, Mehr), Positionen als Karten mit großen Eingabefeldern, Angebot über das Teilen-Menü an die Mail-App, **Foto aufnehmen** für LVs, Lieferantenangebote und Pläne, Telefonnummern zum Antippen und Anrufen.

Für den Zugriff **unterwegs** (außerhalb des WLANs) den Server per HTTPS erreichbar machen (Reverse-Proxy, VPN wie Tailscale o. Ä.) absichern. Unter HTTPS wird zusätzlich ein Service Worker aktiv (schnellerer Start, Oberfläche auch bei kurzem Funkloch).

## KI & Human-in-the-Loop

* **Mit API-Key** liest Claude LVs (auch Scans/Fotos), Lieferantenangebote und Pläne. Ergebnisse kommen als strukturiertes JSON (Structured Outputs), jede Position trägt eine Erkennungssicherheit und konkrete Prüfhinweise.
* **Ohne API-Key** arbeitet die App vollständig weiter: Regel-Erkennung für PDF-, Excel-, Word- und GAEB-LVs sowie Lieferantenangebote; Scans/Bilder werden manuell erfasst, Pläne mit dem Messwerkzeug vermessen.
* Die KI **erfindet nichts**: fehlende Mengen bleiben leer und werden als „⚠ Prüfung erforderlich“ markiert. Mengen aus Plänen rechnet nie die KI, sondern immer die deterministischen Rechner – mit Formel, Annahmen und Sicherheitsstatus.
* Preise werden nie unbemerkt geändert: jede Änderung (auch Massenänderungen und Aufschlagsläufe) steht im Verlauf, geänderte Zeilen werden hervorgehoben, manuell gesetzte Aufschläge bleiben bei globalen Änderungen erhalten.
* Mails werden **nie automatisch versendet**: Die App erstellt kopierbaren Text, `mailto:`-Links und Outlook-Entwürfe (`.eml` inkl. PDF-Anhang); der Versand wird erst nach Benutzerbestätigung als erledigt markiert.

## Funktionen

**LV-Upload & Analyse** – PDF (Text oder Scan), Excel/CSV, GAEB DA XML (X81–X86), GAEB 90 (eingeschränkt), Word, Bilder. Erkennt Ordnungszahlen, Titel, Kurz-/Langtexte, Mengen, Einheiten, Bedarfs-/Alternativpositionen und Warengruppen. Das Original wird unverändert archiviert.

**Plausibilitätsprüfung** – fehlende Mengen/Einheiten, unbekannte oder untypische Einheiten, widersprüchliche Formate (Kurz- vs. Langtext), Doppelpositionen, „wie vor“-Verweise, nicht erkannte Produkte, fehlendes Zubehör (z. B. Pflaster ohne Bettung, Rinne ohne Stirnwände). Jeder Hinweis lässt sich als „geprüft“ abhaken.

**Lieferanten & Anfragen** – Lieferantendatenbank mit Ansprechpartnern, Warengruppen, Lieferzeiten, Preisen und früheren Angeboten. Automatische Lieferantenvorschläge je Position. Klick auf eine Position → „Wie möchtest du anfragen?“ → 📞 Anruf (Nummer, Positionen, Notiz, Ergebnis, Preise) oder ✉ Anfrage-Mail. Positionen desselben Lieferanten werden automatisch zu einer Anfrage gebündelt („Alle Anfragen vorbereiten“). Status je Anfrage und Übersicht „Welche Preise fehlen noch?“.

**Lieferantenangebote** – Upload (PDF, Excel, Word, Foto) → Artikel, Preis, Einheit, Fracht, Rabatt, Lieferzeit, Preisbindung werden erkannt und LV-Positionen zugeordnet → Bestätigungstabelle mit Umrechnungsfaktor und Frachtverteilung nach Warenwert → Übernahme.

**Kalkulation** – EK, Rabatt, Fracht, Einstand, Aufschlag, VK, DB, Positionssumme, Gesamtmarge. Aufschlag global, je Warengruppe, für markierte Positionen (Mehrfachauswahl, Shift-Klick) oder einzeln; Mindestmarge mit Warnung. Variantenvergleich (günstigster EK, bester Einstand, schnellste Lieferung, bevorzugter Lieferant). Preishistorie mit „Letzter EK: 12,40 €/m² – 14.09.2026“.

**Angebot** – Deckblatt (projektbezogen, Standard aus den Einstellungen oder automatisch erzeugt) + LV + Anhänge, Reihenfolge per Drag & Drop, Summenprüfung, PDF in einem Schritt – kein Ausdrucken und Einscannen mehr. Bei PDF-LVs werden die Preise **in das Original-LV eingetragen**; bei Excel-LVs wird die Original-Excel befüllt, bei GAEB eine **X84** erzeugt. Zusätzlich ein neu gesetztes Angebots-LV mit Titelsummen.

**Versand & Nachfassen** – Angebotsmail mit PDF als Outlook-Entwurf, Versandfreigabe, automatische Wiedervorlage (z. B. 7 Tage), Ergebnis Auftrag / offen / verloren / erneut kontaktieren.

**Plananalyse & Material** – Plan-Viewer mit Messwerkzeug (Kalibrieren an einer Bemaßung, Strecke, Polylinie, Fläche, Zählen), KI-Plananalyse mit Rückfragen, Rechner für Terrassen/Balkone auf Stelzlagern (inkl. 2D-Vorschau, Rand-/Eckbedarf), Pflaster, Platten, Bordsteine, Fugenmaterial, Schüttgüter, Beton, Mauerwerk/Kalksandstein, Rinnen, Rohre, Bewehrung, Mörtel. Materialliste → als LV ins Projekt übernehmen.

**Digitale Projektakte** – alle Dokumente mit Kategorie und Version (Originale, Angebote und Lieferantenangebote schreibgeschützt), Notizen/Telefonate/Mails, vollständiger Verlauf (Audit-Log).

**Dashboard, Suche, Wissen** – Statuspipeline mit „Hier hängt Arbeit“, offene Anfragen, fällige Wiedervorlagen, fehlende Preise. Globale Suche in natürlicher Sprache („alle LVs von Kunde Müller“, „Projekte mit Kalksandstein“, „Angebote von Lieferant X“, „Objektpreise für Produkt Y“, „offene Angebote“). Wissensdatenbank für Produkte, Alternativen, Erfahrungswerte und Kalkulationsschemata – optional per KI befragbar (Antwort nur aus internen Daten).

## Architektur

```
baustoff-ki/
  shared/        Kalkulation, Rechner, Warengruppen, Status, Formatierung (Server + Browser)
  server/        Express-API, SQLite (node:sqlite), Dokumentablage
    services/    Extraktion (pdf.js, ExcelJS, mammoth), LV-Parser, GAEB, KI (Claude), Plausibilität,
                 Angebotsimport, PDF (pdfkit/pdf-lib), Excel/GAEB-Export, Mail/EML
    routes/      projects, lv, suppliers, offers, orders, priceLists, stats, account (Meldungen), portal, tenders, field, misc
    rights.js    Rechte je Mitarbeiter      betriebe.js  getrennte Betriebe
  client/        React-Oberfläche (Vite)
  tests/         Unit- und End-to-End-Tests (node:test)
  samples/       Beispieldateien (Erzeugung: npm run samples)
```

Datenmodell: users, customers, projects, lvs, lv_positions, calculations, plans, products, suppliers, supplier_contacts, supplier_requests (+ items), supplier_quotes (+ items), prices, price_lists (+ items), offers, orders (+ items), deliveries (+ items), notifications, documents, followups, notes, audit_logs, knowledge, settings.

Sicherung: **Einstellungen → Datenbank-Backup**; Dokumente liegen unter `DATA_DIR/files`.

## Grenzen (bewusst als Human-in-the-Loop gelöst)

* Gescannte LVs/Angebote und Pläne benötigen für die automatische Erkennung einen KI-Key; ohne Key: manuelle Erfassung bzw. Messwerkzeug.
* Preise ins Original eintragen funktioniert bei text-basierten PDFs (an Platzhaltern wie `.......` bzw. am rechten Rand); abweichende Mengen werden auf der Zusammenstellungsseite ausgewiesen. Bei Scans wird das neu gesetzte Angebots-LV verwendet.
* GAEB 90 wird nur eingeschränkt gelesen (Warnhinweis je Position); GAEB DA XML wird vollständig unterstützt.
* Rechnungen und Buchhaltung sind nicht enthalten.

## Testversion ohne Server

`npm run build:test` baut nach `dist-test/` eine Fassung, die komplett im Browser läuft (Ordner `testversion/`):
gleiche Oberfläche und gleicher Servercode, Daten liegen nur im jeweiligen Browser. Ohne Login, Team und KI; oben wechselt man zwischen Büro, Außendienst und Kunde –
nur zum Ausprobieren, nicht für den Betrieb.
