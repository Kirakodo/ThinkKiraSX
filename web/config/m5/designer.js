// ThinkKira Designer – Bausteine für die Bildschirm-Oberfläche:
// Seiten-Reihenfolge und an/aus, Bausteine der Startseite, Schnellantworten, mit Vorschau (200×200 E-Ink).
// Design-Datei (JSON): { format: "thinkkira-design", version: 4, order, pages, start, replies[], keys, bar, menu[], tips[{title,text}] }.
// Gerätebefehle auf Port 287: "ui" → "u|reihenfolge|seitenbits|bausteine|antwort;antwort;…", "ui|…" setzt.
// SPDX-License-Identifier: GPL-3.0-only
import { el, group } from "./form.js";
import { tr } from "./i18n.js";
import { ACTIONS, DEFAULT_KEYS, DEFAULT_MENU_TEXT, HOLD_ROLES, KEY_ROLES, KEY_SLOTS, MENU_MAX_TEXT, checkKeys, keysForDevice, normKeys, cloneMenus, menuToText, parseMenu } from "./menu-model.js";

export const PAGES = ["Start", "Nachrichten", "Navigation", "Karte", "Knoten", "Einstellungen", "Kompass"];
// Reihenfolge auf 7 Seiten bringen: ältere Angaben (6 Ziffern, vor dem Kompass) bekommen den Kompass hinten angehängt
export function normOrder(o) {
  o = String(o ?? "");
  if (o.length === 6 && [...o].sort().join("") === "012345") o += "6";
  else if (!(o.length === 7 && [...o].sort().join("") === "0123456")) return null;
  return o.replace("5", "") + "5"; // Einstellungen immer ganz hinten (ab 0.8.7)
}
const FIXED = [5]; // Einstellungen sind immer an (Start ab 0.8.5 ausblendbar)
export const WIDGETS = {
  c: "Uhr (groß)",
  b: "Akku",
  r: "Akku-Laufzeit (ungefähr, ab 0.8.25)",
  v: "Verbrauch in %/h (ab 0.8.25)",
  t: "Ziel und Entfernung",
  g: "GPS-Status",
  s: "Letztes Signal",
  k: "Knoten online (Anzahl mit K)",
  n: "Ungelesene Nachrichten",
  m: "Funkmodus",
  p: "Position (Koordinaten)",
  l: "Letzte Position (unten mittig, ab 0.8.25)",
  d: "Datum (ab 0.8.25)",
  h: "Höhe (ab 0.8.25)",
  w: "Verbindung WLAN/Bluetooth (ab 0.8.25)",
  a: "Energieprofil (ab 0.8.25)",
  u: "Update verfügbar (nur wenn es eins gibt, ab 0.8.25)",
  e: "Umweltsensor (Temperatur, Feuchte, Druck)",
};
// Bausteine, die Geräte vor 0.8.25 kennen (neue werden für sie weggelassen)
const OLD_WIDGETS = "cbtgsknmpe";
// Einstellungsseite (ab 0.8.25; muss zu setStart in KiraSettings.cpp passen)
export const SET_WIDGETS = {
  f: "Funkmodus",
  l: "Licht",
  t: "Töne",
  b: "Bluetooth",
  w: "WLAN",
  p: "Energieprofil",
  a: "Akku und Laufzeit",
  g: "GPS-Status",
  v: "Version",
  n: "Gerätename",
  u: "Update",
  h: "Hinweis „Lang drücken öffnet das Menü“",
};
export const DEFAULT_SETP = "fltbwh";
const SAMPLE = {
  t: "→ WP03 1,2 km",
  b: "Akku 87%",
  r: "Reicht noch ~31 h",
  v: "Verbrauch 2,8 %/h",
  g: "GPS: Fix, 9 Sat.",
  s: "Signal: -92 dBm (vor 2m)",
  k: "Knoten online: 4",
  n: "Ungelesen: 2",
  m: "Funk: Meshtastic",
  p: "52.3906 N  13.0645 O",
  d: "Sa 05.12.2026",
  h: "Höhe: 42 m",
  w: "WLAN: Zuhause",
  a: "Energie: Tour",
  u: "Update 0.8.26 verfügbar",
  e: "21.4°C 48% 1013 hPa",
};
const SET_SAMPLE = {
  f: "Funk: Meshtastic",
  l: "Licht: immer",
  t: "Töne: aus",
  b: "Bluetooth: an",
  w: "WLAN: aus",
  p: "Energie: Tour",
  a: "Akku 87 %, ~31 h",
  g: "GPS: Fix, 9 Sat.",
  v: "ThinkKira 0.8.25",
  n: "ThinkKira 1a2b",
  u: "Kein Update",
};
// Statuszeile oben: "links|rechts", je Zeichen ein Baustein (muss zu setBar in KiraSettings.cpp passen)
export const BAR_ITEMS = {
  n: "Seitenname",
  f: "Schriftzug „ThinkKira“",
  c: "Uhrzeit (sobald gestellt)",
  B: "Akku-Symbol (Strich = USB angeschlossen)",
  b: "Akku in %",
  g: "GPS-Symbol (voll = Position, hohl = sucht, GPS aus = kein Symbol)",
  w: "WLAN-Symbol (nur wenn verbunden)",
  l: "Bluetooth-Symbol (nur wenn verbunden)",
  m: "Ungelesene Nachrichten (Brief, nur wenn ungelesen)",
  k: "Knoten online",
  r: "Funkmodus (M = Meshtastic, K = Kira-Funk)",
  v: "Live-Standort (Punkt im Ring, nur wenn an, ab 0.8.7)",
};
export const DEFAULT_BAR = "n|mgwlvcB";
// „n“ = von älteren Versionen abgeschnitten, „n|mgwlcB“ = alter Standard ohne Live-Symbol → jeweils neuer Standard
const fixBar = (b) => (!b || b === "n" || b === "n|mgwlcB" ? DEFAULT_BAR : b);
const MAX_BAR = 15;
const splitBar = (b) => {
  const [l, r = ""] = (b ?? DEFAULT_BAR).split("|");
  return [l, r];
};
export function checkBar(b) {
  if (typeof b !== "string" || b.length > MAX_BAR || b.split("|").length > 2 || [...b.replace("|", "")].some((c) => !BAR_ITEMS[c]))
    return "Die Statuszeile ist ungültig.";
  return null;
}
const MAX_REPLIES_LEN = 169;
export const MAX_LEN = 169;
export const DEFAULT_UI = {
  order: "0126345",
  pages: 109, // ab 0.8.5: Nachrichten und Knoten aus
  start: "cbrgl",
  setp: DEFAULT_SETP,
  replies: ["OK", "Ja", "Nein", "Bin unterwegs", "Komme gleich", "Alles gut", "Wo bist du?", "Brauche Hilfe"],
  keys: DEFAULT_KEYS,
  bar: DEFAULT_BAR,
  menus: parseMenu(DEFAULT_MENU_TEXT),
  tips: [],
  saver: { timeout: 0, style: 0, refresh: 0, text: "", image: "", logo: 1 },
};

// Bildschirmschoner und Auffrischen (muss zu KiraSettings.cpp / KiraSaver.h passen)
export const SAVER_TIMEOUTS = ["aus", "nach 1 min", "nach 5 min", "nach 15 min", "nach 30 min"];
export const SAVER_STYLES = ["Uhr", "Logo", "Eigenes Bild", "Bild mit Uhr", "Infos (Uhr, Akku, Nachrichten, GPS, Wecker)", "Eigener Text"];
export const SAVER_LOGO_EXTRA = ["nur Logo", "Uhr", "Uhr und Datum", "Name und Akku"];
// Eine gemeinsame Auswahl wie am Gerät („Schoner: …“): Stil und Logo-Zusatz in einer Liste
export const SAVER_CHOICES = [
  "Uhr (groß, mit Datum)",
  "Logo",
  "Logo + Uhr",
  "Logo + Uhr + Datum",
  "Logo + Name + Akku",
  "Eigenes Bild",
  "Eigenes Bild + Uhr",
  "Infos (Uhr, Akku, Nachrichten, GPS, Wecker)",
  "Eigener Text",
];
export const saverChoice = (sv) => (sv.style === 1 ? 1 + ((sv.logo ?? 1) & 3) : sv.style === 0 ? 0 : Math.min(8, sv.style + 3));
export const setSaverChoice = (sv, c) => {
  if (c >= 1 && c <= 4) {
    sv.style = 1;
    sv.logo = ((sv.logo ?? 1) & 0x10) | (c - 1);
  } else sv.style = c === 0 ? 0 : c - 3;
};
export const REFRESH = ["aus (nie blinken)", "selten (alle 30 Bildwechsel)", "normal (alle 10)", "oft (alle 5)"];
export const SAVER_W = 200;
export const SAVER_BYTES = (200 * 200) / 8;
const cleanSaver = (sv) => ({
  timeout: Math.min(4, Math.max(0, +sv?.timeout || 0)),
  style: Math.min(5, Math.max(0, +sv?.style || 0)),
  refresh: Math.min(3, Math.max(0, sv?.refresh === undefined ? 0 : +sv.refresh || 0)),
  text: String(sv?.text ?? "").replace(/[|\n\r]/g, " ").slice(0, 63),
  image: typeof sv?.image === "string" ? sv.image : "",
  logo: (+sv?.logo || (sv?.logo === undefined ? 1 : 0)) & 0x13, // Bit 0–1 Zusatz, Bit 4 hell auf dunkel
});
// legacy = Gerät vor 0.7.2 (kennt die Logo-Einstellung nicht)
export const saverCommand = (sv, legacy = false) => `ss|${sv.timeout}|${sv.style}|${sv.refresh}|${sv.text}` + (legacy ? "" : `|${sv.logo ?? 1}`);
// Bild (Base64 von 5000 Byte) in Stücken aufs Gerät: sib, sid|offset|base64 …, sie
export function saverImageCommands(b64) {
  if (!b64) return ["six"];
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const cmds = ["sib"];
  for (let off = 0; off < bytes.length; off += 120) cmds.push(`sid|${off}|${btoa(String.fromCharCode(...bytes.subarray(off, off + 120)))}`);
  cmds.push("sie");
  return cmds;
}
// Bilddatei → 200×200, schwarz/weiß (Floyd-Steinberg), als Base64 der 5000 Byte
export function imageToSaver(img, { invert = false, contrast = 0, fit = "cover" } = {}) {
  const c = document.createElement("canvas");
  c.width = c.height = SAVER_W;
  const g = c.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, SAVER_W, SAVER_W);
  const sc = (fit === "cover" ? Math.max : Math.min)(SAVER_W / img.width, SAVER_W / img.height);
  const w = img.width * sc, h = img.height * sc;
  g.drawImage(img, (SAVER_W - w) / 2, (SAVER_W - h) / 2, w, h);
  const px = g.getImageData(0, 0, SAVER_W, SAVER_W).data;
  const lum = new Float32Array(SAVER_W * SAVER_W);
  const k = (259 * (contrast + 255)) / (255 * (259 - contrast));
  for (let i = 0; i < lum.length; i++) {
    let v = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    v = k * (v - 128) + 128;
    lum[i] = invert ? 255 - v : v;
  }
  const out = new Uint8Array(SAVER_BYTES);
  for (let y = 0; y < SAVER_W; y++)
    for (let x = 0; x < SAVER_W; x++) {
      const i = y * SAVER_W + x;
      const old = lum[i];
      const black = old < 128;
      const err = old - (black ? 0 : 255);
      if (black) out[y * 25 + (x >> 3)] |= 0x80 >> (x & 7);
      if (x + 1 < SAVER_W) lum[i + 1] += (err * 7) / 16;
      if (y + 1 < SAVER_W) {
        if (x > 0) lum[i + SAVER_W - 1] += (err * 3) / 16;
        lum[i + SAVER_W] += (err * 5) / 16;
        if (x + 1 < SAVER_W) lum[i + SAVER_W + 1] += err / 16;
      }
    }
  return btoa(String.fromCharCode(...out));
}
export function drawSaverImage(canvas, b64) {
  const g = canvas.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  if (!b64) return;
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const s = canvas.width / SAVER_W;
  g.fillStyle = "#000";
  for (let y = 0; y < SAVER_W; y++) for (let x = 0; x < SAVER_W; x++) if (bytes[y * 25 + (x >> 3)] & (0x80 >> (x & 7))) g.fillRect(x * s, y * s, s, s);
}

// Eigene Tipps, die das Gerät nach jedem Start nacheinander zeigt (muss zu KiraTips.cpp passen)
export const TIPS_MAX = 8;
export const TIP_TITLE_MAX = 40;
export const TIP_TEXT_MAX = 300;
const TIPS_MAX_BYTES = 2000;
const cleanTip = (t) => ({ title: String(t?.title ?? "").replace(/[\r\n]/g, " ").trim(), text: String(t?.text ?? "").replace(/\r/g, "").trim() });
export function tipsToText(tips) {
  return tips.map((t) => "T" + t.title + "\n" + (t.text ? t.text.split("\n").map((l) => "L" + l + "\n").join("") : "")).join("");
}
export function parseTipsText(text) {
  const out = [];
  for (const line of text.split("\n")) {
    if (line[0] === "T") out.push({ title: line.slice(1), text: "" });
    else if (line[0] === "L" && out.length) out.at(-1).text += (out.at(-1).text ? "\n" : "") + line.slice(1);
  }
  return out;
}
export function checkTips(tips) {
  if (!Array.isArray(tips)) return "Die Tipps sind ungültig.";
  if (tips.length > TIPS_MAX) return `Höchstens ${TIPS_MAX} Tipps.`;
  for (const [i, t] of tips.entries()) {
    if (!t.title) return `Tipp ${i + 1} braucht eine Überschrift.`;
    if (t.title.length > TIP_TITLE_MAX) return `Die Überschrift von Tipp ${i + 1} ist zu lang (höchstens ${TIP_TITLE_MAX} Zeichen).`;
    if (t.text.length > TIP_TEXT_MAX) return `Der Text von Tipp ${i + 1} ist zu lang (höchstens ${TIP_TEXT_MAX} Zeichen).`;
  }
  if (new TextEncoder().encode(tipsToText(tips)).length > TIPS_MAX_BYTES) return "Die Tipps sind zusammen zu lang. Bitte kürzen.";
  return null;
}
// Befehle zum Übertragen in Stücken; nie mitten in einem Zeichen trennen
export function tipsCommands(tips) {
  const t = tipsToText(tips.map(cleanTip));
  const cmds = ["tb"];
  for (let i = 0; i < t.length; i += 70) cmds.push("tl|" + t.slice(i, i + 70));
  cmds.push("te");
  return cmds;
}

// "u|…"-Antwort vom Gerät lesen
export function parseUi(fields) {
  const [order, pages, start, replies, keys] = fields;
  const bar = fields.length > 5 ? fields.slice(5).join("|") : undefined; // Statuszeile enthält selbst ein „|“
  const old = String(order ?? "").length === 6; // Gerät vor 0.7.2: Kompass gibt es dort nicht, im Entwurf an lassen
  return {
    order: normOrder(order) ?? DEFAULT_UI.order,
    pages: (+pages & 127) | (old ? 64 : 0),
    start: String(start ?? "").split("/")[0],
    setp: String(start ?? "").includes("/") ? String(start).split("/")[1] : DEFAULT_SETP,
    replies: (replies ?? "").split(";").filter(Boolean),
    keys: normKeys(keys || DEFAULT_KEYS),
    bar: fixBar(bar),
  };
}

// legacy = Gerät vor 0.7.2: nur 6 Seiten (ohne Kompass)
// legacyKeys = Gerät vor 0.7.4 (ohne Doppelklick)
// legacyBar = Gerät vor 0.8.7 (kennt das Live-Symbol „v“ nicht)
// legacyStart = Gerät vor 0.8.25 (keine neuen Startseiten-Bausteine, keine Einstellungsseite)
export function uiCommand(d, legacy = false, legacyKeys = legacy, legacyBar = legacyKeys, legacyStart = legacyBar) {
  const order = legacy ? d.order.replace("6", "") : d.order;
  const start = legacyStart ? [...d.start].filter((w) => OLD_WIDGETS.includes(w)).join("") : d.start + "/" + (d.setp ?? DEFAULT_SETP);
  const pages = (legacy ? d.pages & 63 : d.pages & 127) | 0x20;
  return ["ui", order, String(pages), start, d.replies.join(";"), keysForDevice(d.keys, legacyKeys), legacyBar ? (d.bar ?? DEFAULT_BAR).replace("v", "") : d.bar ?? DEFAULT_BAR].join("|");
}

// Befehle, um das Menü in Stücken zu übertragen (eine Nachricht höchstens ~230 Byte)
export function menuCommands(menus, legacy = false) {
  const t = menuToText(menus, legacy ? 6 : 7);
  const cmds = ["mb"];
  for (let i = 0; i < t.length; i += 200) cmds.push("ml|" + t.slice(i, i + 200));
  cmds.push("me");
  return cmds;
}

export const copy = (u) => ({
  order: u.order,
  pages: u.pages,
  start: u.start === "cbgspt" ? DEFAULT_UI.start : u.start, // alter Standard → neuer (0.8.25)
  setp: u.setp ?? DEFAULT_SETP,
  replies: [...u.replies],
  keys: normKeys(u.keys ?? DEFAULT_KEYS),
  bar: u.bar ?? DEFAULT_BAR,
  menus: cloneMenus(u.menus ?? DEFAULT_UI.menus),
  tips: (u.tips ?? []).map((t) => ({ title: t.title, text: t.text })),
  saver: cleanSaver(u.saver ?? DEFAULT_UI.saver),
});

export function designJson(d) {
  const c = copy(d);
  return {
    format: "thinkkira-design",
    version: 6,
    order: c.order,
    pages: c.pages,
    start: c.start,
    setp: c.setp,
    replies: c.replies,
    keys: c.keys,
    bar: c.bar,
    menu: menuToText(c.menus).split("\n").filter(Boolean),
    tips: c.tips.map(cleanTip),
    saver: c.saver,
  };
}

export function exportDesign(d, name = "thinkkira-design.json") {
  const json = JSON.stringify(designJson(d), null, 2);
  const a = el("a", { href: URL.createObjectURL(new Blob([json], { type: "application/json" })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Prüft eine Design-Datei; wirft einen Fehler mit deutschem Text, wenn sie nicht passt
export function parseDesign(text) {
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error("Die Datei ist keine gültige Design-Datei (kein JSON).");
  }
  if (j?.format !== "thinkkira-design") throw new Error("Das ist keine ThinkKira-Design-Datei.");
  const order = normOrder(j.order);
  if (!order) throw new Error("Die Seiten-Reihenfolge in der Datei ist ungültig.");
  const oldOrder = String(j.order).length === 6;
  const start = String(j.start ?? "");
  if (start.length > 20 || [...start].some((w) => !WIDGETS[w])) throw new Error("Die Startseiten-Bausteine in der Datei sind ungültig.");
  const setp = j.setp === undefined ? DEFAULT_SETP : String(j.setp);
  if (setp.length > 12 || [...setp].some((w) => !SET_WIDGETS[w])) throw new Error("Die Bausteine der Einstellungsseite in der Datei sind ungültig.");
  const replies = (Array.isArray(j.replies) ? j.replies : []).map((r) => String(r).replace(/[;|\n]/g, "").trim()).filter(Boolean);
  if (!replies.length || replies.join(";").length > MAX_REPLIES_LEN) throw new Error("Die Schnellantworten in der Datei fehlen oder sind zu lang.");
  const keys = normKeys(j.keys ?? DEFAULT_KEYS);
  const kErr = checkKeys(keys);
  if (kErr) throw new Error(kErr);
  const menus = j.menu ? parseMenu(Array.isArray(j.menu) ? j.menu.join("\n") : j.menu) : parseMenu(DEFAULT_MENU_TEXT);
  const bar = fixBar(j.bar);
  const bErr = checkBar(bar);
  if (bErr) throw new Error(bErr);
  // Tipps gibt es erst ab Version 4; fehlen sie, bleiben die Tipps im Gerät unverändert (tips: undefined)
  const tips = Array.isArray(j.tips) ? j.tips.map(cleanTip) : undefined;
  if (tips) {
    const tErr = checkTips(tips);
    if (tErr) throw new Error(tErr);
  }
  // Bildschirmschoner gibt es erst ab Version 5
  const saver = j.saver ? cleanSaver(j.saver) : undefined;
  if (saver?.image && atob(saver.image).length !== SAVER_BYTES) throw new Error("Das Bild des Bildschirmschoners in der Datei ist ungültig.");
  return { order, pages: (+j.pages & 127) | 0x20 | (oldOrder ? 64 : 0), start, setp, replies, keys, bar, menus, tips, saver };
}

export function pickFile(accept = ".json,application/json") {
  return new Promise((res) => {
    const inp = el("input", { type: "file", accept });
    inp.addEventListener("change", () => res(inp.files[0] ?? null));
    inp.click();
  });
}

// Prüft vor dem Übertragen/Exportieren; gibt einen Fehlertext oder null zurück
export function checkDesign(d) {
  d.replies = d.replies.map((x) => x.trim()).filter(Boolean);
  if (!d.replies.length) return "Mindestens eine Schnellantwort wird gebraucht.";
  if (d.replies.join(";").length > MAX_REPLIES_LEN) return "Die Schnellantworten sind zusammen zu lang. Bitte kürzen.";
  const kErr = checkKeys(d.keys);
  if (kErr) return kErr;
  const bErr = checkBar(d.bar ?? DEFAULT_BAR);
  if (bErr) return bErr;
  if (!d.menus[5].length) return "Das Menü der Einstellungen darf nicht leer sein.";
  if (d.menus.some((m) => m.some((e) => e.sub && !e.sub.length))) return "Ein Untermenü ist leer. Bitte Einträge hinzufügen oder es löschen.";
  if (menuToText(d.menus).length > MENU_MAX_TEXT) return "Die Menüs sind zu groß. Bitte Einträge entfernen.";
  d.tips = (d.tips ?? []).map(cleanTip);
  return checkTips(d.tips);
}
const move = (arr, i, dir) => {
  const j = i + dir;
  if (j < 0 || j >= arr.length) return arr;
  const a = [...arr];
  [a[i], a[j]] = [a[j], a[i]];
  return a;
};
const smallBtn = (ic, title, onclick, disabled) =>
  el("button", { type: "button", class: "btn btn-sm btn-outline-secondary", title, "aria-label": title, onclick, disabled: disabled ? "" : null }, el("i", { class: "fas " + ic }));

// Vorschau der Startseite + Seitenpunkte, so wie das Gerät sie zeichnet (vereinfacht)
function shownLabel(e) {
  if (e.sub) return e.label || "Untermenü";
  return e.label || ACTIONS[e.action][1];
}

export function drawPreview(canvas, d, pageIdx, menu) {
  const s = 2; // 200×200 doppelt groß
  const c = canvas.getContext("2d");
  if (!c.tkTr) { // Vorschau in der Sprache der Seite (wie das Gerät)
    const ft = c.fillText.bind(c), mt = c.measureText.bind(c);
    c.fillText = (t, ...a) => ft(tr(String(t)), ...a);
    c.measureText = (t) => mt(tr(String(t)));
    c.tkTr = true;
  }
  c.setTransform(s, 0, 0, s, 0, 0);
  c.fillStyle = "#fff";
  c.fillRect(0, 0, 200, 200);
  c.fillStyle = "#000";
  c.strokeStyle = "#000";
  c.lineWidth = 1;
  c.textBaseline = "top";
  const page = +d.order[pageIdx];
  c.font = "9px sans-serif";
  drawBar(c, d.bar ?? DEFAULT_BAR, page === 0 ? "ThinkKira" : PAGES[page]);
  c.beginPath();
  c.moveTo(0, 14.5);
  c.lineTo(200, 14.5);
  c.stroke();
  let y = 20;
  if (menu) {
    const items = d.menus[page];
    c.font = "13px sans-serif";
    c.textBaseline = "middle";
    items.slice(0, 8).forEach((e, i) => {
      const yy = 16 + i * 22;
      if (i === 0) {
        c.fillRect(0, yy, 200, 22);
        c.fillStyle = "#fff";
      }
      c.fillText(shownLabel(e) + (e.sub ? "  ›" : ""), 6, yy + 11);
      c.fillStyle = "#000";
    });
    if (!items.length) c.fillText("(kein Menü)", 6, 30);
    return;
  }
  if (page === 0) {
    for (const w of d.start) {
      if (y > 184) break;
      if (w === "l") {
        // letzte Position: unten mittig
        c.font = "10px sans-serif";
        c.textAlign = "center";
        c.fillText("52.39061 N  13.06452 O", 100, 160);
        c.fillText("Letzte Position: vor 3m", 100, 173);
        c.textAlign = "left";
        continue;
      }
      if (w === "c") {
        c.font = "bold 34px sans-serif";
        c.textAlign = "center";
        c.fillText("12:34", 100, y);
        c.textAlign = "left";
        y += 42;
        continue;
      }
      c.font = "13px sans-serif";
      c.fillText(SAMPLE[w] ?? "", 4, y);
      y += 18;
    }
  } else if (page === 5) {
    for (const w of d.setp ?? DEFAULT_SETP) {
      if (y > 184) break;
      if (w === "h") {
        c.font = "10px sans-serif";
        c.fillText("Lang drücken öffnet das Menü.", 4, y + 2);
        y += 26;
        continue;
      }
      c.font = "13px sans-serif";
      c.fillText(SET_SAMPLE[w] ?? "", 4, y);
      y += 19;
    }
  } else if (page === 6) {
    // Kompass: Rose mit Laufrichtung oben (Beispiel: 30°)
    const cx = 100, cy = 92, r = 62, up = 30;
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.lineWidth = 2;
    c.stroke();
    c.lineWidth = 1;
    for (let d2 = 0; d2 < 360; d2 += 15) {
      const a = ((d2 - up) * Math.PI) / 180, l = d2 % 45 ? 5 : 10;
      c.beginPath();
      c.moveTo(cx + (r - 1) * Math.sin(a), cy - (r - 1) * Math.cos(a));
      c.lineTo(cx + (r - l) * Math.sin(a), cy - (r - l) * Math.cos(a));
      c.stroke();
    }
    c.textAlign = "center";
    c.textBaseline = "middle";
    ["N", "O", "S", "W"].forEach((t, i) => {
      const a = ((i * 90 - up) * Math.PI) / 180;
      c.font = i ? "12px sans-serif" : "bold 16px sans-serif";
      c.fillText(t, cx + (r - 20) * Math.sin(a), cy - (r - 20) * Math.cos(a));
    });
    c.beginPath();
    c.moveTo(cx - 7, cy - r - 9);
    c.lineTo(cx + 7, cy - r - 9);
    c.lineTo(cx, cy - r + 2);
    c.fill();
    c.font = "bold 20px sans-serif";
    c.fillText("30°", cx, cy - 6);
    c.font = "13px sans-serif";
    c.fillText("NO", cx, cy + 14);
    c.font = "10px sans-serif";
    c.fillText("4,2 km/h  ·  Richtung aus GPS", cx, cy + r + 14);
    c.textAlign = "left";
    c.textBaseline = "top";
  } else {
    c.font = "13px sans-serif";
    c.textAlign = "center";
    c.fillText(PAGES[page], 100, 90);
    c.font = "10px sans-serif";
    c.fillText("(Inhalt wie auf dem Gerät)", 100, 108);
    c.textAlign = "left";
  }
  // Seitenpunkte in der eingestellten Reihenfolge
  const on = [...d.order].map(Number).filter((p) => d.pages & (1 << p) || FIXED.includes(p));
  let x = 100 - ((on.length - 1) * 12) / 2;
  for (const p of on) {
    c.beginPath();
    c.arc(x, 194, 3, 0, Math.PI * 2);
    p === page ? c.fill() : c.stroke();
    x += 12;
  }
}

// Statuszeile wie auf dem Gerät (Beispielwerte: GPS mit Position, WLAN verbunden, Bluetooth an, 2 ungelesen)
function drawBar(c, bar, title) {
  const [left, right] = splitBar(bar);
  const item = (ch, x, fromRight) => {
    const L = (w) => (fromRight ? x - w : x);
    const text = (t) => {
      const w = c.measureText(t).width;
      c.fillText(t, L(w), 3);
      return w;
    };
    const cy = 7;
    switch (ch) {
      case "n":
        return text(title);
      case "f":
        return text("ThinkKira");
      case "c":
        return text("12:34");
      case "b":
        return text("87%");
      case "k":
        return text("4K");
      case "r":
        return text("M");
      case "v": {
        const l = L(9);
        c.beginPath();
        c.arc(l + 4.5, cy, 4, 0, Math.PI * 2);
        c.stroke();
        c.beginPath();
        c.arc(l + 4.5, cy, 2, 0, Math.PI * 2);
        c.fill();
        return 9;
      }
      case "B": {
        const l = L(16);
        c.strokeRect(l + 0.5, cy - 3.5, 13, 7);
        c.fillRect(l + 14, cy - 1.5, 2, 3);
        c.fillRect(l + 2, cy - 1.5, 9, 4);
        return 16;
      }
      case "g": {
        const l = L(7);
        c.beginPath();
        c.arc(l + 3.5, cy - 1.5, 3, 0, Math.PI * 2);
        c.fill();
        c.beginPath();
        c.moveTo(l + 0.5, cy);
        c.lineTo(l + 6.5, cy);
        c.lineTo(l + 3.5, cy + 5.5);
        c.fill();
        return 7;
      }
      case "w": {
        const l = L(10);
        for (let i = 0; i < 3; i++) c.fillRect(l + i * 4, cy + 5 - (4 + 3 * i), 2, 4 + 3 * i);
        return 10;
      }
      case "l": {
        const l = L(7),
          m = l + 3.5,
          t = cy - 5;
        c.beginPath();
        c.moveTo(m, t);
        c.lineTo(m, t + 10);
        c.lineTo(m + 3, t + 7);
        c.lineTo(l, t + 3);
        c.moveTo(m, t);
        c.lineTo(m + 3, t + 3);
        c.lineTo(l, t + 7);
        c.stroke();
        return 7;
      }
      case "m": {
        const l = L(10 + 2 + c.measureText("2").width);
        c.strokeRect(l + 0.5, cy - 3.5, 9, 7);
        c.beginPath();
        c.moveTo(l + 0.5, cy - 3.5);
        c.lineTo(l + 5, cy);
        c.lineTo(l + 9.5, cy - 3.5);
        c.stroke();
        c.fillText("2", l + 12, 3);
        return 12 + c.measureText("2").width;
      }
    }
    return 0;
  };
  let x = 2;
  for (const ch of left) x += item(ch, x, false) + 4;
  let r = 198;
  for (const ch of [...right].reverse()) r -= item(ch, r, true) + 4;
}

// Baut die Designer-Ansicht. v: { d (Entwurf, wird direkt geändert), preview (Seitenindex), changed(), setPreview(i),
// hint(text), actions: [Elemente unter der Vorschau] }
// Bildquelle und Umwandlungs-Optionen bleiben über Neuzeichnen hinweg erhalten
const saverOpt = { invert: false, contrast: 0, fit: "cover" };
let saverSrc = null;

export function designerView(v) {
  const { d, changed, hint } = v;
  const state = { uiPreview: v.preview };
  // --- Seiten
  const pageRows = [...d.order].map((ch, i) => {
    const p = +ch;
    const fixed = FIXED.includes(p);
    const sw = el("input", { type: "checkbox", class: "form-check-input", role: "switch", id: "tk-pg" + p });
    sw.checked = fixed || !!(d.pages & (1 << p));
    sw.disabled = fixed;
    sw.addEventListener("change", () => {
      d.pages ^= 1 << p;
      changed();
    });
    return el(
      "li",
      { class: "list-group-item d-flex align-items-center gap-2 py-1" + (i === state.uiPreview ? " active" : "") },
      el("span", { class: "badge text-bg-secondary" }, String(i + 1)),
      el(
        "div",
        { class: "form-check form-switch mb-0 flex-grow-1" },
        sw,
        el("label", { class: "form-check-label", for: "tk-pg" + p }, PAGES[p] + " "),
        el("span", { class: "badge " + (fixed || d.pages & (1 << p) ? "text-bg-success" : "text-bg-secondary") }, fixed ? "immer an" : d.pages & (1 << p) ? "an" : "aus"),
      ),
      smallBtn("fa-eye", "Vorschau", () => v.setPreview(i)),
      smallBtn("fa-arrow-up", "Nach oben", () => {
        d.order = move([...d.order], i, -1).join("");
        changed();
      }, i === 0 || p === 5),
      smallBtn("fa-arrow-down", "Nach unten", () => {
        d.order = move([...d.order], i, 1).join("");
        changed();
      }, i >= d.order.length - 2 || p === 5),
    );
  });
  const pagesBox = group(
    "Seiten & Reihenfolge",
    hint("Mit „Weiter“ blätterst du in dieser Reihenfolge, mit „Zurück“ rückwärts (Tasten siehe unten). Mit dem Schalter vor jeder Seite schaltest du sie an oder aus. Einstellungen bleiben immer ganz hinten."),
    el("ul", { class: "list-group mb-0" }, ...pageRows),
  );

  // --- Startseite und Einstellungsseite: Bausteine von oben nach unten
  const widgetBox = (key, names, title, help, max) => {
    const cur = d[key] ?? "";
    const rows = [...cur].map((w, i) =>
      el(
        "li",
        { class: "list-group-item d-flex align-items-center gap-2 py-1" },
        el("span", { class: "flex-grow-1" }, names[w]),
        smallBtn("fa-arrow-up", "Nach oben", () => {
          d[key] = move([...cur], i, -1).join("");
          changed();
        }, i === 0),
        smallBtn("fa-arrow-down", "Nach unten", () => {
          d[key] = move([...cur], i, 1).join("");
          changed();
        }, i === cur.length - 1),
        smallBtn("fa-trash", "Entfernen", () => {
          d[key] = cur.slice(0, i) + cur.slice(i + 1);
          changed();
        }),
      ),
    );
    const unused = Object.keys(names).filter((w) => !cur.includes(w));
    const add = el("select", { class: "form-select form-select-sm", "aria-label": "Baustein hinzufügen" }, el("option", { value: "" }, "Baustein hinzufügen …"), ...unused.map((w) => el("option", { value: w }, names[w])));
    add.addEventListener("change", () => {
      if (!add.value) return;
      d[key] = cur + add.value;
      changed();
    });
    return group(
      title,
      hint(help),
      el("ul", { class: "list-group mb-2" }, ...(rows.length ? rows : [el("li", { class: "list-group-item text-muted" }, "Keine Bausteine")])),
      unused.length && cur.length < max ? add : null,
    );
  };
  const startBox = widgetBox("start", WIDGETS, "Startseite", "Was auf der Startseite steht, von oben nach unten. „Letzte Position“ steht immer unten mittig. Was nicht mehr auf den Bildschirm passt, wird weggelassen.", 20);
  const setBox = widgetBox("setp", SET_WIDGETS, "Einstellungsseite (ab 0.8.25)", "Was auf der Seite „Einstellungen“ steht, von oben nach unten. Das Menü (lang drücken) bleibt gleich.", 12);

  // --- Statuszeile
  const [bl, br] = splitBar(d.bar);
  const setBar = (l, r) => {
    d.bar = l + "|" + r;
    changed();
  };
  const barRows = (side) => {
    const str = side === 0 ? bl : br;
    const put = (s2) => (side === 0 ? setBar(s2, br) : setBar(bl, s2));
    return [...str].map((ch, i) =>
      el(
        "li",
        { class: "list-group-item d-flex align-items-center gap-2 py-1" },
        el("span", { class: "flex-grow-1" }, BAR_ITEMS[ch]),
        smallBtn("fa-arrow-up", "Nach vorne", () => put(move([...str], i, -1).join("")), i === 0),
        smallBtn("fa-arrow-down", "Nach hinten", () => put(move([...str], i, 1).join("")), i === str.length - 1),
        smallBtn("fa-exchange-alt", side === 0 ? "Nach rechts" : "Nach links", () =>
          side === 0 ? setBar(bl.slice(0, i) + bl.slice(i + 1), ch + br) : setBar(bl + ch, br.slice(0, i) + br.slice(i + 1)),
        ),
        smallBtn("fa-trash", "Entfernen", () => put(str.slice(0, i) + str.slice(i + 1))),
      ),
    );
  };
  const barUnused = Object.keys(BAR_ITEMS).filter((ch) => !d.bar.includes(ch));
  const barAdd = el(
    "select",
    { class: "form-select form-select-sm", "aria-label": "Statuszeile: hinzufügen" },
    el("option", { value: "" }, "Hinzufügen (rechts) …"),
    ...barUnused.map((ch) => el("option", { value: ch }, BAR_ITEMS[ch])),
  );
  barAdd.addEventListener("change", () => {
    if (!barAdd.value) return;
    setBar(bl, br + barAdd.value);
  });
  const emptyRow = el("li", { class: "list-group-item text-muted py-1" }, "leer");
  const barBox = group(
    "Statuszeile oben",
    hint("Steht auf jeder Seite ganz oben. WLAN- und Bluetooth-Symbol erscheinen nur, solange eine Verbindung besteht."),
    el("div", { class: "small fw-semibold mb-1" }, "Links"),
    el("ul", { class: "list-group mb-2" }, ...(bl ? barRows(0) : [emptyRow.cloneNode(true)])),
    el("div", { class: "small fw-semibold mb-1" }, "Rechts"),
    el("ul", { class: "list-group mb-2" }, ...(br ? barRows(1) : [emptyRow.cloneNode(true)])),
    barUnused.length && d.bar.length < MAX_BAR ? barAdd : null,
    el("div", {}, smallBtn("fa-undo", "Standard", () => ((d.bar = DEFAULT_BAR), changed()))),
  );

  // --- Schnellantworten
  const total = () => d.replies.join(";").length;
  const counter = el("div", { class: "form-text" });
  const updCounter = () => {
    const n = total();
    counter.textContent = n + " von " + MAX_REPLIES_LEN + " Zeichen";
    counter.className = "form-text" + (n > MAX_REPLIES_LEN ? " text-danger" : "");
  };
  updCounter();
  const replyRows = d.replies.map((r, i) => {
    const inp = el("input", { type: "text", class: "form-control form-control-sm", value: r, maxlength: "40", "aria-label": "Schnellantwort " + (i + 1) });
    inp.addEventListener("input", () => {
      d.replies[i] = inp.value.replace(/[;|]/g, "");
      v.typed?.();
      updCounter();
    });
    return el(
      "div",
      { class: "input-group input-group-sm mb-1" },
      inp,
      smallBtn("fa-arrow-up", "Nach oben", () => {
        d.replies = move(d.replies, i, -1);
        changed();
      }, i === 0),
      smallBtn("fa-arrow-down", "Nach unten", () => {
        d.replies = move(d.replies, i, 1);
        changed();
      }, i === d.replies.length - 1),
      smallBtn("fa-trash", "Löschen", () => {
        d.replies.splice(i, 1);
        changed();
      }),
    );
  });
  const repliesBox = group(
    "Schnellantworten",
    hint("Erscheinen auf dem Gerät unter Nachrichten → Antworten. Zeichen ; und | sind nicht erlaubt."),
    ...replyRows,
    counter,
    d.replies.length < 12
      ? el(
          "button",
          {
            type: "button",
            class: "btn btn-sm btn-outline-secondary mt-2",
            onclick: () => {
              d.replies.push("Neue Antwort");
              changed();
            },
          },
          el("i", { class: "fas fa-plus me-1" }),
          "Antwort hinzufügen",
        )
      : null,
  );

  // --- Menüs (je Seite, 2 Ebenen)
  const mp = +d.order[state.uiPreview]; // Seite, deren Menü bearbeitet wird = Seite in der Vorschau
  const list = d.menus[mp];
  const actionSelect = (value, onchange, label) => {
    const sel = el("select", { class: "form-select form-select-sm", "aria-label": label });
    for (const [id, [name]] of Object.entries(ACTIONS)) sel.append(el("option", { value: id }, name));
    sel.value = value;
    sel.addEventListener("change", () => onchange(sel.value));
    return sel;
  };
  const labelInput = (e, placeholder, label) => {
    const inp = el("input", { type: "text", class: "form-control form-control-sm", value: e.label ?? "", placeholder, maxlength: "28", "aria-label": label });
    inp.addEventListener("input", () => {
      e.label = inp.value.replace(/[|\n]/g, "");
      v.typed?.();
    });
    return inp;
  };
  const entryRow = (arr, i, level) => {
    const e = arr[i];
    const ctrls = [
      smallBtn("fa-arrow-up", "Nach oben", () => {
        arr.splice(i - 1, 0, ...arr.splice(i, 1));
        changed();
      }, i === 0),
      smallBtn("fa-arrow-down", "Nach unten", () => {
        arr.splice(i + 1, 0, ...arr.splice(i, 1));
        changed();
      }, i === arr.length - 1),
      smallBtn("fa-trash", "Löschen", () => {
        arr.splice(i, 1);
        changed();
      }),
    ];
    if (e.sub) {
      return el(
        "li",
        { class: "list-group-item py-2" },
        el("div", { class: "input-group input-group-sm mb-2" }, el("span", { class: "input-group-text" }, el("i", { class: "fas fa-folder" })), labelInput(e, "Untermenü", "Name des Untermenüs"), ...ctrls),
        el("ul", { class: "list-group ms-4" }, ...e.sub.map((_, j) => entryRow(e.sub, j, 2))),
        addControls(e.sub, 2),
      );
    }
    const def = ACTIONS[e.action][1];
    return el(
      "li",
      { class: "list-group-item py-1" },
      el(
        "div",
        { class: "input-group input-group-sm" },
        labelInput(e, def === e.action ? ACTIONS[e.action][0] : def + " (automatisch)", "Text des Eintrags"),
        actionSelect(e.action, (a) => {
          e.action = a;
          changed();
        }, "Aktion"),
        ...ctrls,
      ),
    );
  };
  function addControls(arr, level) {
    const kids = [
      el(
        "button",
        { type: "button", class: "btn btn-sm btn-outline-secondary me-2 mt-1", onclick: () => {
          arr.push({ action: "pos.send", label: "" });
          changed();
        } },
        el("i", { class: "fas fa-plus me-1" }),
        "Eintrag",
      ),
    ];
    if (level === 1)
      kids.push(
        el(
          "button",
          { type: "button", class: "btn btn-sm btn-outline-secondary mt-1", onclick: () => {
            arr.push({ label: "Neues Untermenü", sub: [{ action: "sys.info", label: "" }] });
            changed();
          } },
          el("i", { class: "fas fa-folder-plus me-1" }),
          "Untermenü",
        ),
      );
    return el("div", { class: level === 2 ? "ms-4" : "" }, ...kids);
  }
  const menuBox = group(
    "Menü der Seite „" + PAGES[mp] + "“",
    hint("Gilt für die Seite in der Vorschau (Auge-Symbol links wählt die Seite). Leerer Text = Standardtext; Schalter zeigen dann automatisch ihren Zustand. Höchstens 2 Ebenen."),
    el("ul", { class: "list-group mb-2" }, ...(list.length ? list.map((_, i) => entryRow(list, i, 1)) : [el("li", { class: "list-group-item text-muted" }, "Kein Menü – langes Drücken zeigt dann einen Hinweis")])),
    addControls(list, 1),
    el(
      "button",
      {
        type: "button",
        class: "btn btn-sm btn-outline-secondary mt-1",
        title: "Menü dieser Seite auf den Standard zurücksetzen",
        onclick: () => {
          d.menus[mp] = cloneMenus(parseMenu(DEFAULT_MENU_TEXT))[mp];
          changed();
        },
      },
      el("i", { class: "fas fa-undo me-1" }),
      "Standard für diese Seite",
    ),
    list.some((e) => e.action === "nav.goto")
      ? hint("„Navigieren zu …“ ist eine feste Liste vom Gerät und lässt sich nicht bearbeiten. Für eine eigene Auswahl ein Untermenü anlegen und dort z. B. „Navigieren zu Wegpunkt …“, „… Knoten …“ und „Route …“ eintragen (ab 0.7.9), oder „Standard für diese Seite“ drücken.")
      : null,
  );

  // --- Tasten
  const keyRows = KEY_SLOTS.map((name, i) => {
    const roles = i === 4 || i === 5 ? HOLD_ROLES : KEY_ROLES;
    const sel = el("select", { class: "form-select form-select-sm", id: "tk-key" + i });
    for (const [c, t] of Object.entries(roles)) sel.append(el("option", { value: c }, t));
    sel.value = d.keys[i];
    sel.addEventListener("change", () => {
      d.keys = d.keys.slice(0, i) + sel.value + d.keys.slice(i + 1);
      changed();
    });
    return el("div", { class: "row g-2 align-items-center mb-1" }, el("label", { class: "col-6 col-form-label col-form-label-sm", for: "tk-key" + i }, name), el("div", { class: "col-6" }, sel));
  });
  const kErr = checkKeys(d.keys);
  const keysBox = group(
    "Tasten",
    hint("Auf den Seiten und in den Menüs gleich: Weiter = nächste Seite bzw. nächster Eintrag, Zurück = vorige Seite bzw. eine Ebene zurück. Ist ein Doppelklick belegt, wartet das Gerät nach einem kurzen Druck einen Moment auf den zweiten (ab ThinkKira 0.7.4)."),
    ...keyRows,
    kErr ? el("div", { class: "alert alert-danger py-1 px-2 mt-2 mb-0 small" }, kErr) : null,
  );

  // --- Eigene Tipps nach dem Start
  d.tips ??= [];
  const tipRows = d.tips.map((t, i) => {
    const title = el("input", { type: "text", class: "form-control form-control-sm mb-1", value: t.title, maxlength: String(TIP_TITLE_MAX), placeholder: "Überschrift", "aria-label": `Tipp ${i + 1}: Überschrift` });
    title.addEventListener("input", () => {
      t.title = title.value.replace(/[\r\n]/g, " ");
      v.typed?.();
    });
    const text = el("textarea", { class: "form-control form-control-sm", rows: "3", maxlength: String(TIP_TEXT_MAX), placeholder: "Text (Zeilenumbrüche erlaubt)", "aria-label": `Tipp ${i + 1}: Text` });
    text.value = t.text;
    text.addEventListener("input", () => {
      t.text = text.value;
      v.typed?.();
    });
    return el(
      "li",
      { class: "list-group-item px-0" },
      el(
        "div",
        { class: "d-flex align-items-center gap-1 mb-1" },
        el("span", { class: "badge text-bg-secondary me-auto" }, "Tipp " + (i + 1)),
        smallBtn("fa-arrow-up", "Nach oben", () => {
          d.tips = move(d.tips, i, -1);
          changed();
        }, i === 0),
        smallBtn("fa-arrow-down", "Nach unten", () => {
          d.tips = move(d.tips, i, 1);
          changed();
        }, i === d.tips.length - 1),
        smallBtn("fa-trash", "Löschen", () => {
          d.tips.splice(i, 1);
          changed();
        }),
      ),
      title,
      text,
    );
  });
  const tipsBox = group(
    "Tipps nach dem Start",
    hint("Das Gerät zeigt diese Tipps nach jedem Start nacheinander an, weiter mit einer Taste. Ohne Tipps startet es direkt. Die Meshtastic-Tipps sind entfernt."),
    tipRows.length ? el("ul", { class: "list-group list-group-flush" }, ...tipRows) : el("div", { class: "small text-muted" }, "Keine Tipps angelegt."),
    d.tips.length < TIPS_MAX
      ? el(
          "button",
          {
            type: "button",
            class: "btn btn-sm btn-outline-secondary mt-2",
            onclick: () => {
              d.tips.push({ title: "Neuer Tipp", text: "" });
              changed();
            },
          },
          el("i", { class: "fas fa-plus me-1" }),
          "Tipp hinzufügen",
        )
      : null,
  );

  // --- Bildschirm & Bildschirmschoner
  const sv = d.saver;
  const sel = (id, label, opts, val, set) => {
    const x = el("select", { id, class: "form-select form-select-sm" }, ...opts.map((o, i) => el("option", { value: String(i) }, o)));
    x.value = String(val);
    x.addEventListener("change", () => {
      set(+x.value);
      changed();
    });
    return el("div", { class: "mb-2" }, el("label", { class: "form-label small mb-1", for: id }, label), x);
  };
  const svText = el("input", { id: "tk-sv-text", type: "text", class: "form-control form-control-sm", maxlength: "63", value: sv.text, placeholder: "z. B. Gehört Sven; Tel. 0170 …" });
  svText.addEventListener("input", () => {
    sv.text = svText.value.replace(/[|\n\r]/g, " ");
    v.typed();
  });
  const svCanvas = el("canvas", { width: "200", height: "200", class: "border rounded d-block mb-2", "aria-label": "Bild des Bildschirmschoners" });
  drawSaverImage(svCanvas, sv.image);
  const opt = saverOpt;
  const loadImage = async () => {
    const f = await pickFile("image/*");
    if (!f) return;
    const img = new Image();
    img.src = URL.createObjectURL(f);
    await img.decode();
    saverSrc = img;
    sv.image = imageToSaver(img, opt);
    sv.removed = false;
    changed();
  };
  const reconvert = () => {
    if (saverSrc) {
      sv.image = imageToSaver(saverSrc, opt);
      changed();
    }
  };
  const inv = el("input", { type: "checkbox", class: "form-check-input", id: "tk-sv-inv" });
  inv.checked = opt.invert;
  inv.addEventListener("change", () => {
    opt.invert = inv.checked;
    reconvert();
  });
  const con = el("input", { type: "range", class: "form-range", id: "tk-sv-con", min: "-120", max: "120", step: "10", value: String(opt.contrast) });
  con.addEventListener("change", () => {
    opt.contrast = +con.value;
    reconvert();
  });
  const saverBox = group(
    "Bildschirm & Bildschirmschoner",
    sel("tk-sv-ref", "Volles Auffrischen (kurzes Schwarz-Weiß-Blinken gegen Schlieren)", REFRESH, sv.refresh, (x) => (sv.refresh = x)),
    sel("tk-sv-to", "Bildschirmschoner", SAVER_TIMEOUTS, sv.timeout, (x) => (sv.timeout = x)),
    sel("tk-sv-st", "Was der Schoner zeigt", SAVER_CHOICES, saverChoice(sv), (x) => setSaverChoice(sv, x)),
    sel("tk-sv-li", "Schoner hell oder dunkel", ["hell (schwarz auf weiß)", "dunkel (weiß auf schwarz)"], (sv.logo ?? 1) & 0x10 ? 1 : 0, (x) => (sv.logo = ((sv.logo ?? 1) & 3) | (x ? 0x10 : 0))),
    hint("E-Paper leuchtet nicht selbst und lässt sich nicht dimmen; „dunkel“ zeigt den Schoner mit schwarzem Hintergrund. Das Bild bleibt auch ohne Strom stehen, der Schoner braucht also keinen Akku."),
    el("div", { class: "mb-2" }, el("label", { class: "form-label small mb-1", for: "tk-sv-text" }, "Eigener Text (für „Eigener Text“, ; = neue Zeile)"), svText),
    el("div", { class: "small fw-bold mb-1" }, "Eigenes Bild (200 × 200, schwarz/weiß)"),
    svCanvas,
    el(
      "div",
      { class: "d-flex flex-wrap gap-2 align-items-center mb-1" },
      el("button", { type: "button", class: "btn btn-sm btn-outline-secondary", onclick: loadImage }, el("i", { class: "fas fa-image me-1" }), sv.image ? "Anderes Bild" : "Bild wählen"),
      sv.image
        ? el(
            "button",
            {
              type: "button",
              class: "btn btn-sm btn-outline-danger",
              onclick: () => {
                sv.image = "";
                sv.removed = true;
                saverSrc = null;
                changed();
              },
            },
            el("i", { class: "fas fa-trash me-1" }),
            "Bild entfernen",
          )
        : null,
      el("div", { class: "form-check mb-0" }, inv, el("label", { class: "form-check-label small", for: "tk-sv-inv" }, "Umkehren")),
    ),
    saverSrc ? el("div", {}, el("label", { class: "form-label small mb-0", for: "tk-sv-con" }, "Kontrast"), con) : null,
    hint("Jede Taste beendet den Bildschirmschoner. Am Gerät: Einstellungen → Anzeige & Töne."),
  );

  // --- Vorschau + Speichern
  const canvas = el("canvas", { width: "400", height: "400", class: "border rounded d-block mx-auto mw-100", "aria-label": "Vorschau des Bildschirms" });
  drawPreview(canvas, d, state.uiPreview, v.previewMenu);
  const previewBox = group(
    "Vorschau",
    canvas,
    el("div", { class: "form-text text-center mb-2" }, "Seite " + (state.uiPreview + 1) + ": " + PAGES[+d.order[state.uiPreview]] + (v.previewMenu ? " – Menü" : " – Beispielwerte")),
    el(
      "div",
      { class: "btn-group btn-group-sm d-flex mb-1", role: "group" },
      el("button", { type: "button", class: "btn " + (v.previewMenu ? "btn-outline-secondary" : "btn-secondary"), onclick: () => v.setPreviewMenu(false) }, "Seite"),
      el("button", { type: "button", class: "btn " + (v.previewMenu ? "btn-secondary" : "btn-outline-secondary"), onclick: () => v.setPreviewMenu(true) }, "Menü"),
    ),
    ...(v.actions ?? []),
  );

  return el(
    "div",
    {},
    el("div", { class: "row g-3 mb-3" }, el("div", { class: "col-lg-6" }, pagesBox), el("div", { class: "col-lg-6" }, previewBox)),
    el("div", { class: "row g-3 mb-3" }, el("div", { class: "col-lg-6" }, menuBox), el("div", { class: "col-lg-6" }, keysBox)),
    el("div", { class: "row g-3 mb-3" }, el("div", { class: "col-lg-6" }, startBox), el("div", { class: "col-lg-6" }, barBox)),
    el("div", { class: "row g-3 mb-3" }, el("div", { class: "col-lg-6" }, setBox)),
    el("div", { class: "row g-3 mb-3" }, el("div", { class: "col-lg-6" }, repliesBox), el("div", { class: "col-lg-6" }, tipsBox)),
    el("div", { class: "row g-3 mb-3" }, el("div", { class: "col-lg-6" }, saverBox)),
  );
}
