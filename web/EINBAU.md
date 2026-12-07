# Einbau in devsven.de

Ziel: **https://devsven.de/Key/ThinkKiraSX** → Key-Ordner `SUBPAGES/keylink/ThinkKiraSX/`.

## 1. firmware.php hochladen (einmalig, und nur wenn sie sich ändert)

| Datei im Repo | Wohin auf dem Server |
|---|---|
| `web/flash/firmware.php` | `/_scripts/php/keylink/thinkkirasx/firmware.php` |

Test: `https://devsven.de/_scripts/php/keylink/thinkkirasx/firmware.php?asset=manifest.json` liefert JSON mit der Version
(erst nach dem ersten Release).

Upload nur über die Sitzung „DevSven Page“ und mit Svens Freigabe.

Nötig: HTTPS, PHP mit cURL und ausgehendem HTTPS zu github.com und api.github.com.

**Token (Repo ist privat):** Neben `firmware.php` eine Datei `token.php` ablegen:
```php
<?php return 'github_pat_…';
```
Token: GitHub → Settings → Developer settings → Fine-grained tokens → nur Repo `Kirakodo/ThinkKiraSX`,
Recht **Contents: Read-only**. Die Datei liegt nur auf dem Server, nie im Repo. Ohne `token.php` nutzt
`firmware.php` die öffentlichen Links (geht nur, wenn das Repo öffentlich ist).
Test mit Token: `…/firmware.php?releases` liefert `[]` oder eine Liste (nicht 502).

## 2. Karten im Key-Ordner `SUBPAGES/keylink/ThinkKiraSX/`

**`Loader.php`**
```html
<link rel="stylesheet" href="/_scripts/php/keylink/thinkkirasx/firmware.php?asset=thinkkira-loader.css">
<div id="tk-loader" data-firmware="/_scripts/php/keylink/thinkkirasx/firmware.php"></div>
<script type="module" src="/_scripts/php/keylink/thinkkirasx/firmware.php?asset=thinkkira-loader.js"></script>
```

**`Konfigurator.php`** (Gerät per USB: Infos, Name, Sendeleistung, Bildschirm, Nachrichten, Knoten, Neustart)
```html
<link rel="stylesheet" href="/_scripts/php/keylink/thinkkirasx/firmware.php?asset=thinkkira-config.css">
<div id="tk-config"></div>
<script type="module" src="/_scripts/php/keylink/thinkkirasx/firmware.php?asset=thinkkira-config.js"></script>
```

Reiter im Key-Ordner: **Beschreibung** (README), **Loader**, **Konfigurator**, **Designer**. Keine Übersicht.

**`Designer.php`** (Oberfläche des Bildschirms gestalten, geht auch ohne Gerät; mit Gerät per USB oder Bluetooth laden/übertragen)
```html
<link rel="stylesheet" href="/_scripts/php/keylink/thinkkirasx/firmware.php?asset=thinkkira-designer.css">
<div id="tk-designer"></div>
<script type="module" src="/_scripts/php/keylink/thinkkirasx/firmware.php?asset=thinkkira-designer.js"></script>
```
Titel: „Designer“ / „Designer“. Braucht die neue `firmware.php` (erlaubt `thinkkira-designer.js/.css`).

## Erlaubte Dateien in `firmware.php`
`?asset=` `manifest.json` · `thinkkira-sx.factory.bin` · `thinkkira-sx.bin` · `thinkkira-loader.js` · `thinkkira-loader.css` · `thinkkira-config.js` · `thinkkira-config.css` · `thinkkira-designer.js` · `thinkkira-designer.css`

## Updates
Alles kommt aus `https://github.com/Kirakodo/ThinkKiraSX/releases/latest`. Neues Release = Seite aktuell, auf dem Server ist nichts zu tun.
Nur wenn sich `firmware.php` selbst ändert, muss sie neu hochgeladen werden.

## Design
Kein eigenes Design: nur Bootstrap-5-Klassen und Font-Awesome-Symbole (`fas`) von der einbettenden Seite. CSS-Klassen beginnen mit `tk-`.
