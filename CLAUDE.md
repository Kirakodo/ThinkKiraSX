# Claude Code – Regeln für ThinkKiraSX

Firmware für das **LoRa V4 Kit** (SX1262 + ESP32-S3). Abläufe wie im Schwesterprojekt
[ThinkKiraM5](https://github.com/Kirakodo/ThinkKiraM5).

## Kommunikation
- Sven will kurze Antworten auf Deutsch, Schritt-für-Schritt-Anleitungen, klare Rückfragen bei Unsicherheit.

## Arbeitsweise
- **Direkt in `main` committen und pushen, keine Branches, keine PRs.**
- Lokaler Build scheitert: kompiliert wird über GitHub Actions (CI). Nach jedem Push das CI-Ergebnis prüfen.

## Versionen und Releases
- Schema `0.<Phase>.<Fix>`, 1.0.0 wenn alles stabil ist.
- Wünsche sammeln. **Release erst, wenn Sven „0.X.Y raus“ sagt.**
- Version steht an zwei Stellen und muss gleich sein (der Release-Workflow prüft das):
  - `src/custom/features.h`: `#define THINKKIRA_VERSION "0.X.Y"`
  - `README.md`: Titelzeile `> **Stand: v0.X.Y …` (bei jedem Release mitziehen)
- `#define THINKKIRA_ERASE_REQUIRED 1` in `features.h`, wenn ein Update das Gerät komplett löschen muss.
- Live-Link nie in README oder Release-Notes.

## Build (GitHub Actions)
- `.github/workflows/thinkkira.yml`: baut bei jedem Push auf `main` und jedem PR, Firmware als Artefakt.
- Nur eigene Workflows, keine fremden Upstream-Matrizen.

## Release-Ablauf (nur nach „0.X.Y raus“)
1. Version in `features.h` und `README.md` erhöhen, in `main` pushen.
2. Tag setzen und pushen: `git tag v0.X.Y && git push origin v0.X.Y`
   (oder Actions → „ThinkKira Release“ → „Run workflow“ mit Tag).
3. `.github/workflows/release.yml` baut und legt das Release erst als Entwurf mit allen Dateien an,
   dann veröffentlicht es als „latest“ (die Webseite sieht nie ein Release ohne Dateien).
- Release-Dateien: `thinkkira-sx.factory.bin` (komplett, Adresse 0x0), `thinkkira-sx.bin` (nur Update),
  `manifest.json` (Web-Flasher), Web-JS/CSS, `thinkkira-sx-web.zip`.
- Alle Updates kommen **nur aus GitHub Releases** (Loader, Konfigurator, Gerät).

## Webseite devsven.de (KeyLink)
- KeyLink: **https://devsven.de/Key/ThinkKiraSX**
- Key-Ordner: `SUBPAGES/keylink/ThinkKiraSX/` (Karten wie `Loader.php`, `Konfigurator.php`).
- Proxy: `web/flash/firmware.php` → auf dem Server `/_scripts/php/keylink/thinkkirasx/firmware.php`.
  Holt alle Dateien serverseitig aus dem neuesten Release (CORS), nur kurzer Zwischenspeicher.
- Neues Release = Seite automatisch aktuell. Auf dem Server ist nichts zu tun.
  **Nur wenn sich `firmware.php` ändert**, muss Sven sie neu hochladen (dann im PR klar sagen).
- Neue Web-Datei → in `TK_ASSETS` von `firmware.php` eintragen (→ neu hochladen).
- **Uploads auf devsven.de immer über Svens Sitzung „DevSven Page“ und nur mit Svens Freigabe.**
- Upload nur bei neuen Dateinamen oder Änderung an `firmware.php`.
- `live.php` (falls es eine Live-Seite gibt) bleibt fest auf dem Server, nie aus GitHub laden.
- Loader: Option „Gerät komplett löschen“ standardmäßig **aus**.
- Einbau-Anleitung: `web/EINBAU.md`. Web-Oberflächen nur Bootstrap-5-Klassen + Font Awesome, CSS-Präfix `tk-`.
