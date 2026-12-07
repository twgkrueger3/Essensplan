# Essenplan – Web-App (PWA)

Web-Version der iPhone-App, Stand Version 5 (mit Tracker für Weggeworfenes, Packungen und Vorrat). Sie liest dieselben Excel-Dateien und läuft nach der ersten Einrichtung komplett offline. Xcode braucht sie nicht, und alle 7 Tage neu installieren entfällt auch.

## Was enthalten ist

Alles aus Version 1–4: Wochenablauf (Planen → Einkaufen → Vorbereiten → Woche), Pool mit Zwei-Tages-Gerichten, Haltbarkeit und Kopplungen, Gäste und Gästeprofile, Reste, Einkaufszettel mit Großeinkauf, Zwischenmahlzeiten zum Abhaken, Feedback zum Abendessen, Rezepte mit Kochmodus, Anmerkungen, Statistik „Gegessen / Laut Plan“, Rückfluss als CSV und der Tracker für Weggeworfenes mit Auswertung und Vorschlägen.

**Unterschiede zur iPhone-App**

- Die Kochmodus-**Timer** sind weggelassen. Die Dauer eines Schritts steht weiterhin dabei, und im Kochmodus bleibt der Bildschirm an.
- **Löschen** per Wischen gibt es nicht. Dafür hat jede löschbare Zeile ein Papierkorb-Symbol.
- **Korrektur:** In der iPhone-App sprang eine neue Woche sofort in die Phase „Woche“, wenn man beim Planen „Auswärts“ gewählt hat. Die Web-App bleibt in „Planen“.
- **Neu:** Unter Einstellungen → Sicherung kannst du alle Daten als Datei exportieren und wiederherstellen.
- **Neu:** ALDI-SÜD-Angebote im Einkaufszettel (siehe Abschnitt 6).

## Neu: Packungen, Vorrat und eigenes Gericht

- **Einkaufszettel mit Packungen:** Die App rundet auf ganze Packungen bzw. Stücke, z. B. „gebraucht 380 g → 1 × 400 g, +20 g → Vorrat“. Passt die Packung genau, gibt es keinen Hinweis. Bei mehreren Größen wählt sie die mit dem kleinsten Überhang; „Packung ändern“ zeigt die Alternativen. Was noch im Vorrat ist, wird vorher abgezogen; was ganz reicht, steht unter „Schon im Vorrat · nicht kaufen“. Die Summe rechnet mit ganzen Packungen.
- **Spalte „Packung (g/Stück)“** in „Nährwerte“ (ab Excel V19, Spalte U): `500` oder `500; 1000` = Packungsgrößen, `lose` = genaue Menge, `Stück 60` = einzeln kaufen, ein Stück wiegt etwa 60 g. Leer = wie bisher. Backwaren wie Brötchen stehen als einzelne Stücke. Nach dem Hochladen eines Kassenbons im Chat werden die Größen mit den Bons abgeglichen.
- **Vorrat:** Nach „Einkauf erledigt“ kommt der Überhang aus Packungen (und beim Großeinkauf das Haltbare für die Folgewochen) in den Vorrat. Er nimmt ab, wie geplant gegessen wird; korrigiert wird nur bei Abweichungen (± oder „Aufgebraucht“). Erreichbar über „Vorrat“ im Tab Woche und auf dem Einkaufszettel. Über „Zum Vorrat hinzufügen“ lassen sich vorhandene Lebensmittel wie Reis eintragen.
- **Abfrage bei Ablauf:** Ist etwas über der Haltbarkeit, fragt die App: „Noch gut“ (bleibt, erneute Frage nach 2 Tagen), „Verbraucht“ oder „Weggeworfen“ (landet mit Menge und Kaufdatum im Tracker). Mehrmals „Noch gut“ führt in der Auswertung zum Vorschlag „Haltbarkeit erhöhen“.
- **Eigenes Gericht:** Neue Möglichkeit neben „Gericht aus der Bibliothek“ und „Auswärts essen“ für Gerichte, die nicht in der Excel stehen. Name, Portionen, Zutaten (zuerst aus dem Vorrat, sonst Suche). Zählt für die Nährwerte, zieht vom Vorrat ab, das geplante Gericht bleibt im Pool. Optional landet es als „Neues Gericht“ auf „Änderungen für die Excel“.
- **Hinweis „nutzt Rest“:** Gerichte, die einen Rest verwenden, der in höchstens 3 Tagen verdirbt, sind beim Auswählen markiert.

## 1. Online stellen (GitHub Pages)

Die App liegt im Repository https://github.com/twgkrueger3/Essensplan.

1. Im Repository **Settings → Pages** öffnen.
2. Bei „Build and deployment“: Source **Deploy from a branch**, Branch **main**, Ordner **/ (root)** → Save.
3. Nach ein bis zwei Minuten ist die App erreichbar unter **https://twgkrueger3.github.io/Essensplan/**

Öffentlich ist dabei nur der Programmcode. Deine Excel-Daten und Einträge liegen ausschließlich auf deinem iPhone.

Das App-Icon ist direkt in `index.html` und `manifest.webmanifest` eingebettet.

## 2. Auf dem iPhone installieren

1. Die Adresse in **Safari** öffnen.
2. Teilen-Symbol → **Zum Home-Bildschirm** → Hinzufügen.
3. Die App über das neue Icon starten, dann „Excel-Dateien auswählen“ und beide Excel-Dateien gleichzeitig markieren.
4. Unter Einstellungen (Zahnrad) prüfen, welche Woche der Rotation gerade läuft.

Wichtig: Nutze die App immer über das Icon auf dem Home-Bildschirm. Safari und die installierte App haben getrennte Speicher. Daten, die du im normalen Safari-Tab einträgst, siehst du in der App nicht.

## 3. Daten aus der bisherigen iPhone-App übernehmen (optional)

Die iPhone-App hat keinen Export, die Datei lässt sich aber über Xcode holen:

1. iPhone anschließen, in Xcode **Window → Devices and Simulators** öffnen.
2. Unter „Installed Apps“ den Essenplan wählen, Zahnrad → **Download Container…**
3. Im geladenen Paket (Rechtsklick → Paketinhalt zeigen) liegt `AppData/Library/Application Support/user.json`.
4. Die Datei in iCloud Drive legen. In der Web-App erst die Excel-Dateien importieren, dann Einstellungen → **Sicherung wiederherstellen** → `user.json` wählen.

Übernommen werden Wochen, Haken, Gäste, Feedback, Reste, Anmerkungen, nachgetragene Mengen und alle Einträge zu Weggeworfenem.

## 4. Sicherung

Die Daten liegen im Speicher der Web-App auf dem iPhone. Löschst du das Icon vom Home-Bildschirm, sind sie weg. Exportiere deshalb ab und zu unter Einstellungen → **Sicherung exportieren** und lege die Datei in iCloud Drive.

## 5. Updates

Neue Excel-Versionen importierst du wie gewohnt unter Einstellungen → Excel importieren.

Wenn sich der App-Code ändert, lädst du die geänderten Dateien neu hoch und erhöhst in `sw.js` die Zeile `const VERSION = 'essenplan-web-3'` (z. B. auf `-4`). Die App holt die neue Version beim nächsten Start mit Internet.

## 6. ALDI-SÜD-Angebote

Im Schritt **Einkaufen** zeigt die App eine Zeile „ALDI-Angebote“. Zutaten, die gerade im Angebot sind, bekommen auf dem Einkaufszettel ein orangefarbenes Etikett. Ein Tipp auf die Zeile öffnet die Liste: „Für meinen Zettel“ zeigt nur die passenden Angebote, „Alle“ alle Lebensmittel-Angebote aus dem Prospekt.

Die Daten holt eine **GitHub Action** (`.github/workflows/angebote.yml`) aus dem digitalen ALDI-SÜD-Prospekt: sonntags nachmittags sowie montags und donnerstags früh. Sie speichert sie in `data/angebote.json`. Übernommen werden nur Name, Marke, Packungsgröße, Preis, Rabatt und Gültigkeit, keine Bilder oder Texte.

**Einmalig einrichten:**

1. Im Repository unter **Settings → Actions → General** ganz unten bei „Workflow permissions“ **Read and write permissions** wählen und speichern.
2. Unter **Actions** den Workflow „ALDI-Angebote aktualisieren“ öffnen und **Run workflow** klicken. Nach etwa einer Minute liegt `data/angebote.json` im Repository und die App zeigt die Angebote.

**Gut zu wissen:**

- Die Preise stammen aus dem Prospekt und können abweichen. Der Stand steht unten auf der Angebotsseite. Vor dem Einkauf auf aldi-sued.de prüfen.
- Der Abgleich läuft über Wortteile („Lachs“ findet „Lachsfilet-Portionen“). Er findet nicht alles und manchmal auch etwas Unpassendes. Süßwaren werden nicht abgeglichen.
- Ändert ALDI den Aufbau des Prospekts, schlägt die Action fehl (GitHub schickt dann eine Mail). Die App zeigt in dem Fall den letzten Stand weiter an.

## Lokal am Mac ansehen

Im Terminal im Ordner `Essenplan-Web`:

```
python3 -m http.server 8000
```

Dann http://localhost:8000 im Browser öffnen. Auf dem iPhone funktioniert das so nicht, dafür braucht es die HTTPS-Adresse aus Schritt 1.

## Technik

- Reines HTML, CSS und JavaScript ohne Build-Schritt. Einzige Fremdbibliothek ist `fflate` 0.8.2 (MIT-Lizenz) zum Entpacken der .xlsx. Sie wird beim ersten Start von cdn.jsdelivr.net geladen und danach offline zwischengespeichert.
- Die Logik entspricht 1:1 dem Swift-Code: `importer.js` = ExcelImporter, `engine.js` = PlanEngine/Nutrition/Tracking, `store.js` = AppStore inkl. Waste.
- `offers.js` lädt und vergleicht die Angebote. `tools/aldi-angebote.mjs` ist das Abruf-Skript der Action (Node 20, ohne Abhängigkeiten).
- Gespeichert wird im `localStorage` (Vorlagen und Nutzungsdaten getrennt). Ein Service Worker (`sw.js`) hält die App offline verfügbar.
