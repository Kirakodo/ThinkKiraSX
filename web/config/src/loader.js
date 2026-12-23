// ThinkKiraSX Loader – wie beim ThinkKiraM5: Firmware aus dem Release per USB aufspielen (esptool-js, ohne fremde
// Dialoge), Gerät auslesen, komplettes Backup sichern und zurückspielen. „Gerät vorher löschen“ ist standardmäßig aus.
// Einbau: <div id="tk-loader" data-firmware="/pfad/zu/firmware.php"></div> + dieses Modul + CSS.
// SPDX-License-Identifier: GPL-3.0-only
import { ESPLoader, Transport } from "esptool-js";

const FACTORY = "thinkkira-sx.factory.bin";
const READ_CHUNK = 0x40000;
const SIZES = { "2MB": 2, "4MB": 4, "8MB": 8, "16MB": 16, "32MB": 32 };
let root, fw, manifest;
let busy = false;
let dev = null; // { port, vid, pid }
const ui = {};

// ---------- Helfer ----------
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}
const icon = (n) => el("i", { class: "fas fa-" + n + " me-1" });
const deFehler = (m) => Object.assign(new Error(m), { de: true });
function fehlerText(e) {
  if (e?.de) return e.message;
  const name = e?.name ?? "";
  const msg = String(e?.message ?? e ?? "");
  if (name === "NotFoundError" || /No port selected|User cancelled/i.test(msg)) return "Kein Gerät ausgewählt.";
  if (name === "SecurityError") return "Der Browser hat den Zugriff verweigert. Seite über https öffnen und erneut versuchen.";
  if (name === "NetworkError" || /Failed to open serial port|already open/i.test(msg))
    return "Der USB-Anschluss ist belegt. Konfigurator, Designer oder andere Programme mit dem Gerät trennen und neu versuchen.";
  if (/timeout|timed out/i.test(msg)) return "Zeitüberschreitung: Das Gerät antwortet nicht. Kabel prüfen und neu verbinden.";
  if (/Failed to connect|Couldn't sync|Invalid head of packet|Failed to read/i.test(msg))
    return "Keine Verbindung zum Bootloader. PRG halten, RST kurz drücken, PRG loslassen, dann noch einmal.";
  return "Unerwarteter Fehler (" + msg + ").";
}
const cstr = (b) => new TextDecoder().decode(b.subarray(0, b.indexOf(0) < 0 ? b.length : b.indexOf(0)));
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

// ---------- Anzeige ----------
let msgBox, msgTimer;
function showMsg(text, bad = false) {
  if (!msgBox || !msgBox.isConnected) {
    msgBox = el("div", { class: "position-fixed bottom-0 end-0 p-3 tk-toast", style: "z-index:2000;max-width:min(32rem,100vw)", role: "status", "aria-live": "polite" });
    document.body.append(msgBox);
  }
  const close = el("button", { type: "button", class: "btn-close ms-2", "aria-label": "Schließen", onclick: () => msgBox.replaceChildren() });
  msgBox.replaceChildren(el("div", { class: "alert shadow py-2 mb-0 d-flex align-items-start " + (bad ? "alert-danger" : "alert-success") }, el("div", { class: "flex-grow-1" }, text), close));
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => msgBox.replaceChildren(), bad ? 15000 : 6000);
}
function setStatus(text, kind = "") {
  const cls = { ok: "alert alert-success", bad: "alert alert-danger" }[kind] || "text-muted";
  ui.status.className = "mt-3 mb-0 " + cls;
  ui.status.textContent = text;
  if (kind) showMsg(text, kind === "bad");
}
function setProgress(pct, done = false) {
  ui.progress.hidden = pct <= 0;
  ui.pbar.className = done ? "progress-bar bg-success" : "progress-bar progress-bar-striped progress-bar-animated";
  ui.pbar.style.width = pct + "%";
  ui.pbar.textContent = pct + " %";
}
function setBusy(b) {
  busy = b;
  const usb = "serial" in navigator;
  const src = ui.src.value;
  ui.btn.disabled = b || !usb || (src === "tk:latest" && !manifest) || (src === "file" && !ui.own.files?.[0]);
  for (const k of ["read", "backup", "restore"]) ui[k].disabled = b || !usb;
}

let lastInfo = [];
function showInfo(sections) {
  lastInfo = sections;
  ui.info.replaceChildren(
    el("h6", { class: "fw-bold mt-4" }, "Geräte-Infos"),
    el(
      "div",
      { class: "row g-3" },
      sections.map(([title, rows]) =>
        el(
          "div",
          { class: "col-lg-6" },
          el(
            "fieldset",
            { class: "border rounded p-3 h-100" },
            el("legend", { class: "float-none w-auto px-1 fs-6 fw-bold" }, title),
            el("table", { class: "table table-sm mb-0" }, el("tbody", {}, rows.map(([k, v]) => el("tr", {}, el("th", { class: "fw-normal text-muted w-50" }, k), el("td", {}, v))))),
          ),
        ),
      ),
    ),
  );
  renderBar();
}

// ---------- Geräte-Leiste ----------
async function pickPort() {
  const port = await navigator.serial.requestPort({ filters: [{ usbVendorId: 0x303a }] });
  const i = port.getInfo?.() ?? {};
  dev = { port, vid: i.usbVendorId, pid: i.usbProductId };
  renderBar();
  return port;
}
// nach einem Neustart meldet sich das Gerät neu an: Port mit gleicher Kennung wieder nehmen
async function devicePort() {
  if (!dev) return pickPort();
  const ports = await navigator.serial.getPorts();
  if (ports.includes(dev.port)) return dev.port;
  const same = ports.find((p) => {
    const i = p.getInfo?.() ?? {};
    return i.usbVendorId === dev.vid && i.usbProductId === dev.pid;
  });
  return same ? (dev.port = same) : pickPort();
}
function renderBar() {
  const v = (k) => lastInfo.flatMap(([, r]) => r).find(([n]) => n === k)?.[1];
  const sum = [v("Flash-Größe")].filter(Boolean).join(" · ");
  const on = !!dev;
  ui.bar0.replaceChildren(
    el(
      "div",
      { class: "card card-body mb-3" },
      el(
        "div",
        { class: "d-flex flex-wrap gap-2 align-items-center" },
        el("span", { class: "fw-bold me-1" }, icon("microchip"), "Gerät:"),
        on
          ? el("button", { type: "button", class: "btn btn-sm btn-outline-secondary", onclick: () => !busy && ((dev = null), (lastInfo = []), ui.info.replaceChildren(), setStatus(""), renderBar()) }, icon("times"), "Trennen")
          : el(
              "button",
              {
                type: "button",
                class: "btn btn-sm btn-primary",
                onclick: async () => {
                  if (!("serial" in navigator)) return setStatus("USB geht nur in Chrome oder Edge am Computer.", "bad");
                  try {
                    await pickPort();
                    readDevice();
                  } catch (e) {
                    if (e?.name !== "NotFoundError") setStatus("Fehler: " + fehlerText(e), "bad");
                  }
                },
              },
              icon("plug"),
              "USB",
            ),
        el("span", { class: "badge " + (on ? "text-bg-success" : "text-bg-secondary") }, on ? "verbunden (USB)" + (sum ? " · " + sum : "") : "nicht verbunden"),
      ),
      el("div", { class: "border-top mt-2 pt-1 d-flex flex-wrap align-items-center" }, [ui.btn, ui.read, ui.backup, ui.restore]),
      on ? null : el("div", { class: "form-text" }, "LoRa V4 Kit per USB-C anschließen und „USB“ klicken, oder gleich „Installieren / Aktualisieren“."),
    ),
  );
  setBusy(busy);
}

// ---------- esptool ----------
async function closePort(port) {
  try {
    if (port?.readable || port?.writable) await port.close();
  } catch {}
}
async function connect() {
  setStatus("Verbinde mit dem Gerät …");
  const port = await devicePort();
  await closePort(port);
  const transport = new Transport(port, false);
  const loader = new ESPLoader({ transport, baudrate: 921600, terminal: { clean() {}, write() {}, writeLine() {} } });
  try {
    const chip = await loader.main();
    if (!/ESP32-S3/i.test(chip)) throw deFehler("Falscher Chip: " + chip + " (erwartet ESP32-S3)");
  } catch (e) {
    await release({ transport, port });
    throw e;
  }
  return { loader, transport, port };
}
async function release(conn) {
  if (!conn?.transport) return;
  await Promise.race([conn.transport.disconnect().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
  await closePort(conn.port);
}
// Neustart in die Firmware über den RTC-Watchdog (der RTS-Weg bleibt beim ESP32-S3 mit USB oft im Bootmodus hängen)
async function rebootToFirmware(loader) {
  const RTC = 0x60008000;
  try {
    await loader.writeReg(RTC + 0x12c, 0, 0x1);
    await loader.writeReg(RTC + 0xb0, 0x50d83aa1);
    await loader.writeReg(RTC + 0x9c, 2000);
    await loader.writeReg(RTC + 0x98, (1 << 31) | (5 << 28) | (1 << 8) | 2);
    await loader.writeReg(RTC + 0xb0, 0);
    await new Promise((r) => setTimeout(r, 300));
  } catch {
    await loader.after().catch(() => {});
  }
}
async function run(task) {
  if (busy) return;
  setBusy(true);
  setProgress(0);
  let conn;
  try {
    await task((c) => (conn = c));
  } catch (e) {
    console.error(e);
    setStatus("Fehler: " + fehlerText(e), "bad");
  } finally {
    await release(conn);
    setBusy(false);
  }
}

// Chip, Speicher, installierte Firmware (ohne etwas zu ändern)
async function bootInfo(loader) {
  const c = loader.chip;
  const id = await loader.readFlashId();
  const size = loader.DETECTED_FLASH_SIZES[(id >> 16) & 0xff];
  const psram = await c.getPsramCap(loader).catch(() => -1);
  const rows = [
    ["Chip", await c.getChipDescription(loader)],
    ["MAC-Adresse", await c.readMac(loader)],
    ["Flash-Größe", size ? size.replace("MB", " MB") : "unbekannt"],
    ["PSRAM", { 0: "keins", 1: "8 MB", 2: "2 MB" }[psram] ?? "unbekannt"],
  ];
  let installed = "keine erkannt";
  const pt = await loader.readFlash(0x8000, 0xc00);
  for (let o = 0; o + 32 <= pt.length && pt[o] === 0xaa && pt[o + 1] === 0x50; o += 32) {
    if (pt[o + 2] !== 0) continue; // nur App-Partitionen
    const h = await loader.readFlash(u32(pt, o + 4), 256);
    if (h[0] === 0xe9 && u32(h, 32) === 0xabcd5432) {
      // Arduino trägt hier nur Build-Daten ein; die ThinkKira-Version zeigt der Konfigurator
      installed = "Firmware vorhanden (gebaut " + cstr(h.subarray(128, 144)) + ")";
      break;
    }
  }
  rows.push(["Installiert", installed]);
  return { size, sections: [["Gerät", rows]] };
}

async function writeImage(loader, data, address, erase) {
  if (erase) {
    setStatus("Gerät wird komplett gelöscht (ca. 30 s) …");
    await loader.eraseFlash();
  }
  setStatus("Wird geschrieben …");
  try {
    await loader.writeFlash({
      fileArray: [{ data, address }],
      flashSize: "keep",
      flashMode: "keep",
      flashFreq: "keep",
      eraseAll: false,
      compress: true,
      reportProgress: (_i, w, t) => setProgress(Math.round((w / t) * 100)),
    });
  } catch (e) {
    throw deFehler(fehlerText(e) + " – Das Schreiben wurde unterbrochen. Einfach noch einmal installieren.");
  }
  setStatus("Neustart …");
  await rebootToFirmware(loader);
  setProgress(100, true);
}

// ---------- Firmware-Auswahl ----------
async function loadManifest() {
  try {
    const r = await fetch(fw + "?asset=manifest.json", { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    manifest = await r.json();
    ui.version.textContent = manifest.version;
  } catch {
    manifest = null;
    ui.version.textContent = "nicht erreichbar";
    setStatus("Das neueste Release konnte nicht geladen werden. Backup geht trotzdem.", "bad");
  }
  const rel = await fetch(fw + "?releases=1").then((r) => (r.ok ? r.json() : [])).catch(() => []);
  const opts = [el("option", { value: "tk:latest" }, "ThinkKira SX " + (manifest?.version ?? "") + " (neueste, empfohlen)")];
  const old = (Array.isArray(rel) ? rel : []).filter((r) => r.tag.slice(1) !== manifest?.version);
  if (old.length)
    opts.push(el("optgroup", { label: "Ältere Versionen" }, old.map((r) => el("option", { value: "tk:" + r.tag }, "ThinkKira SX " + r.tag.slice(1) + (r.date ? " vom " + r.date.split("-").reverse().join(".") : "")))));
  opts.push(el("option", { value: "file" }, "Eigene Firmware-Datei (.bin) vom PC …"));
  ui.src.replaceChildren(...opts);
  sourceChanged();
}

// „Gerät vorher komplett löschen“: nur angehakt, wenn die gewählte Version es verlangt
let eraseSeq = 0;
async function eraseCheck(v) {
  const seq = ++eraseSeq;
  let need = false;
  if (v === "tk:latest") need = !!manifest?.erase_required;
  else if (v.startsWith("tk:"))
    need = await fetch(fw + "?tag=" + encodeURIComponent(v.slice(3)) + "&asset=manifest.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => !!m?.erase_required)
      .catch(() => false);
  if (seq !== eraseSeq) return;
  ui.erase.checked = need;
  ui.eraseHint.textContent = need ? "Diese Version verlangt ein komplettes Löschen. Vorher „Backup erstellen“ empfohlen." : "";
  ui.eraseHint.hidden = !need;
}
function sourceChanged() {
  const v = ui.src.value;
  eraseCheck(v);
  ui.ownBox.hidden = v !== "file";
  ui.srcHint.textContent =
    v === "file"
      ? "Erlaubt sind komplette Abbilder (*.factory.bin, Adresse 0) und reine App-Dateien (*.bin, Adresse 0x10000). Nur Dateien für das LoRa V4 Kit verwenden!"
      : v !== "tk:latest"
        ? "Ältere Version: nur nötig, wenn die neueste Probleme macht."
        : "";
  setBusy(busy);
}
function imageAddress(d) {
  if (d.length > 0x8002 && d[0] === 0xe9 && d[0x8000] === 0xaa && d[0x8001] === 0x50) return 0;
  if (d.length > 0x1000 && d[0] === 0xe9) return 0x10000;
  throw deFehler("Die Datei ist keine ESP32-Firmware (.bin).");
}
async function fetchBin(url) {
  setStatus("Firmware wird geladen …");
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw deFehler("Download fehlgeschlagen (" + r.status + ")");
  return new Uint8Array(await r.arrayBuffer());
}

// ---------- Aktionen ----------
function install() {
  const src = ui.src.value;
  const own = ui.own.files?.[0];
  run(async (keep) => {
    let data, address = 0, name;
    if (src === "tk:latest") {
      data = await fetchBin(fw + "?asset=" + FACTORY);
      name = "ThinkKira SX " + manifest.version;
    } else if (src.startsWith("tk:")) {
      data = await fetchBin(fw + "?tag=" + encodeURIComponent(src.slice(3)) + "&asset=" + FACTORY);
      name = "ThinkKira SX " + src.slice(4);
    } else {
      if (!own) throw deFehler("Bitte zuerst eine Firmware-Datei wählen.");
      data = new Uint8Array(await own.arrayBuffer());
      address = imageAddress(data);
      name = "„" + own.name + "“";
    }
    if (data.length < 0x1000 || data[0] !== 0xe9) throw deFehler("Die geladene Datei ist keine gültige Firmware.");
    const conn = keep(await connect());
    showInfo((await bootInfo(conn.loader)).sections);
    await writeImage(conn.loader, data, address, ui.erase.checked && address === 0);
    lastInfo = [];
    ui.info.replaceChildren();
    renderBar();
    setStatus("Fertig! " + name + " ist installiert. Das Gerät startet neu.", "ok");
  });
}
function readDevice() {
  run(async (keep) => {
    const conn = keep(await connect());
    setStatus("Lese Chip, Speicher und installierte Firmware …");
    setProgress(40);
    showInfo((await bootInfo(conn.loader)).sections);
    await rebootToFirmware(conn.loader);
    setProgress(100, true);
    setStatus("Gerät ausgelesen. Nichts wurde verändert.", "ok");
  });
}
function download(data, name) {
  const url = URL.createObjectURL(new Blob([data], { type: "application/octet-stream" }));
  const a = el("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
// Ein Backup ist ein komplettes Abbild samt Schlüssel. Auf einem anderen Gerät hätten danach beide dieselbe Mesh-Nummer.
// Die MAC-Adresse steht im Dateinamen, daran ist das Gerät zu erkennen (ältere Backups haben sie nicht).
const macTeil = (mac) => String(mac).replace(/[^0-9a-f]/gi, "").toLowerCase();
const MESH_HINWEIS = "Gib diesem Gerät danach im Konfigurator unter „Sicherheit“ eine neue Mesh-Nummer, sonst gelten beide im Mesh als ein Gerät.";
function backup() {
  run(async (keep) => {
    const { loader } = keep(await connect());
    const bi = await bootInfo(loader);
    showInfo(bi.sections);
    const mac = macTeil(await loader.chip.readMac(loader));
    const sizeStr = bi.size || "16MB";
    const total = (SIZES[sizeStr] || 16) * 1024 * 1024;
    const image = new Uint8Array(total);
    setStatus("Backup wird gelesen (" + sizeStr.replace("MB", " MB") + ", einige Minuten) …");
    for (let a = 0; a < total; a += READ_CHUNK) {
      const len = Math.min(READ_CHUNK, total - a);
      image.set(await loader.readFlash(a, len), a);
      setProgress(Math.round(((a + len) / total) * 100));
    }
    await rebootToFirmware(loader);
    setProgress(100, true);
    download(image, "thinkkira-sx-backup-" + mac + "-" + new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-") + ".bin");
    setStatus("Backup gespeichert. Die Datei enthält Firmware und alle Einstellungen.", "ok");
  });
}
function restoreFile() {
  const f = ui.file.files?.[0];
  if (!f) return;
  run(async (keep) => {
    const data = new Uint8Array(await f.arrayBuffer());
    if (data.length < 0x10000 || data.length % 0x1000) throw deFehler("Die Datei ist kein vollständiges Backup.");
    const conn = keep(await connect());
    const von = f.name.match(/backup-([0-9a-f]{12})-/)?.[1];
    const fremd = von && von !== macTeil(await conn.loader.chip.readMac(conn.loader));
    if (fremd && !confirm("Dieses Backup stammt von einem anderen Gerät. Trotzdem zurückspielen? " + MESH_HINWEIS)) {
      await rebootToFirmware(conn.loader);
      return setStatus("Abgebrochen. Nichts wurde verändert.");
    }
    await writeImage(conn.loader, data, 0, false);
    setStatus("Backup „" + f.name + "“ wurde zurückgespielt. Das Gerät startet neu." + (fremd ? " " + MESH_HINWEIS : von ? "" : " Stammt es von einem anderen Gerät? " + MESH_HINWEIS), "ok");
  });
}

// ---------- Aufbau ----------
function mount() {
  root = document.getElementById("tk-loader");
  if (!root) return;
  fw = new URL(root.dataset.firmware || "firmware.php", location.href).href;
  root.classList.add("tk-loader");
  ui.version = el("strong", {}, "wird geladen …");
  ui.erase = el("input", { type: "checkbox", id: "tk-erase", class: "form-check-input" });
  ui.erase.checked = false;
  ui.eraseHint = el("div", { class: "form-text mt-0", hidden: true });
  ui.btn = el("button", { type: "button", class: "btn btn-sm btn-primary me-2 mt-2", onclick: install }, icon("download"), "Installieren / Aktualisieren");
  ui.read = el("button", { type: "button", class: "btn btn-sm btn-outline-secondary me-2 mt-2", onclick: readDevice }, icon("info-circle"), "Gerät auslesen");
  ui.backup = el("button", { type: "button", class: "btn btn-sm btn-outline-secondary me-2 mt-2", onclick: backup }, icon("save"), "Backup erstellen");
  ui.restore = el("button", { type: "button", class: "btn btn-sm btn-outline-secondary me-2 mt-2", onclick: () => ((ui.file.value = ""), ui.file.click()) }, icon("upload"), "Backup zurückspielen");
  ui.file = el("input", { type: "file", accept: ".bin", class: "d-none", onchange: restoreFile });
  ui.src = el("select", { id: "tk-src", class: "form-select", onchange: sourceChanged }, el("option", { value: "tk:latest" }, "ThinkKira SX (neueste, empfohlen)"));
  ui.own = el("input", { type: "file", accept: ".bin", class: "form-control", "aria-label": "Firmware-Datei", onchange: () => setBusy(busy) });
  ui.ownBox = el("div", { class: "mt-2", hidden: true }, ui.own);
  ui.srcHint = el("div", { class: "form-text mb-2" });
  ui.status = el("p", { class: "mt-3 mb-0 text-muted", role: "status" });
  ui.pbar = el("div", { class: "progress-bar", style: "width:0%" });
  ui.progress = el("div", { class: "progress mt-3", role: "progressbar", hidden: true }, ui.pbar);
  ui.info = el("div");
  ui.bar0 = el("div");
  // Im ThinkKira-Programm (App-Stil): Anleitung und lange Hinweise eingeklappt
  const inApp = !!window.ThinkKiraHost;
  const hilfe = (...k) => (inApp ? el("details", { class: "tk-hilfe mb-3" }, el("summary", {}, icon("info-circle"), " Anleitung und Hinweise"), ...k.filter(Boolean)) : k);
  const hinweis = el("p", { class: "form-text mb-0" }, "„Gerät auslesen“ zeigt Chip, Speicher und installierte Firmware, ohne etwas zu ändern. Das Backup ist ein komplettes Abbild des Geräts als .bin-Datei, Zurückspielen stellt genau diesen Stand wieder her.");
  root.replaceChildren(
    ...[
      ui.bar0,
      !("serial" in navigator) ? el("div", { class: "alert alert-warning" }, icon("exclamation-triangle"), "Dieser Browser kann keine USB-Geräte ansprechen. Bitte Chrome oder Edge am PC nutzen.") : null,
      el("p", { class: "text-muted" }, "aktuelle Version ", ui.version, " · ", el("a", { href: "https://github.com/Kirakodo/ThinkKiraSX/releases/latest", target: "_blank", rel: "noopener" }, "GitHub")),
      hilfe(el(
        "ol",
        {},
        el("li", {}, el("strong", {}, "Zuerst die LoRa-Antenne aufschrauben."), " Nie ohne Antenne einschalten."),
        el("li", {}, "Chrome oder Edge am PC verwenden, Gerät per USB-C anschließen."),
        el("li", {}, "Firmware wählen (normalerweise die neueste), dann „Installieren / Aktualisieren“ klicken und den Port wählen."),
        el("li", {}, "Wird das Gerät nicht gefunden: PRG halten, RST kurz drücken, PRG loslassen, noch einmal versuchen."),
      ), inApp && hinweis),
      el("label", { class: "form-label", for: "tk-src" }, "Firmware"),
      ui.src,
      ui.ownBox,
      ui.srcHint,
      el("div", { class: "form-check mb-3" }, ui.erase, el("label", { class: "form-check-label", for: "tk-erase" }, "Gerät vorher komplett löschen (löscht alle Einstellungen)"), ui.eraseHint),
      inApp ? null : hinweis,
      ui.file,
      ui.progress,
      ui.status,
      ui.info,
    ].flat().filter(Boolean),
  );
  renderBar();
  loadManifest();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
else mount();
