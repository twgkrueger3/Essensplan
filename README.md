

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
