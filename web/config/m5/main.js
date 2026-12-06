// ThinkKira Konfigurator
// Verbindet sich per USB (Web Serial) oder Bluetooth (Web Bluetooth) mit dem Gerät und
// bearbeitet alle Einstellungen. Einbettung: <div id="tk-config"></div> + dieses Modul + CSS.
// SPDX-License-Identifier: GPL-3.0-only
import "./shim.js";
import "./i18n.js";
import { openSharedPoint } from "./shared-wp.js";
import "./style.css";
import { MeshDevice, Protobuf } from "@meshtastic/core";
import { TransportSerial as TransportWebSerial } from "./serial.js";
import { TransportWebBluetooth } from "@meshtastic/transport-web-bluetooth";
import { openWlan, cleanHost, watchDevice, within } from "./live.js";
import { create, toJson, fromJson, clone } from "@bufbuild/protobuf";
import { renderMessage, el, group, fehlerText, deFehler } from "./form.js";
import { SECTION_LABELS, humanize } from "./labels.js";
import { deviceBar, showMsg } from "./devicebar.js";
import { MapUpload, isTkm } from "./mapupload.js";
import { parseUi, parseTipsText, pickFile } from "./designer.js";

const P = Protobuf;
const STATUS_CONFIGURED = 7;

const state = {
  device: null,
  status: "getrennt",
  myNodeNum: 0,
  metadata: null,
  config: {}, // case -> Nachricht
  moduleConfig: {},
  channels: [],
  nodes: new Map(),
  waypoints: new Map(),
  messages: [], // { from, to, channel, text, time, mine }
  unread: 0,
  msgTo: "ch:0", // Ziel im Reiter „Nachrichten“: ch:<kanal> oder dm:<knoten>
  wifiNets: null, // Ergebnis der WLAN-Suche: [{ ssid, rssi, open }]
  wifi: null, // WLAN des Geräts: { on, up, ip } (Antwort „W|…“)
  wlanHost: localStorage.getItem("tk-wlan-host") ?? "", // Adresse für „Per WLAN verbinden“
  wlanHelp: false, // Hinweis zur WLAN-Verbindung zeigen
  wifiScanning: false,
  kira: null, // { mode, version } vom Gerät
  kiraStats: null, // { counters, heard: [], range: [] }
  kiraPending: null, // gesammelte Antwortzeilen von "stats"
  page: "device",
  dirty: false,
};

let root;

// ---------- Verbindung ----------

// WLAN (siehe live.js); merkt sich die Adresse und zeigt bei Bedarf den Hinweis zum Zertifikat
async function wlanTransport(host) {
  state.wlanHost = cleanHost(host);
  localStorage.setItem("tk-wlan-host", state.wlanHost);
  try {
    const t = await openWlan(state.wlanHost);
    state.wlanHelp = false;
    return t;
  } catch (e) {
    if (e.unreachable) {
      state.wlanHelp = true;
      throw deFehler(e.message + " Siehe Hinweis unten.");
    }
    throw e;
  }
}

async function connect(kind, port = null) {
  try {
    setStatus("verbinde …");
    const transport =
      kind === "serial"
        ? port
          ? await TransportWebSerial.createFromPort(port, 115200)
          : await TransportWebSerial.create(115200)
        : kind === "wlan"
          ? await wlanTransport(state.wlanHost)
          : await TransportWebBluetooth.create();
    state.kind = kind;
    state.lastFrame = Date.now();
    const device = new MeshDevice(transport);
    state.device = device;
    state.transport = transport;
    state.transportKind = { serial: "USB", wlan: "WLAN", ble: "Bluetooth" }[kind];
    state.config = {};
    state.moduleConfig = {};
    state.channels = [];
    state.nodes.clear();
    state.messages = [];
    state.unread = 0;
    state.kira = null;
    state.energy = null;
    state.sos = null;
    state.sosX = null;
    state.sosXDraft = null;
    state.live = null;
  state.wifiLoc = null;
    state.wifiLoc = null;
    state.alarms = null;
    state.alarmsDraft = null;
    state.boot = null;
    state.kiraStats = null;
    state.kiraStatsAsked = false;
    state.wifiNets = null;
    state.wifi = null;
    state.wifiSaved = state.wifiSavedBuf = null;
    state.wifiSavedAsked = false;
    state.wifiEdit = null;
    state.ui = null;
    state.menuText = state.menuBuf = null;
    state.tips = state.tipsBuf = null;
    state.devWps = state.wpBuf = null;
    state.wpAsked = false;
    state.mapInfo = undefined;
    state.mapAsked = false;
    state.bootLog = state.bootLogBuf = null;

    device.events.onDeviceStatus.subscribe((s) => {
      if (s === STATUS_CONFIGURED) {
        state.stopWatch?.();
        state.stopWatch = watchDevice(device, kiraSend, () => versionAtLeastK("0.7.7"), () => {
          if (state.device !== device) return;
          closeConnection(device, transport);
          resetConnection("Verbindung verloren (Gerät neu gestartet?)");
        });
        setStatus("verbunden");
        kiraSend(`time|${Math.floor(Date.now() / 1000)}`); // Uhr des Geräts nach dem PC stellen
        kiraSend("get");
        kiraSend("ui");
        kiraSend("mg");
        kiraSend("tg");
      }
      else if (s === 2 && state.device === device && !state.closing) {
        // Gerät weg (Kabel gezogen, Neustart, Bluetooth aus): aufräumen
        closeConnection(device, transport);
        resetConnection("Verbindung verloren");
      }
      else if (s === 6) setStatus("lese Einstellungen …");
    });
    device.events.onMyNodeInfo.subscribe((i) => (state.myNodeNum = i.myNodeNum));
    device.events.onDeviceMetadataPacket.subscribe((m) => {
      state.metadata = m.data;
      render();
    });
    device.events.onConfigPacket.subscribe((c) => {
      if (c.payloadVariant.case) state.config[c.payloadVariant.case] = c.payloadVariant.value;
      renderSoon();
    });
    device.events.onModuleConfigPacket.subscribe((c) => {
      if (c.payloadVariant.case) state.moduleConfig[c.payloadVariant.case] = c.payloadVariant.value;
      renderSoon();
    });
    device.events.onChannelPacket.subscribe((ch) => {
      state.channels[ch.index] = ch;
      renderSoon();
    });
    device.events.onNodeInfoPacket.subscribe((n) => {
      state.nodes.set(n.num, n);
      renderSoon();
    });
    device.events.onMeshPacket.subscribe(onKiraPacket);
    // Nachrichten und Positionen anderer Knoten (für die Reiter „Nachrichten“ und „Knoten“)
    device.events.onMessagePacket.subscribe((m) => {
      state.messages.push({ from: m.from, to: m.to, channel: m.channel, text: m.data, time: m.rxTime?.getTime?.() || Date.now(), mine: m.from === state.myNodeNum });
      if (state.messages.length > 300) state.messages.shift();
      if (m.from !== state.myNodeNum) state.unread++;
      renderSoon();
    });
    device.events.onPositionPacket.subscribe((p) => {
      const n = state.nodes.get(p.from);
      if (n) n.position = p.data;
      renderSoon();
    });
    // Diagnose fürs Fehlerprotokoll: was kommt überhaupt vom Gerät an?
    state.diag = { frames: 0, packets: 0, kira: 0, logs: [] };
    device.events.onFromRadio.subscribe(() => {
      state.diag.frames++;
      state.lastFrame = Date.now();
    });
    device.events.onMeshPacket.subscribe(() => state.diag.packets++);
    device.events.onLogRecord.subscribe((r) => {
      if (/rate|queue|full|drop|ignore|kira|error|fail/i.test(r.message ?? "")) {
        state.diag.logs.push(r.message);
        if (state.diag.logs.length > 15) state.diag.logs.shift();
      }
    });
    device.events.onWaypointPacket.subscribe((w) => {
      state.waypoints.set(w.data.id, { ...w.data, from: w.from });
      renderSoon();
    });

    await device.configure();
    setStatus("verbunden");
  } catch (e) {
    console.error(e);
    if (state.device) await closeConnection(state.device, state.transport);
    resetConnection("Fehler: " + fehlerText(e));
  }
}

// Schließt die Verbindung Schritt für Schritt; ein Fehler in einem Schritt hält die anderen nicht auf.
async function closeConnection(device, transport) {
  try {
    device?.complete?.();
  } catch {}
  try {
    await within(device?.transport?.toDevice?.close());
  } catch {}
  try {
    await within(transport?.disconnect());
  } catch {}
}

// Nach dem Speichern startet das Gerät oft neu. 15 s lang alle 2 s nachfragen; kommt 6 s nichts mehr, ist es ein
// Neustart: Verbindung sauber trennen. Neu verbinden macht der Nutzer selbst.
async function watchReboot(dev) {
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    if (state.device !== dev) return;
    kiraSend("get");
    await new Promise((r) => setTimeout(r, 2000));
    if (state.device === dev && Date.now() - state.lastFrame > 6000) {
      await closeConnection(dev, state.transport);
      resetConnection("Gerät startet neu. Verbindung getrennt. Bitte danach neu verbinden.");
      return;
    }
  }
}

function resetConnection(status) {
  state.stopWatch?.();
  state.stopWatch = null;
  state.device = null;
  state.transport = null;
  state.dirty = false;
  state.kira = null;
  state.energy = null;
  state.sos = null;
  state.sosX = null;
  state.sosXDraft = null;
  state.live = null;
  state.alarms = null;
  state.alarmsDraft = null;
  state.kiraStats = null;
  state.wifiNets = null;
  state.wifiScanning = false;
  state.ui = null;
  state.menuText = state.menuBuf = null;
  state.tips = state.tipsBuf = null;
  setStatus(status);
}

async function disconnect() {
  if (!state.device) return;
  if (state.dirty && !confirm("Es gibt ungespeicherte Änderungen. Trotzdem trennen und verwerfen?")) return;
  state.closing = true;
  setStatus("trenne …");
  await closeConnection(state.device, state.transport);
  state.closing = false;
  resetConnection("getrennt – das Gerät kann jetzt abgezogen werden");
}

// Seite wird verlassen: Port/Bluetooth freigeben, damit Loader oder andere Tabs das Gerät wieder öffnen können
window.addEventListener("beforeunload", (e) => {
  if (state.device && state.dirty) e.preventDefault();
});
window.addEventListener("pagehide", () => {
  if (state.device) closeConnection(state.device, state.transport);
});

function setStatus(s) {
  state.status = s;
  render();
}

let renderTimer;
function renderSoon() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(render, 150);
}

// ---------- Speichern ----------

async function withEdit(fn) {
  const d = state.device;
  if (!d) return toast("Bitte zuerst das Gerät verbinden.", true);
  // Rückmeldung direkt am Knopf und als Meldung unten rechts (auch wenn die Seite weit gescrollt ist)
  const b = document.activeElement?.tagName === "BUTTON" ? document.activeElement : null;
  const label = b?.innerHTML;
  if (b) {
    b.disabled = true;
    b.replaceChildren(el("span", { class: "spinner-border spinner-border-sm me-1", "aria-hidden": "true" }), "Speichere …");
  }
  toast("Speichere …");
  try {
    // Nicht auf die Bestätigungen (ACK) warten: die kommen vom Gerät nicht immer, dann hinge das Speichern ewig.
    // Die Befehle werden in Reihenfolge in die Sendewarteschlange gelegt; fertig, wenn alle zum Gerät geschrieben sind.
    const quiet = (pr) => pr?.catch?.((e) => console.warn("Speichern:", e));
    quiet(d.beginEditSettings?.());
    quiet(fn(d));
    quiet(d.commitEditSettings());
    const t0 = Date.now();
    while (d.queue?.queue?.some((q) => !q.sent)) {
      if (Date.now() - t0 > 15000) throw deFehler("Das Gerät nimmt keine Daten an.");
      await new Promise((r) => setTimeout(r, 100));
    }
    toast("Gespeichert und ans Gerät übertragen. Es übernimmt die Einstellungen (startet ggf. neu).");
    state.dirty = false;
    watchReboot(d);
    if (b) {
      b.replaceChildren(icon("fa-check"), "Gespeichert");
      b.classList.add("btn-success");
    }
  } catch (e) {
    console.error(e);
    toast("Fehler beim Speichern: " + fehlerText(e), true);
    if (b) b.replaceChildren(icon("fa-exclamation-triangle"), "Fehler");
  } finally {
    if (b)
      setTimeout(() => {
        b.disabled = false;
        b.classList.remove("btn-success");
        b.innerHTML = label;
      }, 3000);
  }
}

const saveConfig = (section) =>
  withEdit((d) => d.setConfig(create(P.Config.ConfigSchema, { payloadVariant: { case: section, value: state.config[section] } })));
const saveModule = (section) =>
  withEdit((d) =>
    d.setModuleConfig(create(P.ModuleConfig.ModuleConfigSchema, { payloadVariant: { case: section, value: state.moduleConfig[section] } })),
  );

// ---------- Backup ----------

function backupObject() {
  const out = { thinkkira: 1, created: new Date().toISOString(), config: {}, moduleConfig: {}, channels: [], owner: null };
  for (const [k, v] of Object.entries(state.config))
    out.config[k] = toJson(P.Config.ConfigSchema, create(P.Config.ConfigSchema, { payloadVariant: { case: k, value: v } }));
  for (const [k, v] of Object.entries(state.moduleConfig))
    out.moduleConfig[k] = toJson(P.ModuleConfig.ModuleConfigSchema, create(P.ModuleConfig.ModuleConfigSchema, { payloadVariant: { case: k, value: v } }));
  for (const ch of state.channels) if (ch) out.channels.push(toJson(P.Channel.ChannelSchema, ch));
  const me = state.nodes.get(state.myNodeNum);
  if (me?.user) out.owner = toJson(P.Mesh.UserSchema, me.user);
  return out;
}

function downloadBackup() {
  const blob = new Blob([JSON.stringify(backupObject(), null, 2)], { type: "application/json" });
  const a = el("a", { href: URL.createObjectURL(blob), download: `thinkkira-backup-${new Date().toISOString().slice(0, 10)}.json` });
  a.click();
}

async function restoreBackup(file) {
  const data = JSON.parse(await file.text());
  if (!data.config) return toast("Keine gültige Sicherung", true);
  await withEdit((d) => {
    // ohne await: Reihenfolge bleibt über die Sendewarteschlange erhalten (siehe withEdit)
    const all = [];
    for (const j of Object.values(data.config)) all.push(d.setConfig(fromJson(P.Config.ConfigSchema, j)));
    for (const j of Object.values(data.moduleConfig ?? {})) all.push(d.setModuleConfig(fromJson(P.ModuleConfig.ModuleConfigSchema, j)));
    for (const j of data.channels ?? []) all.push(d.setChannel(fromJson(P.Channel.ChannelSchema, j)));
    if (data.owner) all.push(d.setOwner(fromJson(P.Mesh.UserSchema, data.owner)));
    return Promise.all(all);
  });
}

// ---------- Wegpunkte / GPX ----------



// ---------- Offline-Karte ----------
const FALLBACK_MAPS = [{ name: "potsdam-ludwigsfelde", title: "Potsdam – Ludwigsfelde", kind: "region", bbox: [52.26, 12.95, 52.45, 13.32] }];

// Verzeichnis der Karten (Release „karten“) einmal laden
function loadMapList() {
  if (state.mapList !== undefined) return;
  state.mapList = null;
  fetch(firmwareUrl() + "?maps=1")
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((j) => {
      state.mapList = Array.isArray(j.maps) && j.maps.length ? j.maps : null;
      renderSoon();
    })
    .catch(() => {});
}

// Kleinste Karte, die die eigene Position enthält (Detailregion vor Raster)
function mapForPosition(list) {
  const p = state.nodes.get(state.myNodeNum)?.position;
  if (!p?.latitudeI) return null;
  const lat = p.latitudeI * 1e-7,
    lon = p.longitudeI * 1e-7;
  const hits = list.filter((m) => lat >= m.bbox[0] && lat <= m.bbox[2] && lon >= m.bbox[1] && lon <= m.bbox[3]);
  const rank = (m) => ({ full: 0, region: 1 })[m.kind] ?? 2;
  hits.sort((a, b) => rank(a) - rank(b) || (a.bbox[2] - a.bbox[0]) * (a.bbox[3] - a.bbox[1]) - (b.bbox[2] - b.bbox[0]) * (b.bbox[3] - b.bbox[1]));
  return hits[0] ?? null;
}

function mapPicker() {
  loadMapList();
  const list = state.mapList || FALLBACK_MAPS;
  const here = mapForPosition(list);
  if (!state.mapPick || !list.some((m) => m.name === state.mapPick)) state.mapPick = (here ?? list[0]).name;
  const sel = el("select", { class: "form-select form-select-sm mb-2", "aria-label": "Karte", onchange: (e) => (state.mapPick = e.target.value) });
  const kb = (m) => (m.bytes ? " (" + Math.round(m.bytes / 1024) + " KB)" : "");
  // Je Bundesland eine Gruppe (Feld „land“ im Verzeichnis); darin zuerst „Alle Wege“, dann Städte/Gebiete, dann Übersicht
  const DETAIL = ["", "nur Hauptstraßen", "Straßen und Feldwege", "alle Wege"];
  const KIND = { full: ["Alle Wege", 0], region: ["Stadt/Gebiet", 1] };
  const kindOf = (m) => KIND[m.kind] ?? ["Übersicht", 2];
  const byLand = new Map();
  for (const m of list) {
    const land = m.land ?? "Weitere";
    if (!byLand.has(land)) byLand.set(land, []);
    byLand.get(land).push(m);
  }
  const lands = [...byLand.keys()].sort((x, y) => (x === "Weitere") - (y === "Weitere") || x.localeCompare(y, "de"));
  for (const land of lands) {
    const g = el("optgroup", { label: land });
    const ms = byLand.get(land).sort((x, y) => kindOf(x)[1] - kindOf(y)[1] || x.title.localeCompare(y.title, "de"));
    for (const m of ms) {
      const detail = m.kind !== "full" && DETAIL[m.level] ? " – " + DETAIL[m.level] : "";
      g.append(el("option", { value: m.name }, (here && m.name === here.name ? "📍 " : "") + kindOf(m)[0] + ": " + m.title + detail + kb(m)));
    }
    sel.append(g);
  }
  sel.value = state.mapPick;
  return el(
    "div",
    {},
    sel,
    here ? el("div", { class: "small text-muted mb-2" }, "📍 = passt zur aktuellen Position des Geräts") : null,
  );
}
// Kartenübertragung (gemeinsam mit der Karte, siehe mapupload.js)
const mapper = new MapUpload(() => state.device, () => state.myNodeNum);

const firmwareUrl = () => root?.dataset.firmware || "/_scripts/php/keylink/thinkkira/firmware.php";

function diagText() {
  const g = state.diag;
  if (!g) return "keine Diagnose";
  return `Empfangen: ${g.frames} Datenblöcke, ${g.packets} Pakete, ${g.kira} ThinkKira-Antworten (zuletzt: ${g.lastKira ?? "–"})` + (g.logs.length ? "\nGeräte-Log:\n" + g.logs.join("\n") : "");
}

async function uploadMap(bytes, label) {
  if (!state.device) return toast("Bitte zuerst das Gerät verbinden.", true);
  if (state.status !== "verbunden") return toast("Das Gerät verbindet sich noch. Bitte warten, bis oben „verbunden“ steht.", true);
  if (!state.kira) {
    // ThinkKira hat sich nach dem Verbinden nicht gemeldet: einmal direkt nachfragen
    await mapper.fastSend(["get"]).catch(() => {});
    for (let i = 0; i < 25 && !state.kira; i++) await new Promise((r) => setTimeout(r, 200));
    if (!state.kira) {
      const q = state.device.queue;
      state.mapLogText = `ThinkKira antwortet nicht (get). Status ${state.status}, über ${state.transportKind ?? "?"}, Warteschlange ${q?.queue?.length ?? "?"}, gesperrt ${q?.lock ?? "?"}\n${diagText()}`;
      render();
      return toast("ThinkKira im Gerät antwortet nicht. Bitte Gerät neu starten (Taste lang drücken oder USB kurz trennen), neu verbinden und 10 Sekunden warten.", true);
    }
  }
  if (!isTkm(bytes)) return toast("Das ist keine ThinkKira-Kartendatei (.tkm).", true);
  if (!versionAtLeastK("0.4.1")) return toast("Auf dem Gerät läuft ThinkKira " + (state.kira?.version ?? "?") + ". Für Karten bitte zuerst im Loader die neueste Version installieren.", true);
  state.mapUp = { total: bytes.length, sent: 0, label, cancel: false };
  state.mapLogText = null;
  render();
  try {
    await mapper.upload(bytes, {
      label,
      cancelled: () => state.mapUp?.cancel,
      onProgress: (sent) => {
        state.mapUp.sent = sent;
        render();
      },
    });
    kiraSend("mapi");
    toast("Karte „" + label + "“ übertragen (" + Math.round(bytes.length / 1024) + " KB).");
  } catch (e) {
    mapper.mlog("Fehler:", e.message);
    mapper.mlog(diagText());
    state.mapLogText = mapper.log.join("\n");
    toast("Karte: " + fehlerText(e), true);
  } finally {
    state.mapUp = null;
    render();
  }
}




// ---------- ThinkKira-Befehle (Port 287) ----------

const KIRA_PORT = 287;
let scanTimer;

function onKiraPacket(p) {
  const d = p?.payloadVariant?.case === "decoded" ? p.payloadVariant.value : null;
  if (!d || d.portnum !== KIRA_PORT) return;
  const text = new TextDecoder().decode(d.payload);
  if (state.diag) {
    state.diag.kira++;
    state.diag.lastKira = text.slice(0, 30);
  }
  const [kind, a, b, ...rest] = text.split("|");
  if (kind === "LD") {
    // LEDs: LD|an|maske|herzschlag (ab 0.8.26)
    state.led = { on: a === "1", mask: +b, beat: rest[0] === "1" };
    renderSoon();
    return;
  }
  if (kind === "WL") {
    // WLAN-Ortung: WL|an|status
    state.wifiLoc = { on: a === "1", status: b ?? "" };
    renderSoon();
    return;
  }
  if (kind === "lv") {
    // Live-Standort: lv|an|sekunden|status|name|url
    state.live = { on: a === "1", every: +b, status: rest[0] ?? "", name: rest[1] ?? "", url: rest.slice(2).join("|") };
    renderSoon();
    return;
  }
  if (kind === "Ox") {
    // SOS-Art (ab 0.8.8): Ox|art|funk, danach Ou|nr|adresse
    state.sosX = { mode: +a, mesh: b !== "0", urls: state.sosX?.urls ?? ["", "", ""] };
    state.sosXDraft = null; // Gerätestand gilt
    renderSoon();
    return;
  }
  if (kind === "Ou") {
    if (state.sosX && +a >= 1 && +a <= 3) state.sosX.urls[+a - 1] = [b, ...rest].filter((x) => x !== undefined).join("|");
    state.sosXDraft = null;
    renderSoon();
    return;
  }
  if (kind === "O") {
    state.sos = { delay: +a, repeat: +b, channel: +rest[0], text: rest.slice(1).join("|") };
    renderSoon();
    return;
  }
  if (kind === "A") {
    state.alarms = parseAlarms(text.slice(2));
    renderSoon();
    return;
  }
  if (kind === "E") {
    state.energy = { profile: +a, battery: +b, charging: rest[0] === "1", gpsRest: rest[1] === undefined ? null : +rest[1], rate: rest[2] === undefined ? -1 : +rest[2] };
    renderSoon();
    return;
  }
  if (kind === "b") {
    // Neustart-Protokoll: b|grund|laufzeit|min_heap|ablauf|ablauf_ms|merkpunkt|version … b|end
    if (a === "end") {
      state.bootLog = state.bootLogBuf ?? [];
      state.bootLogBuf = null;
    } else (state.bootLogBuf ??= []).push({ reason: a, up: b, heap: rest[0], thread: rest[1], at: rest[2], crumb: rest[3], version: rest[4] });
    renderSoon();
    return;
  }
  if (kind === "B") {
    // Laufzeit und Grund des letzten Neustarts (Fehlersuche)
    state.boot = { reason: a, up: +b, heap: +rest[0], full: rest[1], fast: rest[2], at: Date.now() };
    renderSoon();
    return;
  }
  if (kind === "Wm") {
    // gemerkte WLANs (ab 0.8.11): Wm|nr|ssid …, Wm|end|anzahl
    if (a === "end") {
      state.wifiSaved = state.wifiSavedBuf ?? [];
      state.wifiSavedBuf = null;
      renderSoon();
    } else (state.wifiSavedBuf ??= []).push([b, ...rest].join("|"));
    return;
  }
  if (kind === "W") {
    state.wifi = { on: a === "1", up: b === "1", ip: rest[0] ?? "" };
    renderSoon();
    return;
  }
  if (kind === "m") {
    state.kira = { mode: a, version: b };
    if (versionAtLeastK("0.7.2") && !state.bootLog) kiraSend("bl");
    if (versionAtLeastK("0.8.6") && !state.live) kiraSend("live");
    if (versionAtLeastK("0.8.14") && !state.wifiLoc) kiraSend("wifiloc");
    if (versionAtLeastK("0.8.26") && !state.led) kiraSend("led");
    renderSoon();
    return;
  }
  if (kind === "k") {
    if (a === "info") state.mapInfo = { size: +b, level: +rest[0], bbox: rest.slice(1, 5).map((x) => +x * 1e-7) };
    else if (a === "none") state.mapInfo = false;
    else {
      mapper.onText(text);
      if (a === "ok") kiraSend("mapi");
    }
    renderSoon();
    return;
  }
  if (kind === "p") {
    if (a === "end") {
      state.devWps = state.wpBuf ?? [];
      state.wpBuf = null;
      state.arrive = +rest[0] || 20;
      state.navTarget = rest[1] ?? "";
      state.mapFollow = rest[2] === undefined ? null : +rest[2];
      renderSoon();
    } else (state.wpBuf ??= []).push({ idx: +a, name: b, lat: +rest[0] * 1e-7, lon: +rest[1] * 1e-7, time: +rest[2] });
    return;
  }
  if (kind === "M") {
    const chunk = text.slice(2);
    if (chunk === "end") {
      state.menuText = state.menuBuf ?? "";
      state.menuBuf = "";
      renderSoon();
    } else if (chunk === "ok") {
      toast("Design übertragen. Das Gerät zeigt die neue Oberfläche sofort.");
      kiraSend("ui");
      kiraSend("mg");
    } else state.menuBuf = (state.menuBuf ?? "") + chunk;
    return;
  }
  if (kind === "T") {
    // eigene Start-Tipps: T|stück … T|end, nach dem Speichern T|ok|anzahl
    const chunk = text.slice(2);
    if (chunk === "end") {
      state.tips = parseTipsText(state.tipsBuf ?? "");
      state.tipsBuf = "";
      renderSoon();
    } else if (/^ok\|\d+$/.test(chunk)) {
      toast(+chunk.slice(3) ? `${chunk.slice(3)} Tipps gespeichert.` : "Keine Tipps mehr im Gerät.");
      kiraSend("tg");
    } else state.tipsBuf = (state.tipsBuf ?? "") + chunk;
    return;
  }
  if (kind === "u") {
    state.ui = parseUi([a, b, ...rest]);
    renderSoon();
    return;
  }
  if (kind === "s" && a !== "end") {
    const n = [a, b, ...rest].map((x) => parseInt(x, 10));
    state.kiraPending = { counters: { rxGood: n[0], rxBad: n[1], tx: n[2], relay: n[3], pings: n[4], pongs: n[5] }, heard: [], range: [] };
    return;
  }
  if (kind === "h" && state.kiraPending) {
    state.kiraPending.heard.push({ from: a, rssi: +b, snr: +rest[0], ago: +rest[1] });
    return;
  }
  if (kind === "r") {
    const r = { seq: +a, from: b, rssiThem: +rest[0], snrThem: +rest[1], rssiUs: +rest[2], snrUs: +rest[3], ago: +rest[4] };
    if (state.kiraPending) state.kiraPending.range.push(r);
    else {
      // Live-Antwort auf einen Ping aus dem Konfigurator
      state.kiraStats ??= { counters: null, heard: [], range: [] };
      state.kiraStats.range.unshift(r);
      render();
      toast("Antwort von " + nodeName(b) + ": " + r.rssiUs + " dBm");
    }
    return;
  }
  if (kind === "s" && a === "end") {
    state.kiraStats = state.kiraPending;
    state.kiraPending = null;
    render();
    return;
  }
  if (kind === "err") {
    if (a.startsWith("Karte")) mapper.onText(text);
    toast("Gerät meldet: " + a, true);
    return;
  }
  if (kind !== "w") return;
  if (a === "end") {
    clearTimeout(scanTimer);
    state.wifiScanning = false;
    state.wifiNets.sort((x, y) => y.rssi - x.rssi);
    render();
    if (b === "-1") toast("Diese Firmware kann keine WLAN-Suche.", true);
    else toast(state.wifiNets.length ? state.wifiNets.length + " WLAN-Netze gefunden. Bitte unten auswählen." : "Keine WLAN-Netze gefunden.");
    return;
  }
  const ssid = rest.join("|");
  if (state.wifiNets && !state.wifiNets.some((n) => n.ssid === ssid)) state.wifiNets.push({ ssid, rssi: parseInt(a, 10), open: b === "1" });
}

async function kiraSend(cmd) {
  if (!state.device) return false;
  try {
    await state.device.sendPacket(new TextEncoder().encode(cmd), KIRA_PORT, "self", 0, false, false);
    return true;
  } catch (e) {
    console.error(e);
    return false;
  }
}

function nodeName(hex) {
  const n = state.nodes.get(parseInt(hex, 16));
  return n?.user?.shortName || n?.user?.longName || "!" + hex;
}

async function wifiScan() {
  if (!state.device || state.wifiScanning) return;
  state.wifiScanning = true;
  state.wifiNets = [];
  render();
  try {
    await state.device.sendPacket(new TextEncoder().encode("wifiscan"), KIRA_PORT, "self", 0, false, false);
  } catch (e) {
    console.error(e);
  }
  clearTimeout(scanTimer);
  scanTimer = setTimeout(() => {
    if (!state.wifiScanning) return;
    state.wifiScanning = false;
    render();
    toast("Das Gerät antwortet nicht auf die WLAN-Suche. Bitte zuerst die neueste ThinkKira-Firmware über den Loader aufspielen.", true);
  }, 12000);
}

// Auswahlfeld für den WLAN-Namen: gefundene Netze + „Anderes Netz (manuell)“
function ssidPicker(get, set) {
  const id = "tk-ssid";
  const manualVal = "__manuell__";
  const current = get() ?? "";
  const nets = state.wifiNets ?? [];
  const sel = el("select", { id, class: "form-select form-select-sm" });
  sel.append(el("option", { value: "" }, nets.length ? "– Netz auswählen –" : "– erst „Netze suchen“ klicken –"));
  for (const n of nets) {
    const bars = n.rssi >= -60 ? "sehr gut" : n.rssi >= -70 ? "gut" : n.rssi >= -80 ? "mäßig" : "schwach";
    sel.append(el("option", { value: n.ssid }, n.ssid + " (" + bars + ", " + n.rssi + " dBm" + (n.open ? ", offen" : "") + ")"));
  }
  if (current && !nets.some((n) => n.ssid === current)) sel.append(el("option", { value: current }, current + " (gespeichert)"));
  sel.append(el("option", { value: manualVal }, "Anderes Netz (manuell eingeben) …"));
  sel.value = current;

  const manual = el("input", { type: "text", class: "form-control form-control-sm mt-2 d-none", placeholder: "WLAN-Name eingeben", maxlength: "32" });
  manual.addEventListener("input", () => set(manual.value));
  sel.addEventListener("change", () => {
    const isManual = sel.value === manualVal;
    manual.classList.toggle("d-none", !isManual);
    if (isManual) {
      manual.value = "";
      manual.focus();
    } else set(sel.value);
  });

  const scanBtn = el(
    "button",
    { type: "button", class: "btn btn-sm btn-outline-secondary", onclick: wifiScan },
    state.wifiScanning ? el("span", { class: "spinner-border spinner-border-sm me-1" }) : icon("fa-search"),
    state.wifiScanning ? "Suche …" : "Netze suchen",
  );
  if (state.wifiScanning || !state.device) scanBtn.disabled = true;
  const box = el("div", {}, el("div", { class: "input-group input-group-sm" }, sel, scanBtn), manual);
  return { input: box, id };
}

// ---------- Seiten ----------

const icon = (name) => el("i", { class: "fas " + name + " me-1" });
const btn = (text, onclick, kind = "primary", ic) =>
  el("button", { type: "button", class: "btn btn-sm btn-" + kind + " me-2 mt-2", onclick }, ic ? icon(ic) : null, text);
const grid = (...cols) => el("div", { class: "row g-3 mb-3" }, ...cols.filter(Boolean).map((c) => el("div", { class: "col-lg-6" }, c)));
const hint = (t) => el("div", { class: "form-text mb-2" }, t);

const PAGES = [
  { id: "device", title: "Gerät", ic: "fa-microchip" },
  { id: "messages", title: "Nachrichten", ic: "fa-envelope" },
  { id: "nodes", title: "Knoten", ic: "fa-users" },
  { id: "channels", title: "Kanäle", ic: "fa-comments" },
  { id: "cfg:lora", title: "Funk", ic: "fa-broadcast-tower" },
  { id: "kira", title: "Kira-Funk", ic: "fa-satellite-dish" },
  { id: "cfg:position", title: "GPS", ic: "fa-map-marker-alt" },
  { id: "cfg:power", title: "Energie", ic: "fa-battery-three-quarters" },
  { id: "cfg:network", title: "WLAN", ic: "fa-wifi" },
  { id: "cfg:bluetooth", title: "Bluetooth", ic: "fa-mobile-alt" },
  { id: "cfg:display", title: "Anzeige", ic: "fa-tv" },
  { id: "cfg:security", title: "Sicherheit", ic: "fa-lock" },
  { id: "modules", title: "Module", ic: "fa-puzzle-piece" },
  { id: "canned", title: "Schnellantworten", ic: "fa-reply" },
  { id: "sos", title: "SOS & Wecker", ic: "fa-bell" },
  { id: "map", title: "Offline-Karte", ic: "fa-map" },
  { id: "system", title: "System", ic: "fa-cog" },
];

function infoRow() {
  const md = state.metadata;
  const me = state.nodes.get(state.myNodeNum);
  const item = (label, value) =>
    el("div", { class: "col-6 col-md-3" }, el("div", { class: "small text-muted" }, label), el("div", { class: "fw-bold" }, value));
  return el(
    "div",
    { class: "row g-2 mb-3" },
    item("Name", me?.user?.longName ?? "–"),
    item("Knoten-Nr.", state.myNodeNum ? "!" + state.myNodeNum.toString(16).padStart(8, "0") : "–"),
    item("Firmware", md?.firmwareVersion ?? "–"),
    item("Knoten bekannt", String(state.nodes.size)),
  );
}

// Was die ThinkKira-Firmware nicht nutzt oder nicht enthält: bei ThinkKira-Geräten ausblenden (mit Hinweis)
const TK_HIDE = {
  device: ["buttonGpio", "buzzerGpio", "doubleTapAsButtonPress", "disableTripleClick", "ledHeartbeatDisabled", "buzzerMode"],
  position: ["rxGpio", "txGpio", "gpsEnGpio"],
  // Stromsparmodus und Schlafzeiten setzt das Energieprofil (Reiter Energie oben)
  power: ["adcMultiplierOverride", "deviceBatteryInaAddress", "powermonEnables", "sdsSecs", "isPowerSaving", "waitBluetoothSecs", "lsSecs", "minWakeSecs"],
  network: ["ethEnabled"],
  display: ["gpsFormat", "screenOnSecs", "autoScreenCarouselSecs", "flipScreen", "oled", "headingBold", "wakeOnTapOrMotion", "compassOrientation", "compassNorthTop", "bearingsViewRadar", "radarFavoritesOnly", "useLongNodeName", "enableMessageBubbles"],
  lora: ["paFanDisabled", "femLnaMode", "serialHalOnly"],
};
const TK_HIDE_MODULES = ["serial", "storeForward", "rangeTest", "audio", "remoteHardware", "detectionSensor", "paxcounter", "tak", "meshBeacon", "cannedMessage", "ambientLighting"];
// Felder in sichtbaren Modulen, die ThinkKira nicht nutzt (Anschlüsse fest, Messungen nicht eingebaut)
const TK_HIDE_MODULE_FIELDS = {
  mqtt: ["jsonEnabled"],
  externalNotification: ["output", "outputVibra", "outputBuzzer", "useI2sAsBuzzer", "alertMessageVibra", "alertBellVibra", "active", "usePwm", "alertMessage", "alertBell"],
  telemetry: ["powerMeasurementEnabled", "powerUpdateInterval", "powerScreenEnabled", "healthMeasurementEnabled", "healthUpdateInterval", "healthScreenEnabled", "environmentDisplayFahrenheit", "environmentScreenEnabled", "airQualityEnabled", "airQualityInterval", "airQualityScreenEnabled"],
};
const TK_HIDE_WHY = {
  device: "Die Tasten stellst du im Designer ein. Der Buzzer-Modus unten ist die Ton-Einstellung (am Gerät: Seite Einstellungen → Töne). LEDs stellst du oben im Bereich „LEDs“ ein.",
  position: "Die Anschlüsse sind beim LoRa V4 Kit fest.",
  power: "Die Akku-Messung ist für das Gerät fest eingestellt. Tiefschlaf-Dauer wird nicht genutzt.",
  network: "Das LoRa V4 Kit hat keinen LAN-Anschluss.",
  display: "Die ThinkKira-Oberfläche nutzt hier Einheiten (Entfernung, Tempo, Höhe), 12-Stunden-Uhr und Anzeigemodus: nur „Invertiert“ wirkt (E-Ink hat keine Farben). Bildschirmschoner, Seiten und Licht stellst du am Gerät, im Designer oder unter „System“ ein.",
  lora: "Diese Funk-Bauteile hat das LoRa V4 Kit nicht.",
  modules: "Diese Module sind in ThinkKira nicht eingebaut. Schnellantworten haben einen eigenen Reiter. RGB-Licht hat das Gerät nicht.",
  mqtt: "JSON-Nachrichten kann die Firmware auf diesem Gerät nicht senden.",
  externalNotification: "Summer-Anschluss fest, keinen Vibrationsmotor. Die LED stellst du unter Gerät → „LEDs“ ein.",
  telemetry: "Strom-, Gesundheits- und Luftqualitätssensoren nutzt ThinkKira nicht. Der Umweltsensor wird immer in °C auf der Startseite gezeigt.",
};
const tkHide = (section) => (state.kira ? TK_HIDE[section] ?? [] : []);
function tkHidden(names, why) {
  return null; // ab 0.8.27: Ausgeblendetes nicht mehr erwähnen (Sven)
  if (!names.length) return null;
  return el(
    "div",
    { class: "alert alert-secondary small py-2 mb-2" },
    el("i", { class: "fas fa-eye-slash me-1" }),
    el("b", {}, "Ausgeblendet, weil bei ThinkKira fest eingestellt oder nicht genutzt: "),
    ...names.flatMap((n, i) => [i ? ", " : "", el("span", {}, SECTION_LABELS[n] ?? humanize(n))]),
    ". ",
    why ? el("span", {}, why) : null,
  );
}

function pageDevice() {
  const me = state.nodes.get(state.myNodeNum);
  let nameBox = null;
  if (me?.user) {
    const user = clone(P.Mesh.UserSchema, me.user);
    nameBox = group(
      "Name",
      renderMessage(P.Mesh.UserSchema, user, { skip: ["id", "macaddr", "hwModel", "publicKey", "role"] }),
      btn("Name speichern", () => withEdit((d) => d.setOwner(user)), "primary", "fa-save"),
    );
  }
  const devBox = state.config.device
    ? group(
        "Geräte-Einstellungen",
        tkHidden(tkHide("device"), TK_HIDE_WHY.device),
        renderMessage(P.Config.Config_DeviceConfigSchema, state.config.device, { skip: tkHide("device") }),
        btn("Speichern", () => saveConfig("device"), "primary", "fa-save"),
      )
    : null;
  return grid(nameBox, kiraRoleBox(), devBox);
}

// ThinkKira SX: Rolle in einem Schritt wählen (setzt Meshtastic-Rolle und WLAN passend)
const KIRA_ROLES = [
  { key: "hand", label: "Handgerät", icon: "fa-hand-holding", text: "Unterwegs: Bluetooth zum Handy, Anzeige an.", role: "CLIENT", wifi: false },
  { key: "repeater", label: "Repeater / Basis", icon: "fa-tower-broadcast", text: "Fest aufgestellt (z. B. Solar): leitet alles weiter.", role: "ROUTER", wifi: false },
  { key: "gateway", label: "Gateway zu Hause", icon: "fa-house-signal", text: "Mit WLAN zu Hause: Handy-App und Live-Seite über WLAN. WLAN-Name und Passwort unter „WLAN & Netzwerk“ eintragen.", role: "CLIENT", wifi: true },
];
function kiraRoleNow() {
  const R = P.Config.Config_DeviceConfig_Role;
  const role = state.config.device?.role;
  const wifi = !!state.config.network?.wifiEnabled;
  if (role === R.ROUTER || role === R.REPEATER || role === R.ROUTER_LATE) return "repeater";
  if (wifi) return "gateway";
  return "hand";
}
function kiraRoleBox() {
  if (!state.kira || !state.config.device || !state.config.network) return null;
  const R = P.Config.Config_DeviceConfig_Role;
  const now = kiraRoleNow();
  return group(
    "Rolle",
    hint("Wähle, wofür das Gerät da ist. Danach startet es neu."),
    ...KIRA_ROLES.map((r) =>
      el(
        "div",
        { class: "d-flex align-items-start gap-2 mb-2" },
        el(
          "button",
          {
            class: "btn btn-sm " + (now === r.key ? "btn-primary" : "btn-outline-primary") + " text-nowrap",
            style: "min-width:11rem",
            onclick: () =>
              withEdit((d) => {
                state.config.device.role = R[r.role];
                state.config.network.wifiEnabled = r.wifi;
                d.setConfig(create(P.Config.ConfigSchema, { payloadVariant: { case: "device", value: state.config.device } }));
                return d.setConfig(create(P.Config.ConfigSchema, { payloadVariant: { case: "network", value: state.config.network } }));
              }),
          },
          el("i", { class: "fas " + r.icon + " me-1" }),
          r.label,
          now === r.key ? el("i", { class: "fas fa-check ms-1" }) : null,
        ),
        el("small", { class: "text-muted" }, r.text),
      ),
    ),
  );
}

function pageConfig(section) {
  const msg = state.config[section];
  if (!msg) return el("div", { class: "alert alert-warning" }, "Noch nicht vom Gerät geladen.");
  const schema = P.Config.ConfigSchema.fields.find((f) => f.localName === section).message;
  return grid(
    group(
      SECTION_LABELS[section] ?? section,
      section === "lora" ? hint(state.kira ? "Für Deutschland: Region EU_868. Zwischen Meshtastic-Netz und Kira-Funk wechselst du im Reiter „Kira-Funk“." : "Für Deutschland: Region EU_868.") : null,
      tkHidden(tkHide(section), TK_HIDE_WHY[section]),
      section === "network" ? hint("„Netze suchen“ lässt das Gerät die WLAN-Netze in der Nähe suchen (dauert ein paar Sekunden). Ist WLAN an, ist Bluetooth aus.") : null,
      section === "network" && state.wifi ? wifiStatusLine() : null,
      section === "network" ? savedWifiBox() : null,
      renderMessage(schema, msg, section === "network" ? { custom: { wifiSsid: ssidPicker }, skip: tkHide(section) } : { skip: tkHide(section) }),
      btn("Speichern", () => saveConfig(section), "primary", "fa-save"),
    ),
  );
}

// Gemerkte WLANs (Gerät ab 0.8.11): Gerät verbindet sich automatisch mit einem davon, wenn das eingestellte fehlt.
// Bearbeiten: Name und Passwort (leer lassen = Passwort bleibt), neu anlegen, löschen. Passwörter kommen nie vom Gerät zurück.
function savedWifiBox() {
  if (!state.kira || !versionAtLeastK("0.8.11")) return null;
  if (!state.wifiSaved && !state.wifiSavedAsked) {
    state.wifiSavedAsked = true;
    setTimeout(() => kiraSend("wifil"), 0);
  }
  const list = state.wifiSaved ?? [];
  const ed = state.wifiEdit; // { i (-1 = neu), ssid, psk }
  const form = () => {
    const name = el("input", { type: "text", class: "form-control form-control-sm", maxlength: "32", value: ed.ssid, placeholder: "Name (SSID)", "aria-label": "Name (SSID)" });
    const pw = el("input", { type: "password", class: "form-control form-control-sm", maxlength: "63", value: ed.psk, placeholder: ed.i < 0 ? "Passwort (leer = offenes WLAN)" : "Passwort (leer = unverändert)", "aria-label": "Passwort" });
    name.addEventListener("input", () => (ed.ssid = name.value));
    pw.addEventListener("input", () => (ed.psk = pw.value));
    const save = async () => {
      const ssid = ed.ssid.trim();
      if (!ssid || ssid.length > 32 || ssid.includes("|")) return toast("Bitte einen WLAN-Namen eingeben (höchstens 32 Zeichen, ohne |).", true);
      if (ed.psk && (ed.psk.length < 8 || ed.psk.length > 63)) return toast("Das Passwort muss 8 bis 63 Zeichen haben.", true);
      const keep = ed.i >= 0 && !ed.psk ? 1 : 0;
      state.wifiEdit = null;
      await kiraSend(`wifie|${ed.i}|${keep}|${ssid}|${ed.psk}`);
      toast("WLAN gespeichert.");
    };
    return el(
      "div",
      { class: "border rounded p-2 mb-2" },
      el("div", { class: "row g-2" }, el("div", { class: "col-sm-6" }, name), el("div", { class: "col-sm-6" }, pw)),
      btn("Speichern", save, "primary", "fa-save"),
      btn("Abbrechen", () => ((state.wifiEdit = null), render()), "outline-secondary"),
    );
  };
  const row = (n, i) =>
    ed && ed.i === i
      ? form()
      : el(
          "li",
          { class: "list-group-item d-flex justify-content-between align-items-center px-0 py-1" },
          el("span", {}, el("i", { class: "fas fa-wifi me-2 text-muted" }), n),
          el(
            "span",
            { class: "text-nowrap" },
            el("button", { type: "button", class: "btn btn-sm btn-outline-secondary me-1", title: "Bearbeiten", onclick: () => ((state.wifiEdit = { i, ssid: n, psk: "" }), render()) }, el("i", { class: "fas fa-pen" })),
            el("button", { type: "button", class: "btn btn-sm btn-outline-danger", title: "Vergessen", onclick: () => confirm(`WLAN „${n}“ vergessen?`) && kiraSend("wifid|" + i) }, el("i", { class: "fas fa-trash" })),
          ),
        );
  return el(
    "div",
    { class: "mb-3" },
    el("div", { class: "small fw-bold mb-1" }, "Gemerkte WLANs"),
    hint("Jedes WLAN, mit dem sich das Gerät verbunden hat, wird gemerkt (bis zu 8). Findet es das eingestellte WLAN nicht, verbindet es sich automatisch mit einem gemerkten in der Nähe. Hier kannst du Namen und Passwörter ändern oder Netze vorab anlegen."),
    list.length ? el("ul", { class: "list-group list-group-flush small mb-2" }, ...list.map(row)) : el("div", { class: "small text-muted mb-2" }, state.wifiSaved ? "Noch keine gemerkt." : "Wird geladen …"),
    ed && ed.i < 0 ? form() : list.length < 8 ? btn("WLAN hinzufügen", () => ((state.wifiEdit = { i: -1, ssid: "", psk: "" }), render()), "outline-primary", "fa-plus") : null,
  );
}

function wifiStatusLine() {
  const w = state.wifi;
  if (!w.on) return el("div", { class: "small mb-2" }, "WLAN am Gerät: aus");
  if (!w.up) return el("div", { class: "small mb-2" }, "WLAN am Gerät: an, aber nicht verbunden");
  return el(
    "div",
    { class: "small mb-2 d-flex flex-wrap align-items-center gap-2" },
    `WLAN am Gerät: verbunden, Adresse ${w.ip}`,
    state.wlanHost === w.ip
      ? el("span", { class: "badge text-bg-success" }, "für „Per WLAN verbinden“ gemerkt")
      : el(
          "button",
          {
            type: "button",
            class: "btn btn-sm btn-outline-secondary",
            onclick: () => {
              state.wlanHost = w.ip;
              localStorage.setItem("tk-wlan-host", w.ip);
              render();
            },
          },
          "Adresse für „Per WLAN verbinden“ merken",
        ),
  );
}

function pageChannels() {
  const boxes = [];
  for (let i = 0; i < 8; i++) {
    const ch = state.channels[i];
    if (!ch) continue;
    boxes.push(
      group(
        `Kanal ${i}${i === 0 ? " (primär)" : ""}`,
        renderMessage(P.Channel.ChannelSchema, ch, { skip: ["index"] }),
        btn(`Kanal ${i} speichern`, () => withEdit((d) => d.setChannel(ch)), "primary", "fa-save"),
      ),
    );
  }
  return grid(...boxes);
}

function pageModules() {
  const boxes = [];
  const hide = state.kira ? TK_HIDE_MODULES : [];
  const hidden = [];
  for (const f of P.ModuleConfig.ModuleConfigSchema.fields) {
    const msg = state.moduleConfig[f.localName];
    if (!msg) continue;
    if (hide.includes(f.localName)) {
      hidden.push(f.localName);
      continue;
    }
    const skip = state.kira ? TK_HIDE_MODULE_FIELDS[f.localName] ?? [] : [];
    boxes.push(
      group(
        SECTION_LABELS[f.localName] ?? f.localName,
        tkHidden(skip.filter((n) => f.message.fields.some((x) => x.localName === n)), TK_HIDE_WHY[f.localName]),
        renderMessage(f.message, msg, { skip }),
        btn("Speichern", () => saveModule(f.localName), "primary", "fa-save"),
      ),
    );
  }
  return el("div", {}, tkHidden(hidden, TK_HIDE_WHY.modules), grid(...boxes));
}

// Navigation (Ankunftsradius, Karte folgt) – Werte kommen mit der Wegpunktliste (p|end|…)
function navBox() {
  if (!state.kira) return null;
  if (state.arrive === undefined && !state.wpAsked) {
    state.wpAsked = true;
    setTimeout(() => kiraSend("wpl"), 0);
  }
  const arrive = el("input", { type: "number", class: "form-control form-control-sm", min: "5", max: "500", value: String(state.arrive ?? 20), id: "tk-arrive" });
  return group(
        "Navigation",
        el("label", { class: "form-label small mb-1", for: "tk-arrive" }, "Ankunftsradius (Meter)"),
        el("div", { class: "input-group input-group-sm mb-2" }, arrive, el("button", { type: "button", class: "btn btn-outline-secondary", onclick: () => kiraSend("arrive|" + Math.round(+arrive.value || 20)) }, "Speichern")),
        hint("Innerhalb dieses Abstands meldet das Gerät „Ziel erreicht“ (Ton + LED) und beendet die Navigation."),
        state.mapFollow === null || state.mapFollow === undefined
          ? null
          : el(
              "div",
              { class: "mb-2" },
              el("label", { class: "form-label small mb-1", for: "tk-mapfollow" }, "Karte am Gerät folgt deiner Position"),
              (() => {
                const sel = el("select", { class: "form-select form-select-sm", id: "tk-mapfollow" });
                ["immer (Ausschnitt läuft mit)", "erst am Rand (Ausschnitt springt, wenn du fast am Rand bist)", "nie (nur über Menü „Zur eigenen Position“)"].forEach((t, i) =>
                  sel.append(el("option", { value: String(i), selected: i === state.mapFollow ? "" : null }, t)),
                );
                sel.addEventListener("change", () => {
                  state.mapFollow = +sel.value;
                  kiraSend("mapfollow|" + sel.value);
                  toast("Gespeichert.");
                });
                return sel;
              })(),
            ),
        hint("Wegpunkte, Routen und Track bearbeitest du im Bereich „Karte“."),
      );
}

function pageCanned() {
  const ta = el("textarea", { rows: "6", class: "form-control form-control-sm", placeholder: "Eine Nachricht pro Zeile, z. B.\nOK\nBin unterwegs\nBrauche Hilfe" });
  return grid(
    group(
      "Schnellantworten",
      hint("Erscheinen auf dem Gerät unter Nachrichten → Antworten. Eine Nachricht pro Zeile."),
      ta,
      btn(
        "Speichern",
        () =>
          withEdit((d) =>
            d.setCannedMessages(
              create(P.CannedMessages.CannedMessageModuleConfigSchema, {
                messages: ta.value.split("\n").map((s) => s.trim()).filter(Boolean).join("|"),
              }),
            ),
          ),
        "primary",
        "fa-save",
      ),
    ),
  );
}

// ThinkKira-Version im Gerät mindestens min?
function versionAtLeastK(min) {
  const a = (state.kira?.version ?? "0").split(".").map(Number),
    b = min.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i];
  return true;
}

// Neustart-Protokoll (ab 0.7.2): warum und wobei das Gerät zuletzt neu gestartet ist
function bootLogBox() {
  if (!versionAtLeastK("0.7.2")) return null;
  const log = state.bootLog;
  const rows = (log ?? []).map((r) => {
    const up = r.up === "-" ? "?" : laufzeit(+r.up);
    const where = [r.thread !== "-" ? "Ablauf: " + r.thread : "", r.crumb !== "-" ? "bei: " + r.crumb : ""].filter(Boolean).join(", ");
    return el("li", {}, `${r.reason} nach ${up}` + (r.heap !== "-" && +r.heap ? ` · min. frei ${r.heap} KB` : "") + (where ? ` · ${where}` : "") + ` · ${r.version}`);
  });
  return el(
    "details",
    { class: "small mt-2" },
    el("summary", {}, "Neustart-Protokoll (für die Fehlersuche)"),
    log
      ? rows.length
        ? el("ol", { class: "mb-1 ps-3" }, ...rows)
        : el("div", { class: "text-muted" }, "Noch keine Einträge.")
      : el("div", { class: "text-muted" }, "Wird gelesen …"),
    el("button", { type: "button", class: "btn btn-sm btn-outline-secondary mt-1", onclick: () => kiraSend("bl") }, "Neu lesen"),
    el("div", { class: "form-text" }, "Neueste zuerst. „Ablauf“ zeigt, was im Gerät gerade lief, als es neu startete. Bei Problemen bitte diese Liste schicken."),
  );
}

function laufzeit(s) {
  if (s < 3600) return Math.round(s / 60) + " min";
  if (s < 86400) return (s / 3600).toFixed(1).replace(".", ",") + " h";
  return (s / 86400).toFixed(1).replace(".", ",") + " Tagen";
}

// Wecker: "HHMM,tage,an,text;…" (siehe src/custom/core/KiraAlarm.h)
const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
function parseAlarms(t) {
  return t
    .split(";")
    .filter(Boolean)
    .map((e) => {
      const [hm, days, on, ...label] = e.split(",");
      return { time: hm.slice(0, 2) + ":" + hm.slice(2, 4), days: +days, on: on === "1", label: label.join(",") };
    });
}
const alarmsText = (list) => list.map((a) => `${a.time.replace(":", "")},${a.days},${a.on ? 1 : 0},${a.label.replace(/[;|\n]/g, " ").slice(0, 24)}`).join(";");

// Live-Standort (ab 0.8.6): Gerät sendet die Position per WLAN an eine Webhook-Adresse
function liveBox() {
  const s = state.live;
  if (!s) return group("Live-Standort", hint(state.kira ? "Braucht ThinkKira 0.8.6 oder neuer." : "Gerät verbinden."));
  const on = el("input", { type: "checkbox", class: "form-check-input", id: "tk-live-on" });
  on.checked = s.on;
  const url = el("input", { type: "url", id: "tk-live-url", class: "form-control form-control-sm", maxlength: "159", placeholder: "https://example.com/live", value: s.url });
  const name = el("input", { type: "text", id: "tk-live-name", class: "form-control form-control-sm", maxlength: "39", placeholder: state.nodes.get(state.myNodeNum)?.user?.longName || "Gerätename", value: s.name });
  const every = el("select", { id: "tk-live-every", class: "form-select form-select-sm" });
  for (const [v, t] of [[15, "15 s"], [30, "30 s"], [60, "1 min"], [120, "2 min"], [300, "5 min"], [600, "10 min"], [1800, "30 min"]]) every.append(el("option", { value: String(v) }, t));
  every.value = String([15, 30, 60, 120, 300, 600, 1800].includes(s.every) ? s.every : 60);
  return group(
    "Live-Standort",
    hint("Das Gerät schickt seine Position regelmäßig per WLAN an diese Adresse. Unterwegs z. B. über einen Handy-Hotspot. Am Gerät an- und ausschalten: Einstellungen → Live-Standort. Nach jedem Neustart ist es aus, Adresse und Name bleiben. Solange es an ist, zeigt das Gerät oben einen Punkt im Ring. Ist WLAN an, ist Bluetooth aus."),
    el("div", { class: "form-check form-switch mb-2" }, on, el("label", { class: "form-check-label", for: "tk-live-on" }, "Live-Standort senden")),
    el("div", { class: "mb-2" }, el("label", { class: "form-label small mb-1", for: "tk-live-url" }, "Webhook-Adresse"), url),
    el("div", { class: "mb-2" }, el("label", { class: "form-label small mb-1", for: "tk-live-name" }, "Name auf der Karte (leer = Gerätename)"), name),
    el("div", { class: "mb-2" }, el("label", { class: "form-label small mb-1", for: "tk-live-every" }, "Senden alle"), every),
    el("div", { class: "small text-muted mb-2" }, "Letzter Versuch: " + (s.status || "–")),
    btn(
      "Live-Standort speichern",
      async () => {
        const u = url.value.trim();
        if (u && !/^https?:\/\/[^\s|]+$/.test(u)) return toast("Bitte eine gültige Adresse eingeben (beginnt mit https://).", true);
        if (on.checked && !u) return toast("Bitte zuerst die Webhook-Adresse eingeben.", true);
        const n = name.value.replace(/[|"\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 39);
        if (await kiraSend(`live|${on.checked ? 1 : 0}|${every.value}|${n}|${u}`)) toast("Live-Standort gespeichert.");
      },
      "primary",
      "fa-save",
    ),
  );
}

// LEDs (ab 0.8.26): wann die blaue LED blinkt, roter Herzschlag
const LED_EVENTS = [
  [1, "Nachricht empfangen (1× kurz)"],
  [2, "Ziel erreicht (3×)"],
  [4, "SOS läuft (alle 2 s doppelt)"],
  [8, "GPS hat Position gefunden (2×)"],
  [16, "Track läuft (alle 30 s kurz)"],
  [32, "Akku unter 15 % (alle 10 s kurz)"],
];
// Töne an/aus (wie am Gerät „Töne“): Buzzer-Modus 0 = alle an, 1 = aus
function soundSwitch() {
  const dev = state.config.device;
  if (!dev) return null;
  const i = el("input", { type: "checkbox", class: "form-check-input", id: "tk-sound" });
  i.checked = dev.buzzerMode !== 1;
  i.addEventListener("change", async () => {
    dev.buzzerMode = i.checked ? 0 : 1;
    await saveConfig("device");
  });
  return el("div", {}, el("hr", { class: "my-2" }), el("div", { class: "form-check form-switch mb-1" }, i, el("label", { class: "form-check-label", for: "tk-sound" }, "Töne")));
}
function ledBox() {
  const l = state.led;
  if (!l) return group("LEDs und Töne", hint(state.kira ? "LEDs: braucht ThinkKira 0.8.26 oder neuer." : "Gerät verbinden."), soundSwitch());
  if (false) return group("LEDs", hint(state.kira ? "Braucht ThinkKira 0.8.26 oder neuer." : "Gerät verbinden."));
  const send = async (on, mask, beat) => {
    if (await kiraSend(`led|${on ? 1 : 0}|${mask}|${beat ? 1 : 0}`)) toast("Gespeichert.");
  };
  const sw = (id, label, checked, onChange, disabled = false) => {
    const i = el("input", { type: "checkbox", class: "form-check-input", id, disabled: disabled ? "" : null });
    i.checked = checked;
    i.addEventListener("change", () => onChange(i.checked));
    return el("div", { class: "form-check form-switch mb-1" }, i, el("label", { class: "form-check-label", for: id }, label));
  };
  return group(
    "LEDs und Töne",
    hint("Blaue LED: wann sie blinkt. Der Hauptschalter ist auch am Gerät im Menü („LED-Hinweise“). Rote LED: kurzes Blinken als Lebenszeichen (Herzschlag); beim Laden leuchtet sie unabhängig davon."),
    sw("tk-led-on", "Blaue LED an (Hauptschalter)", l.on, (v) => send(v, l.mask, l.beat)),
    ...LED_EVENTS.map(([bit, label]) => sw("tk-led-" + bit, label, !!(l.mask & bit), (v) => send(l.on, v ? l.mask | bit : l.mask & ~bit, l.beat), !l.on)),
    el("hr", { class: "my-2" }),
    sw("tk-led-beat", "Rote LED: Herzschlag", l.beat, (v) => send(l.on, l.mask, v)),
    soundSwitch(),
  );
}

// WLAN-Ortung (ab 0.8.14): ohne GPS-Fix Position aus WLANs in der Nähe (beacondb.net)
function wifiLocBox() {
  const w = state.wifiLoc;
  if (!w) return group("WLAN-Ortung", hint(state.kira ? "Braucht ThinkKira 0.8.14 oder neuer." : "Gerät verbinden."));
  const on = el("input", { type: "checkbox", class: "form-check-input", id: "tk-wifiloc" });
  on.checked = w.on;
  on.addEventListener("change", async () => {
    if (await kiraSend("wifiloc|" + (on.checked ? 1 : 0))) toast("Gespeichert.");
  });
  return group(
    "WLAN-Ortung",
    hint("Hat das GPS 5 Minuten keine Position und ist das Gerät mit WLAN verbunden, bestimmt es die Position aus den WLANs in der Nähe (höchstens alle 10 Minuten, Genauigkeit etwa 20–200 m). Dafür gehen die Kennungen (MAC-Adressen) der WLANs in der Nähe an beacondb.net. Standard: aus."),
    el("div", { class: "form-check form-switch mb-2" }, on, el("label", { class: "form-check-label", for: "tk-wifiloc" }, "Position über WLAN, wenn GPS fehlt")),
    el("div", { class: "small text-muted mb-2" }, "Status: " + (w.status || "–")),
  );
}

function sosBox() {
  const s = state.sos;
  if (!s) return group("SOS", hint(state.kira ? "Braucht ThinkKira 0.7.0 oder neuer." : "Gerät verbinden."));
  const num = (id, label, v, min, max, unit) => {
    const i = el("input", { id, type: "number", class: "form-control form-control-sm", min: String(min), max: String(max), value: String(v) });
    return [el("div", { class: "col-4" }, el("label", { class: "form-label small mb-1", for: id }, `${label} (${unit})`), i), i];
  };
  const [dCol, d] = num("tk-sos-d", "Countdown", s.delay, 0, 30, "s");
  const [rCol, r] = num("tk-sos-r", "Wiederholen alle", s.repeat, 30, 3600, "s");
  const [cCol, c] = num("tk-sos-c", "Kanal", s.channel, 0, 7, "0–7");
  const t = el("input", { id: "tk-sos-t", type: "text", class: "form-control form-control-sm", maxlength: "47", value: s.text });
  // SOS-Art (ab 0.8.8)
  const x = state.sosX;
  const draft = x && (state.sosXDraft ??= { mode: x.mode, mesh: x.mesh, urls: [...x.urls] });
  let extra = [];
  if (x) {
    const mode = el("select", { id: "tk-sos-mode", class: "form-select form-select-sm" });
    const kiraNet = state.kira?.mode === "kira";
    [
      [0, kiraNet ? "ThinkKira-Netz (Kira-Funk)" : "Meshtastic-Netz (wie bisher)"],
      [2, "Eigene Einstellungen (Webhooks, Live-Standort)"],
    ].forEach(([v, l]) => mode.append(el("option", { value: String(v) }, l)));
    mode.value = draft.mode === 2 ? "2" : "0";
    mode.addEventListener("change", () => {
      draft.mode = +mode.value;
      renderSoon();
    });
    extra.push(el("div", { class: "mb-2" }, el("label", { class: "form-label small mb-1", for: "tk-sos-mode" }, "SOS geht an"), mode));
    if (draft.mode !== 2)
      extra.push(hint("SOS geht in das Funknetz, in dem das Gerät gerade ist (Meshtastic oder Kira-Funk). Es wird nicht gewechselt. Ist ein Live-Link eingetragen, geht der Live-Standort bei SOS an (alle 10 s, per WLAN) und danach zurück."));
    if (draft.mode === 2) {
      const mesh = el("input", { type: "checkbox", class: "form-check-input", id: "tk-sos-mesh" });
      mesh.checked = draft.mesh;
      mesh.addEventListener("change", () => (draft.mesh = mesh.checked));
      extra.push(
        hint("Bei SOS geht der Live-Standort automatisch an (alle 10 s) und nach „SOS beenden“ zurück in den alten Zustand. Die Webhooks bekommen alle 15 s die Position mit \"sos\": true (per WLAN)."),
        el("div", { class: "form-check form-switch mb-2" }, mesh, el("label", { class: "form-check-label", for: "tk-sos-mesh" }, "Zusätzlich ins Funknetz (Kanal oben)")),
        ...[0, 1, 2].map((i) => {
          const u = el("input", { type: "url", id: `tk-sos-u${i}`, class: "form-control form-control-sm", maxlength: "159", placeholder: "https://example.com/sos", value: draft.urls[i] });
          u.addEventListener("input", () => (draft.urls[i] = u.value.trim()));
          return el("div", { class: "mb-2" }, el("label", { class: "form-label small mb-1", for: u.id }, `Webhook ${i + 1}`), u);
        }),
      );
    }
  }
  return group(
    "SOS",
    hint("Zweittaste 3 s halten startet den Countdown (jede Taste bricht ab). Dann geht der Text mit deiner Position an alle im Kanal, wiederholt bis zum Abbruch."),
    ...extra,
    el("div", { class: "row g-2 mb-2" }, dCol, rCol, cCol),
    el("div", { class: "mb-2" }, el("label", { class: "form-label small mb-1", for: "tk-sos-t" }, "Text vor der Position"), t),
    btn(
      "SOS speichern",
      async () => {
        const text = t.value.replace(/[|\n]/g, " ").trim();
        if (!text) return toast("Bitte einen Text eingeben.", true);
        if (draft && draft.urls.some((u) => u && !/^https?:\/\/[^\s|]+$/.test(u))) return toast("Bitte gültige Webhook-Adressen eingeben (beginnen mit https://).", true);
        // Alle Befehle gleich in die Warteschlange (Reihenfolge bleibt), dann auf alle warten
        const cmds = [`sos|${+d.value}|${+r.value}|${+c.value}|${text}`];
        if (draft) {
          cmds.push(`sosx|${draft.mode}|${draft.mesh ? 1 : 0}`);
          for (let i = 0; i < 3; i++) if (draft.urls[i] !== x.urls[i]) cmds.push(`sosu|${i + 1}|${draft.urls[i]}`);
          state.sosXDraft = null;
        }
        if ((await Promise.all(cmds.map(kiraSend))).every(Boolean)) toast("SOS-Einstellungen gespeichert.");
      },
      "primary",
      "fa-save",
    ),
  );
}

function alarmBox() {
  if (!state.alarms) return group("Wecker & Erinnerungen", hint(state.kira ? "Braucht ThinkKira 0.7.0 oder neuer." : "Gerät verbinden."));
  const list = state.alarmsDraft ?? (state.alarmsDraft = state.alarms.map((a) => ({ ...a })));
  const rows = list.map((a, i) => {
    const time = el("input", { type: "time", class: "form-control form-control-sm", value: a.time, "aria-label": `Wecker ${i + 1}: Uhrzeit` });
    time.addEventListener("change", () => (a.time = time.value || "07:00"));
    const label = el("input", { type: "text", class: "form-control form-control-sm", value: a.label, maxlength: "24", "aria-label": `Wecker ${i + 1}: Text` });
    label.addEventListener("input", () => (a.label = label.value));
    const on = el("input", { type: "checkbox", class: "form-check-input", id: `tk-al-on-${i}` });
    on.checked = a.on;
    on.addEventListener("change", () => (a.on = on.checked));
    // eigene Knöpfe statt Bootstrap „btn-check“: das Theme der Webseite zeigt den gewählten Zustand dort nicht an
    const days = DAYS.map((n, b) => {
      const bt = el("button", { type: "button", id: `tk-al-${i}-${b}` }, n);
      const show = () => {
        const on = !!(a.days & (1 << b));
        bt.className = "btn btn-sm px-1 py-0 " + (on ? "btn-primary" : "btn-outline-secondary");
        bt.setAttribute("aria-pressed", on ? "true" : "false");
      };
      bt.addEventListener("click", () => {
        a.days ^= 1 << b;
        show();
      });
      show();
      return bt;
    });
    return el(
      "li",
      { class: "list-group-item px-0" },
      el(
        "div",
        { class: "d-flex flex-wrap gap-2 align-items-center" },
        el("div", { class: "form-check form-switch mb-0" }, on, el("label", { class: "form-check-label small", for: on.id }, "an")),
        el("div", { style: "width:7rem" }, time),
        el("div", { class: "flex-grow-1" }, label),
        el(
          "button",
          {
            type: "button",
            class: "btn btn-sm btn-light",
            title: "Löschen",
            "aria-label": `Wecker ${i + 1} löschen`,
            onclick: () => {
              list.splice(i, 1);
              renderSoon();
            },
          },
          el("i", { class: "fas fa-trash" }),
        ),
      ),
      el("div", { class: "btn-group mt-1", role: "group", "aria-label": "Tage" }, ...days),
    );
  });
  return group(
    "Wecker & Erinnerungen",
    hint("Bis zu 4 Wecker. Ohne gewählten Tag klingelt er einmal und schaltet sich dann aus. Eine Taste beendet das Klingeln."),
    rows.length ? el("ul", { class: "list-group list-group-flush mb-2" }, ...rows) : hint("Noch kein Wecker."),
    list.length < 4
      ? btn(
          "Wecker hinzufügen",
          () => {
            list.push({ time: "07:00", days: 31, on: true, label: "Wecker" });
            renderSoon();
          },
          "outline-secondary",
          "fa-plus",
        )
      : null,
    btn(
      "Wecker speichern",
      async () => {
        if (await kiraSend("al|" + alarmsText(list))) {
          state.alarmsDraft = null;
          toast("Wecker gespeichert.");
        }
      },
      "primary",
      "fa-save",
    ),
    hint("Im Schlafmodus („Maximal sparen“) kann ein Wecker bis zu einige Minuten später klingeln."),
  );
}

// Bausteine der ThinkKira-Funktionen; die Reiter setzen sie zusammen
function kiraBoxes() {
  const k = state.kira;
  // Funkmodus
  let modeBox;
  if (!k) {
    modeBox = group(
      "Funkmodus",
      el("div", { class: "alert alert-warning mb-0" }, "Keine Antwort vom ThinkKira-Modul. Bitte die neueste ThinkKira-Firmware über den Loader aufspielen."),
    );
  } else {
    const sel = el("select", { id: "tk-mode", class: "form-select form-select-sm" });
    sel.append(el("option", { value: "meshtastic" }, "Meshtastic (Standard, kompatibel mit allen Meshtastic-Geräten)"));
    sel.append(el("option", { value: "kira" }, "Kira-Funk (eigenes Netz, nur ThinkKira-Geräte)"));
    sel.value = k.mode;
    modeBox = group(
      "Funkmodus",
      el("div", { class: "mb-2" }, el("label", { class: "form-label small mb-1", for: "tk-mode" }, "Modus"), sel),
      hint(
        "Kira-Funk nutzt ein eigenes Sync-Word: Die Geräte hören nur noch andere ThinkKira-Geräte im Kira-Funk, nicht mehr das Meshtastic-Netz. Kanäle und Verschlüsselung bleiben gleich. Beim Wechsel startet das Gerät neu.",
      ),
      btn(
        "Modus speichern",
        async () => {
          if (sel.value === k.mode) return toast("Der Modus ist schon eingestellt.");
          if (await kiraSend("mode|" + sel.value)) toast("Gespeichert. Das Gerät startet neu – danach bitte neu verbinden.");
        },
        "primary",
        "fa-save",
      ),
    );
  }
  const bootBox = group(
    "ThinkKira",
    el("div", { class: "small mb-1" }, k ? "Version " + k.version : "ThinkKira antwortet nicht."),
    state.boot ? el("div", { class: "small text-muted" }, `Läuft seit ${laufzeit(state.boot.up)} · letzter Neustart: ${state.boot.reason} · frei ${state.boot.heap} KB` + (state.boot.full !== undefined ? ` · Bildwechsel seit Start: ${state.boot.full} voll (Blinken), ${state.boot.fast} schnell` : "")) : null,
    bootLogBox(),
  );

  // Statistik
  const st = state.kiraStats;
  const statKids = [];
  if (st?.counters) {
    const c = st.counters;
    const item = (label, v) => el("div", { class: "col-6 col-md-4" }, el("div", { class: "small text-muted" }, label), el("div", { class: "fw-bold" }, String(v)));
    statKids.push(
      el("div", { class: "row g-2 mb-3" }, item("Empfangen", c.rxGood), item("Empfangsfehler", c.rxBad), item("Gesendet", c.tx), item("Weitergeleitet", c.relay), item("Pings", c.pings), item("Antworten", c.pongs)),
    );
  }
  if (st?.heard?.length) {
    statKids.push(el("div", { class: "fw-bold small mb-1" }, "Zuletzt gehört"));
    statKids.push(
      table(
        ["Knoten", "RSSI", "SNR", "vor"],
        st.heard.map((h) => [nodeName(h.from), h.rssi + " dBm", h.snr.toFixed(1) + " dB", h.ago + " s"]),
      ),
    );
  }
  if (!st) statKids.push(hint("Noch keine Werte geladen."));
  const statBox = group(
    "Funk-Statistik",
    ...statKids,
    btn("Aktualisieren", () => kiraSend("stats"), "outline-secondary", "fa-sync"),
  );

  // Reichweitentest
  const rangeKids = [
    hint("Sendet einen Ping an alle direkt erreichbaren ThinkKira-Geräte (ohne Weiterleitung). Jede Antwort zeigt, wie gut beide Seiten sich hören."),
  ];
  if (st?.range?.length)
    rangeKids.push(
      table(
        ["#", "Gerät", "dort gehört", "hier gehört"],
        st.range.map((r) => [String(r.seq), nodeName(r.from), r.rssiThem + " dBm / " + r.snrThem.toFixed(1) + " dB", r.rssiUs + " dBm / " + r.snrUs.toFixed(1) + " dB"]),
      ),
    );
  const rangeBox = group(
    "Reichweitentest",
    ...rangeKids,
    btn(
      "Ping senden",
      async () => {
        if (await kiraSend("ping")) toast("Ping gesendet. Antworten erscheinen hier.");
      },
      "primary",
      "fa-satellite-dish",
    ),
  );

  const sensorBox = group(
    "Umweltsensor",
    hint(
      "Ein BME280, BME680, SHT31 o. ä. am I2C-Anschluss wird von Meshtastic erkannt. Einschalten am Gerät unter System → Umweltsensor oder hier unter Module → Telemetrie (Umweltmessung). Die Werte zeigt der Baustein „Umweltsensor“ auf der Startseite (Designer) und sie gehen als Telemetrie ins Mesh.",
    ),
  );
  if (state.device && k && !st && !state.kiraStatsAsked) {
    state.kiraStatsAsked = true;
    setTimeout(() => kiraSend("stats"), 0);
  }
  // Offline-Karte
  if (k && state.mapInfo === undefined && !state.mapAsked) {
    state.mapAsked = true;
    setTimeout(() => kiraSend("mapi"), 0);
  }
  const mi = state.mapInfo,
    up = state.mapUp;
  const mapBox = group(
    "Offline-Karte",
    mi
      ? el("div", { class: "small mb-2" }, `Im Gerät: ${Math.round(mi.size / 1024)} KB, Detailstufe ${mi.level}, ${mi.bbox[0].toFixed(2)}–${mi.bbox[2].toFixed(2)} N, ${mi.bbox[1].toFixed(2)}–${mi.bbox[3].toFixed(2)} O`)
      : el("div", { class: "small text-muted mb-2" }, mi === false ? "Keine Karte im Gerät." : "Frage das Gerät …"),
    up
      ? el(
          "div",
          {},
          el("div", { class: "small mb-1" }, `Übertrage „${up.label}“ … ${Math.round(up.sent / 1024)} von ${Math.round(up.total / 1024)} KB`),
          el("div", { class: "progress mb-2", role: "progressbar", "aria-label": "Fortschritt" }, el("div", { class: "progress-bar", style: `width:${Math.round((100 * up.sent) / up.total)}%` })),
          btn("Abbrechen", () => (up.cancel = true), "outline-danger", "fa-times"),
        )
      : el(
          "div",
          {},
          mapPicker(),
          btn(
            "Karte laden",
            async () => {
              const m = (state.mapList || FALLBACK_MAPS).find((x) => x.name === state.mapPick) ?? FALLBACK_MAPS[0];
              try {
                toast("Lade Karte „" + m.title + "“ …");
                const r = await fetch(firmwareUrl() + "?map=" + encodeURIComponent(m.name));
                if (!r.ok) throw deFehler("Karte nicht erreichbar (" + r.status + ").");
                await uploadMap(new Uint8Array(await r.arrayBuffer()), m.title);
              } catch (e) {
                toast(fehlerText(e), true);
              }
            },
            "primary",
            "fa-map",
          ),
          btn(
            "Kartendatei wählen …",
            async () => {
              const f = await pickFile(".tkm");
              if (f) await uploadMap(new Uint8Array(await f.arrayBuffer()), f.name);
            },
            "outline-secondary",
            "fa-folder-open",
          ),
          mi ? btn("Karte löschen", () => confirm("Die Offline-Karte im Gerät löschen?") && kiraSend("mapx"), "outline-danger", "fa-trash") : null,
          state.mapLogText
            ? btn(
                "Fehlerprotokoll kopieren",
                () => navigator.clipboard.writeText(state.mapLogText).then(() => toast("Protokoll kopiert – bitte an Sven/Claude schicken.")),
                "outline-secondary",
                "fa-clipboard",
              )
            : null,
        ),
    hint("Übertragung per USB dauert einige Minuten. Karten unter „Alle Wege“ enthalten alle Straßen und Wege (auch Feld-, Wander- und Radwege) und sind dafür kleiner. Die anderen decken mehr Fläche ab, mit weniger Wegen. Die passende Karte für deinen Standort ist mit 📍 markiert. Kartendaten © OpenStreetMap-Mitwirkende (ODbL)."),
  );
  // Energiesparprofil (E|profil|akku|lädt)
  const en = state.energy;
  let energyBox;
  if (k && en) {
    // [Nummer am Gerät, Name, Erklärung]; Automatik und Nur Nachrichten ab 0.8.0
    const PROFILES = [
      [3, "Automatik (empfohlen)", "Passt den GPS-Takt selbst an: Navigation, Kompass, Karte oder Track alle 2 s, beim Bedienen alle 2 min, in Ruhe nach Einstellung unten, beim Laden alle 30 s, bei fast leerem Akku alle 30 min. Bluetooth bleibt an, kein Neustart."],
      [0, "Wandern", "GPS alle 30 s, Position alle 15 min, Bluetooth an. Für unterwegs mit Navigation und Track."],
      [5, "Tour", "GPS alle 30 s, Bluetooth, WLAN und Licht aus. Für lange Touren mit Track: hält am längsten mit laufendem GPS. Verbinden danach nur noch per USB. Danach startet das Gerät neu."],
      [1, "Basis", "GPS alle 5 min, Position alle 30 min, Bluetooth an. Guter Alltag."],
      [4, "Nur Nachrichten", "GPS aus, Bluetooth an, Position nur stündlich. Für drinnen oder wenn kein Standort nötig ist."],
      [2, "Maximal sparen", "GPS aus, Bluetooth und WLAN aus. Das Gerät schläft und wacht bei Nachrichten und Tastendruck auf. Danach geht keine Verbindung per Bluetooth oder WLAN mehr – zurück über USB oder am Gerät (System → Energiesparen)."],
    ].filter(([n]) => n < 3 || (n === 5 ? versionAtLeastK("0.8.16") : versionAtLeastK("0.8.0")));
    const psel = el("select", { id: "tk-prof", class: "form-select form-select-sm" });
    if (en.profile === 255) psel.append(el("option", { value: "255" }, "Eigene Einstellungen"));
    PROFILES.forEach(([n, name]) => psel.append(el("option", { value: String(n) }, name)));
    psel.value = String(en.profile);
    const info = el("div", { class: "form-text mb-2" });
    const showInfo = () => (info.textContent = PROFILES.find(([n]) => n === +psel.value)?.[2] ?? "GPS, Bluetooth und Schlafmodus wurden von Hand oder per App eingestellt.");
    psel.addEventListener("change", showInfo);
    showInfo();
    energyBox = group(
      "Energiesparen",
      en.battery >= 0 ? el("div", { class: "small mb-2" }, `Akku ${en.battery} %${en.charging ? " (lädt)" : ""}`) : null,
      en.rate > 0 ? el("div", { class: "small mb-2" }, `Verbrauch ${(en.rate / 10).toFixed(1).replace(".", ",")} %/h – noch ca. ${Math.round((en.battery * 10) / en.rate)} h`) : null,
      el("div", { class: "mb-1" }, el("label", { class: "form-label small mb-1", for: "tk-prof" }, "Profil"), psel),
      info,
      btn(
        "Profil übernehmen",
        async () => {
          if (psel.value === String(en.profile)) return toast("Das Profil ist schon eingestellt.");
          if (await kiraSend("prof|" + psel.value)) toast("Gespeichert. Falls nötig startet das Gerät neu – dann bitte neu verbinden.");
        },
        "primary",
        "fa-leaf",
      ),
      en.profile === 3 && en.gpsRest !== null ? gpsRestBox(en) : null,
    );
  } else energyBox = group("Energiesparen", hint(k ? "Braucht ThinkKira 0.6.0 oder neuer." : "Gerät verbinden."));
  return { modeBox, statBox, rangeBox, mapBox, energyBox, sensorBox, bootBox };
}

// Automatik: GPS in Ruhe (Gerät ab 0.8.13). Zwischen zwei Suchen schläft der Empfänger.
function gpsRestBox(en) {
  const OPTS = ["alle 2 min", "alle 5 min (Standard)", "alle 15 min (spart am meisten)", "immer an (schnellster Fix, braucht mehr Akku)"];
  const sel = el("select", { id: "tk-gpsrest", class: "form-select form-select-sm" });
  OPTS.forEach((t, i) => sel.append(el("option", { value: String(i), selected: i === en.gpsRest ? "" : null }, t)));
  sel.addEventListener("change", async () => {
    if (await kiraSend("gpsrest|" + sel.value)) toast("Gespeichert.");
  });
  return el(
    "div",
    { class: "mt-3" },
    el("label", { class: "form-label small mb-1", for: "tk-gpsrest" }, "GPS in Ruhe"),
    sel,
    hint("Wie oft das GPS sucht, wenn du das Gerät nicht bedienst und nicht navigierst. Dazwischen schläft der Empfänger. „Immer an“: kein Schlaf, Position sofort da, Akku hält kürzer. Bei fast leerem Akku gilt immer 30 min."),
  );
}

function table(head, rows) {
  return el(
    "div",
    { class: "table-responsive" },
    el(
      "table",
      { class: "table table-sm table-striped mb-2" },
      el("thead", {}, el("tr", {}, ...head.map((h) => el("th", {}, h)))),
      el("tbody", {}, ...rows.map((r) => el("tr", {}, ...r.map((c) => el("td", {}, c))))),
    ),
  );
}

function pageSystem() {
  const bootBox = kiraBoxes().bootBox;
  const restore = el("input", { type: "file", class: "form-control form-control-sm", accept: "application/json,.json" });
  restore.addEventListener("change", () => restoreBackup(restore.files[0]));
  return grid(
    group(
      "Sicherung",
      hint("Alle Einstellungen, Kanäle und den Namen als Datei sichern oder zurückspielen."),
      btn("Alle Einstellungen sichern", downloadBackup, "primary", "fa-download"),
      el("div", { class: "mt-3" }, el("label", { class: "form-label small mb-1" }, "Sicherung wiederherstellen"), restore),
    ),
    group(
      "Gerät",
      btn("Neustart", () => state.device?.reboot(2), "outline-secondary", "fa-redo"),
      btn(
        "Werkseinstellungen",
        () => {
          if (confirm("Alle Einstellungen auf Werkseinstellungen zurücksetzen?")) state.device?.factoryResetConfig();
        },
        "outline-danger",
        "fa-exclamation-triangle",
      ),
    ),
    bootBox,
  );
}

// ---------- Nachrichten & Knoten ----------
const hex = (n) => "!" + (n >>> 0).toString(16).padStart(8, "0");
function nodeLabel(num) {
  if (num === state.myNodeNum) return "Ich";
  const u = state.nodes.get(num)?.user;
  return u?.longName || u?.shortName || hex(num);
}
const agoText = (sec) => {
  if (!sec) return "–";
  const d = Date.now() / 1000 - sec;
  return d < 90 ? "gerade eben" : d < 5400 ? `vor ${Math.round(d / 60)} min` : d < 172800 ? `vor ${Math.round(d / 3600)} h` : `vor ${Math.round(d / 86400)} Tagen`;
};
function distKm(a, b) {
  if (!a?.latitudeI || !b?.latitudeI) return null;
  const r = Math.PI / 180, la1 = a.latitudeI * 1e-7, la2 = b.latitudeI * 1e-7;
  const h = Math.sin(((la2 - la1) * r) / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(((b.longitudeI - a.longitudeI) * 1e-7 * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
const kmText = (d) => (d === null ? "–" : d < 1 ? Math.round(d * 1000) + " m" : d.toFixed(d < 10 ? 1 : 0).replace(".", ",") + " km");

function pageMessages() {
  state.unread = 0;
  const chans = state.channels.filter((c) => c && c.role !== 0);
  const others = [...state.nodes.values()].filter((n) => n.num !== state.myNodeNum).sort((a, b) => (b.lastHeard ?? 0) - (a.lastHeard ?? 0));
  const sel = el("select", { class: "form-select form-select-sm", "aria-label": "Empfänger", onchange: (e) => ((state.msgTo = e.target.value), render()) });
  sel.append(el("optgroup", { label: "An alle im Kanal" }, ...chans.map((c) => el("option", { value: "ch:" + c.index }, `Kanal ${c.index}: ${c.settings?.name || (c.index === 0 ? "Standard" : "ohne Namen")}`))));
  if (others.length) sel.append(el("optgroup", { label: "Direkt an" }, ...others.map((n) => el("option", { value: "dm:" + n.num }, nodeLabel(n.num)))));
  if (![...sel.querySelectorAll("option")].some((o) => o.value === state.msgTo)) state.msgTo = "ch:0";
  sel.value = state.msgTo;
  const [kind, id] = state.msgTo.split(":");
  const inConv = (m) => (kind === "ch" ? m.to === 0xffffffff && m.channel === +id : (m.from === +id && m.to === state.myNodeNum) || (m.mine && m.to === +id));
  const list = state.messages.filter(inConv);
  // Entwurf und Fokus bleiben beim Neuzeichnen (jede neue Nachricht zeichnet die Seite neu)
  const hadFocus = document.activeElement?.classList?.contains("tk-msg-input");
  const txt = el("input", { type: "text", class: "form-control tk-msg-input", maxlength: "200", placeholder: "Nachricht …", "aria-label": "Nachricht", value: state.msgDraft ?? "" });
  txt.addEventListener("input", () => (state.msgDraft = txt.value));
  if (hadFocus) setTimeout(() => txt.focus(), 0);
  const send = async () => {
    const t = txt.value.trim();
    if (!t) return;
    try {
      const dest = kind === "ch" ? "broadcast" : +id;
      const ch = kind === "ch" ? +id : 0;
      state.messages.push({ from: state.myNodeNum, to: kind === "ch" ? 0xffffffff : +id, channel: ch, text: t, time: Date.now(), mine: true });
      txt.value = state.msgDraft = "";
      render();
      await state.device.sendText(t, dest, true, ch);
    } catch (e) {
      toast("Nicht gesendet: " + fehlerText(e), true);
    }
  };
  txt.addEventListener("keydown", (e) => e.key === "Enter" && send());
  const box = el(
    "div",
    { class: "border rounded p-2 mb-2 tk-chat", style: "height:50vh;min-height:240px;overflow:auto" },
    ...(list.length
      ? list.map((m) =>
          el(
            "div",
            { class: "d-flex mb-2 " + (m.mine ? "justify-content-end" : "") },
            el(
              "div",
              { class: "px-2 py-1 rounded " + (m.mine ? "text-bg-primary" : "bg-body-secondary"), style: "max-width:80%" },
              el("div", { class: "small opacity-75" }, (m.mine ? "Ich" : nodeLabel(m.from)) + " · " + new Date(m.time).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })),
              el("div", { style: "white-space:pre-wrap;word-break:break-word" }, m.text),
            ),
          ),
        )
      : [el("div", { class: "text-muted small" }, "Noch keine Nachrichten in diesem Gespräch.")]),
  );
  setTimeout(() => (box.scrollTop = box.scrollHeight), 0);
  return el(
    "div",
    {},
    el("div", { class: "mb-2" }, sel),
    box,
    el("div", { class: "input-group" }, txt, el("button", { type: "button", class: "btn btn-primary", onclick: send }, icon("fa-paper-plane"), "Senden")),
    hint("Hier erscheinen Nachrichten, die ankommen, solange die Seite verbunden ist. Ältere stehen am Gerät unter Nachrichten."),
  );
}

function pageNodes() {
  const me = state.nodes.get(state.myNodeNum);
  const list = [...state.nodes.values()].filter((n) => n.num !== state.myNodeNum).sort((a, b) => (b.lastHeard ?? 0) - (a.lastHeard ?? 0));
  if (!list.length) return el("p", { class: "text-muted" }, "Das Gerät kennt noch keine anderen Knoten.");
  const rows = list.map((n) => {
    const bat = n.deviceMetrics?.batteryLevel;
    return [
      el("div", {}, el("div", { class: "fw-bold" }, nodeLabel(n.num)), el("div", { class: "small text-muted" }, (n.user?.shortName ? n.user.shortName + " · " : "") + hex(n.num))),
      agoText(n.lastHeard),
      bat ? (bat > 100 ? "Netzteil" : bat + " %") : "–",
      kmText(distKm(me?.position, n.position)),
      n.snr ? n.snr.toFixed(1) + " dB" : "–",
      n.hopsAway === undefined ? "–" : n.hopsAway === 0 ? "direkt" : n.hopsAway + " Sprünge",
      el(
        "button",
        {
          type: "button",
          class: "btn btn-sm btn-outline-primary",
          title: "Nachricht schreiben",
          onclick: () => {
            state.msgTo = "dm:" + n.num;
            state.page = "messages";
            render();
          },
        },
        el("i", { class: "fas fa-envelope" }),
      ),
    ];
  });
  return el(
    "div",
    {},
    table(["Knoten", "Zuletzt gehört", "Akku", "Abstand", "Signal", "Weg", ""], rows),
    hint("Abstand nur, wenn beide ihre Position senden. Auf der Seite „Karte“ siehst du die Knoten mit Position."),
  );
}

function pageContent() {
  const p = state.page;
  if (p === "device") return pageDevice();
  if (p === "messages") return pageMessages();
  if (p === "nodes") return pageNodes();
  if (p === "channels") return pageChannels();
  if (p === "cfg:power") return el("div", {}, grid(kiraBoxes().energyBox), pageConfig("power"));
  if (p === "cfg:position") return el("div", {}, pageConfig("position"), grid(navBox(), liveBox(), wifiLocBox()));
  if (p === "cfg:device") return el("div", {}, grid(ledBox()), pageConfig("device"));
  if (p.startsWith("cfg:")) return pageConfig(p.slice(4));
  if (p === "modules") return el("div", {}, grid(kiraBoxes().sensorBox), pageModules());
  if (p === "canned") return pageCanned();
  if (p === "kira") {
    const b = kiraBoxes();
    return el("div", {}, grid(b.modeBox, b.statBox), grid(b.rangeBox));
  }
  if (p === "sos") return grid(sosBox(), alarmBox());
  if (p === "map") return grid(kiraBoxes().mapBox);
  return pageSystem();
}

// ---------- Rahmen ----------

const toast = (text, bad = false) => showMsg(text, bad);

function wlanHelpBox() {
  const url = "https://" + state.wlanHost;
  return el(
    "div",
    { class: "alert alert-info" },
    el("div", { class: "fw-bold mb-1" }, "So klappt die Verbindung per WLAN:"),
    el(
      "ol",
      { class: "mb-0" },
      el("li", {}, "Gerät und Computer sind im selben WLAN. WLAN ist am Gerät eingeschaltet (Konfigurator → Einstellungen → WLAN). Bluetooth ist dann aus."),
      el("li", {}, "Die Adresse steht auf dem Gerät unter Menü → WLAN & Web."),
      el("li", {}, "„Per WLAN verbinden“ drücken. Fragt der Browser nach Zugriff auf „Geräte im lokalen Netzwerk“: Zulassen. Das gilt dauerhaft für diese Seite."),
      el("li", {}, "Wurde es abgelehnt: Schloss-Symbol links neben der Adresszeile → „Lokales Netzwerk“ → Zulassen, Seite neu laden."),
      el(
        "li",
        {},
        "Nur falls es so nicht klappt (älterer Browser): einmal ",
        el("a", { href: url, target: "_blank", rel: "noopener" }, url + " öffnen"),
        " und die Zertifikats-Warnung bestätigen (Erweitert → Weiter zu …).",
      ),
    ),
  );
}

function render() {
  if (!root) return;
  const connected = !!state.device;
  const hasSerial = "serial" in navigator;
  const hasBle = "bluetooth" in navigator;
  const ok = state.status === "verbunden";

  const bar = deviceBar({
    connected,
    busy: false,
    status: ok ? "verbunden" + (state.transportKind ? " per " + state.transportKind : "") : state.status,
    version: state.kira?.version,
    host: state.wlanHost,
    onHost: (v) => (state.wlanHost = v),
    connect: (kind) => connect(kind),
    disconnect,
    onError: (t) => toast(t, true),
  });

  const kids = [bar];

  if (!connected && state.wlanHelp) kids.push(wlanHelpBox());
  if (!hasSerial && !hasBle)
    kids.push(el("div", { class: "alert alert-warning" }, "Dein Browser kann nicht auf USB oder Bluetooth zugreifen. Bitte Chrome oder Edge am Computer verwenden."));

  if (!connected) {
    kids.push(
      el(
        "p",
        { class: "text-muted" },
        "Gerät per USB-Kabel, Bluetooth oder WLAN verbinden. Danach lassen sich alle Einstellungen ändern. Für WLAN muss das Gerät im selben Netz sein; seine Adresse steht auf dem Gerät unter Menü → WLAN & Web.",
      ),
    );
  } else {
    kids.push(infoRow());
    // Am Handy eine Auswahlliste statt 17 Knöpfen
    const go = (id) => {
      state.page = id;
      render();
    };
    const pick = el("select", { class: "form-select mb-3 d-md-none", "aria-label": "Bereich wählen", onchange: (e) => go(e.target.value) });
    for (const pg of PAGES) pick.append(el("option", { value: pg.id, selected: state.page === pg.id ? "" : null }, pg.title + (pg.id === "messages" && state.unread ? ` (${state.unread} neu)` : "")));
    const nav = el("ul", { class: "nav nav-pills flex-wrap gap-1 mb-3 d-none d-md-flex" });
    for (const pg of PAGES)
      nav.append(
        el(
          "li",
          { class: "nav-item" },
          el(
            "button",
            {
              type: "button",
              class: "nav-link py-1 px-2" + (state.page === pg.id ? " active" : ""),
              onclick: () => {
                state.page = pg.id;
                render();
              },
            },
            icon(pg.ic),
            pg.title,
            pg.id === "messages" && state.unread && state.page !== "messages" ? el("span", { class: "badge text-bg-danger ms-1" }, String(state.unread)) : null,
          ),
        ),
      );
    kids.push(pick, nav, pageContent());
  }
  root.replaceChildren(...kids.filter(Boolean));
}

export function mount(target = "#tk-config") {
  root = typeof target === "string" ? document.querySelector(target) : target;
  if (!root) return;
  render();
}

// Automatisch starten, wenn der Platzhalter da ist
if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => mount());
  else mount();
}

openSharedPoint(); // „An Gerät“ von der Live-Seite: zum Reiter Karte
