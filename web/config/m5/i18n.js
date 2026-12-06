// ThinkKira – Sprache der Webseiten: Deutsch (Standard) oder Englisch. Gespeichert in localStorage „tk-lang“,
// gilt für Loader, Konfigurator, Designer, Karte und Übersicht. Übersetzt wird der fertige DOM-Text (auch spätere Änderungen).
// SPDX-License-Identifier: GPL-3.0-only
import EN from "./i18n-en.js";

const KEY = "tk-lang";
const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "PRE", "CODE", "NOSCRIPT"]);
const ATTRS = ["title", "placeholder", "aria-label"];
const listeners = new Set();
let lang = readLang();
let re = null;
const textOrig = new WeakMap(); // Textknoten → { orig, out }
const attrOrig = new WeakMap(); // Element → { attr: { orig, out } }

function readLang() {
  try {
    const q = new URLSearchParams(location.search).get("lang");
    if (q === "en" || q === "de") return q;
    return localStorage.getItem(KEY) === "en" ? "en" : "de";
  } catch {
    return "de";
  }
}

export const getLang = () => lang;
export const onLang = (fn) => listeners.add(fn);

function regex() {
  if (re) return re;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const keys = Object.keys(EN).sort((a, b) => b.length - a.length);
  re = new RegExp(keys.map(esc).join("|"), "gu");
  return re;
}
const word = (c) => !!c && /[\p{L}\p{N}]/u.test(c);

// Text in der eingestellten Sprache (Deutsch: unverändert)
export function tr(s) {
  if (lang !== "en" || typeof s !== "string" || !s) return s;
  return s.replace(regex(), (m, at, all) => {
    // nur an Wortgrenzen: „Neu“ nicht in „Neustart“
    if (word(m[0]) && word(all[at - 1])) return m;
    if (word(m[m.length - 1]) && word(all[at + m.length])) return m;
    return EN[m];
  });
}

function skipped(node) {
  for (let e = node.nodeType === 1 ? node : node.parentElement; e; e = e.parentElement) {
    if (SKIP.has(e.tagName) || e.isContentEditable || e.hasAttribute?.("data-no-tr")) return true;
  }
  return false;
}

function doText(n) {
  const v = n.nodeValue;
  if (!v || !/\S/.test(v)) return;
  let r = textOrig.get(n);
  if (r && v === r.out) {
    if (lang === "de" && r.orig !== v) n.nodeValue = r.orig;
    else if (lang === "en" && r.orig === v) {
      r.out = tr(r.orig);
      if (r.out !== v) n.nodeValue = r.out;
    }
    return;
  }
  if (skipped(n)) return;
  r = { orig: v, out: lang === "en" ? tr(v) : v };
  textOrig.set(n, r);
  if (r.out !== v) n.nodeValue = r.out;
}

function doAttrs(e) {
  let m = attrOrig.get(e);
  for (const a of ATTRS) {
    const v = e.getAttribute(a);
    if (v == null || !v) continue;
    m ??= {};
    let r = m[a];
    if (!r || v !== r.out) r = m[a] = { orig: v };
    r.out = lang === "en" ? tr(r.orig) : r.orig;
    if (r.out !== v) e.setAttribute(a, r.out);
  }
  if (m) attrOrig.set(e, m);
}

function walk(root) {
  if (!root) return;
  if (root.nodeType === 3) return doText(root);
  if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
  if (root.nodeType === 1) {
    if (root.hasAttribute("data-no-tr")) return;
    doAttrs(root); // auch bei Textfeldern: Platzhalter und Tooltips
    if (SKIP.has(root.tagName)) return;
  }
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => (n.nodeType === 1 && n.hasAttribute("data-no-tr") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeType === 3 ? !skipped(n) && doText(n) : doAttrs(n);
}

let observer = null;
function start() {
  if (observer || typeof document === "undefined" || !document.body) return;
  walk(document.body);
  observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "characterData") doText(m.target);
      else if (m.type === "attributes") doAttrs(m.target);
      else m.addedNodes.forEach(walk);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

// Sprache wechseln: speichert, übersetzt die Seite sofort neu (oder stellt Deutsch wieder her)
export function setLang(l) {
  lang = l === "en" ? "en" : "de";
  try {
    localStorage.setItem(KEY, lang);
  } catch {}
  document.documentElement.lang = lang;
  if (observer) walk(document.body);
  else start();
  listeners.forEach((fn) => fn(lang));
}

// Meldungsfenster (alert/confirm/prompt) mit übersetzen
if (typeof window !== "undefined" && !window.__tkLang) {
  window.__tkLang = true;
  for (const f of ["alert", "confirm", "prompt"]) {
    const orig = window[f]?.bind(window);
    if (orig) window[f] = (msg, ...rest) => orig(tr(msg), ...rest);
  }
  const go = () => {
    if (lang === "en") {
      document.documentElement.lang = "en";
      start();
    }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go);
  else go();
}
