// ThinkKira Konfigurator
// Verbindet sich per USB (Web Serial) oder Bluetooth (Web Bluetooth) mit dem Gerät und
// bearbeitet alle Einstellungen. Einbettung: <div id="tk-config"></div> + dieses Modul + CSS.
// SPDX-License-Identifier: GPL-3.0-only
import "./shim.js";
import { tr } from "./i18n.js";
import "./style.css";
import { MeshDevice, Protobuf } from "@meshtastic/core";
import { TransportSerial as TransportWebSerial } from "./serial.js";
import { TransportWebBluetooth } from "@meshtastic/transport-web-bluetooth";
import { openWlan, cleanHost, watchDevice, within } from "./live.js";
import { create, toJson, fromJson, clone } from "@bufbuild/protobuf";
import { renderMessage, neueFelder, telemetrieAn, mitTelemetrie, el, group, fehlerText, deFehler } from "./form.js";
import { SECTION_LABELS, humanize } from "./labels.js";
import { deviceBar, showMsg } from "./devicebar.js";
import { einstellungenZeigen, enumText, werte, feldNamen, funkAbschnitte, dateiWaehlen } from "./einstellungen.js";
import { mqttSeite, mqttWert, mqttAntwort } from "./mqtt.js";
import { fuerAlleKnopf, einstellungen } from "./fueralle.js";
import { kiraBefehl, geschrieben, seitenSchutz } from "./speichern.js";
import { chipNummer, neuerSchluessel, ohneFremdeSchluessel, sicherheitSenden } from "./schluessel.js";
import { festerStandortBox } from "./standort.js";

const P = Protobuf;
const STATUS_CONFIGURED = 7;

const state = {
  device: null,
  status: "getrennt",
  myNodeNum: 0,
  chip: "", // eindeutige Nummer des Chips, bleibt immer gleich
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
const schutz = seitenSchutz(); // offene Seite nicht neu zeichnen, solange dort etwas geändert wird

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

// Gleich nach dem Verbinden geht die erste Frage manchmal verloren: ohne Antwort noch dreimal fragen
const kiraNachfragen = (device, cmd) => [4000, 9000, 16000].forEach((ms) => setTimeout(() => state.device === device && !state.kira && kiraSend(cmd), ms));
async function connect(kind, port = null) {
  try {
    setStatus("verbinde …");
    const transport =
      kind === "host"
        ? await window.ThinkKiraHost.transport() // Verbindung des ThinkKira-Programms mitbenutzen
        : kind === "serial"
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
    state.transportKind = { serial: "USB", wlan: "WLAN", ble: "Bluetooth", host: { serial: "USB", wlan: "WLAN", ble: "Bluetooth" }[window.ThinkKiraHost?.art] }[kind];
    state.config = {};
    state.moduleConfig = {};
    state.channels = [];
    state.nodes.clear();
    state.messages = [];
    state.unread = 0;
    state.kira = null;
    state.battNote = undefined;
    state.energy = null;
    state.sos = null;
    state.sosX = null;
    state.sosXDraft = null;
    state.sosEntwurf = state.nameEntwurf = state.modusEntwurf = state.antwortEntwurf = state.apEntwurf = null;
    state.live = null;
    state.liveFrage = 0;
    state.mq = null;
    state.mqAlt = undefined;
    state.mqFrage = 0;
  state.wifiLoc = null;
    state.wifiLoc = null;
    state.boot = null;
    state.kiraStats = null;
    state.kiraStatsAsked = false;
    state.wifiNets = null;
    state.wifi = null;
    state.wifiSaved = state.wifiSavedBuf = null;
    state.wifiSavedAsked = false;
    state.ap = null;
    state.apAsked = false;
    state.wifiEdit = null;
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
        kiraNachfragen(device, "get");
      }
      else if (s === 2 && state.device === device && !state.closing) {
        // Gerät weg (Kabel gezogen, Neustart, Bluetooth aus): aufräumen
        closeConnection(device, transport);
        resetConnection("Verbindung verloren");
      }
      else if (s === 6) setStatus("lese Einstellungen …");
    });
    device.events.onMyNodeInfo.subscribe((i) => {
      state.myNodeNum = i.myNodeNum;
      state.chip = chipNummer(i);
    });
    device.events.onDeviceMetadataPacket.subscribe((m) => {
      state.metadata = m.data;
      renderSoon();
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

    // Startet das Gerät gerade noch, geht die erste Anfrage verloren: nachfassen, bis etwas kommt
    const nachfassen = setInterval(() => {
      if (state.device !== device || state.status === "verbunden") return clearInterval(nachfassen);
      if (Date.now() - state.lastFrame > 4000) device.configure().catch(() => {});
    }, 5000);
    await device.configure();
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

// Nach dem Speichern startet das Gerät neu (nach etwa 7 s). 25 s lang jede Sekunde nachfragen; kommt 4 s nichts mehr,
// ist es ein Neustart: Verbindung sauber trennen. Im ThinkKira-Programm verbindet sich das Werkzeug von selbst wieder
// und liest dabei die gespeicherten Werte vom Gerät.
// still: das Gerät hat vielleicht schon eine neue Mesh-Nummer. Nichts mehr an die alte schicken (ginge sonst ins Funknetz),
// nur den Neustart (nach 7 s) abwarten.
async function watchReboot(dev, still) {
  if (still) await new Promise((r) => setTimeout(r, 7000));
  const t0 = Date.now();
  while (Date.now() - t0 < 25000) {
    if (state.device !== dev) return;
    if (!still && dev.queue?.queue?.every((q) => q.sent)) kiraSend("hb");
    await new Promise((r) => setTimeout(r, 1000));
    if (state.device === dev && Date.now() - state.lastFrame > 4000) {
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
  state.kiraStats = null;
  state.wifiNets = null;
  state.wifiScanning = false;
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
  if (state.status === s) return renderSoon(); // z. B. meldet configure() „verbunden“ nach 60 s noch einmal
  state.status = s;
  render();
}

let renderTimer = 0;
// Auffrischen, weil etwas vom Gerät kam. Die offene Seite bleibt stehen, solange dort jemand tippt oder etwas geändert hat.
function renderSoon() {
  if (renderTimer) return;
  renderTimer = setTimeout(() => {
    renderTimer = 0;
    if (schutz.gedrueckt) return renderSoon(); // sonst geht der Klick verloren
    render(true);
  }, 150);
}

// ---------- Speichern ----------

// einzeln: ohne Bündelung (begin/commit). Nötig beim Schlüssel: Danach hat das Gerät sofort eine neue Mesh-Nummer,
// ein „commit“ an die alte Nummer käme nicht mehr an.
async function withEdit(fn, einzeln) {
  const d = state.device;
  if (!d) return toast("Bitte zuerst das Gerät verbinden.", true);
  if (root?.querySelector(".is-invalid")) return toast("Bitte zuerst die rot markierten Felder prüfen.", true);
  // Rückmeldung direkt am Knopf und als Meldung unten rechts (auch wenn die Seite weit gescrollt ist)
  const b = document.activeElement?.tagName === "BUTTON" ? document.activeElement : null;
  const label = b?.innerHTML;
  let ok = false; // Rückgabe: alles zum Gerät geschrieben
  if (b) {
    b.disabled = true;
    b.replaceChildren(el("span", { class: "spinner-border spinner-border-sm me-1", "aria-hidden": "true" }), "Speichere …");
  }
  toast("Speichere …");
  try {
    // Nicht auf die Bestätigungen (ACK) warten: die kommen vom Gerät nicht immer, dann hinge das Speichern ewig.
    // Die Befehle werden in Reihenfolge in die Sendewarteschlange gelegt; fertig, wenn alle zum Gerät geschrieben sind.
    // Echte Fehler (z. B. zu groß für ein Paket) und Ablehnungen vom Gerät aber melden, nur „Timeout“ (3) nicht.
    let fehler = null;
    const quiet = (pr) =>
      pr?.catch?.((e) => {
        console.warn("Speichern:", e);
        if (e instanceof Error) fehler ??= e;
        else if (e?.error && e.error !== 3) fehler ??= deFehler("Das Gerät hat die Einstellung abgelehnt.");
      });
    if (!einzeln) quiet(d.beginEditSettings?.());
    quiet(fn(d));
    if (!einzeln) quiet(d.commitEditSettings());
    if (!(await geschrieben(d))) throw deFehler("Das Gerät nimmt keine Daten an.");
    if (fehler) throw fehler;
    toast("Gespeichert und ans Gerät übertragen. Es übernimmt die Einstellungen (startet ggf. neu).");
    state.dirty = false;
    ok = true;
    watchReboot(d, einzeln);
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
  return ok;
}

// msg = Werte der gezeigten Seite. state.config kann inzwischen eine neue Antwort vom Gerät enthalten
const zeigen = (wo, section, msg) => (msg ? (wo[section] = msg) : wo[section]);
const saveConfig = (section, msg) =>
  section === "security"
    ? withEdit((d) => sicherheitSenden(d, zeigen(state.config, section, msg)), true)
    : withEdit((d) => d.setConfig(create(P.Config.ConfigSchema, { payloadVariant: { case: section, value: zeigen(state.config, section, msg) } })));
const saveModule = (section, msg) =>
  withEdit((d) =>
    d.setModuleConfig(create(P.ModuleConfig.ModuleConfigSchema, { payloadVariant: { case: section, value: zeigen(state.moduleConfig, section, msg) } })),
  );

// ---------- Backup ----------

function backupObject() {
  const out = { thinkkira: 1, created: new Date().toISOString(), chip: state.chip, config: {}, moduleConfig: {}, channels: [], owner: null };
  for (const [k, v] of Object.entries(state.config))
    out.config[k] = toJson(P.Config.ConfigSchema, create(P.Config.ConfigSchema, { payloadVariant: { case: k, value: v } }));
  for (const [k, v] of Object.entries(state.moduleConfig))
    out.moduleConfig[k] = toJson(P.ModuleConfig.ModuleConfigSchema, create(P.ModuleConfig.ModuleConfigSchema, { payloadVariant: { case: k, value: v } }));
  out.telemetrieSenden = telemetrieAn(state.moduleConfig.telemetry);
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
  const { config, fremd } = ohneFremdeSchluessel(data, state.chip);
  const ok = await withEdit((d) => {
    // ohne await: Reihenfolge bleibt über die Sendewarteschlange erhalten (siehe withEdit)
    const all = [];
    for (const j of Object.values(config)) all.push(d.setConfig(fromJson(P.Config.ConfigSchema, j)));
    for (const j of Object.values(data.moduleConfig ?? {})) all.push(d.setModuleConfig(mitTelemetrie(fromJson(P.ModuleConfig.ModuleConfigSchema, j), data.telemetrieSenden ?? telemetrieAn(state.moduleConfig.telemetry))));
    for (const j of data.channels ?? []) all.push(d.setChannel(fromJson(P.Channel.ChannelSchema, j)));
    if (data.owner) all.push(d.setOwner(fromJson(P.Mesh.UserSchema, data.owner)));
    return Promise.all(all);
  });
  if (ok && fremd) toast("Sicherung eingespielt. Die Mesh-Nummer dieses Geräts bleibt, damit nicht zwei Geräte dieselbe haben.");
}

// ---------- Mesh-Nummer ----------
const meshNummer = () => (state.myNodeNum ? "!" + (state.myNodeNum >>> 0).toString(16).padStart(8, "0") : "–");
async function neueMeshNummer() {
  const alt = state.config.security;
  if (!alt?.publicKey?.length) return toast("Das Gerät hat noch keinen Schlüssel. Bitte zuerst unter „Funk“ die Region wählen.", true);
  if (!confirm("Diesem Gerät eine neue Mesh-Nummer geben? Das Gerät startet neu. Andere sehen es dann als neues Gerät, die alte Nummer kommt nicht zurück. Name, Kanäle und Einstellungen bleiben.")) return;
  // Nur den privaten Schlüssel schicken: den öffentlichen und die Nummer rechnet das Gerät aus
  const neu = clone(P.Config.Config_SecurityConfigSchema, alt);
  neu.privateKey = neuerSchluessel();
  neu.publicKey = new Uint8Array();
  const ok = await withEdit((d) => sicherheitSenden(d, neu), true);
  if (ok) toast("Neue Mesh-Nummer wird übernommen. Das Gerät startet neu.");
}
const meshNummerBox = () =>
  group(
    "Mesh-Nummer",
    el("div", { class: "mb-2" }, "Jetzige Nummer: ", el("strong", {}, meshNummer())),
    hint("Jedes Gerät braucht eine eigene Nummer. Haben zwei Geräte dieselbe, gib einem davon hier eine neue."),
    btn("Neue Mesh-Nummer", neueMeshNummer, "outline-danger", "fa-random"),
  );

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
    if (state.config.device) state.config.device.ledHeartbeatDisabled = !state.led.beat; // sonst setzt „Speichern“ es zurück
    renderSoon();
    return;
  }
  if (kind === "AP") {
    // WLAN-Zugangspunkt: AP|modus|name|status
    state.ap = { mode: +a, ssid: b ?? "", status: rest.join("|") };
    renderSoon();
    return;
  }
  if (kind === "WL") {
    // WLAN-Ortung: WL|an|status
    state.wifiLoc = { on: a === "1", status: b ?? "" };
    renderSoon();
    return;
  }
  if (kind === "mq") {
    state.mqAlt = false;
    state.mq = mqttAntwort([a, b]);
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
    if (!state.sosXDraft?.neu) state.sosXDraft = null; // Gerätestand gilt
    renderSoon();
    return;
  }
  if (kind === "Ou") {
    if (state.sosX && +a >= 1 && +a <= 3) state.sosX.urls[+a - 1] = [b, ...rest].filter((x) => x !== undefined).join("|");
    if (!state.sosXDraft?.neu) state.sosXDraft = null;
    renderSoon();
    return;
  }
  if (kind === "O") {
    state.sos = { delay: +a, repeat: +b, channel: +rest[0], text: rest.slice(1).join("|") };
    renderSoon();
    return;
  }
  if (kind === "bn") {
    // Akku-Hinweis: bn|n (0 aus, 1 80 %, 2 90 %, 3 voll)
    state.battNote = +a;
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
      if (state.wifiAktion && state.page === "cfg:network") render(); // selbst geändert: Liste gleich zeigen
      else renderSoon();
      state.wifiAktion = false;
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
    if (versionAtLeastK("0.8.10") && !state.mq && state.mqAlt === undefined) {
      state.mqAlt = true; // Antwort steht aus
      kiraSend("mqtt");
    }
    if (versionAtLeastK("0.8.14") && !state.wifiLoc) kiraSend("wifiloc");
    if (versionAtLeastK("0.8.26") && !state.led) kiraSend("led");
    if (versionAtLeastK("0.8.19") && state.battNote === undefined) kiraSend("battnote");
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
      state.page === "kira" ? render() : renderSoon();
      toast("Antwort von " + nodeName(b) + ": " + r.rssiUs + " dBm");
    }
    return;
  }
  if (kind === "s" && a === "end") {
    state.kiraStats = state.kiraPending;
    state.kiraPending = null;
    state.page === "kira" ? render() : renderSoon();
    return;
  }
  if (kind === "err" && a === "unbekannter Befehl" && state.mqAlt) return void (state.mqAlt = false); // ältere Firmware ohne MQTT-Auswahl
  if (kind === "err") {
    toast("Gerät meldet: " + a, true);
    return;
  }
  if (kind !== "w") return;
  if (a === "end") {
    clearTimeout(scanTimer);
    state.wifiScanning = false;
    state.wifiNets.sort((x, y) => y.rssi - x.rssi);
    state.page === "cfg:network" ? render() : renderSoon();
    if (b === "-1") toast("Diese Firmware kann keine WLAN-Suche.", true);
    else toast(state.wifiNets.length ? state.wifiNets.length + " WLAN-Netze gefunden. Bitte unten auswählen." : "Keine WLAN-Netze gefunden.");
    return;
  }
  const ssid = rest.join("|");
  if (state.wifiNets && !state.wifiNets.some((n) => n.ssid === ssid)) state.wifiNets.push({ ssid, rssi: parseInt(a, 10), open: b === "1" });
}

// true, sobald der Befehl beim Gerät ist (siehe speichern.js)
const kiraSend = (cmd) => kiraBefehl(state.device, cmd);
// Vom Nutzer ausgelöst: sagt Bescheid, wenn es nicht geklappt hat
async function kiraSpeichern(cmd) {
  const ok = await kiraSend(cmd);
  if (!ok) toast(new TextEncoder().encode(cmd).length > 233 ? "Zu lang. Bitte kürzen und noch einmal speichern." : "Nicht gespeichert: Das Gerät nimmt keine Daten an.", true);
  return ok;
}
// Einstellungen neu vom Gerät lesen (z. B. ändert ein Energieprofil auch GPS und Bluetooth)
async function neuLesen(...bereiche) {
  const d = state.device;
  if (!d) return;
  const T = P.Admin.AdminMessage_ConfigType;
  for (const b of bereiche) d.getConfig(T[b.toUpperCase() + "_CONFIG"])?.catch?.(() => {});
  await geschrieben(d);
  await new Promise((r) => setTimeout(r, 600));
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
// „Für alle übernehmen“ (nur im ThinkKira-Programm mit mehreren verbundenen Geräten): fn(d) setzt die Einstellung
const fuerAlle = (was, fn) => fuerAlleKnopf({ was, hier: () => withEdit(fn), senden: einstellungen(fn), klasse: "me-2 mt-2" });
const configSetzen = (section, msg) => (d) => d.setConfig(create(P.Config.ConfigSchema, { payloadVariant: { case: section, value: zeigen(state.config, section, msg) } }));
const moduleSetzen = (section, msg) => (d) =>
  d.setModuleConfig(create(P.ModuleConfig.ModuleConfigSchema, { payloadVariant: { case: section, value: zeigen(state.moduleConfig, section, msg) } }));
const grid = (...cols) => el("div", { class: "row g-3 mb-3" }, ...cols.filter(Boolean).map((c) => el("div", { class: "col-lg-6" }, c)));
const hint = (t) => el("div", { class: "form-text mb-2" }, t);

const PAGES = [
  { id: "device", title: "Gerät", ic: "fa-microchip" },
  { id: "messages", title: "Nachrichten", ic: "fa-envelope" },
  { id: "nodes", title: "Knoten", ic: "fa-users" },
  { id: "channels", title: "Kanäle", ic: "fa-comments" },
  { id: "cfg:lora", title: "Funk", ic: "fa-broadcast-tower" },
  { id: "kira", title: "Kira-Funk", ic: "fa-satellite-dish" },
  { id: "cfg:position", title: "Standort", ic: "fa-map-marker-alt" },
  { id: "cfg:power", title: "Energie", ic: "fa-battery-three-quarters" },
  { id: "cfg:network", title: "WLAN", ic: "fa-wifi" },
  { id: "cfg:bluetooth", title: "Bluetooth", ic: "fa-mobile-alt" },
  { id: "cfg:display", title: "Anzeige", ic: "fa-tv" },
  { id: "cfg:security", title: "Sicherheit", ic: "fa-lock" },
  { id: "mqtt", title: "MQTT", ic: "fa-cloud", wenn: () => !!state.mq },
  { id: "modules", title: "Module", ic: "fa-puzzle-piece" },
  { id: "sos", title: "SOS", ic: "fa-bell" },
  { id: "system", title: "System", ic: "fa-cog" },
];

// ---------- Einstellungen im ThinkKira-Programm (einstellungen.js) ----------
const configSchema = (section) => P.Config.ConfigSchema.fields.find((f) => f.localName === section).message;
function modulNamen(nurAktive) {
  return P.ModuleConfig.ModuleConfigSchema.fields
    .filter((f) => state.moduleConfig[f.localName] && !(state.kira && TK_HIDE_MODULES.includes(f.localName)) && !(state.mq && f.localName === "mqtt"))
    .filter((f) => {
      if (!nurAktive) return true;
      const m = state.moduleConfig[f.localName];
      // Telemetrie hat kein „Aktiv“, sondern je Messung einen eigenen Schalter
      return "enabled" in m ? m.enabled : telemetrieAn(m) || Object.entries(m).some(([k, v]) => k.endsWith("Enabled") && v === true);
    })
    .map((f) => SECTION_LABELS[f.localName] ?? f.localName);
}
async function sicherungEinspielen() {
  const f = await dateiWaehlen("application/json,.json");
  if (!f || !confirm(`Sicherung „${f.name}“ einspielen? Die jetzigen Einstellungen werden überschrieben.`)) return;
  try {
    await restoreBackup(f);
  } catch (e) {
    console.error(e);
    toast("Keine gültige Sicherung", true);
  }
}
function gruppen() {
  const C = P.Config;
  const c = state.config;
  const k = state.kira;
  const wert = (section, fn) => (c[section] ? fn(c[section]) : "wird gelesen …");
  const cfg = (section, titel, ic, fn) => ({ id: "cfg:" + section, titel, ic, wert: wert(section, fn), suche: [...feldNamen(configSchema(section), tkHide(section)), ...({ security: ["Mesh-Nummer"], position: ["Fester Standort"] }[section] ?? [])] });
  const me = state.nodes.get(state.myNodeNum);
  const akku = state.energy ? state.energy.battery : me?.deviceMetrics?.batteryLevel; // gleiche Quelle wie die Seite „Energie“
  const kanaele = state.channels.filter((ch) => ch && ch.role !== 0).length;
  const andere = [...state.nodes.keys()].filter((n) => n !== state.myNodeNum).length; // ohne das eigene Gerät, wie auf der Seite „Knoten“
  const module = modulNamen(true);
  const wlanAn = !!c.network?.wifiEnabled;
  return [
    {
      titel: "Einstellungen",
      zeilen: [
        { id: "device", titel: "Gerät und Name", ic: "fa-microchip", wert: wert("device", (d) => werte(me?.user?.longName, enumText(C.Config_DeviceConfig_RoleSchema, d.role))), suche: ["Name", "Kurzname", ...feldNamen(configSchema("device"), tkHide("device"))] },
        cfg("lora", "Funk (LoRa)", "fa-broadcast-tower", (l) => werte(enumText(C.Config_LoRaConfig_RegionCodeSchema, l.region), l.usePreset ? enumText(C.Config_LoRaConfig_ModemPresetSchema, l.modemPreset) : "Eigene Werte")),
        { id: "kira", titel: "Kira-Funk", ic: "fa-satellite-dish", wert: k ? (k.mode === "kira" ? "Kira-Funk" : "Meshtastic-Netz") : "Keine Antwort", suche: ["Funkmodus", "Reichweite", "Ping", "Statistik"] },
        { id: "channels", titel: "Kanäle", ic: "fa-comments", wert: `${kanaele} aktiv`, suche: ["Schlüssel (PSK)", "Kanalname", "Positionsgenauigkeit"] },
        cfg("network", "WLAN", "fa-wifi", (n) => (state.ap?.mode ? werte(state.ap.mode === 1 ? "Access Point" : "Expander", state.ap.ssid) : !n.wifiEnabled ? "Aus" : state.wifi ? (state.wifi.up ? werte("Verbunden", state.wifi.ip) : "An, nicht verbunden") : "An")),
        cfg("bluetooth", "Bluetooth", "fa-mobile-alt", (b) => (wlanAn ? "Aus, weil WLAN an ist" : b.enabled ? werte("An", enumText(C.Config_BluetoothConfig_PairingModeSchema, b.mode)) : "Aus")),
        cfg("position", "Standort", "fa-map-marker-alt", (p) => werte(p.fixedPosition ? "Feste Position" : state.wifiLoc?.on ? "Über WLAN" : "Vom Handy")),
        cfg("power", "Energie", "fa-battery-three-quarters", (p) => werte(p.isPowerSaving ? "Stromsparmodus" : "Normal", akku > 100 ? "lädt (USB)" : akku >= 0 ? `Akku ${akku} %${state.energy?.charging ? " (lädt)" : ""}` : state.energy ? "Kein Akku erkannt" : "")),
        cfg("display", "Anzeige", "fa-tv", (d) => (d.use12hClock ? "12-Stunden-Uhr" : "24-Stunden-Uhr")),
        cfg("security", "Sicherheit", "fa-lock", (s) => (s.publicKey?.length ? "Schlüssel vorhanden" : "Kein Schlüssel")),
        ...(state.mq ? [{ id: "mqtt", titel: "MQTT", ic: "fa-cloud", wert: mqttWert(state), suche: ["Server", "Broker", "Senden", "Holen", "Uhrzeit"] }] : []),
        { id: "modules", titel: "Module", ic: "fa-puzzle-piece", wert: module.length ? module.join(", ") : "Keins aktiv", suche: modulNamen(false) },
      ],
    },
    {
      titel: "Mesh und Alltag",
      zeilen: [
        { id: "messages", titel: "Nachrichten", ic: "fa-envelope", neu: state.unread, wert: state.unread ? `${state.unread} neu` : "Keine neuen" },
        { id: "nodes", titel: "Knoten", ic: "fa-users", wert: andere ? `${andere} ${andere === 1 ? "anderer" : "andere"}` : "Noch keine anderen" },
        { id: "sos", titel: "SOS", ic: "fa-bell", wert: state.sos?.text, suche: ["Notfall", "Webhook"] },
      ],
    },
    {
      titel: "Direkt schalten",
      zeilen: [
        state.led || !state.device
          ? {
              id: "sw:led",
              titel: "LED-Hinweise",
              ic: "fa-lightbulb",
              an: state.led?.on,
              setzen: async (an) => {
                const l = state.led;
                if (await kiraSpeichern(`led|${an ? 1 : 0}|${l.mask}|${l.beat ? 1 : 0}`)) l.on = an;
              },
            }
          : null,
        state.wifiLoc || !state.device
          ? {
              id: "sw:ort",
              titel: "Position über WLAN bestimmen",
              ic: "fa-wifi",
              an: state.wifiLoc?.on,
              setzen: async (an) => {
                if (await kiraSpeichern("wifiloc|" + (an ? 1 : 0))) state.wifiLoc.on = an;
              },
            }
          : null,
      ],
    },
    {
      titel: "Sichern und Wiederherstellen",
      zeilen: [
        { id: "a:sichern", titel: "Einstellungen sichern", ic: "fa-download", wert: "Als Datei speichern", suche: ["Backup"], aktion: downloadBackup },
        { id: "a:laden", titel: "Sicherung einspielen", ic: "fa-upload", wert: "Aus einer Datei", suche: ["Backup"], aktion: sicherungEinspielen },
      ],
    },
    {
      titel: "Fortgeschritten",
      zeilen: [
        { id: "info", titel: "Geräte-Info und Protokoll", ic: "fa-file-alt", wert: firmwareText(), suche: ["Firmware", "Knoten-Nr.", "Laufzeit"] },
        { id: "a:neustart", titel: "Neustart", ic: "fa-redo", wert: "Gerät startet neu", aktion: () => confirm("Gerät jetzt neu starten?") && state.device?.reboot(2) },
        { id: "a:werk", titel: "Werkseinstellungen", ic: "fa-exclamation-triangle", gefahr: true, wert: "Setzt alle Einstellungen zurück", aktion: () => confirm("Alle Einstellungen auf Werkseinstellungen zurücksetzen?") && state.device?.factoryResetConfig() },
      ],
    },
  ];
}

// Laufende Firmware: ThinkKira-Version; ohne ThinkKira steht „Meshtastic“ davor, damit die Nummern nicht verwechselt werden
const firmwareText = () =>
  state.kira?.version ? "ThinkKira " + state.kira.version : state.metadata?.firmwareVersion ? "Meshtastic " + state.metadata.firmwareVersion : null;

function infoRow() {
  const me = state.nodes.get(state.myNodeNum);
  const item = (label, value) =>
    el("div", { class: "col-6 col-md-3" }, el("div", { class: "small text-muted" }, label), el("div", { class: "fw-bold" }, value));
  return el(
    "div",
    { class: "row g-2 mb-3" },
    item("Name", me?.user?.longName ?? "–"),
    item("Knoten-Nr.", state.myNodeNum ? "!" + state.myNodeNum.toString(16).padStart(8, "0") : "–"),
    item("Firmware", firmwareText() ?? "–"),
    item("Andere Knoten", String([...state.nodes.keys()].filter((n) => n !== state.myNodeNum).length)),
  );
}

// Was die ThinkKira-Firmware nicht nutzt oder nicht enthält: bei ThinkKira-Geräten ausblenden (mit Hinweis)
const TK_HIDE = {
  device: ["buttonGpio", "buzzerGpio", "doubleTapAsButtonPress", "disableTripleClick", "ledHeartbeatDisabled", "buzzerMode"],
  position: ["fixedPosition", "rxGpio", "txGpio", "gpsEnGpio", "gpsUpdateInterval", "gpsMode"], // GPS ist im SX nicht eingebaut
  power: ["adcMultiplierOverride", "deviceBatteryInaAddress", "powermonEnables", "sdsSecs", "waitBluetoothSecs", "lsSecs", "minWakeSecs"],
  network: ["ethEnabled"],
  display: ["units", "displaymode", "gpsFormat", "screenOnSecs", "autoScreenCarouselSecs", "flipScreen", "oled", "headingBold", "wakeOnTapOrMotion", "compassOrientation", "compassNorthTop", "bearingsViewRadar", "radarFavoritesOnly", "useLongNodeName", "enableMessageBubbles"],
  lora: ["paFanDisabled", "femLnaMode", "serialHalOnly"],
};
const TK_HIDE_MODULES = ["serial", "storeForward", "rangeTest", "audio", "remoteHardware", "detectionSensor", "paxcounter", "tak", "meshBeacon", "cannedMessage", "ambientLighting", "externalNotification", "neighborInfo"];
// Felder in sichtbaren Modulen, die ThinkKira nicht nutzt (Anschlüsse fest, Messungen nicht eingebaut)
const TK_HIDE_MODULE_FIELDS = {
  mqtt: ["jsonEnabled"],
  externalNotification: ["output", "outputVibra", "outputBuzzer", "useI2sAsBuzzer", "alertMessageVibra", "alertBellVibra", "active", "usePwm", "alertMessage", "alertBell"],
  telemetry: ["powerMeasurementEnabled", "powerUpdateInterval", "powerScreenEnabled", "healthMeasurementEnabled", "healthUpdateInterval", "healthScreenEnabled", "environmentMeasurementEnabled", "environmentUpdateInterval", "environmentDisplayFahrenheit", "environmentScreenEnabled", "airQualityEnabled", "airQualityInterval", "airQualityScreenEnabled"],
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

async function nameSpeichern(user) {
  user.longName = user.longName.trim();
  user.shortName = user.shortName.trim();
  if (!user.longName || !user.shortName) return toast("Bitte beide Namen eingeben.", true); // leer behält die Firmware den alten
  if (!(await withEdit((d) => d.setOwner(user)))) return;
  // Das Gerät schickt den eigenen Namen erst nach dem Neustart wieder: bis dahin hier übernehmen
  const me = state.nodes.get(state.myNodeNum);
  if (me) me.user = clone(P.Mesh.UserSchema, user);
  state.nameEntwurf = null;
  window.ThinkKiraHost?.nameGeaendert?.(user.longName);
  renderSoon();
}

function pageDevice() {
  const me = state.nodes.get(state.myNodeNum);
  let nameBox = null;
  if (me?.user) {
    // Entwurf behalten: die Seite wird auch neu gezeichnet, wenn etwas vom Gerät kommt
    const user = state.nameEntwurf ?? clone(P.Mesh.UserSchema, me.user);
    nameBox = group(
      "Name",
      renderMessage(P.Mesh.UserSchema, user, { skip: ["id", "macaddr", "hwModel", "publicKey", "role"], onChange: () => (state.nameEntwurf = user) }),
      btn("Name speichern", () => nameSpeichern(user), "primary", "fa-save"),
    );
  }
  const dev = state.config.device;
  const devBox = dev
    ? group(
        "Geräte-Einstellungen",
        tkHidden(tkHide("device"), TK_HIDE_WHY.device),
        renderMessage(P.Config.Config_DeviceConfigSchema, dev, { skip: tkHide("device") }),
        btn("Speichern", () => saveConfig("device", dev), "primary", "fa-save"),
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
  // Im ThinkKira-Programm die Funk-Seite in Abschnitte teilen
  if (section === "lora" && window.ThinkKiraHost) {
    const teile = funkAbschnitte(schema, tkHide(section));
    const speichern = el(
      "div",
      { class: "tk-e-knoepfe" },
      btn("Speichern", () => saveConfig(section, msg), "primary", "fa-save"),
      fuerAlle(SECTION_LABELS[section], configSetzen(section, msg)),
    );
    return el("div", {}, ...teile.map(([titel, skip], i) => group(titel, i ? null : hint(state.kira ? "Für Deutschland: Region EU_868. Zwischen Meshtastic-Netz und Kira-Funk wechselst du unter „Kira-Funk“." : "Für Deutschland: Region EU_868."), renderMessage(schema, msg, { skip }))), speichern);
  }
  return grid(
    group(
      SECTION_LABELS[section] ?? section,
      section === "lora" ? hint(state.kira ? "Für Deutschland: Region EU_868. Zwischen Meshtastic-Netz und Kira-Funk wechselst du im Reiter „Kira-Funk“." : "Für Deutschland: Region EU_868.") : null,
      tkHidden(tkHide(section), TK_HIDE_WHY[section]),
      section === "network" ? hint("„Netze suchen“ lässt das Gerät die WLAN-Netze in der Nähe suchen (dauert ein paar Sekunden). Ist WLAN an, ist Bluetooth aus.") : null,
      section === "network" && state.wifi ? wifiStatusLine() : null,
      section === "network" ? apBox() : null,
      section === "network" ? savedWifiBox() : null,
      renderMessage(schema, msg, section === "network" ? { custom: { wifiSsid: ssidPicker }, skip: tkHide(section) } : { skip: tkHide(section) }),
      btn("Speichern", () => saveConfig(section, msg), "primary", "fa-save"),
      // WLAN (Adresse, Passwort) und Sicherheit (Schlüssel) gehören zu genau einem Gerät
      ["network", "security"].includes(section) ? null : fuerAlle(SECTION_LABELS[section] ?? section, configSetzen(section, msg)),
    ),
    section === "security" ? meshNummerBox() : null,
  );
}

// WLAN-Zugangspunkt (SX): Normal, Access Point (eigenes WLAN ohne Router) oder Expander (eigenes WLAN, Internet über das eingestellte)
function apBox() {
  if (!state.kira) return null;
  if (!state.ap && !state.apAsked) {
    state.apAsked = true;
    setTimeout(() => kiraSend("ap"), 0);
  }
  const ap = state.ap;
  if (!ap) return el("div", { class: "small text-muted mb-3" }, "WLAN-Modus wird gelesen …");
  const MODES = [
    [0, "Normal", "Das Gerät verbindet sich nur mit dem eingestellten WLAN (oder WLAN ist aus)."],
    [1, "Access Point", "Das Gerät macht ein eigenes WLAN ohne Router. Handy oder PC verbinden sich damit, der Konfigurator geht dann per WLAN unter https://192.168.4.1. Bluetooth bleibt an, das eingestellte WLAN wird ausgeschaltet."],
    [2, "Expander", "Das Gerät hängt am eingestellten WLAN (unten) und gibt dessen Internet über ein eigenes WLAN weiter, z. B. für den Garten. Langsamer als ein echter Repeater (ESP32), für Handy und Messenger reicht es."],
  ];
  const ew = state.apEntwurf;
  const sel = el("select", { id: "tk-apmode", class: "form-select form-select-sm" });
  MODES.forEach(([n, name]) => sel.append(el("option", { value: String(n), selected: n === (ew?.mode ?? ap.mode) ? "" : null }, name)));
  const info = el("div", { class: "form-text mb-2" });
  const showInfo = () => (info.textContent = MODES[+sel.value][2]);
  sel.addEventListener("change", showInfo);
  showInfo();
  const name = el("input", { type: "text", id: "tk-apssid", class: "form-control form-control-sm", maxlength: "32", value: ew?.ssid ?? ap.ssid });
  const pw = el("input", { type: "password", id: "tk-appsk", class: "form-control form-control-sm", maxlength: "63", placeholder: "leer = unverändert (Vorgabe: thinkkira)" });
  if (ew) pw.value = ew.pw;
  for (const i of [sel, name, pw]) i.addEventListener("input", () => (state.apEntwurf = { mode: +sel.value, ssid: name.value, pw: pw.value }));
  const save = async () => {
    const ssid = name.value.trim();
    if (!ssid || ssid.length > 32 || ssid.includes("|")) return toast("Bitte einen WLAN-Namen eingeben (höchstens 32 Zeichen, ohne |).", true);
    if (pw.value && (pw.value.length < 8 || pw.value.length > 63 || pw.value.includes("|"))) return toast("Das Passwort muss 8 bis 63 Zeichen haben (ohne |).", true);
    if (+sel.value === 2 && !state.config.network?.wifiSsid) return toast("Für den Expander zuerst unten das WLAN eintragen und speichern.", true);
    if (await kiraSpeichern(`ap|${sel.value}|${ssid === ap.ssid ? "" : ssid}|${pw.value}`)) toast("Gespeichert. Das Gerät startet neu – danach bitte neu verbinden.");
  };
  return el(
    "div",
    { class: "border rounded p-2 mb-3" },
    el("div", { class: "small fw-bold mb-1" }, "WLAN-Modus"),
    el("div", { class: "small mb-2" }, `Jetzt: ${MODES[ap.mode]?.[1] ?? "?"}` + (ap.mode ? ` · ${ap.ssid} · ${ap.status}` : "")),
    el("div", { class: "mb-1" }, sel),
    info,
    el(
      "div",
      { class: "row g-2 mb-2" },
      el("div", { class: "col-sm-6" }, el("label", { class: "form-label small mb-1", for: "tk-apssid" }, "Name des eigenen WLANs"), name),
      el("div", { class: "col-sm-6" }, el("label", { class: "form-label small mb-1", for: "tk-appsk" }, "Passwort"), pw),
    ),
    btn("WLAN-Modus speichern", save, "primary", "fa-save"),
    hint("Bitte das Passwort ändern: Wer im eigenen WLAN ist, kann das Gerät einstellen. Am Gerät: Einstellungen → WLAN-Modus."),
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
      state.wifiAktion = true;
      if (!(await kiraSpeichern(`wifie|${ed.i}|${keep}|${ssid}|${ed.psk}`))) return;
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
            el("button", { type: "button", class: "btn btn-sm btn-outline-danger", title: "Vergessen", onclick: () => confirm(`WLAN „${n}“ vergessen?`) && ((state.wifiAktion = true), kiraSpeichern("wifid|" + i)) }, el("i", { class: "fas fa-trash" })),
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
        btn(`Kanal ${i} speichern`, () => withEdit((d) => d.setChannel((state.channels[i] = ch))), "primary", "fa-save"),
      ),
    );
  }
  const alle = fuerAlle("Alle Kanäle (Namen, Schlüssel, Einstellungen)", (d) => state.channels.forEach((ch) => ch && d.setChannel(ch)));
  return el("div", {}, alle ? el("div", { class: "mb-2" }, alle) : null, grid(...boxes));
}

function pageModules() {
  const boxes = [];
  const hide = state.kira ? [...TK_HIDE_MODULES, ...(state.mq ? ["mqtt"] : [])] : [];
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
        ...neueFelder(f.localName, msg),
        renderMessage(f.message, msg, { skip }),
        btn("Speichern", () => saveModule(f.localName, msg), "primary", "fa-save"),
        fuerAlle(SECTION_LABELS[f.localName] ?? f.localName, moduleSetzen(f.localName, msg)),
      ),
    );
  }
  return el("div", {}, tkHidden(hidden, TK_HIDE_WHY.modules), grid(...boxes));
}

// ThinkKiraSX hat alle Kira-Befehle ab 0.2.0 (M5-Versionsgrenzen gelten hier nicht)
function versionAtLeastK() {
  return !!state.kira;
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

function liveBox() {
  const s = state.live;
  if (!s) {
    // Antwort verloren gegangen: noch einmal fragen, statt für immer zu warten
    const kann = state.kira && versionAtLeastK("0.8.6");
    if (kann && !(Date.now() - state.liveFrage < 5000)) {
      state.liveFrage = Date.now();
      setTimeout(() => kiraSend("live"), 0);
      setTimeout(renderSoon, 5500);
    }
    return group("Live-Standort", hint(!state.kira ? "Gerät verbinden." : kann ? "Wird gelesen …" : "Braucht ThinkKira 0.8.6 oder neuer."));
  }
  const on = el("input", { type: "checkbox", class: "form-check-input", id: "tk-live-on" });
  on.checked = s.on;
  const url = el("input", { type: "url", id: "tk-live-url", class: "form-control form-control-sm", maxlength: "159", placeholder: "https://example.com/live", value: s.url });
  const name = el("input", { type: "text", id: "tk-live-name", class: "form-control form-control-sm", maxlength: "39", placeholder: state.nodes.get(state.myNodeNum)?.user?.longName || "Gerätename", value: s.name });
  const every = el("select", { id: "tk-live-every", class: "form-select form-select-sm" });
  for (const [v, t] of [[15, "15 s"], [30, "30 s"], [60, "1 min"], [120, "2 min"], [300, "5 min"], [600, "10 min"], [1800, "30 min"]]) every.append(el("option", { value: String(v) }, t));
  every.value = String([15, 30, 60, 120, 300, 600, 1800].includes(s.every) ? s.every : 60);
  return group(
    "Live-Standort",
    hint("Das Gerät schickt seine Position regelmäßig per WLAN an diese Adresse. Unterwegs z. B. über einen Handy-Hotspot. Es bleibt auch nach einem Neustart an, bis du es ausschaltest. Ist WLAN an, ist Bluetooth aus."),
    el("div", { class: "form-check form-switch mb-2" }, on, el("label", { class: "form-check-label", for: "tk-live-on" }, "Live-Standort senden")),
    el("div", { class: "mb-2" }, el("label", { class: "form-label small mb-1", for: "tk-live-url" }, "Webhook-Adresse"), url),
    el("div", { class: "mb-2" }, el("label", { class: "form-label small mb-1", for: "tk-live-name" }, "Name auf der Karte (leer = Gerätename)"), name),
    el("div", { class: "mb-2" }, el("label", { class: "form-label small mb-1", for: "tk-live-every" }, "Senden alle"), every),
    el("div", { class: "small text-muted mb-2" }, "Letzter Versuch: " + (s.status || "–")),
    btn(
      "Live-Standort speichern",
      async () => {
        const roh = url.value.trim();
        const u = roh && !/^\w+:\/\//.test(roh) ? "https://" + roh : roh;
        if (u && !/^https?:\/\/[^\s|]+$/.test(u)) return toast("Bitte eine gültige Adresse eingeben (beginnt mit https://).", true);
        if (on.checked && !u) return toast("Bitte zuerst die Webhook-Adresse eingeben.", true);
        const n = name.value.replace(/[|"\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 39);
        if (await kiraSpeichern(`live|${on.checked ? 1 : 0}|${every.value}|${n}|${u}`)) toast("Live-Standort gespeichert.");
      },
      "primary",
      "fa-save",
    ),
  );
}

// LED: das SX hat eine weiße LED. Ziel, GPS und Track (Bits 2, 8, 16) gibt es nur am M5
const LED_EVENTS = [
  [1, "Nachricht empfangen (1× kurz)"],
  [4, "SOS läuft (alle 2 s doppelt)"],
  [32, "Akku unter 15 % (alle 10 s kurz)"],
];
function ledBox() {
  const l = state.led;
  if (!l) return group("LED", hint(state.kira ? "Wird gelesen …" : "Gerät verbinden."));
  const send = async (on, mask, beat) => {
    if (await kiraSpeichern(`led|${on ? 1 : 0}|${mask}|${beat ? 1 : 0}`)) toast("Gespeichert.");
  };
  const sw = (id, label, checked, onChange, disabled = false) => {
    const i = el("input", { type: "checkbox", class: "form-check-input", id, disabled: disabled ? "" : null });
    i.checked = checked;
    i.addEventListener("change", () => onChange(i.checked));
    return el("div", { class: "form-check form-switch mb-1" }, i, el("label", { class: "form-check-label", for: id }, label));
  };
  return group(
    "LED",
    hint("Wann die weiße LED blinkt. Herzschlag: kurzes Blinken als Lebenszeichen."),
    sw("tk-led-on", "LED-Hinweise an (Hauptschalter)", l.on, (v) => send(v, l.mask, l.beat)),
    ...LED_EVENTS.map(([bit, label]) => sw("tk-led-" + bit, label, !!(l.mask & bit), (v) => send(l.on, v ? l.mask | bit : l.mask & ~bit, l.beat), !l.on)),
    el("hr", { class: "my-2" }),
    sw("tk-led-beat", "LED-Herzschlag", l.beat, (v) => send(l.on, l.mask, v)),
  );
}

// WLAN-Ortung (ab 0.8.14): ohne GPS-Fix Position aus WLANs in der Nähe (beacondb.net)
function wifiLocBox() {
  const w = state.wifiLoc;
  if (!w) return group("WLAN-Ortung", hint(state.kira ? "Wird gelesen …" : "Gerät verbinden."));
  const on = el("input", { type: "checkbox", class: "form-check-input", id: "tk-wifiloc" });
  on.checked = w.on;
  on.addEventListener("change", async () => {
    if (await kiraSpeichern("wifiloc|" + (on.checked ? 1 : 0))) toast("Gespeichert.");
  });
  return group(
    "WLAN-Ortung",
    hint("Ist das Gerät mit WLAN verbunden, bestimmt es nach 5 Minuten ohne andere Position den Standort aus den WLANs in der Nähe (höchstens alle 10 Minuten, Genauigkeit etwa 20–200 m). Dafür gehen die Kennungen (MAC-Adressen) der WLANs in der Nähe an beacondb.net. Standard: aus."),
    el("div", { class: "form-check form-switch mb-2" }, on, el("label", { class: "form-check-label", for: "tk-wifiloc" }, "Position über WLAN bestimmen")),
    el("div", { class: "small text-muted mb-2" }, "Status: " + (w.status === "wartet auf GPS" ? "wartet" : w.status || "–")),
  );
}

function sosBox() {
  const s = state.sosEntwurf ?? state.sos;
  if (!s) return group("SOS", hint(state.kira ? "Wird gelesen …" : "Gerät verbinden."));
  const num = (id, label, v, min, max, unit) => {
    const i = el("input", { id, type: "number", class: "form-control form-control-sm", min: String(min), max: String(max), value: String(v) });
    return [el("div", { class: "col-4" }, el("label", { class: "form-label small mb-1", for: id }, `${label} (${unit})`), i), i];
  };
  const [dCol, d] = num("tk-sos-d", "Countdown", s.delay, 0, 30, "s");
  const [rCol, r] = num("tk-sos-r", "Wiederholen alle", s.repeat, 30, 3600, "s");
  const [cCol, c] = num("tk-sos-c", "Kanal", s.channel, 0, 7, "0–7");
  const t = el("input", { id: "tk-sos-t", type: "text", class: "form-control form-control-sm", maxlength: "47", value: s.text });
  for (const i of [d, r, c, t]) i.addEventListener("input", () => (state.sosEntwurf = { delay: d.value, repeat: r.value, channel: c.value, text: t.value }));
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
      draft.neu = true;
      render();
    });
    extra.push(el("div", { class: "mb-2" }, el("label", { class: "form-label small mb-1", for: "tk-sos-mode" }, "SOS geht an"), mode));
    if (draft.mode !== 2)
      extra.push(hint("SOS geht in das Funknetz, in dem das Gerät gerade ist (Meshtastic oder Kira-Funk). Es wird nicht gewechselt. Ist ein Live-Link eingetragen, geht der Live-Standort bei SOS an (alle 10 s, per WLAN) und danach zurück."));
    if (draft.mode === 2) {
      const mesh = el("input", { type: "checkbox", class: "form-check-input", id: "tk-sos-mesh" });
      mesh.checked = draft.mesh;
      mesh.addEventListener("change", () => ((draft.mesh = mesh.checked), (draft.neu = true)));
      extra.push(
        hint("Bei SOS geht der Live-Standort automatisch an (alle 10 s) und nach „SOS beenden“ zurück in den alten Zustand. Die Webhooks bekommen alle 15 s die Position mit \"sos\": true (per WLAN)."),
        el("div", { class: "form-check form-switch mb-2" }, mesh, el("label", { class: "form-check-label", for: "tk-sos-mesh" }, "Zusätzlich ins Funknetz (Kanal oben)")),
        ...[0, 1, 2].map((i) => {
          const u = el("input", { type: "url", id: `tk-sos-u${i}`, class: "form-control form-control-sm", maxlength: "159", placeholder: "https://example.com/sos", value: draft.urls[i] });
          u.addEventListener("input", () => ((draft.urls[i] = u.value.trim()), (draft.neu = true)));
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
        }
        if (d.value === "" || +d.value < 0 || +d.value > 30 || +r.value < 30 || +r.value > 3600 || c.value === "" || +c.value < 0 || +c.value > 7)
          return toast("Countdown 0–30 s, Wiederholen 30–3600 s, Kanal 0–7.", true);
        for (const cmd of cmds) if (!(await kiraSpeichern(cmd))) return;
        state.sos = { delay: +d.value, repeat: +r.value, channel: +c.value, text };
        if (draft) state.sosX = { mode: draft.mode, mesh: draft.mesh, urls: [...draft.urls] };
        state.sosEntwurf = state.sosXDraft = null;
        if (state.page === "sos") render();
        toast("SOS-Einstellungen gespeichert.");
      },
      "primary",
      "fa-save",
    ),
  );
}

// Hinweis „bitte abstecken“ beim Laden (ab 0.8.19), am Gerät: Energie → Akku-Hinweis
function akkuHinweis() {
  if (state.battNote === undefined) return state.kira && !versionAtLeastK("0.8.19") ? hint("Akku-Hinweis: braucht ThinkKira 0.8.19 oder neuer.") : null;
  const s = el("select", { id: "tk-akku-hinweis", class: "form-select form-select-sm" });
  for (const [v, t] of [[1, "bei 80 %"], [2, "bei 90 %"], [3, "wenn der Akku voll ist"], [0, "aus"]]) s.append(el("option", { value: String(v) }, t));
  s.value = String(state.battNote);
  s.addEventListener("change", async () => {
    if (await kiraSpeichern("battnote|" + s.value)) toast("Gespeichert.");
  });
  return el(
    "div",
    {},
    el("hr", { class: "my-2" }),
    el("label", { class: "form-label small mb-1", for: s.id }, "Beim Laden „bitte abstecken“ zeigen"),
    s,
    hint("Das Gerät kann das Laden nicht selbst stoppen, es sagt nur Bescheid. Automatisch geht es mit einer schaltbaren Steckdose und der „Ladestation“ in Home Assistant."),
  );
}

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
    const sel = el("select", { id: "tk-mode", class: "form-select form-select-sm", onchange: () => (state.modusEntwurf = sel.value) });
    sel.append(el("option", { value: "meshtastic" }, "Meshtastic (Standard, kompatibel mit allen Meshtastic-Geräten)"));
    sel.append(el("option", { value: "kira" }, "Kira-Funk (eigenes Netz, nur ThinkKira-Geräte)"));
    sel.value = state.modusEntwurf ?? k.mode;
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
          if (await kiraSpeichern("mode|" + sel.value)) toast("Gespeichert. Das Gerät startet neu – danach bitte neu verbinden.");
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

  if (state.device && k && !st && !state.kiraStatsAsked) {
    state.kiraStatsAsked = true;
    setTimeout(() => kiraSend("stats"), 0);
  }
  // Akku (E|profil|akku|lädt|…|verbrauch). Normal/Sparen: am Gerät oder unten „Stromsparmodus“
  const en = state.energy;
  const energyBox = group(
    "Akku",
    en && en.battery >= 0 ? el("div", { class: "small mb-2" }, `Akku ${en.battery} %${en.charging ? " (lädt)" : ""}`) : hint(k ? "Kein Akku erkannt." : "Gerät verbinden."),
    en && en.rate > 0 ? el("div", { class: "small mb-2" }, `Verbrauch ${(en.rate / 10).toFixed(1).replace(".", ",")} %/h – noch ca. ${Math.round((en.battery * 10) / en.rate)} h`) : null,
    hint("Sparen (Schlafmodus zwischen Funk und Tastendruck) stellst du am Gerät unter Einstellungen → Energie oder unten mit „Stromsparmodus“ ein."),
    akkuHinweis(),
  );
  return { modeBox, statBox, rangeBox, energyBox, bootBox };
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
  if (state.unread) {
    state.unread = 0;
    renderSoon(); // Zahl in der Liste auch gleich zurücksetzen
  }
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
    hint("Abstand nur, wenn beide ihre Position senden."),
  );
}

function pageContent() {
  const p = state.page;
  if (p === "device") return pageDevice();
  if (p === "info") return el("div", {}, infoRow(), grid(kiraBoxes().bootBox));
  if (p === "messages") return pageMessages();
  if (p === "nodes") return pageNodes();
  if (p === "channels") return pageChannels();
  if (p === "mqtt") return mqttSeite({ state, weg: "wlan", btn, grid, toast, withEdit, kiraSend, kiraSpeichern });
  if (p === "cfg:power") return el("div", {}, grid(kiraBoxes().energyBox), pageConfig("power"));
  if (p === "cfg:position") return el("div", {}, pageConfig("position"), grid(festerStandortBox({ state, toast, renderSoon }), liveBox(), wifiLocBox()));
  if (p === "cfg:device") return el("div", {}, grid(ledBox()), pageConfig("device"));
  if (p.startsWith("cfg:")) return pageConfig(p.slice(4));
  if (p === "modules") return pageModules();
  if (p === "kira") {
    const b = kiraBoxes();
    return el("div", {}, grid(b.modeBox, b.statBox), grid(b.rangeBox));
  }
  if (p === "sos") return grid(sosBox());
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

function render(hintergrund = false) {
  if (!root) return;
  schutz.an(root);
  const auswahlOffen = schutz.tippt && document.activeElement.tagName === "SELECT"; // Nachrichten: Entwurf bleibt von selbst
  const still = hintergrund && !!state.device && (state.page === "messages" ? auswahlOffen : schutz.geaendert || schutz.tippt);
  if (!still) schutz.frei();
  else if (!schutz.geaendert) setTimeout(renderSoon, 500); // Cursor steht nur im Feld: später nachholen
  if (still && !window.ThinkKiraHost) return;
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

  const go = (id) => {
    state.page = id;
    render();
  };
  if (window.ThinkKiraHost)
    return einstellungenZeigen(root, { oben: kids.filter(Boolean), aus: !connected, gruppen: gruppen(), seite: state.page, go, content: pageContent, still, leise: renderSoon, rerender: render, tr });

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
    const pick = el("select", { class: "form-select mb-3 d-md-none", "aria-label": "Bereich wählen", onchange: (e) => go(e.target.value) });
    for (const pg of PAGES.filter((x) => !x.wenn || x.wenn())) pick.append(el("option", { value: pg.id, selected: state.page === pg.id ? "" : null }, pg.title + (pg.id === "messages" && state.unread ? ` (${state.unread} neu)` : "")));
    const nav = el("ul", { class: "nav nav-pills flex-wrap gap-1 mb-3 d-none d-md-flex" });
    for (const pg of PAGES.filter((x) => !x.wenn || x.wenn()))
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

