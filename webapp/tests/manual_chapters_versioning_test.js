// Benutzerhandbuch-Kapitel-Generator: Erweiterungen auf "Kapitel erstellen".
// (1) Gruppierung "nach Label-Themengebiet" statt nur "nach Kapitel".
// (2) Versionierung: erneutes Erzeugen überschreibt eine vorhandene Fassung
//     nicht, sondern legt sie als benannte, datierte Version ab (Vergleich/
//     Wiederherstellen möglich).
// (3) Zwischenstand im Protokoll nach je 20 fertiggestellten Kapiteln/Labels
//     eines Laufs.
const fs = require("fs");
const path = require("path");
const BUILD_HTML = path.join(__dirname, "..", "ticket_cockpit.build.html");
const { JSDOM, VirtualConsole } = require("jsdom");
const JSZipNode = require("jszip");

const fragment = fs.readFileSync(BUILD_HTML, "utf-8");
const full = `<!doctype html><html><head><meta charset="utf-8"></head><body>${fragment}</body></html>`;
const errors = [];
const vc = new VirtualConsole();
vc.on("jsdomError", (e) => { if (!String(e.message).match(/jszip|jspdf|tesseract|pdf\.js|pdf\.worker/i)) errors.push(e.message); });

let sampleCallCount = 0;
let sampleImpl = async () => {
  sampleCallCount++;
  return { text: "Generierter Text Nr. " + sampleCallCount + ".", truncated: false, modelTierApplied: "default" };
};
const savedFiles = [];
const dom = new JSDOM(full, {
  runScripts: "dangerously", resources: require("./offline_loader").offlineResources(), pretendToBeVisual: true, url: "https://example.com/t", virtualConsole: vc,
  beforeParse(window) {
    window.JSZip = JSZipNode;
    window.jspdf = { jsPDF: function () {} };
    window.claude = {
      use: function (name) {
        if (name === "sample") return Promise.resolve(function (input, opts) { return sampleImpl(input, opts); });
        if (name === "downloads") return Promise.resolve({ save: function (req) { savedFiles.push(req); return Promise.resolve({ status: "saved" }); } });
        return Promise.resolve(null);
      },
    };
  },
});

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
function fire(el, type) { el.dispatchEvent(new dom.window.Event(type, { bubbles: true })); }
function setValue(el, v) { el.value = v; fire(el, "input"); }
async function confirmViaModal(doc) {
  await wait(30);
  fire(doc.getElementById("confirm-modal-ok-btn"), "click");
  await wait(200);
}

(async () => {
  await wait(500);
  const doc = dom.window.document;
  const win = dom.window;
  const checks = [];
  function check(l, ok) { checks.push([l, ok]); console.log((ok ? "OK  " : "FAIL") + " - " + l); }

  doc.querySelector('.nav-item[data-view="einstellungen"]').click();
  await wait(100);
  fire(doc.getElementById("delete-all-data-btn"), "click");
  await confirmViaModal(doc);

  const xml = `<?xml version="1.0"?><rss><channel>
    <item><key>MV-1</key><summary>Servicevertrag anlegen</summary>
      <description>Der Dealer erfasst die Fahrzeugdaten und legt den Vertrag an.</description>
      <status>Fertig</status><type>Feature</type>
      <customfields><customfield><customfieldname>Domain</customfieldname>
      <customfieldvalues><customfieldvalue>Contract Management</customfieldvalue></customfieldvalues>
      </customfield></customfields></item>
  </channel></rss>`;
  doc.querySelector('.nav-item[data-view="import"]').click();
  const input = doc.getElementById("file-input");
  Object.defineProperty(input, "files", { value: [new win.File([xml], "manual_versioning_test.xml", { type: "application/xml" })], configurable: true });
  fire(input, "change");
  await wait(400);

  doc.querySelector('.nav-item[data-view="benutzerhandbuch"]').click();
  await wait(150);

  // ===================== Gruppierung: Umschalter vorhanden, Standard "Kapitel" =====================
  const groupSelect = doc.getElementById("manual-group-select");
  check("Gruppierungs-Select vorhanden", !!groupSelect);
  check("Standardwert 'chapter'", groupSelect.value === "chapter");

  const domainSelect = doc.getElementById("manual-domain-select");
  Array.from(domainSelect.options).forEach((o) => { if (o.value === "Contract Management") o.selected = true; });
  fire(domainSelect, "change");
  await wait(30);

  groupSelect.value = "label";
  fire(groupSelect, "change");
  sampleCallCount = 0;
  fire(doc.getElementById("manual-generate-btn"), "click");
  await wait(150);
  const listAfterLabelGen = doc.getElementById("manual-chapters-list");
  check("Im Label-Modus mindestens 1 Kapitel-Karte erzeugt (je Label-Themengebiet der matchenden Tickets)", listAfterLabelGen.querySelectorAll(".manual-chapter-card").length > 0);
  check("Karten-Titel zeigt '(Label-Themengebiet)' statt eines Kapiteltitels", listAfterLabelGen.textContent.includes("(Label-Themengebiet)"));

  // ===================== Versionierung: erneutes Erzeugen legt eine Version an =====================
  groupSelect.value = "chapter";
  fire(groupSelect, "change");
  const chapterSelect = doc.getElementById("manual-chapter-select");
  await wait(30);
  const targetChapterOpt = Array.from(chapterSelect.options).find((o) => o.value.includes("Kapitel 7"));
  targetChapterOpt.selected = true;
  fire(chapterSelect, "change");
  await wait(30);

  fire(doc.getElementById("manual-generate-btn"), "click");
  await wait(150);
  function chapterCard(doc, titleFragment) {
    return Array.from(doc.getElementById("manual-chapters-list").querySelectorAll("[data-manual-chapter]")).find((c) => c.getAttribute("data-manual-chapter").includes(titleFragment));
  }
  const firstGenCard = chapterCard(doc, "Kapitel 7");
  check("Erste Generierung für Kapitel 7 vorhanden, keine Versionen-Liste (erste Fassung)", !!firstGenCard && !firstGenCard.textContent.includes("Versionen ("));
  // Text dynamisch erfassen statt eine feste "Nr. X" zu erwarten - der
  // Aufrufzaehler des sample()-Stubs laeuft bereits durch die vorherigen
  // Label-Modus-Generierungen weiter (mehrere Label-Themengebiete = mehrere
  // Aufrufe), die exakte Nummer ist hier daher kein verlaesslicher Wert.
  const firstGenText = firstGenCard.querySelector(".manual-chapter-textarea[data-lang='de']").value;

  fire(doc.getElementById("manual-generate-btn"), "click"); // erneut fuer dasselbe Kapitel
  await wait(150);
  const secondGenCard = chapterCard(doc, "Kapitel 7");
  check("Nach erneutem Erzeugen: Versionen-Button mit '(1)' vorhanden (alte Fassung gesichert statt überschrieben)", secondGenCard.textContent.includes("Versionen (1)"));
  const secondGenText = secondGenCard.querySelector(".manual-chapter-textarea[data-lang='de']").value;
  check("Zweite Generierung liefert einen ANDEREN Text als die erste (Stub liefert je Aufruf einen neuen Text)", secondGenText !== firstGenText);

  fire(secondGenCard.querySelector("[data-manual-history-toggle]"), "click");
  await wait(30);
  const expandedCard = chapterCard(doc, "Kapitel 7");
  check("Versionsliste zeigt Datum + Wortzahl", /·.+Wörter.+·.+Tickets/.test(expandedCard.textContent));
  check("Versionsliste zeigt einen Standard-Versionsnamen ('Version vom ...')", expandedCard.querySelector("[data-manual-history-name]").value.startsWith("Version vom"));

  fire(expandedCard.querySelector("[data-manual-history-view]"), "click");
  await wait(30);
  const withTextShown = chapterCard(doc, "Kapitel 7");
  const historyTextarea = withTextShown.querySelector('textarea[readonly]');
  check("'Text anzeigen' zeigt den TEXT DER ERSTEN Generierung (Version 1) readonly an", !!historyTextarea && historyTextarea.value === firstGenText);

  const renameInput = withTextShown.querySelector("[data-manual-history-name]");
  setValue(renameInput, "Erster Entwurf");
  fire(renameInput, "change");
  await wait(30);
  check("Version umbenennbar", chapterCard(doc, "Kapitel 7").querySelector("[data-manual-history-name]").value === "Erster Entwurf");

  fire(chapterCard(doc, "Kapitel 7").querySelector("[data-manual-history-restore]"), "click");
  await wait(30);
  const afterRestoreCard = chapterCard(doc, "Kapitel 7");
  const afterRestoreText = afterRestoreCard.querySelector(".manual-chapter-textarea[data-lang='de']").value;
  check("'Wiederherstellen' setzt den Text der alten (ersten) Version als aktuellen Text", afterRestoreText === firstGenText);
  check("Der vorherige aktuelle Text (zweite Generierung) landet dabei selbst in der Versionsliste (kein Datenverlust)", afterRestoreCard.textContent.includes("Versionen (1)"));

  // ===================== Zwischenstand im Protokoll nach 20 fertiggestellten Kapiteln =====================
  // (50 statt 20 Kapitel, damit im selben Durchlauf zusaetzlich die neue
  // automatische ZwischenVERSION alle 50 Durchgaenge mitgetestet wird, s.
  // unten "Automatische Zwischenversion".)
  doc.querySelector('.nav-item[data-view="einstellungen"]').click();
  await wait(50);
  function outlineChapterIdByTitle(title) {
    const rows = Array.from(doc.querySelectorAll(".outline-chapter-row"));
    const row = rows.find((r) => r.textContent.includes(title));
    const delBtn = row ? row.querySelector('[data-action="delete-chapter"]') : null;
    return delBtn ? delBtn.getAttribute("data-chapter-id") : null;
  }
  for (let i = 1; i <= 50; i++) {
    const title = "ZZZ-Test-Kapitel " + i;
    setValue(doc.getElementById("outline-new-chapter-input"), title);
    fire(doc.getElementById("outline-add-chapter-btn"), "click");
    await wait(10);
    const chapterId = outlineChapterIdByTitle(title);
    const domainInput = doc.querySelector('.outline-new-domain-input[data-chapter-id="' + chapterId + '"]');
    setValue(domainInput, "ZZZ-Checkpoint-Domain");
    fire(doc.querySelector('[data-action="add-domain"][data-chapter-id="' + chapterId + '"]'), "click");
    await wait(10);
  }
  check("50 Test-Kapitel für den Zwischenstand-Test angelegt", doc.querySelectorAll(".outline-chapter-row").length >= 50);

  const xmlCheckpoint = `<?xml version="1.0"?><rss><channel>
    <item><key>MV-2</key><summary>Checkpoint-Ticket</summary>
      <description>Dient nur dem Zwischenstand-Test.</description>
      <status>Fertig</status><type>Feature</type>
      <customfields><customfield><customfieldname>Domain</customfieldname>
      <customfieldvalues><customfieldvalue>ZZZ-Checkpoint-Domain</customfieldvalue></customfieldvalues>
      </customfield></customfields></item>
  </channel></rss>`;
  doc.querySelector('.nav-item[data-view="import"]').click();
  const input2 = doc.getElementById("file-input");
  Object.defineProperty(input2, "files", { value: [new win.File([xmlCheckpoint], "manual_checkpoint_test.xml", { type: "application/xml" })], configurable: true });
  fire(input2, "change");
  await wait(400);

  doc.querySelector('.nav-item[data-view="benutzerhandbuch"]').click();
  await wait(100);
  const domainSelect2 = doc.getElementById("manual-domain-select");
  Array.from(domainSelect2.options).forEach((o) => { o.selected = o.value === "ZZZ-Checkpoint-Domain"; });
  fire(domainSelect2, "change");
  const chapterSelect2 = doc.getElementById("manual-chapter-select");
  Array.from(chapterSelect2.options).forEach((o) => { o.selected = false; });
  fire(chapterSelect2, "change");
  await wait(30);
  check("Match-Anzahl-Basis: Domäne 'ZZZ-Checkpoint-Domain' auswählbar", Array.from(domainSelect2.options).some((o) => o.value === "ZZZ-Checkpoint-Domain" && o.selected));

  fire(doc.getElementById("manual-generate-btn"), "click");
  for (let waited = 0; waited < 8000 && doc.getElementById("manual-generate-btn").disabled; waited += 50) await wait(50);
  doc.querySelector('.nav-item[data-view="verarbeitung"]').click();
  await wait(50);
  const protokollText = (doc.getElementById("log-list") || doc.body).textContent;
  check("Protokoll enthält einen Zwischenstand-Eintrag nach 20 fertiggestellten Kapiteln", protokollText.includes("Zwischenstand nach 20 Kapiteln"));
  check("Zwischenstand nennt erstes und letztes Kapitel des 20er-Blocks", protokollText.includes("ZZZ-Test-Kapitel 1") && protokollText.includes("ZZZ-Test-Kapitel 20"));

  // ===================== Automatische Zwischenversion alle 50 Durchgänge (im Hintergrund) =====================
  // 50 Kapitel oben = 50 "Durchgänge" (je ein Kapitel ohne Batch-Aufteilung
  // zaehlt als genau 1 Durchgang, s. manualGenerateOneChapter/onDurchgang) -
  // triggert GENAU EINEN automatischen Checkpoint.
  check("Protokoll enthält einen Zwischenversion-Eintrag nach 50 Durchgängen", protokollText.includes("Zwischenversion im Hintergrund gespeichert (nach 50 Durchgängen"));
  doc.querySelector('.nav-item[data-view="benutzerhandbuch"]').click();
  await wait(50);
  const checkpointsWrap = doc.getElementById("manual-checkpoints-wrap");
  check("Zwischenversionen-Liste sichtbar (kein echter Ordner, aber im UI auffindbar)", checkpointsWrap.hidden === false);
  const checkpointsText = doc.getElementById("manual-checkpoints-list").textContent;
  check("Zwischenversionen-Liste nennt 'Nach 50 Durchgängen'", checkpointsText.includes("Nach 50 Durchgängen"));
  const checkpointRestoreBtn = doc.getElementById("manual-checkpoints-list").querySelector("[data-manual-checkpoint-restore]");
  const checkpointDownloadBtn = doc.getElementById("manual-checkpoints-list").querySelector("[data-manual-checkpoint-download]");
  check("'Wiederherstellen'-Button für die Zwischenversion vorhanden", !!checkpointRestoreBtn);
  check("'Als ZIP herunterladen'-Button für die Zwischenversion vorhanden", !!checkpointDownloadBtn);

  const savedBeforeCheckpointDownload = savedFiles.length;
  fire(checkpointDownloadBtn, "click");
  for (let waited = 0; waited < 3000 && savedFiles.length === savedBeforeCheckpointDownload; waited += 50) await wait(50);
  check("Download der Zwischenversion als ZIP ausgelöst", savedFiles.length === savedBeforeCheckpointDownload + 1);
  const cpZipSaved = savedFiles[savedFiles.length - 1];
  check("Zwischenversion-ZIP-Dateiname nennt die Durchgangszahl", !!cpZipSaved && cpZipSaved.filename.includes("50"));
  if (cpZipSaved) {
    const cpZip = await JSZipNode.loadAsync(cpZipSaved.data);
    check("Zwischenversion-ZIP enthält mindestens eine .md-Datei", Object.keys(cpZip.files).some((n) => n.toLowerCase().endsWith(".md")));
  }

  // ===================== "Alle prüfen" (Qualitätsprüfung für alle 50 Kapitel) =====================
  const qcAllWrap = doc.getElementById("manual-quality-check-all-wrap");
  check("'Alle prüfen'-Bereich sichtbar (mindestens 1 Kapitel vorhanden)", qcAllWrap.hidden === false);
  const qcAllBtn = doc.getElementById("manual-quality-check-all-btn");
  const qcAllSpinner = doc.getElementById("manual-quality-check-all-spinner");
  const qcAllStopBtn = doc.getElementById("manual-quality-check-all-stop-btn");
  const qcAllStatusNote = doc.getElementById("manual-quality-check-all-status-note");
  check("'Alle prüfen'-Button vorhanden", !!qcAllBtn);
  check("Sanduhr zunächst verborgen", qcAllSpinner.hidden === true);
  check("Stop-Button zunächst verborgen", qcAllStopBtn.hidden === true);
  const totalChaptersAtThisPoint = doc.querySelectorAll("#manual-chapters-list [data-manual-chapter]").length;
  sampleCallCount = 0;
  fire(qcAllBtn, "click");
  for (let waited = 0; waited < 15000 && qcAllBtn.disabled; waited += 50) await wait(50);
  check("'Alle prüfen' über alle vorhandenen Kapitel abgeschlossen (Button wieder aktiv)", qcAllBtn.disabled === false);
  check("Sanduhr nach Abschluss wieder verborgen", qcAllSpinner.hidden === true);
  check("Stop-Button nach Abschluss wieder verborgen", qcAllStopBtn.hidden === true);
  check("Statuszeile meldet alle Kapitel geprüft", qcAllStatusNote.textContent.startsWith(totalChaptersAtThisPoint + " von " + totalChaptersAtThisPoint + " Kapiteln geprüft"));
  const firstQcCard = chapterCard(doc, "ZZZ-Test-Kapitel 1");
  check("Erstes Kapitel zeigt ein Qualitätsprüfungs-Ergebnis", firstQcCard && firstQcCard.textContent.includes("Geprüft am"));
  const lastQcCard = chapterCard(doc, "ZZZ-Test-Kapitel 50");
  check("Letztes Kapitel zeigt ebenfalls ein Qualitätsprüfungs-Ergebnis", lastQcCard && lastQcCard.textContent.includes("Geprüft am"));

  doc.querySelector('.nav-item[data-view="verarbeitung"]').click();
  await wait(50);
  const protokollTextAfterQcAll = (doc.getElementById("log-list") || doc.body).textContent;
  check("Protokoll vermerkt den abgeschlossenen Sammel-Lauf", protokollTextAfterQcAll.includes("Qualitätsprüfung für alle Kapitel abgeschlossen - " + totalChaptersAtThisPoint + " von " + totalChaptersAtThisPoint + " Kapiteln geprüft"));

  if (errors.length) { console.error("\nJS-Fehler:", errors); checks.push(["keine Fehler", false]); }
  const failed = checks.filter((c) => !c[1]);
  console.log("\n" + (checks.length - failed.length) + "/" + checks.length + " bestanden");
  if (failed.length) { console.error("FEHLGESCHLAGEN:", failed.map((f) => f[0])); process.exit(1); }
  console.log("ALLE KAPITEL-GENERATOR-VERSIONIERUNG-TESTS BESTANDEN");
})().catch((e) => { console.error(e); process.exit(1); });
