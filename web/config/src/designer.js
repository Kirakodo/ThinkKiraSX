// ThinkKiraSX Designer: Oberfläche des OLED (128×64) gestalten. Geht ohne Gerät (Entwurf bleibt im Browser,
// Export/Import als Datei). Mit Gerät per USB: Design laden und übertragen (Befehl „kira design“).
// Einbau: <div id="tk-designer"></div>
// SPDX-License-Identifier: GPL-3.0-only

const KEY = "thinkkira-sx-design";
const PAGES = ["Start", "Nachrichten", "Knoten", "Status", "Einstellungen"];
const STATUS = 3;
const WIDGETS = {
  n: "Gerätename (groß)",
  k: "Anzahl Knoten",
  m: "Anzahl Nachrichten",
  l: "Letzte Nachricht",
  s: "Letztes Signal",
  b: "Akku (Volt und %)",
  u: "Laufzeit",
  h: "Hinweis zur Bedienung",
  c: "Uhrzeit (groß)",
  w: "WLAN",
  f: "Funkmodus",
  r: "Rolle",
};
// passt nicht alles neben den Titel, fallen die hinteren weg (Reihenfolge wie am Gerät: Uhrzeit, %, N, K, WLAN, Funk)
const BAR = { i: "Akku-Symbol", c: "Uhrzeit", p: "Akku in %", m: "Nachrichten (N)", k: "Knoten (K)", w: "WLAN (W)", f: "Funkmodus (Kira/Mesh)" };
const MAX_REPLIES = 10;
const MAX_REPLY_LEN = 24;
const DEFAULT = {
  order: "01234",
  pages: "01234",
  start: "cnkmh",
  bar: "ipck",
  replies: ["OK", "Ja", "Nein", "Bin unterwegs", "Komme gleich", "Alles gut", "Ruf mich an", "Brauche Hilfe"],
};

// ---------- kleine Helfer ----------
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "value") e.value = v;
    else if (k === "checked") e.checked = !!v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}
const icon = (n) => el("i", { class: "fas " + n + " me-1" });
const btn = (text, ic, kind, onclick, extra = {}) =>
  el("button", { type: "button", class: "btn btn-sm btn-" + kind, onclick, ...extra }, ic ? icon(ic) : null, text);
const copy = (o) => JSON.parse(JSON.stringify(o));

// ---------- Design: prüfen, Zeile fürs Gerät ----------
const clean = (t) => String(t ?? "").replace(/[|;\r\n]/g, "").trim().slice(0, MAX_REPLY_LEN);
const uniq = (s, allowed) => [...new Set(String(s ?? ""))].filter((c) => allowed.includes(c)).join("");

function normalize(x) {
  const d = copy(DEFAULT);
  if (!x || typeof x !== "object") return d;
  let order = uniq(x.order, "01234");
  let pages = uniq(x.pages ?? d.pages, "01234");
  if (order.length === 4 && !order.includes("4")) {
    order += "4"; // Design von vor 0.4.0: Einstellungen hinten an und eingeschaltet
    pages += "4";
  }
  if (order.length === 5) d.order = order;
  d.pages = pages;
  if (!d.pages.includes("3")) d.pages += "3";
  if (typeof x.start === "string") d.start = uniq(x.start, Object.keys(WIDGETS).join(""));
  if (typeof x.bar === "string") d.bar = uniq(x.bar, Object.keys(BAR).join(""));
  if (Array.isArray(x.replies)) d.replies = x.replies.map(clean).filter(Boolean).slice(0, MAX_REPLIES);
  return d;
}
const toLine = (d) => `D|${d.order}|${d.pages}|${d.start}|${d.bar}|${d.replies.map(clean).filter(Boolean).join(";")}`;
function fromLine(line) {
  const f = line.split("|");
  if (f[0] !== "D" || f.length < 6) return null;
  return normalize({ order: f[1], pages: f[2], start: f[3], bar: f[4], replies: f.slice(5).join("|").split(";") });
}

// ---------- Zustand ----------
let d = (() => {
  try {
    return normalize(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return copy(DEFAULT);
  }
})();
let previewPage = 0;
let previewQuick = false;
let root;
const dev = { port: null, reader: null, writer: null, status: "nicht verbunden", version: null, line: null, live: localStorage.getItem("tk-sx-live") !== "0", timer: null };

function changed() {
  localStorage.setItem(KEY, JSON.stringify(d));
  render();
  if (dev.port && dev.live) {
    clearTimeout(dev.timer);
    dev.timer = setTimeout(() => sendDesign(true), 600);
  }
}

// ---------- USB (Web Serial) ----------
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
    await send("kira design");
  } catch (e) {
    dev.port = null;
    msg("Verbinden ging nicht: " + (e.message || e), true);
    render();
  }
}

async function disconnect() {
  try {
    await dev.reader?.cancel();
  } catch {}
  try {
    dev.writer?.releaseLock();
    await dev.port?.close();
  } catch {}
  Object.assign(dev, { port: null, reader: null, writer: null, version: null, line: null, status: "nicht verbunden" });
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
    msg("Verbindung zum Gerät getrennt.", true);
    dev.port = null;
    dev.status = "getrennt";
    render();
  }
}

let pendingLoad = false;
function onLine(line) {
  if (line.startsWith("V|")) dev.version = line.slice(2);
  else if (line.startsWith("E|")) msg("Gerät: " + line.slice(2), true);
  else if (line.startsWith("D|")) {
    dev.line = line;
    if (pendingLoad) {
      pendingLoad = false;
      const x = fromLine(line);
      if (x) {
        d = x;
        localStorage.setItem(KEY, JSON.stringify(d));
        msg("Design vom Gerät geladen.");
      }
    }
    render();
  }
}

async function send(text) {
  if (!dev.writer) return;
  await dev.writer.write(new TextEncoder().encode(text + "\n"));
}

async function loadFromDevice() {
  pendingLoad = true;
  await send("kira design");
}

async function sendDesign(quiet = false) {
  if (!dev.port) return msg("Erst ein Gerät per USB verbinden.", true);
  await send("kira design " + toLine(d));
  if (!quiet) msg("Design ans Gerät übertragen.");
}

// ---------- Datei ----------
function exportFile() {
  const blob = new Blob([JSON.stringify({ format: "thinkkira-sx-design", version: 1, ...d }, null, 2)], { type: "application/json" });
  const a = el("a", { href: URL.createObjectURL(blob), download: "thinkkira-sx-design.json" });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function importFile() {
  const inp = el("input", { type: "file", accept: ".json,application/json" });
  inp.addEventListener("change", async () => {
    try {
      const x = JSON.parse(await inp.files[0].text());
      if (x.format !== "thinkkira-sx-design") throw new Error("keine ThinkKiraSX-Design-Datei");
      d = normalize(x);
      changed();
      msg("Design-Datei geladen.");
    } catch (e) {
      msg("Datei passt nicht: " + e.message, true);
    }
  });
  inp.click();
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

// ---------- Vorschau 128×64 (wie die Firmware zeichnet) ----------
const SAMPLE = { name: "ThinkKira 1a2b", nodes: 3, msgs: 2, volt: 3.92, pct: 78, last: { from: "Anna", text: "Bin gleich da" }, sig: "Anna -87 dBm", time: "14:05" };

function seqOf() {
  const s = [...d.order].filter((c) => d.pages.includes(c)).map(Number);
  return s.length ? s : [STATUS];
}

function drawPreview(cv) {
  const S = 3;
  const g = cv.getContext("2d");
  cv.width = 128 * S;
  cv.height = 64 * S;
  g.scale(S, S);
  g.fillStyle = "#000";
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = "#fff";
  g.strokeStyle = "#fff";
  g.lineWidth = 1;
  g.textBaseline = "top";
  const font = (px) => (g.font = `${px === 16 ? 15 : 10}px Arial, Helvetica, sans-serif`);
  const text = (x, y, t, align = "left") => {
    g.textAlign = align;
    g.fillText(t, x, y);
  };
  const seq = seqOf();
  const page = seq[Math.min(previewPage, seq.length - 1)];
  // Statuszeile
  const bar = (title) => {
    font(10);
    text(0, 0, title);
    const titleEnd = g.measureText(title).width + 4;
    let x = 128;
    if (d.bar.includes("i")) {
      g.strokeRect(x - 17.5, 2.5, 14, 7);
      g.fillRect(x - 3, 4, 2, 4);
      g.fillRect(x - 16, 4, Math.round((SAMPLE.pct * 11) / 100) + 1, 4);
      x -= 20;
    }
    for (const [c, t] of [
      ["c", SAMPLE.time],
      ["p", SAMPLE.pct + "%"],
      ["m", "N" + SAMPLE.msgs],
      ["k", "K" + SAMPLE.nodes],
      ["w", "W"],
      ["f", "Kira"],
    ]) {
      if (!d.bar.includes(c)) continue;
      if (x - g.measureText(t).width < titleEnd) break; // wie das Gerät: nicht in den Titel schreiben
      text(x, 0, t, "right");
      x -= g.measureText(t).width + 4;
    }
    g.fillRect(0, 12, 128, 1);
    seq.forEach((p, i) => {
      const px = 64 - seq.length * 4 + i * 8 + 4;
      if (p === page) g.fillRect(px - 1, 61, 3, 3);
      else g.fillRect(px, 62, 1, 1);
    });
  };
  if (page === 0) {
    bar("ThinkKira SX");
    let y = 14;
    for (const w of d.start) {
      if (y >= 54) break;
      if (w === "n" || w === "c") {
        font(16);
        text(64, y, w === "n" ? SAMPLE.name : SAMPLE.time, "center");
        y += 18;
        continue;
      }
      font(10);
      const t = {
        k: "Knoten: " + SAMPLE.nodes,
        m: "Nachrichten: " + SAMPLE.msgs,
        l: SAMPLE.last.from + ": " + SAMPLE.last.text,
        s: SAMPLE.sig,
        b: `Akku: ${SAMPLE.volt.toFixed(2)} V  ${SAMPLE.pct}%`,
        u: "Laufzeit: 2h05m",
        h: "lang = Menü, doppelt = zurück",
        w: "WLAN: Zuhause",
        f: "Funk: Kira-Funk",
        r: "Rolle: Handgerät",
      }[w];
      text(64, y, t, "center");
      y += 12;
    }
  } else if (page === 1 && previewQuick) {
    bar("An alle");
    const list = [...d.replies, "« Zurück"].slice(0, 4);
    list.forEach((r, i) => {
      const y = 14 + i * 11;
      if (i === 0) {
        g.fillRect(0, y, 128, 11);
        g.fillStyle = "#000";
        text(2, y, r);
        g.fillStyle = "#fff";
      } else text(2, y, r);
    });
  } else if (page === 1) {
    bar("Nachrichten");
    text(0, 13, SAMPLE.last.from + " (2m)");
    text(0, 23, SAMPLE.last.text);
    text(0, 35, "Ich (5m)");
    text(6, 45, d.replies[0] ?? "OK");
  } else if (page === 2) {
    bar("Knoten");
    [
      ["Anna", "-87dB 2m"],
      ["Basis", "-102dB 9m"],
      ["Kira-77F0", "2H 14m"],
    ].forEach(([n, r], i) => {
      text(0, 13 + i * 12, n);
      text(128, 13 + i * 12, r, "right");
    });
  } else if (page === 4) {
    bar("Einstellungen");
    text(0, 13, "Funk: Kira-Funk");
    text(0, 24, "Rolle: Handgerät");
    text(0, 35, "WLAN: aus");
    text(0, 46, "Bildschirm aus nach 1 min");
  } else {
    bar("Status: Handgerät");
    text(0, 13, "v0.4.0  Kira-Funk");
    text(0, 24, "869.525 MHz  22 dBm");
    text(0, 35, "Duty 0.4%  TX 12 RX 30");
    text(0, 46, "Akku 3.92 V  Lauf 2h05m");
  }
}

// ---------- Oberfläche ----------
function move(arr, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= arr.length) return arr;
  [arr[i], arr[j]] = [arr[j], arr[i]];
  return arr;
}

function pagesCard() {
  const order = [...d.order];
  return el(
    "div",
    { class: "card mb-3" },
    el("div", { class: "card-header fw-bold" }, icon("fa-layer-group"), "Seiten"),
    el(
      "ul",
      { class: "list-group list-group-flush" },
      order.map((c, i) => {
        const p = Number(c);
        const on = d.pages.includes(c);
        return el(
          "li",
          { class: "list-group-item d-flex align-items-center tk-row" },
          el(
            "div",
            { class: "form-check form-switch mb-0 flex-grow-1" },
            el("input", {
              class: "form-check-input",
              type: "checkbox",
              id: "tk-p" + c,
              checked: on,
              disabled: p === STATUS,
              onchange: (e) => {
                d.pages = e.target.checked ? d.pages + c : d.pages.replace(c, "");
                changed();
              },
            }),
            el("label", { class: "form-check-label", for: "tk-p" + c }, PAGES[p], p === STATUS ? el("span", { class: "text-muted small ms-1" }, "(immer an)") : null),
          ),
          btn("", "fa-arrow-up", "outline-secondary", () => ((d.order = move(order, i, -1).join("")), changed()), { disabled: i === 0, title: "nach oben" }),
          btn("", "fa-arrow-down", "outline-secondary", () => ((d.order = move(order, i, 1).join("")), changed()), { disabled: i === order.length - 1, title: "nach unten" }),
        );
      }),
    ),
    el("div", { class: "card-footer small text-muted" }, "Kurz drücken blättert in dieser Reihenfolge."),
  );
}

function startCard() {
  const chosen = [...d.start];
  const rest = Object.keys(WIDGETS).filter((c) => !chosen.includes(c));
  // wie die Firmware: neue Zeile nur, solange y < 54
  let y = 14,
    tooMany = false;
  for (const c of chosen) {
    if (y >= 54) tooMany = true;
    y += c === "n" || c === "c" ? 18 : 12;
  }
  return el(
    "div",
    { class: "card mb-3" },
    el("div", { class: "card-header fw-bold" }, icon("fa-house"), "Startseite"),
    el(
      "ul",
      { class: "list-group list-group-flush" },
      chosen.map((c, i) =>
        el(
          "li",
          { class: "list-group-item d-flex align-items-center tk-row" },
          el("span", { class: "flex-grow-1" }, WIDGETS[c]),
          btn("", "fa-arrow-up", "outline-secondary", () => ((d.start = move(chosen, i, -1).join("")), changed()), { disabled: i === 0, title: "nach oben" }),
          btn("", "fa-arrow-down", "outline-secondary", () => ((d.start = move(chosen, i, 1).join("")), changed()), { disabled: i === chosen.length - 1, title: "nach unten" }),
          btn("", "fa-xmark", "outline-danger", () => ((d.start = d.start.replace(c, "")), changed()), { title: "entfernen" }),
        ),
      ),
      chosen.length ? null : el("li", { class: "list-group-item text-muted" }, "Keine Bausteine."),
    ),
    el(
      "div",
      { class: "card-body" },
      rest.length
        ? el(
            "div",
            { class: "input-group input-group-sm" },
            el("select", { class: "form-select tk-add" }, rest.map((c) => el("option", { value: c }, WIDGETS[c]))),
            btn("Hinzufügen", "fa-plus", "primary", () => {
              d.start += root.querySelector(".tk-add").value;
              changed();
            }),
          )
        : null,
      tooMany ? el("div", { class: "form-text text-warning" }, icon("fa-triangle-exclamation"), "Nicht alles passt auf den Bildschirm, untere Bausteine fallen weg.") : null,
    ),
  );
}

function barCard() {
  return el(
    "div",
    { class: "card mb-3" },
    el("div", { class: "card-header fw-bold" }, icon("fa-grip-lines"), "Statuszeile"),
    el(
      "div",
      { class: "card-body d-flex flex-wrap tk-row" },
      Object.entries(BAR).map(([c, t]) =>
        el(
          "div",
          { class: "form-check" },
          el("input", {
            class: "form-check-input",
            type: "checkbox",
            id: "tk-b" + c,
            checked: d.bar.includes(c),
            onchange: (e) => {
              d.bar = e.target.checked ? d.bar + c : d.bar.replace(c, "");
              changed();
            },
          }),
          el("label", { class: "form-check-label", for: "tk-b" + c }, t),
        ),
      ),
    ),
  );
}

function repliesCard() {
  return el(
    "div",
    { class: "card mb-3" },
    el("div", { class: "card-header fw-bold" }, icon("fa-reply"), `Schnellantworten (max. ${MAX_REPLIES})`),
    el(
      "ul",
      { class: "list-group list-group-flush" },
      d.replies.map((r, i) =>
        el(
          "li",
          { class: "list-group-item d-flex align-items-center tk-row" },
          el("input", {
            class: "form-control form-control-sm tk-reply",
            maxlength: MAX_REPLY_LEN,
            value: r,
            "aria-label": "Schnellantwort " + (i + 1),
            onchange: (e) => {
              d.replies[i] = clean(e.target.value);
              d.replies = d.replies.filter(Boolean);
              changed();
            },
          }),
          btn("", "fa-arrow-up", "outline-secondary", () => (move(d.replies, i, -1), changed()), { disabled: i === 0, title: "nach oben" }),
          btn("", "fa-arrow-down", "outline-secondary", () => (move(d.replies, i, 1), changed()), { disabled: i === d.replies.length - 1, title: "nach unten" }),
          btn("", "fa-xmark", "outline-danger", () => (d.replies.splice(i, 1), changed()), { title: "entfernen" }),
        ),
      ),
    ),
    el(
      "div",
      { class: "card-body" },
      d.replies.length < MAX_REPLIES
        ? el(
            "div",
            { class: "input-group input-group-sm" },
            el("input", { class: "form-control tk-newreply", maxlength: MAX_REPLY_LEN, placeholder: "Neue Antwort", onkeydown: (e) => e.key === "Enter" && addReply() }),
            btn("Hinzufügen", "fa-plus", "primary", addReply),
          )
        : null,
      el("div", { class: "form-text" }, `Bis ${MAX_REPLY_LEN} Zeichen, ohne | und ;.`),
    ),
  );
}
function addReply() {
  const t = clean(root.querySelector(".tk-newreply").value);
  if (!t) return;
  d.replies.push(t);
  changed();
}

function deviceCard() {
  const on = !!dev.port;
  const same = on && dev.line === toLine(d);
  return el(
    "div",
    { class: "card card-body mb-3" },
    el(
      "div",
      { class: "d-flex flex-wrap gap-2 align-items-center" },
      el("span", { class: "fw-bold me-1" }, icon("fa-microchip"), "Gerät:"),
      on ? btn("Trennen", "fa-times", "outline-secondary", disconnect) : btn("USB verbinden", "fa-plug", "primary", connect),
      el("span", { class: "badge " + (on ? "text-bg-success" : "text-bg-secondary") }, dev.status + (dev.version ? " · ThinkKira SX " + dev.version : "")),
      on ? el("span", { class: "badge " + (same ? "text-bg-success" : "text-bg-warning") }, same ? "Gerät aktuell" : "Gerät weicht ab") : null,
    ),
    on
      ? el(
          "div",
          { class: "d-flex flex-wrap gap-2 align-items-center border-top mt-2 pt-2" },
          btn("Vom Gerät laden", "fa-download", "outline-primary", loadFromDevice),
          btn("Aufs Gerät übertragen", "fa-upload", "primary", () => sendDesign()),
          btn("Gerät auf Standard", "fa-rotate-left", "outline-secondary", () => send("kira design reset")),
          el(
            "div",
            { class: "form-check form-switch mb-0 ms-2" },
            el("input", {
              class: "form-check-input",
              type: "checkbox",
              id: "tk-live",
              checked: dev.live,
              onchange: (e) => {
                dev.live = e.target.checked;
                localStorage.setItem("tk-sx-live", dev.live ? "1" : "0");
              },
            }),
            el("label", { class: "form-check-label", for: "tk-live" }, "Änderungen sofort übertragen"),
          ),
        )
      : el("div", { class: "form-text" }, "Ohne Gerät: Entwurf bleibt im Browser gespeichert. USB geht in Chrome oder Edge am Computer."),
  );
}

function previewCard() {
  const seq = seqOf();
  if (previewPage >= seq.length) previewPage = 0;
  const cv = el("canvas", { class: "tk-screen d-block mx-auto", role: "img", "aria-label": "Vorschau des Bildschirms" });
  drawPreview(cv);
  const page = seq[previewPage];
  return el(
    "div",
    { class: "card mb-3 tk-sticky" },
    el("div", { class: "card-header fw-bold" }, icon("fa-display"), "Vorschau"),
    el(
      "div",
      { class: "card-body" },
      cv,
      el(
        "div",
        { class: "d-flex justify-content-center align-items-center gap-2 mt-3" },
        btn("", "fa-chevron-left", "outline-secondary", () => ((previewPage = (previewPage + seq.length - 1) % seq.length), (previewQuick = false), render()), { title: "vorige Seite" }),
        el("span", { class: "text-muted small" }, PAGES[page] + ` (${previewPage + 1}/${seq.length})`),
        btn("", "fa-chevron-right", "outline-secondary", () => ((previewPage = (previewPage + 1) % seq.length), (previewQuick = false), render()), { title: "nächste Seite" }),
      ),
      page === 1
        ? el(
            "div",
            { class: "form-check form-switch d-flex justify-content-center gap-2 mt-2" },
            el("input", { class: "form-check-input", type: "checkbox", id: "tk-q", checked: previewQuick, onchange: (e) => ((previewQuick = e.target.checked), render()) }),
            el("label", { class: "form-check-label small", for: "tk-q" }, "Schnellantwort zeigen"),
          )
        : null,
      el("div", { class: "form-text text-center" }, "Beispieldaten. Schrift am Gerät kann leicht abweichen."),
    ),
    el(
      "div",
      { class: "card-footer d-flex flex-wrap gap-2" },
      btn("Exportieren", "fa-file-export", "outline-primary", exportFile),
      btn("Importieren", "fa-file-import", "outline-primary", importFile),
      btn("Standard", "fa-rotate-left", "outline-secondary", () => ((d = copy(DEFAULT)), changed())),
    ),
  );
}

function render() {
  const focus = document.activeElement?.className?.includes?.("tk-newreply");
  root.replaceChildren(
    el("div", { class: "tk-msg alert py-2", hidden: true, role: "status", "aria-live": "polite" }),
    deviceCard(),
    el("div", { class: "row g-3" }, el("div", { class: "col-lg-7" }, pagesCard(), startCard(), barCard(), repliesCard()), el("div", { class: "col-lg-5" }, previewCard())),
  );
  if (focus) root.querySelector(".tk-newreply")?.focus();
}

root = document.getElementById("tk-designer");
if (root) {
  root.classList.add("tk-designer");
  render();
}
