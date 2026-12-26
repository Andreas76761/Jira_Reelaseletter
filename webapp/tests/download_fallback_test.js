// Prueft den Download-Fallback in saveOrWarn(): Ohne die Claude-Artifact-
// Laufzeit (window.claude / "downloads"-Capability) muss der Export trotzdem
// eine Datei ausloesen - ueber Blob + <a download>. Anders als die uebrigen
// Tests wird window.claude hier bewusst NICHT gesetzt, damit der Fallback-Pfad
// (lokal geoeffnete App) geprueft wird.
const fs = require("fs");
const path = require("path");
const BUILD_HTML = path.join(__dirname, "..", "ticket_cockpit.build.html");
const { JSDOM, VirtualConsole } = require("jsdom");
const JSZipNode = require("jszip");

const fragment = fs.readFileSync(BUILD_HTML, "utf-8");
const full = `<!doctype html><html><head><meta charset="utf-8"></head><body>${fragment}</body></html>`;

const vc = new VirtualConsole();
const jsdomErrors = [];
vc.on("jsdomError", (e) => {
  const msg = String(e.message);
  // Externe CDN-Skripte (jszip/jspdf/pdf.js/tesseract) sind im Test nicht
  // erreichbar; JSZip wird unten direkt bereitgestellt.
  if (/\.min\.js|umd\.min\.js/.test(msg)) return;
  jsdomErrors.push("jsdomError: " + msg);
});

const downloads = [];
const blobTypes = {};

const dom = new JSDOM(full, {
  runScripts: "dangerously", resources: require("./offline_loader").offlineResources(), pretendToBeVisual: true,
  url: "https://example.com/local-build-test", virtualConsole: vc,
  beforeParse(window) {
    window.JSZip = JSZipNode;
    // Bewusst KEIN window.claude -> lokal geoeffnete App.
    window.URL.createObjectURL = function (blob) {
      const id = "blob:test/" + downloads.length + "-" + Math.random().toString(36).slice(2);
      blobTypes[id] = blob;
      return id;
    };
    window.URL.revokeObjectURL = function () {};
    // Anker-Klick nicht navigieren lassen, sondern als Download erfassen.
    window.HTMLAnchorElement.prototype.click = function () {
      if (this.hasAttribute("download")) {
        downloads.push({ name: this.getAttribute("download"), href: this.href });
      }
    };
  },
});

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
function fire(el, type) { el.dispatchEvent(new dom.window.Event(type, { bubbles: true })); }

(async () => {
  await wait(500);
  const doc = dom.window.document;
  const checks = [];
  function check(label, ok) { checks.push([label, ok]); console.log((ok ? "OK  " : "FAIL") + " - " + label); }

  check("Ohne Laufzeit: window.claude ist nicht gesetzt", !dom.window.claude);

  // 1) Ein Ticket importieren, damit der Export etwas zu liefern hat.
  const xml = `<?xml version="1.0"?><rss><channel>
    <item><key>FALLBACK-1</key><summary>Fallback-Test</summary><status>Erledigt</status>
      <created>01/Jan/24 12:07 PM</created><updated>01/Jan/24 12:07 PM</updated></item>
  </channel></rss>`;
  const ticketsBefore = Number(doc.getElementById("stat-tickets").textContent) || 0;
  doc.querySelector('.nav-item[data-view="import"]').click();
  const file = new dom.window.File([xml], "fallback.xml", { type: "application/xml" });
  const input = doc.getElementById("file-input");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  fire(input, "change");
  await wait(400);
  check("Import ohne Laufzeit: genau 1 Ticket dazugekommen (" + ticketsBefore + " -> " + doc.getElementById("stat-tickets").textContent + ")", Number(doc.getElementById("stat-tickets").textContent) === ticketsBefore + 1);

  // 2) Markdown-ZIP-Export ueber den Button "Als Markdown-Archiv" (ruft saveOrWarn).
  doc.querySelector('.nav-item[data-view="output-md"]').click();
  await wait(200);
  fire(doc.getElementById("output-md-export-btn"), "click");
  await wait(1500);

  const toast = doc.getElementById("toast");
  const toastText = toast ? toast.textContent : "";
  check("Kein 'nicht verfuegbar'-Hinweis im Toast", !/nicht verfügbar|nicht verfuegbar/i.test(toastText));
  check("Export ausgeloest: genau 1 Download-Aufruf", downloads.length === 1);
  const dl = downloads[0] || { name: "" };
  check("Dateiname endet auf .zip", /\.zip$/i.test(dl.name));
  const blob = blobTypes[dl.href];
  check("Download ist ein Blob mit Inhalt", !!blob && blob.size > 0);
  check("Blob-MIME-Typ ist application/zip", !!blob && blob.type === "application/zip");

  // 3) Textdatei/JSON ueber den Fallback: "Sitzung als Datei exportieren"
  // (saveOrWarn mit JSON-String) - MIME-Typ wird aus der Endung abgeleitet.
  const sessionCountBefore = downloads.length;
  doc.querySelector('.nav-item[data-view="import"]').click();
  await wait(200);
  fire(doc.getElementById("session-export-btn"), "click");
  await wait(800);
  check("Sitzungs-Export ausgeloest: ein weiterer Download", downloads.length === sessionCountBefore + 1);
  const sess = downloads[downloads.length - 1] || { name: "" };
  check("Sitzungs-Export: Dateiname endet auf .json", /\.json$/i.test(sess.name));
  const sessBlob = blobTypes[sess.href];
  check("Sitzungs-Export: MIME-Typ application/json", !!sessBlob && sessBlob.type === "application/json");

  // 4) Keine Laufzeit-Fehlermeldung, keine Seitenfehler.
  check("Keine JavaScript-Fehler (pageerror) waehrend des Exports", jsdomErrors.length === 0);
  if (jsdomErrors.length) jsdomErrors.forEach((e) => console.log("   " + e));

  const failed = checks.filter((c) => !c[1]);
  if (failed.length) {
    console.error("\nDOWNLOAD-FALLBACK-TEST FEHLGESCHLAGEN (" + failed.length + ")");
    process.exit(1);
  }
  console.log("\nALLE DOWNLOAD-FALLBACK-TESTS BESTANDEN");
})().catch((e) => { console.error("FEHLER: " + e.stack); process.exit(1); });
