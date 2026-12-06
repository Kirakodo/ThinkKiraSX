// ThinkKira – Menü-Daten für Designer und Konfigurator (muss zu src/custom/core/KiraMenu.cpp passen).
// SPDX-License-Identifier: GPL-3.0-only

// Aktion → [Name im Designer, Text auf dem Gerät, wenn kein eigener Text gesetzt ist]
export const ACTIONS = {
  "pos.send": ["Position senden", "Position senden"],
  "light.toggle": ["Licht: immer an ↔ bei Taste", "Licht: bei Taste"],
  "light.cycle": ["Licht: aus / bei Taste / immer", "Licht: bei Taste"],
  "light.onoff": ["Beleuchtung ein/aus (ab 0.8.17)", "Beleuchtung: an"],
  "light.timeout": ["Licht aus nach: Automatik / 1 / 2 / 5 / 10 min / nie (ab 0.8.17)", "Licht aus nach: Automatik"],
  "sound.toggle": ["Töne an/aus", "Töne: an"],
  "leds.toggle": ["LED-Hinweise an/aus", "LED-Hinweise: an"],
  "screen.off": ["Bildschirm aus", "Bildschirm aus"],
  "msg.reply": ["Auf letzte Nachricht antworten", "msg.reply"],
  "msg.new": ["Neue Nachricht an alle", "msg.new"],
  "msg.chats": ["Alle Chats anzeigen", "msg.chats"],
  "msg.clear": ["Nachrichten löschen", "msg.clear"],
  "nav.goto": ["Navigieren zu … (feste Liste: Wegpunkt/Knoten/Route)", "nav.goto"],
  "nav.wpsave": ["Wegpunkt hier speichern", "nav.wpsave"],
  "map.follow": ["Karte folgt: immer / erst am Rand / nie (ab 0.7.8)", "Karte folgt: immer"],
  "nav.route": ["Route navigieren/beenden: bei mehreren Routen Auswahl nach Name (Routen aus der Karte, ab 0.7.7)", "Route …"],
  "wp.manage": ["Wegpunkte verwalten", "wp.manage"],
  "nav.stop": ["Navigation stoppen (nur sichtbar, wenn eine läuft)", "Navigation stoppen"],
  "nav.pause": ["Navigation pausieren/fortsetzen (nur sichtbar, wenn eine läuft, ab 0.7.9)", "Navigation pausieren"],
  "nav.towp": ["Navigieren zu Wegpunkt … (ab 0.7.9)", "Wegpunkt …"],
  "nav.tonode": ["Navigieren zu Knoten … (ab 0.7.9)", "Knoten …"],
  "page.nav": ["Zur Seite Navigation (ab 0.7.9)", "Zur Navigation"],
  "page.map": ["Zur Seite Karte (ab 0.7.9)", "Zur Karte"],
  "page.compass": ["Zur Seite Kompass (ab 0.7.9)", "Zum Kompass"],
  "nav.track": ["Track starten/stoppen", "Track starten"],
  "track.manage": ["Tracks verwalten (ab 0.8.3)", "Tracks verwalten"],
  "track.clear": ["Track löschen", "track.clear"],
  "map.offline": ["Karten-Info", "map.offline"],
  "map.move": ["Karte verschieben (Tasten-Modus)", "map.move"],
  "map.zoomin": ["Hineinzoomen", "map.zoomin"],
  "map.zoomout": ["Herauszoomen", "map.zoomout"],
  "map.center": ["Zur eigenen Position", "map.center"],
  "map.rotate": ["Ausrichtung Norden/Laufrichtung", "Ausrichtung: Laufrichtung"],
  "map.wphere": ["Wegpunkt in Kartenmitte", "map.wphere"],
  "map.gohere": ["Zur Kartenmitte navigieren", "map.gohere"],
  "nodes.list": ["Knotenliste (mit Knoten-Menü)", "nodes.list"],
  ping: ["Reichweitentest (Ping)", "ping"],
  "radio.mode": ["Funkmodus wechseln", "Zu Kira-Funk wechseln"],
  "radio.stats": ["Funk-Statistik", "radio.stats"],
  pages: ["Seiten ein/aus", "pages"],
  "bt.toggle": ["Bluetooth an/aus", "Bluetooth ausschalten"],
  "wifi.toggle": ["WLAN an/aus (Neustart, ab 0.8.17)", "WLAN einschalten"],
  wifi: ["WLAN & Web (Adresse anzeigen)", "wifi"],
  "sys.info": ["System-Info", "sys.info"],
  "display.refresh": ["Volles Auffrischen (Blinken): aus/selten/normal/oft", "Auffrischen: normal"],
  "display.saver": ["Bildschirmschoner: aus/1/5/15/30 min", "Bildschirmschoner: aus"],
  "display.saverstyle": ["Bildschirmschoner: was er zeigt (Uhr, Logo mit Uhr/Datum/Name, Bild, Infos, Text)", "Schoner: Uhr"],
  "display.saverlogo": ["Bildschirmschoner hell oder dunkel (weißer oder schwarzer Hintergrund)", "Schoner hell"],
  "display.saverdemo": ["Bildschirmschoner jetzt zeigen", "Bildschirmschoner zeigen"],
  "display.clean": ["Bildschirm jetzt auffrischen", "Bildschirm auffrischen"],
  "alarm.list": ["Wecker & Erinnerungen", "Wecker"],
  "sensor.toggle": ["Umweltsensor an/aus (BME280 o. ä.)", "Umweltsensor an (Neustart)"],
  "power.profile": ["Energiesparprofil wählen", "Energiesparen"],
  "sys.time": ["Uhrzeit, Zeitzone, Sommerzeit", "Uhrzeit & Zeitzone"],
  "sys.lang": ["Sprache Deutsch/Englisch (ab 0.8.3)", "Sprache"],
  "live.toggle": ["Live-Standort senden an/aus (ab 0.8.6)", "Live-Standort: an"],
  "sys.update": ["Update suchen und installieren", "Update"],
  "sys.reboot": ["Neustart", "sys.reboot"],
  "sys.off": ["Ausschalten", "sys.off"],
  home: ["Zur Startseite", "Zur Startseite"],
  sos: ["SOS auslösen", "SOS auslösen"],
};

export const DEFAULT_MENU_TEXT = `P0
Ipos.send|Position senden
Ilight.toggle|
Isound.toggle|
Iscreen.off|Bildschirm aus
P1
Imsg.reply|Antworten
Imsg.new|Neue Nachricht (alle)
Imsg.chats|Alle Chats
Imsg.clear|Löschen
P2
SNavigation zu …
Inav.towp|
Inav.tonode|
Inav.route|
E
Inav.pause|
Inav.stop|
Inav.wpsave|Wegpunkt hier speichern
Iwp.manage|Wegpunkte verwalten
STrack
Inav.track|
Itrack.manage|Tracks verwalten
E
P3
Imap.move|Karte verschieben
Imap.zoomin|Hineinzoomen
Imap.zoomout|Herauszoomen
Imap.center|Zur eigenen Position
Imap.rotate|
Imap.follow|
Imap.wphere|Wegpunkt in Kartenmitte
Imap.gohere|Hierhin navigieren
Imap.offline|Karten-Info
P4
Inodes.list|Knoten wählen …
Iping|Reichweitentest (Ping)
P6
Inav.wpsave|Wegpunkt hier speichern
Iwp.manage|Wegpunkte verwalten
STrack
Inav.track|
Itrack.manage|Tracks verwalten
E
P5
Isys.update|
Ipages|Seiten ein/aus
Ilight.onoff|
Ilive.toggle|
SFunk
Iradio.mode|
Iradio.stats|Statistik
Iping|Reichweitentest (Ping)
E
SAnzeige & Töne
Ilight.cycle|
Ilight.timeout|
Ileds.toggle|
Isound.toggle|
Idisplay.saver|
Idisplay.saverstyle|
Idisplay.saverlogo|
Idisplay.refresh|
Idisplay.clean|Bildschirm auffrischen
E
SVerbindungen
Ibt.toggle|
Iwifi.toggle|
Iwifi|WLAN & Web
E
SSystem
Ipower.profile|Energiesparen
Ialarm.list|Wecker
Isensor.toggle|
Isys.info|Info
Isys.time|Uhrzeit & Zeitzone
Isys.lang|
Isys.reboot|Neustart
Isys.off|Ausschalten
E
`;

export const MENU_MAX_TEXT = 3000;

// Ab welcher Firmware eine Aktion bekannt ist (ältere Geräte lehnen das ganze Menü sonst ab)
export const ACTION_SINCE = { "nav.route": "0.7.7", "map.follow": "0.7.8", "nav.pause": "0.7.9", "nav.towp": "0.7.9", "nav.tonode": "0.7.9", "page.nav": "0.7.9", "page.map": "0.7.9", "page.compass": "0.7.9", "track.manage": "0.8.3", "sys.lang": "0.8.3", "live.toggle": "0.8.6", "light.onoff": "0.8.17", "light.timeout": "0.8.17", "wifi.toggle": "0.8.17" };
const atLeast = (v, min) => {
  const a = String(v ?? "0").split(".").map(Number),
    b = min.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i];
  return true;
};
// Menü für ein älteres Gerät: Wegpunkt-/Knoten-Auswahl → „Navigieren zu …“, Unbekanntes weglassen, leere Untermenüs weg.
// version leer = unbekannt → unverändert.
export function menusForVersion(menus, version) {
  if (!version) return menus;
  const ok = (a) => !ACTION_SINCE[a] || atLeast(version, ACTION_SINCE[a]);
  const fix = (list) => {
    const out = [];
    for (const e of list) {
      if (e.sub) {
        const sub = fix(e.sub);
        if (sub.length) out.push({ label: e.label, sub });
        continue;
      }
      let a = e.action;
      if (!ok(a)) a = a === "nav.towp" || a === "nav.tonode" ? "nav.goto" : null;
      if (!a || (a !== e.action && out.some((x) => x.action === a))) continue;
      out.push({ action: a, label: a === e.action ? e.label : "Wegpunkt/Knoten …" });
    }
    return out;
  };
  return menus.map(fix);
}

export const MENU_PAGES = 7; // 0–5 wie bisher, 6 = Kompass (ab ThinkKira 0.7.2)

// Text → [7 Listen]; Eintrag { action, label } oder Untermenü { label, sub: [...] }
// Fehlt das Kompass-Menü (ältere Dateien), kommt das Standard-Menü dafür hinein.
export function parseMenu(text) {
  const menus = [[], [], [], [], [], [], []];
  let page = -1,
    sub = null;
  String(text)
    .split("\n")
    .forEach((raw, i) => {
      const line = raw.replace(/\r$/, "");
      if (!line) return;
      const k = line[0],
        rest = line.slice(1);
      const fail = (t) => {
        throw new Error("Menü, Zeile " + (i + 1) + ": " + t);
      };
      if (k === "P") {
        page = +rest;
        if (!(page >= 0 && page < MENU_PAGES) || rest === "") fail("ungültige Seite");
        sub = null;
      } else if (page < 0) fail("Eintrag ohne Seite");
      else if (k === "I") {
        const bar = rest.indexOf("|");
        const e = { action: bar < 0 ? rest : rest.slice(0, bar), label: bar < 0 ? "" : rest.slice(bar + 1) };
        if (!ACTIONS[e.action]) fail("unbekannte Aktion " + e.action);
        (sub ? sub.sub : menus[page]).push(e);
      } else if (k === "S") {
        if (sub) fail("höchstens 2 Menü-Ebenen");
        sub = { label: rest || "Untermenü", sub: [] };
        menus[page].push(sub);
      } else if (k === "E") sub = null;
      else fail("unbekannter Zeilentyp");
    });
  if (!menus[5].length) throw new Error("Das Menü der Einstellungen darf nicht leer sein.");
  if (!menus[6].length && text !== DEFAULT_MENU_TEXT) menus[6] = parseMenu(DEFAULT_MENU_TEXT)[6];
  return menus;
}

const clean = (t) => String(t ?? "").replace(/[\n\r|]/g, "").trim();

// pages = 6 für Geräte vor 0.7.2 (kennen die Kompass-Seite noch nicht)
export function menuToText(menus, pages = MENU_PAGES) {
  let t = "";
  menus.slice(0, pages).forEach((m, p) => {
    t += "P" + p + "\n";
    for (const e of m) {
      if (e.sub) {
        t += "S" + (clean(e.label) || "Untermenü") + "\n";
        for (const s of e.sub) t += "I" + s.action + "|" + (clean(s.label) || (ACTIONS[s.action][1] === s.action ? ACTIONS[s.action][0] : "")) + "\n";
        t += "E\n";
      } else t += "I" + e.action + "|" + (clean(e.label) || (ACTIONS[e.action][1] === e.action ? ACTIONS[e.action][0] : "")) + "\n";
    }
  });
  return t;
}

export const cloneMenus = (m) => m.map((page) => page.map((e) => (e.sub ? { label: e.label, sub: e.sub.map((s) => ({ ...s })) } : { ...e })));

// Tastenbelegung: 6 Zeichen [Haupt kurz, Haupt lang, Zweit kurz, Zweit lang, Haupt 4 s, Zweit 3 s]
export const DEFAULT_KEYS = "nmphosxx"; // + Doppelklick Haupt/Zweit (ab ThinkKira 0.7.4), Standard: nichts
export const KEY_SLOTS = ["Haupttaste kurz", "Haupttaste lang (0,5 s)", "Zweittaste kurz", "Zweittaste lang (0,5 s)", "Haupttaste 4 s halten", "Zweittaste 3 s halten", "Haupttaste doppelt", "Zweittaste doppelt"];
export const KEY_ROLES = {
  n: "Weiter / nächster Eintrag",
  p: "Zurück / eine Ebene zurück",
  m: "Menü öffnen / auswählen",
  h: "Zur Startseite",
  l: "Licht an/aus",
  v: "Bildschirmschoner starten",
  a: "Bildschirm aus",
  r: "Bildschirm auffrischen",
  g: "Position senden",
  w: "Wegpunkt hier speichern",
  x: "nichts",
};
// Geräte vor 0.7.4 kennen nur 6 Plätze und die ersten Rollen
export const OLD_KEY_ROLES = "nmphlx";
export function keysForDevice(k, legacy) {
  if (!legacy) return k;
  return [...k.slice(0, 6)].map((c, i) => (i < 4 && !OLD_KEY_ROLES.includes(c) ? "x" : c)).join("");
}
// ältere Belegung (6 Zeichen) auf 8 bringen
export const normKeys = (k) => (typeof k === "string" && k.length === 6 ? k + "xx" : k);
export const HOLD_ROLES = { o: "Ausschalten", s: "SOS (5 s Countdown)", x: "nichts" };

export function checkKeys(k) {
  if (typeof k !== "string" || (k.length !== 6 && k.length !== 8)) return "Tastenbelegung ungültig.";
  if ([...k].some((c, i) => !(i === 4 || i === 5 ? HOLD_ROLES[c] : KEY_ROLES[c]))) return "Tastenbelegung ungültig.";
  if (!k.slice(0, 4).includes("m")) return "„Menü öffnen / auswählen“ muss auf einer Taste liegen.";
  if (!k.slice(0, 4).includes("n")) return "„Weiter / nächster Eintrag“ muss auf einer Taste liegen.";
  return null;
}
