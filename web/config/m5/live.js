// ThinkKira – schlanke Geräteverbindung (USB, Bluetooth, WLAN) für ThinkKira-Befehle auf Port 287.
// Genutzt vom Designer für Live-Änderungen; der Konfigurator nutzt openWlan() für „Per WLAN verbinden“.
// SPDX-License-Identifier: GPL-3.0-only
import "./shim.js";
import { MeshDevice } from "@meshtastic/core";
import { TransportSerial as TransportWebSerial } from "./serial.js";
import { TransportWebBluetooth } from "@meshtastic/transport-web-bluetooth";
import { TransportHTTP } from "@meshtastic/transport-http";
import { deFehler } from "./form.js";

export const KIRA_PORT = 287;
const CONFIGURED = 7;
const DISCONNECTED = 2;

// Adresse säubern: „https://192.168.178.40/“ → „192.168.178.40“
export const cleanHost = (h) =>
  String(h ?? "")
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");

// WLAN ohne Zertifikats-Warnung: Chrome/Edge erlauben einer HTTPS-Seite Anfragen an http://<Adresse im Heimnetz>,
// wenn fetch() das Ziel als „local“ kennzeichnet (Local Network Access). Der Browser fragt dann einmal
// „Geräte im lokalen Netzwerk“ und merkt sich die Erlaubnis für die Seite. Ältere Namen: „private“.
let lanSpace = "local";
async function lanFetch(url, opt = {}) {
  if (!url.startsWith("http:")) return fetch(url, opt);
  try {
    return await fetch(url, { ...opt, targetAddressSpace: lanSpace });
  } catch (e) {
    if (e instanceof TypeError && lanSpace === "local" && /targetAddressSpace|enum/i.test(e.message)) {
      lanSpace = "private";
      return fetch(url, { ...opt, targetAddressSpace: lanSpace });
    }
    throw e;
  }
}

// Wie TransportHTTP, aber jede Anfrage über lanFetch (Code der Bibliothek 0.2.5, nur fetch getauscht)
class TransportLan extends TransportHTTP {
  async readFromRadio() {
    let buf = new ArrayBuffer(1);
    while (buf.byteLength > 0) {
      const inflight = new AbortController();
      this.inflightReadController = inflight;
      const signal = AbortSignal.any([inflight.signal, AbortSignal.timeout(7000)]);
      try {
        const r = await lanFetch(`${this.url}/api/v1/fromradio?all=${this.receiveBatchRequests ? "true" : "false"}`, { method: "GET", headers: { Accept: "application/x-protobuf" }, signal });
        if (!r.ok) throw new Error(`fromradio ${r.status}`);
        this.emitStatus(7 /* DeviceConnected */);
        buf = await r.arrayBuffer();
        if (buf.byteLength > 0) this.fromDeviceController?.enqueue({ type: "packet", data: new Uint8Array(buf) });
      } finally {
        this.inflightReadController = undefined;
      }
    }
  }
  async writeToRadio(data) {
    try {
      const r = await lanFetch(`${this.url}/api/v1/toradio`, { method: "PUT", headers: { "Content-Type": "application/x-protobuf" }, body: data.slice().buffer, signal: AbortSignal.timeout(4000) });
      if (!r.ok) throw new Error(`toradio ${r.status}`);
    } catch (e) {
      if (!this.closingByUser) return void this.emitStatus(2 /* DeviceDisconnected */, this.isTimeoutOrAbort(e) ? "write-timeout" : "write-error");
      throw e;
    }
  }
}

// WLAN: zuerst http im Heimnetz (keine Zertifikats-Warnung, siehe oben), sonst wie bisher HTTPS mit dem eigenen
// Zertifikat des Geräts. Die Bibliothek fragt nur alle 3 s nach neuen Daten – für Antworten viel zu langsam,
// daher öfter und direkt nach jedem Senden.
// Wirft einen Fehler mit .unreachable = true, wenn das Gerät nicht erreichbar ist.
export async function openWlan(host) {
  host = cleanHost(host);
  if (!host) throw deFehler("Bitte die Adresse des Geräts eingeben (steht auf dem Gerät unter Menü → WLAN & Web).");
  let t;
  try {
    // Beim ersten Mal fragt der Browser nach „lokalem Netzwerk“: Zeit zum Klicken lassen
    const r = await lanFetch(`http://${host}/api/v1/toradio`, { method: "OPTIONS", signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error("toradio " + r.status);
    t = new TransportLan(`http://${host}`);
  } catch {
    try {
      t = await TransportHTTP.create(host, true);
    } catch {
      throw Object.assign(deFehler(`Das Gerät unter ${host} ist nicht erreichbar.`), { unreachable: true });
    }
  }
  if (t.interval) clearInterval(t.interval);
  t.interval = setInterval(() => void t.safePoll(), 400);
  const write = t.writeToRadio.bind(t);
  t.writeToRadio = async (d) => {
    await write(d);
    setTimeout(() => void t.safePoll(), 30);
  };
  return t;
}

// Erkennt, wenn das Gerät nicht mehr antwortet (z. B. Neustart bei weiter eingestecktem USB-Kabel):
// nach 10 s Stille ein Lebenszeichen „hb“ (ab 0.7.7), nach 25 s Stille gilt die Verbindung als verloren.
// supported() sagt, ob das Gerät „hb“ kennt; ältere Geräte werden nicht überwacht.
// Schließen darf nicht hängen, wenn das Gerät schon weg ist (Neustart): nach 3 s aufgeben
export const within = (p, ms = 3000) => Promise.race([Promise.resolve(p), new Promise((r) => setTimeout(r, ms))]);

export function watchDevice(device, send, supported, lost) {
  let last = Date.now();
  device.events.onFromRadio.subscribe(() => (last = Date.now()));
  const t = setInterval(() => {
    if (!supported()) return void (last = Date.now());
    const idle = Date.now() - last;
    if (idle > 25000) {
      clearInterval(t);
      lost();
    } else if (idle > 10000) send("hb");
  }, 3000);
  return () => clearInterval(t);
}

export const versionAtLeastV = (v, min) => {
  const a = (v ?? "0").split(".").map(Number),
    b = min.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i];
  return true;
};

export class KiraLink {
  // onText(text): jede ThinkKira-Antwort; onStatus(text, connected): Verbindungszustand
  constructor(onText, onStatus) {
    this.onText = onText;
    this.onStatus = onStatus;
    this.device = null;
    this.kind = null;
  }

  get connected() {
    return !!this.device && this.ready;
  }

  async connect(kind, host) {
    if (this.device) await this.disconnect();
    this.onStatus("verbinde …", false);
    try {
      // "host": Verbindung des ThinkKira-Programms mitbenutzen (window.ThinkKiraHost, siehe devicebar.js)
      const transport =
        kind === "host" ? await window.ThinkKiraHost.transport() : kind === "serial" ? await TransportWebSerial.create(115200) : kind === "wlan" ? await openWlan(host) : await TransportWebBluetooth.create();
      const device = new MeshDevice(transport);
      this.device = device;
      this.transport = transport;
      this.kind = kind;
      this.ready = false;
      device.events.onMeshPacket.subscribe((p) => {
        const v = p?.payloadVariant?.case === "decoded" ? p.payloadVariant.value : null;
        if (v && v.portnum === KIRA_PORT) {
          const text = new TextDecoder().decode(v.payload);
          if (text.startsWith("m|")) this.version = text.split("|")[2];
          if (text !== "hb") this.onText(text);
        }
      });
      // andere Knoten (für die Karte): Name und Position
      this.nodes = new Map();
      this.myNode = 0;
      device.events.onMyNodeInfo.subscribe((i) => (this.myNode = i.myNodeNum));
      device.events.onNodeInfoPacket.subscribe((n) => {
        this.nodes.set(n.num, { ...this.nodes.get(n.num), ...n });
        this.onNodes?.();
      });
      device.events.onPositionPacket.subscribe((p) => {
        const n = this.nodes.get(p.from) ?? { num: p.from };
        this.nodes.set(p.from, { ...n, position: p.data, lastHeard: Math.floor(Date.now() / 1000) });
        this.onNodes?.();
      });
      device.events.onDeviceStatus.subscribe((s) => {
        if (s === CONFIGURED && !this.ready) {
          this.ready = true;
          this.stopWatch?.();
          this.stopWatch = watchDevice(device, (c) => this.send(c), () => versionAtLeastV(this.version, "0.7.7"), () => {
            if (this.device !== device) return;
            this.cleanup(device, transport);
            this.onStatus("Verbindung verloren (Gerät neu gestartet?)", false);
          });
          this.onStatus("verbunden", true);
        } else if (s === DISCONNECTED && this.device === device && !this.closing) {
          this.cleanup(device, transport);
          this.onStatus("Verbindung verloren", false);
        }
      });
      device.configure().catch(() => {}); // löst erst spät auf; „verbunden“ kommt über den Status
    } catch (e) {
      this.device = null;
      this.onStatus("nicht verbunden", false);
      throw e;
    }
  }

  // Befehl ans Gerät (Meshtastic-Warteschlange hält die Reihenfolge ein)
  send(cmd) {
    if (!this.device) return;
    this.device.sendPacket(new TextEncoder().encode(cmd), KIRA_PORT, "self", 0, false, false).catch((e) => console.warn(e));
  }

  async cleanup(device, transport) {
    this.stopWatch?.();
    this.stopWatch = null;
    if (this.device === device) {
      this.version = null;
      this.device = null;
      this.ready = false;
    }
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

  async disconnect() {
    this.closing = true;
    await this.cleanup(this.device, this.transport);
    this.closing = false;
    this.onStatus("nicht verbunden", false);
  }
}
