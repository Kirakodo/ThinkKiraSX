// ThinkKiraSX Konfigurator: Gerät per USB verbinden, Infos ansehen, Einstellungen ändern, Nachricht senden.
// Spricht mit der Firmware über die USB-Befehle („kira cfg“, „kira name …“, „kira power …“, …).
// Einbau: <div id="tk-config"></div>
// SPDX-License-Identifier: GPL-3.0-only

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "value") e.value = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}
const icon = (n) => el("i", { class: "fas " + n + " me-1" });
const btn = (text, ic, kind, onclick, extra = {}) =>
  el("button", { type: "button", class: "btn btn-sm btn-" + kind, onclick, ...extra }, ic ? icon(ic) : null, text);
const ago = (s) => (s < 60 ? s + " s" : s < 3600 ? Math.floor(s / 60) + " min" : Math.floor(s / 3600) + " h");

const SCREEN = [
  [15, "15 s"],
  [30, "30 s"],
  [60, "1 min"],
  [120, "2 min"],
  [300, "5 min"],
  [0, "nie"],
];

let root;
const dev = { port: null, reader: null, writer: null, status: "nicht verbunden", timer: null };
let info = null, // aktueller Stand vom Gerät
  next = null; // wird gerade gelesen
let form = null; // Eingaben im Formular (bleiben beim Neuzeichnen)

// ---------- USB ----------
async function connect() {
  if (!("serial" in navigator)) return msg("USB geht nur in Chrome oder Edge am Computer.", true);
  try {
    dev.port = await navigator.serial.requestPort({ filters: [{ usbVendorId: 0x303a }] });
    await dev.port.open({ baudRate: 115200 });
    try {
      await dev.port.setSignals({ dataTerminalReady: true, requestToSend: false });
    } catch {}
    dev.writer = dev.port.writable.getWriter();
    dev.status = "verbunden (USB)";
    readLoop();
    render();
    await refresh();
    dev.timer = setInterval(refresh, 10000);
  } catch (e) {
    dev.port = null;
    msg("Verbinden ging nicht: " + (e.message || e), true);
    render();
  }
}

async function disconnect() {
  clearInterval(dev.timer);
  try {
    await dev.reader?.cancel();
  } catch {}
  try {
    dev.writer?.releaseLock();
    await dev.port?.close();
  } catch {}
  Object.assign(dev, { port: null, reader: null, writer: null, status: "nicht verbunden" });
  info = null;
  form = null;
  render();
}

async function readLoop() {
  const dec = new TextDecoder();
  let buf = "";
  while (dev.port?.readable) {
    dev.reader = dev.port.readable.getReader();
    try {
      for (;;) {
        const { value, done } = await dev.reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          onLine(buf.slice(0, i).replace(/\r$/, ""));
          buf = buf.slice(i + 1);
        }
      }
    } catch {
      break;
    } finally {
      dev.reader.releaseLock();
    }
  }
  if (dev.port) {
    clearInterval(dev.timer);
    dev.port = null;
    dev.status = "getrennt";
    msg("Verbindung zum Gerät getrennt (Neustart oder Kabel).", true);
    render();
  }
}

async function send(text) {
  if (!dev.writer) return;
  await dev.writer.write(new TextEncoder().encode(text + "\n"));
}
const refresh = () => send("kira cfg");

function onLine(line) {
  const f = line.split("|");
  switch (f[0]) {
    case "V":
      next = { version: f[1], nodes: [], msgs: [] };
      break;
    case "I":
      if (next)
        Object.assign(next, { id: "!" + f[1], fem: f[2], radio: f[3] === "1", freq: f[4], dbm: +f[5], duty: +f[6], tx: +f[7], rx: +f[8], volt: +f[9], pct: +f[10], up: +f[11] });
      break;
    case "C":
      if (next) Object.assign(next, { name: f[1], txDbm: +f[2], screen: +f[3] });
      break;
    case "N":
      next?.nodes.push({ id: "!" + f[1], age: +f[2], rssi: +f[3], snr: +f[4], hops: +f[5], batt: +f[6], name: f.slice(7).join("|") });
      break;
    case "M":
      next?.msgs.push({ age: +f[1], mine: f[2] === "1", from: f[3], text: f.slice(4).join("|") });
      break;
    case "Z":
      if (next) {
        info = next;
        next = null;
        if (!form) form = { name: info.name, txDbm: info.txDbm, screen: info.screen };
        render();
      }
      break;
    case "E":
      msg("Gerät: " + f.slice(1).join("|"), true);
      break;
  }
}

// ---------- Aktionen ----------
async function save() {
  const name = form.name.trim();
  if (!name || name.length > 16 || name.includes("|")) return msg("Name: 1 bis 16 Zeichen, ohne |.", true);
  if (name !== info.name) await send("kira name " + name);
  if (form.txDbm !== info.txDbm) await send("kira power " + form.txDbm);
  if (form.screen !== info.screen) await send("kira screen " + form.screen);
  form = null;
  await refresh();
  msg("Gespeichert.");
}
async function sendText() {
  const inp = root.querySelector(".tk-text");
  const t = inp.value.replace(/[\r\n]/g, " ").trim();
  if (!t) return;
  await send("kira send " + t.slice(0, 160));
  inp.value = "";
  setTimeout(refresh, 1500);
}
async function action(cmd, question, after) {
  if (question && !confirm(question)) return;
  await send("kira " + cmd);
  if (after) msg(after);
}

// ---------- Meldung ----------
let msgTimer;
function msg(text, bad = false) {
  const box = root.querySelector(".tk-msg");
  box.className = "tk-msg alert py-2 " + (bad ? "alert-danger" : "alert-success");
  box.textContent = text;
  box.hidden = false;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => (box.hidden = true), bad ? 12000 : 5000);
}

// ---------- Oberfläche ----------
function deviceBar() {
  const on = !!dev.port;
  return el(
    "div",
    { class: "card card-body mb-3" },
    el(
      "div",
      { class: "d-flex flex-wrap gap-2 align-items-center" },
      el("span", { class: "fw-bold me-1" }, icon("fa-microchip"), "Gerät:"),
      on ? btn("Trennen", "fa-times", "outline-secondary", disconnect) : btn("USB verbinden", "fa-plug", "primary", connect),
      el("span", { class: "badge " + (on ? "text-bg-success" : "text-bg-secondary") }, dev.status + (info?.version ? " · ThinkKira SX " + info.version : "")),
      on ? btn("Neu laden", "fa-rotate", "outline-primary", refresh) : null,
    ),
    on ? null : el("div", { class: "form-text" }, "Gerät per USB-C anschließen und in Chrome oder Edge am Computer verbinden. ThinkKira SX ab Version 0.1.2."),
  );
}

const row = (k, v) => el("tr", {}, el("td", {}, k), el("td", {}, v));

function infoCard() {
  const i = info;
  return el(
    "div",
    { class: "card mb-3" },
    el("div", { class: "card-header fw-bold" }, icon("fa-circle-info"), "Gerät"),
    el(
      "table",
      { class: "table table-sm mb-0 tk-kv" },
      el(
        "tbody",
        {},
        row("Name / ID", `${i.name} (${i.id})`),
        row("Firmware", "ThinkKira SX " + i.version),
        row("Board", "Heltec WiFi LoRa 32 " + i.fem),
        row("Funk", i.radio ? `${i.freq} MHz, ${i.dbm} dBm` : el("span", { class: "text-danger" }, "Fehler")),
        row("Sendezeit (1 h)", `${i.duty.toFixed(1)} % von 10 %`),
        row("Gesendet / empfangen", `${i.tx} / ${i.rx}`),
        row("Akku", i.pct < 0 ? "keiner erkannt (USB)" : `${i.volt.toFixed(2)} V, ${i.pct} %`),
        row("Läuft seit", ago(i.up)),
      ),
    ),
  );
}

function settingsCard() {
  const f = form;
  const powerSel = el(
    "select",
    { class: "form-select form-select-sm", id: "tk-power", onchange: (e) => (f.txDbm = +e.target.value) },
    [...Array(28).keys()].reverse().map((d) => el("option", { value: d, selected: d === f.txDbm }, d + " dBm" + (d === 27 ? " (Maximum EU)" : d === 22 ? " (Standard)" : ""))),
  );
  const screenSel = el(
    "select",
    { class: "form-select form-select-sm", id: "tk-screen", onchange: (e) => (f.screen = +e.target.value) },
    SCREEN.map(([v, t]) => el("option", { value: v, selected: v === f.screen }, t)),
  );
  if (!SCREEN.some(([v]) => v === f.screen)) screenSel.prepend(el("option", { value: f.screen, selected: true }, f.screen + " s"));
  return el(
    "div",
    { class: "card mb-3" },
    el("div", { class: "card-header fw-bold" }, icon("fa-sliders"), "Einstellungen"),
    el(
      "div",
      { class: "card-body" },
      el("label", { class: "form-label", for: "tk-name" }, "Gerätename"),
      el("input", { class: "form-control form-control-sm mb-3", id: "tk-name", maxlength: 16, value: f.name, oninput: (e) => (f.name = e.target.value) }),
      el("label", { class: "form-label", for: "tk-power" }, "Sendeleistung"),
      powerSel,
      el("div", { class: "form-text mb-3" }, "Mehr Leistung = mehr Reichweite, aber mehr Akku-Verbrauch."),
      el("label", { class: "form-label", for: "tk-screen" }, "Bildschirm aus nach"),
      screenSel,
    ),
    el("div", { class: "card-footer" }, btn("Speichern", "fa-floppy-disk", "primary", save)),
  );
}

function msgCard() {
  return el(
    "div",
    { class: "card mb-3" },
    el("div", { class: "card-header fw-bold" }, icon("fa-comments"), "Nachrichten"),
    el(
      "ul",
      { class: "list-group list-group-flush tk-msgs" },
      info.msgs.length
        ? [...info.msgs].reverse().map((m) =>
            el("li", { class: "list-group-item" }, el("div", { class: "small text-muted" }, (m.mine ? "Ich" : m.from) + " · vor " + ago(m.age)), m.text),
          )
        : el("li", { class: "list-group-item text-muted" }, "Noch keine Nachrichten."),
    ),
    el(
      "div",
      { class: "card-body" },
      el(
        "div",
        { class: "input-group input-group-sm" },
        el("input", { class: "form-control tk-text", maxlength: 160, placeholder: "Nachricht an alle", onkeydown: (e) => e.key === "Enter" && sendText() }),
        btn("Senden", "fa-paper-plane", "primary", sendText),
      ),
    ),
  );
}

function nodesCard() {
  return el(
    "div",
    { class: "card mb-3" },
    el("div", { class: "card-header fw-bold" }, icon("fa-users"), `Knoten (${info.nodes.length})`),
    info.nodes.length
      ? el(
          "div",
          { class: "table-responsive" },
          el(
            "table",
            { class: "table table-sm mb-0" },
            el("thead", {}, el("tr", {}, ["Name", "Zuletzt", "Signal", "Akku"].map((h) => el("th", {}, h)))),
            el(
              "tbody",
              {},
              info.nodes.map((n) =>
                el(
                  "tr",
                  {},
                  el("td", { title: n.id }, n.name),
                  el("td", {}, "vor " + ago(n.age)),
                  el("td", {}, n.hops ? `über ${n.hops} Gerät(e)` : `${n.rssi} dBm, SNR ${n.snr}`),
                  el("td", {}, n.batt < 0 ? "–" : n.batt + " %"),
                ),
              ),
            ),
          ),
        )
      : el("div", { class: "card-body text-muted" }, "Noch niemand gehört."),
  );
}

function actionsCard() {
  return el(
    "div",
    { class: "card mb-3" },
    el("div", { class: "card-header fw-bold" }, icon("fa-power-off"), "Gerät steuern"),
    el(
      "div",
      { class: "card-body d-flex flex-wrap gap-2" },
      btn("Ping senden", "fa-satellite-dish", "outline-primary", () => action("ping", null, "Ping gesendet.")),
      btn("Neustart", "fa-rotate-right", "outline-secondary", () => action("reboot", "Gerät neu starten?")),
      btn("Ausschalten", "fa-power-off", "outline-secondary", () => action("off", "Gerät ausschalten? Einschalten mit PRG.")),
      btn("Werkseinstellungen", "fa-trash-can", "outline-danger", () => action("factory", "Alle Einstellungen und das Design zurücksetzen?")),
    ),
  );
}

function render() {
  const keep = root.querySelector(".tk-text")?.value ?? "";
  const focus = document.activeElement?.id;
  const body =
    dev.port && info
      ? el(
          "div",
          { class: "row g-3" },
          el("div", { class: "col-lg-6" }, infoCard(), settingsCard(), actionsCard()),
          el("div", { class: "col-lg-6" }, msgCard(), nodesCard()),
        )
      : dev.port
        ? el("div", { class: "text-muted" }, el("span", { class: "spinner-border spinner-border-sm me-2" }), "Lese Gerät … (braucht ThinkKira SX ab 0.1.2)")
        : null;
  root.replaceChildren(
    ...[el("div", { class: "tk-msg alert py-2", hidden: true, role: "status", "aria-live": "polite" }), deviceBar(), body].filter(Boolean),
  );
  const t = root.querySelector(".tk-text");
  if (t) t.value = keep;
  if (focus) document.getElementById(focus)?.focus();
}

root = document.getElementById("tk-config");
if (root) {
  root.classList.add("tk-config");
  render();
}
