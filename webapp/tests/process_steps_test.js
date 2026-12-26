const fs = require("fs");
const path = require("path");
const BUILD_HTML = path.join(__dirname, "..", "ticket_cockpit.build.html");
const FIXTURES = path.join(__dirname, "fixtures");
const { JSDOM, VirtualConsole } = require("jsdom");

const fragment = fs.readFileSync(BUILD_HTML, "utf-8");
const full = `<!doctype html><html><head><meta charset="utf-8"></head><body>${fragment}</body></html>`;
const errors = [];
const vc = new VirtualConsole();
vc.on("jsdomError", (e) => { if (!String(e.message).match(/jszip|jspdf|tesseract|pdf\.js|pdf\.worker/)) errors.push(e.message); });
const dom = new JSDOM(full, { runScripts: "dangerously", resources: require("./offline_loader").offlineResources(), pretendToBeVisual: true, url: "https://example.com/t", virtualConsole: vc });
dom.window.JSZip = function () {};
dom.window.jspdf = { jsPDF: function () {} };

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
function fire(el, type) { el.dispatchEvent(new dom.window.Event(type, { bubbles: true })); }

(async () => {
  await wait(500);
  const doc = dom.window.document;
  const win = dom.window;
  const checks = [];
  function check(l, ok) { checks.push([l, ok]); console.log((ok ? "OK  " : "FAIL") + " - " + l); }

  function stepStates(jobNum) {
    return Array.from(doc.querySelectorAll("#steps-job-" + jobNum + " .process-step")).map((el) => {
      if (el.classList.contains("state-done")) return "done";
      if (el.classList.contains("state-error")) return "error";
      return "pending";
    });
  }

  doc.querySelector('.nav-item[data-view="verarbeitung"]').click();

  // ===================== Boot-Zustand (0 eingebettete Tickets - s.
  // data/tickets.json - aber der Boot-Vorgang selbst registriert bereits
  // einen (leeren) Import-Eintrag, s. ingestTickets()) =====================
  check("Job 1 hat 4 Prozessschritte", doc.querySelectorAll("#steps-job-1 .process-step").length === 4);
  check("Job 1: Schritt 1 (Datei importiert) ist 'done' (Boot registriert einen Import-Eintrag)", stepStates(1)[0] === "done");
  check("Job 1: Schritt 2 (Verarbeitet) ist 'pending' (noch 0 Tickets)", stepStates(1)[1] === "pending");
  check("Job 1: Protokoll-Schritt 'done' (Import selbst erzeugt Log-Eintrag)", stepStates(1)[2] === "done");

  check("Job 2 hat 4 Prozessschritte", doc.querySelectorAll("#steps-job-2 .process-step").length === 4);
  check("Job 2: 'mind. 2 Importe' ist 'pending' (nur 1 Import bisher - der Boot-Eintrag)", stepStates(2)[0] === "pending");

  check("Job 3: Extraktion ist 'pending' vor dem ersten Lauf", stepStates(3)[2] === "pending");

  check("Job 4 hat 6 Prozessschritte (wie spezifiziert)", doc.querySelectorAll("#steps-job-4 .process-step").length === 6);
  check("Job 4: Abgleich-Schritt (5) ist 'pending' vor erstem Abgleich", stepStates(4)[4] === "pending");
  check("Job 4: Bewertungs-Schritt (6) ist 'pending' vor erster Bewertung", stepStates(4)[5] === "pending");

  check("Job 5 hat 4 Prozessschritte", doc.querySelectorAll("#steps-job-5 .process-step").length === 4);
  check("Job 5: noch nicht alle Schritte 'done' (0 Tickets)", !stepStates(5).every((s) => s === "done"));

  check("Job 6 (Domänen-Übersicht) hat 4 Prozessschritte", doc.querySelectorAll("#steps-job-6 .process-step").length === 4);
  check("Job 6: noch nicht alle Schritte 'done' (0 Tickets)", !stepStates(6).every((s) => s === "done"));

  // ===================== Erster expliziter Import: Basis-Ticket (macht
  // Job 1/5/6 ticket-content-abhängige Schritte 'done'; zählt zusammen mit
  // dem Boot-Eintrag bereits als 2. Import, OHNE eine echte Änderung
  // auszulösen - ONESCM-8282 tritt hier zum ersten Mal auf) =====================
  doc.querySelector('.nav-item[data-view="import"]').click();
  doc.querySelector('.import-tab[data-mode="massenupload"]').click();
  const baseXml = `<?xml version="1.0"?><rss><channel>
    <item><key>ONESCM-8282</key><summary>Testfeld</summary><status>Geschlossen</status>
      <created>01/Jan/24 12:07 PM</created><updated>01/Jan/24 12:07 PM</updated></item>
  </channel></rss>`;
  const inputBase = doc.getElementById("file-input");
  Object.defineProperty(inputBase, "files", { value: [new win.File([baseXml], "basis.xml", { type: "application/xml" })], configurable: true });
  fire(inputBase, "change");
  await wait(300);
  doc.querySelector('.nav-item[data-view="verarbeitung"]').click();
  check("Job 1: Schritt 2 (Verarbeitet) jetzt 'done' (1 Ticket vorhanden)", stepStates(1)[1] === "done");
  check("Job 5: jetzt alle Schritte 'done' (Tickets vorhanden)", stepStates(5).every((s) => s === "done"));
  check("Job 6: jetzt alle Schritte 'done' (Tickets vorhanden)", stepStates(6).every((s) => s === "done"));
  check("Job 2: 'mind. 2 Importe' jetzt 'done' (Boot-Eintrag + Basis-Import)", stepStates(2)[0] === "done");
  check("Job 2: 'Änderungen erkannt' noch 'pending' (ONESCM-8282 tritt hier erstmals auf, keine Änderung)", stepStates(2)[3] === "pending");

  // ===================== Zweiter expliziter Import: Job 2 'Änderungen
  // erkannt' wird 'done' (ONESCM-8282 bekommt jetzt einen neuen Status) =====================
  doc.querySelector('.nav-item[data-view="import"]').click();
  doc.querySelector('.import-tab[data-mode="massenupload"]').click();
  const input = doc.getElementById("file-input");
  const xml = fs.readFileSync(path.join(FIXTURES, "nachtrag_demo.xml"), "utf-8");
  Object.defineProperty(input, "files", { value: [new win.File([xml], "nachtrag.xml", { type: "application/xml" })], configurable: true });
  fire(input, "change");
  await wait(400);
  doc.querySelector('.nav-item[data-view="verarbeitung"]').click();
  check("Job 2: nach 3. Import alle Schritte 'done' (Aenderung gefunden)", stepStates(2).every((s) => s === "done"));

  // ===================== Job 3: Extraktion ausfuehren -> Schritte werden 'done' =====================
  doc.querySelector('.import-tab[data-vsub="glossar-extrakt"]').click();
  fire(doc.getElementById("extract-glossary-btn"), "click");
  await wait(100);
  check("Job 3: alle Schritte 'done' nach Extraktion", stepStates(3).every((s) => s === "done"));

  // ===================== Job 4: Abgleich + Bewertung ausfuehren =====================
  doc.querySelector('.import-tab[data-vsub="releaseversion"]').click();
  const anyKey = doc.querySelector("#releaseversion-tbody tr td").textContent;
  doc.getElementById("release-keys-input").value = anyKey;
  fire(doc.getElementById("release-match-btn"), "click");
  await wait(100);
  check("Job 4: Abgleich-Schritt (5) 'done' nach Abgleichen", stepStates(4)[4] === "done");
  check("Job 4: Bewertungs-Schritt (6) weiterhin 'pending' (noch nicht bewertet)", stepStates(4)[5] === "pending");

  fire(doc.getElementById("evaluate-tickets-btn"), "click");
  await wait(100);
  check("Job 4: Bewertungs-Schritt (6) 'done' nach Bewertung", stepStates(4)[5] === "done");
  check("Bewertungs-Zusammenfassung sichtbar", doc.getElementById("evaluate-summary").hidden === false);
  check("Bewertungstabelle sichtbar und befüllt", doc.getElementById("evaluate-tbody").children.length > 0);
  const manualCount = parseInt(doc.getElementById("evaluate-count-manual").textContent, 10);
  const internalCount = parseInt(doc.getElementById("evaluate-count-internal").textContent, 10);
  const unknownCount = parseInt(doc.getElementById("evaluate-count-unknown").textContent, 10);
  const totalTickets = parseInt(doc.getElementById("stat-tickets").textContent, 10);
  check("Bewertungs-Summen ergeben Gesamtzahl (keine Tickets verloren/erfunden)", manualCount + internalCount + unknownCount === totalTickets);
  check("Bewertungstabelle zeigt echte Einordnung (kein erfundener Text)", doc.getElementById("evaluate-tbody").textContent.includes("Unbekannt (kein Typ im Export)") || unknownCount === 0);

  // ===================== Reset setzt Prozessschritte zurueck =====================
  doc.querySelector('.nav-item[data-view="import"]').click();
  fire(doc.getElementById("reset-session-btn"), "click");
  await wait(200);
  doc.querySelector('.nav-item[data-view="verarbeitung"]').click();
  doc.querySelector('.import-tab[data-vsub="glossar-extrakt"]').click();
  check("Job 3 nach Reset: Extraktion wieder 'pending'", stepStates(3)[2] === "pending");
  doc.querySelector('.import-tab[data-vsub="releaseversion"]').click();
  check("Job 4 nach Reset: Abgleich wieder 'pending'", stepStates(4)[4] === "pending");
  check("Job 4 nach Reset: Bewertung wieder 'pending'", stepStates(4)[5] === "pending");
  check("Bewertungs-Zusammenfassung nach Reset wieder versteckt", doc.getElementById("evaluate-summary").hidden === true);

  if (errors.length) { console.error("\nJS-Fehler:", errors); checks.push(["keine Fehler", false]); }
  const failed = checks.filter((c) => !c[1]);
  console.log("\n" + (checks.length - failed.length) + "/" + checks.length + " bestanden");
  if (failed.length) { console.error("FEHLGESCHLAGEN:", failed.map((f) => f[0])); process.exit(1); }
  console.log("ALLE PROZESSSCHRITT-TESTS BESTANDEN");
})().catch((e) => { console.error(e); process.exit(1); });
