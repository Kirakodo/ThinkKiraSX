// ThinkKiraSX Loader: Firmware per USB aus dem Browser installieren (esp-web-tools).
// Einbau: <div id="tk-loader" data-firmware="/_scripts/php/keylink/thinkkirasx/firmware.php"></div>
import "esp-web-tools/dist/install-button.js";

const root = document.getElementById("tk-loader");
const fw = new URL(root?.dataset.firmware || "firmware.php", location.href).href;
const en = (document.documentElement.lang || "de").toLowerCase().startsWith("en");
const T = en
  ? {
      title: "Install firmware",
      version: "Version",
      latest: "latest",
      none: "No version has been released yet.",
      error: "The firmware server cannot be reached right now. Please try again later.",
      install: "Install / update",
      unsupported: "Your browser cannot do this. Please use Chrome or Edge on a computer.",
      notAllowed: "Please open this page via HTTPS.",
      erase: "This version needs a full erase. In the install dialog, tick \"Erase device\".",
      steps: [
        "<strong>Screw on the LoRa antenna first.</strong> Never power the device without it.",
        "Connect the device to the computer with USB-C.",
        "Click \"Install / update\", choose the port and wait for \"Installation complete\".",
        "Not found? Hold <strong>PRG</strong>, press <strong>RST</strong> briefly, release PRG, then try again.",
      ],
      keep: "Settings are kept on update. \"Erase device\" is off by default.",
    }
  : {
      title: "Firmware installieren",
      version: "Version",
      latest: "neueste",
      none: "Es ist noch keine Version veröffentlicht.",
      error: "Der Firmware-Server ist gerade nicht erreichbar. Bitte später noch einmal versuchen.",
      install: "Installieren / Aktualisieren",
      unsupported: "Dein Browser kann das nicht. Bitte Chrome oder Edge am PC verwenden.",
      notAllowed: "Bitte die Seite über HTTPS öffnen.",
      erase: "Diese Version braucht ein komplettes Löschen. Im Installieren-Fenster „Gerät löschen“ anhaken.",
      steps: [
        "<strong>Zuerst die LoRa-Antenne aufschrauben.</strong> Nie ohne Antenne einschalten.",
        "Gerät per USB-C mit dem PC verbinden.",
        "„Installieren / Aktualisieren“ klicken, Port wählen und warten, bis „Installation abgeschlossen“ kommt.",
        "Gerät nicht gefunden? <strong>PRG</strong> halten, <strong>RST</strong> kurz drücken, PRG loslassen, noch einmal versuchen.",
      ],
      keep: "Einstellungen bleiben beim Update erhalten. „Gerät löschen“ ist standardmäßig aus.",
    };

const asset = (name, tag) =>
  fw + "?" + (tag ? "tag=" + encodeURIComponent(tag) + "&" : "") + "asset=" + encodeURIComponent(name);

async function getJson(url) {
  const r = await fetch(url, { cache: "no-cache" });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

// Manifest mit absoluten Pfaden, damit auch ältere Versionen die richtige Firmware laden
let blobUrl = null;
async function manifestFor(tag) {
  const m = await getJson(asset("manifest.json", tag));
  for (const b of m.builds || []) {
    for (const p of b.parts || []) p.path = asset("thinkkira-sx.factory.bin", tag);
  }
  if (blobUrl) URL.revokeObjectURL(blobUrl);
  blobUrl = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: "application/json" }));
  return { url: blobUrl, manifest: m };
}

function render() {
  root.classList.add("tk-loader");
  root.innerHTML = `
    <div class="card shadow-sm">
      <div class="card-header d-flex align-items-center gap-2">
        <i class="fas fa-microchip"></i><strong>${T.title}</strong>
        <span class="badge text-bg-secondary ms-auto tk-badge" hidden></span>
      </div>
      <div class="card-body">
        <ol class="tk-steps ps-3">${T.steps.map((s) => `<li>${s}</li>`).join("")}</ol>
        <div class="tk-status alert alert-secondary" hidden role="alert"></div>
        <div class="tk-erase alert alert-warning" hidden role="alert"><i class="fas fa-triangle-exclamation me-1"></i>${T.erase}</div>
        <div class="tk-form" hidden>
          <label class="form-label" for="tk-version">${T.version}</label>
          <select id="tk-version" class="form-select tk-version mb-3"></select>
          <esp-web-install-button class="tk-install">
            <button slot="activate" class="btn btn-primary"><i class="fas fa-download me-1"></i>${T.install}</button>
            <div slot="unsupported" class="alert alert-danger mb-0">${T.unsupported}</div>
            <div slot="not-allowed" class="alert alert-danger mb-0">${T.notAllowed}</div>
          </esp-web-install-button>
          <p class="text-muted small mt-3 mb-0"><i class="fas fa-circle-info me-1"></i>${T.keep}</p>
        </div>
      </div>
    </div>`;
}

function status(text, cls = "alert-secondary") {
  const el = root.querySelector(".tk-status");
  el.className = "tk-status alert " + cls;
  el.hidden = false;
  el.textContent = text;
}

async function choose(tag) {
  const btn = root.querySelector(".tk-install");
  const { url, manifest } = await manifestFor(tag);
  btn.setAttribute("manifest", url);
  root.querySelector(".tk-erase").hidden = !manifest.erase_required;
  return manifest;
}

async function start() {
  if (!root) return;
  render();
  let latest;
  try {
    latest = await choose("");
  } catch (e) {
    status(String(e.message) === "404" ? T.none : T.error, String(e.message) === "404" ? "alert-info" : "alert-danger");
    return;
  }
  const badge = root.querySelector(".tk-badge");
  badge.textContent = "v" + latest.version;
  badge.hidden = false;

  const sel = root.querySelector("#tk-version");
  sel.add(new Option(`v${latest.version} (${T.latest})`, ""));
  try {
    const list = await getJson(fw + "?releases");
    for (const r of list) {
      if (r.tag === "v" + latest.version) continue;
      sel.add(new Option(`${r.tag}${r.date ? " – " + r.date : ""}`, r.tag));
    }
  } catch (e) {
    /* Liste optional */
  }
  sel.addEventListener("change", async () => {
    try {
      await choose(sel.value);
    } catch (e) {
      status(T.error, "alert-danger");
    }
  });
  root.querySelector(".tk-form").hidden = false;
}

start();
