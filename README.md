# ThinkKiraSX

Eigene Firmware für das **LoRa V4 Kit** (Meshnology, = Heltec WiFi LoRa 32 V4, SX1262 + ESP32-S3, OLED 128×64).

> **Stand: v0.8.19 (28.12.2026).** Neu: Akku-Hinweis beim Laden: Bei 80 %, 90 % oder vollem Akku meldet das Gerät „Bitte abstecken, das schont den Akku“, einstellbar unter Einstellungen → Energie oder im Konfigurator, auch aus. Das SX erkennt das Laden jetzt an der Spannung, auch unter 4,2 V, und die Akku-Anzeige steigt dabei mit. Auf der Anzeige steht jetzt derselbe Akkustand wie in App und Home Assistant. Der Akkustand ist jetzt überall gleich. Home Assistant, KiraPortal, Jarvis und andere Mesh-Geräte bekamen bisher einen anderen Wert als Anzeige und Karte (z. B. 90 statt 100 %). Ausgeschaltet schaltet das SX jetzt auch Funkverstärker, Anzeige-Strom und WLAN sicher ab, damit der Akku hält. Gilt für Taste, App und leeren Akku. Das SX steht im WLAN-Router (z. B. FRITZ!Box) mit seinem Gerätenamen statt „esp32s3-…“. Der Konfigurator zeigt „Fester PIN“ nur, wenn der passende Bluetooth-Modus eingestellt ist. Konsole mit `help`, `info`, `status`, `update` und mehr, im ThinkKira-Programm und in der App unter Gerät → Konsole, am USB-Kabel mit `help`. Ältere Versionen: [Versionen](#versionen).

Basiert auf [ThinkKiraM5](https://github.com/Kirakodo/ThinkKiraM5) (Meshtastic-Fork), angepasst an das V4-Board. Ohne GPS: Einen festen Standort trägst du im Konfigurator unter „Standort“ ein.

## Inhalt

[Funktionen](#funktionen) · [Bedienung](#bedienung-taste-prg) · [Installieren](#installieren) · [ThinkKira-Programm](#thinkkira-programm-pc-und-android) · [Versionen](#versionen) · [Mehr](#mehr)

## Funktionen

- **Funk:** Kira-Funk (wie beim M5) oder Meshtastic, umschaltbar. Bis 27 dBm, EU-Grenzen werden eingehalten.
- **Rollen:** Handgerät, Repeater/Basis (z. B. Solar) oder Gateway zu Hause (WLAN). Im Konfigurator oder am Gerät.
- **Nachrichten:** lesen in voller Länge, Schnellantworten an alle oder an einen Knoten, private Nachrichten markiert.
- **Knoten:** Liste mit Signal und Alter, Favoriten bleiben beim Neustart.
- **SOS:** 5 s Countdown, dann alle 30 s ins Funknetz (ohne Position), optional an Webhooks. Fremdes SOS wird groß angezeigt.
- **Anzeige:** Seiten Start, Nachrichten, Knoten, Status, Einstellungen. Statuszeile mit Uhrzeit, Akku, WLAN, Funk. Bildschirmschoner mit Uhr. Deutsch oder Englisch.
- **Energie:** Normal oder Sparen (Schlafmodus, Funk und Taste wecken). Hinweis bei schwachem Akku, LED-Hinweise. Akku-Hinweis beim Laden: bei 80 %, 90 %, voll oder aus. Soll das Laden von selbst enden, geht das mit einer schaltbaren Steckdose und der [Ladestation in Home Assistant](https://github.com/Kirakodo/ThinkKiraHA#ladestation).
- **WLAN-Modus:** Normal (verbindet sich mit deinem WLAN), **Access Point** (eigenes WLAN ohne Router, Konfigurator dann unter https://192.168.4.1) oder **Expander** (gibt das Internet deines WLANs über ein eigenes WLAN weiter, z. B. im Garten, gemächliches Tempo). Name und Passwort im Konfigurator (Vorgabe „ThinkKira-xxxx“ / „thinkkira“, bitte ändern). Am Gerät: Einstellungen → WLAN-Modus. Im Router (z. B. FRITZ!Box) steht es mit seinem Gerätenamen, z. B. `ThinkKira-SXNr1`.
- **MQTT:** eigener oder öffentlicher Server, im Konfigurator einzeln wählbar, was gesendet (Standort, Akku, Name, Nachrichten, Daten anderer Geräte) und was geholt wird (Uhrzeit, Nachrichten, Standorte), je Kanal an oder aus. Läuft über WLAN.
- **Update per WLAN:** am Gerät „Update suchen“. Mit WLAN prüft es auch selbst alle 12 h. Schlägt es fehl, läuft die alte Version weiter.
- **Konsole:** `help` zeigt alle Befehle des Geräts, dazu `info`, `status`, `version`, `update`, `neustart`, `nodes`, `funk`, `suchen`, `live`, `mqtt`, `modus`, `sprache`, `wlan`, `ap`, `ping`. Im ThinkKira-Programm und in der App unter **Gerät** → **Konsole**, am USB-Kabel (115200 Baud) mit `help`.
- **Mesh-Nummer:** Unter „Sicherheit“ gibt „Neue Mesh-Nummer“ dem Gerät eine eigene, neue Nummer, falls zwei Geräte dieselbe haben. Eine Sicherung überträgt den Schlüssel nur auf das Gerät zurück, von dem sie stammt.
- **Webseite (devsven.de):** Loader, Konfigurator (USB, Bluetooth, WLAN) und Designer.

## Bedienung (Taste PRG)

| Drücken | Wirkung |
|---|---|
| kurz | nächste Seite / nächster Eintrag |
| doppelt | vorherige Seite / Menü zurück |
| lang (0,6 s) | Menü öffnen / auswählen |
| 3,5 s halten | ausschalten (PRG drücken = wieder an) |

Die Taste RST startet das Gerät neu. Seiten, Startseite, Statuszeile und Schnellantworten stellst du im Designer ein (ohne Gerät, per USB/Bluetooth oder im ThinkKira-Programm).

## Installieren

> ⚠️ Zuerst die LoRa-Antenne aufschrauben. Nie ohne Antenne einschalten.

1. In Chrome oder Edge **https://devsven.de/Key/ThinkKiraSX** öffnen → **Loader**.
2. Gerät per USB-C anschließen, „Installieren / Aktualisieren“ klicken. Von 0.1.x wird das Gerät einmal komplett gelöscht (hakt der Loader selbst an).
3. Wird es nicht gefunden: **PRG** halten, **RST** kurz drücken, noch einmal versuchen.

Danach kommen Updates per WLAN (Einstellungen → lang → „Update suchen“) über den Loader oder ohne Kabel aus dem ThinkKira-Programm.

## ThinkKira-Programm (PC und Android)

Ein Programm für alle ThinkKira-Geräte: [ThinkKira](https://github.com/Kirakodo/ThinkKira#download) für Windows und Android.

- Verbindet sich einmal mit dem SX (WLAN, Bluetooth oder am PC USB) und merkt es sich. Konfigurator und Designer nutzen diese Verbindung.
- **Einstellungen** als Liste mit Suche, Gruppen und aktuellen Werten. **Für alle übernehmen** schickt Einstellungen, Kanäle oder ein Design an mehrere Geräte.
- **Blinken:** Das gesuchte Gerät zeigt einen Hinweis und blinkt (kein Ton).
- **Update ohne Kabel**, auch wenn das Gerät kein Internet hat.

## Versionen

| Version | Inhalt |
|---|---|
| 0.8.10 | Knopf „Neue Mesh-Nummer“ (Sicherheit), Sicherungen kopieren den Schlüssel nicht mehr auf ein anderes Gerät |
| 0.8.13 | Live-Standort bleibt auch nach einem Neustart an, bis du ihn ausschaltest. Meldet sich beim Einschalten einmal bei der Live-Seite, auch ohne Position. Behoben: Die Geräte-Info im Konfigurator zeigt die ThinkKira-Version statt der Meshtastic-Nummer |
| 0.8.19 | Akku-Hinweis beim Laden: Bei 80 %, 90 % oder vollem Akku meldet das Gerät „Bitte abstecken, das schont den Akku“, einstellbar unter Einstellungen → Energie oder im Konfigurator, auch aus. Das SX erkennt das Laden jetzt an der Spannung, auch unter 4,2 V, und die Akku-Anzeige steigt dabei mit. Auf der Anzeige steht jetzt derselbe Akkustand wie in App und Home Assistant. |
| 0.8.18 | Der Akkustand ist jetzt überall gleich. Home Assistant, KiraPortal, Jarvis und andere Mesh-Geräte bekamen bisher einen anderen Wert als Anzeige und Karte (z. B. 90 statt 100 %). |
| 0.8.17 | Ausgeschaltet schaltet das SX jetzt auch Funkverstärker, Anzeige-Strom und WLAN sicher ab, damit der Akku hält. Gilt für Taste, App und leeren Akku. |
| 0.8.16 | Das SX steht im WLAN-Router (z. B. FRITZ!Box) mit seinem Gerätenamen statt „esp32s3-…“. Der Konfigurator zeigt „Fester PIN“ nur, wenn der passende Bluetooth-Modus eingestellt ist. |
| 0.8.15 | Konsole: `help` zeigt alle Befehle des Geräts, dazu `info`, `status`, `version`, `update`, `neustart`, `nodes`, `funk`, `suchen` und mehr, gleich über USB, Bluetooth und WLAN |
| 0.8.14 | Behoben: Live-Standort und Position über WLAN haben am SX nichts gesendet bzw. bestimmt |
| 0.8.12 | MQTT im Konfigurator: Server, Senden, Holen und Kanäle einzeln wählbar |
| 0.8.11 | Box „Fester Standort“ im Konfigurator: Koordinaten eintragen, weil das SX kein GPS hat |
| 0.8.9 | Konfigurator zeigt nur noch, was das SX kann, Schalter für Geräte-Telemetrie |
| 0.8.8 | Eingaben im Konfigurator bleiben gespeichert |
| 0.8.7 | Werte in der Einstellungs-Liste passen zu den Seiten (Knoten, Akku, Module, Nachrichten) |
| 0.8.6 | Einstellungen im ThinkKira-Programm als Liste mit Suche, Gruppen, Werten und Schaltern |
| 0.8.5 | „Für alle übernehmen“ bei mehreren Geräten |
| 0.8.4 | „Gerät suchen“ (Hinweis und Blinken), Werkzeuge im App-Stil |
| 0.8.3 | Werkzeuge nutzen die zentrale Verbindung des ThinkKira-Programms |
| 0.8.2 | Update ohne Internet am Gerät |
| 0.8.1 | WLAN-Signal-Anzeige mit Platz-Tipp |
| 0.8.0 | WLAN als Access Point oder Expander |

Alle Versionen: [Releases](https://github.com/Kirakodo/ThinkKiraSX/releases).

## Mehr

[Zusammenbau](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/ZUSAMMENBAU.md) · [Hardware](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/HARDWARE.md) · [Stand und Plan](https://github.com/Kirakodo/ThinkKiraSX/blob/main/docs/PLAN.md) · USB-Befehle: `kira help` (115200 Baud)

Lizenz: GPL-3.0
