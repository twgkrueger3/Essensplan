# Essenplan – Web-App (PWA)

Web-Version der iPhone-App, Stand Version 4 (mit Tracker für Weggeworfenes). Sie liest dieselben Excel-Dateien und läuft nach der ersten Einrichtung komplett offline. Xcode braucht sie nicht, und alle 7 Tage neu installieren entfällt auch.

## Was enthalten ist

Alles aus Version 1–4: Wochenablauf (Planen → Einkaufen → Vorbereiten → Woche), Pool mit Zwei-Tages-Gerichten, Haltbarkeit und Kopplungen, Gäste und Gästeprofile, Reste, Einkaufszettel mit Großeinkauf, Zwischenmahlzeiten zum Abhaken, Feedback zum Abendessen, Rezepte mit Kochmodus, Anmerkungen, Statistik „Gegessen / Laut Plan“, Rückfluss als CSV und der Tracker für Weggeworfenes mit Auswertung und Vorschlägen.

**Unterschiede zur iPhone-App**

- Die Kochmodus-**Timer** sind weggelassen. Die Dauer eines Schritts steht weiterhin dabei, und im Kochmodus bleibt der Bildschirm an.
- **Löschen** per Wischen gibt es nicht. Dafür hat jede löschbare Zeile ein Papierkorb-Symbol.
- **Korrektur:** In der iPhone-App sprang eine neue Woche sofort in die Phase „Woche“, wenn man beim Planen „Auswärts“ gewählt hat. Die Web-App bleibt in „Planen“.
- **Neu:** Unter Einstellungen → Sicherung kannst du alle Daten als Datei exportieren und wiederherstellen.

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

Wenn sich der App-Code ändert, lädst du die geänderten Dateien neu hoch und erhöhst in `sw.js` die Zeile `const VERSION = 'essenplan-web-1'` (z. B. auf `-2`). Die App holt die neue Version beim nächsten Start mit Internet.

## Lokal am Mac ansehen

Im Terminal im Ordner `Essenplan-Web`:

```
python3 -m http.server 8000
```

Dann http://localhost:8000 im Browser öffnen. Auf dem iPhone funktioniert das so nicht, dafür braucht es die HTTPS-Adresse aus Schritt 1.

## Technik

- Reines HTML, CSS und JavaScript ohne Build-Schritt. Einzige Fremdbibliothek ist `fflate` 0.8.2 (MIT-Lizenz) zum Entpacken der .xlsx. Sie wird beim ersten Start von cdn.jsdelivr.net geladen und danach offline zwischengespeichert.
- Die Logik entspricht 1:1 dem Swift-Code: `importer.js` = ExcelImporter, `engine.js` = PlanEngine/Nutrition/Tracking, `store.js` = AppStore inkl. Waste.
- Gespeichert wird im `localStorage` (Vorlagen und Nutzungsdaten getrennt). Ein Service Worker (`sw.js`) hält die App offline verfügbar.
