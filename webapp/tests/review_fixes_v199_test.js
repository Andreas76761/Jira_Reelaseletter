// v2.199.0: Korrekturen aus dem Code-Review v2.186–v2.198:
// (1) FINAL-Kapitel (Handbuch-Datei + Stand) zählen bei der Begriffs-Erweiterung nur einmal,
// (2) ein Markt-Filter auf einen gelöschten Markt wird aufgehoben statt alle Tickets auszufiltern,
// (3) Claudes Kapitel-Antwort bei der Bild-Zuordnung: nur exakte/eindeutige Treffer,
// (4) Satzanfang-Erkennung über beliebig viel Leerraum, Zeilenanfang = Satzanfang,
// (5) Markierung nur innerhalb einer Bildunterschrift merkt das Bild vor.
const fs = require("fs");
const path = require("path");
const BUILD_HTML = path.join(__dirname, "..", "ticket_cockpit.build.html");
const { JSDOM, VirtualConsole } = require("jsdom");
const JSZipNode = require("jszip");
const { jsPDF } = require("jspdf");

const fragment = fs.readFileSync(BUILD_HTML, "utf-8");
const full = `<!doctype html><html><head><meta charset="utf-8"></head><body>${fragment}</body></html>`;
const errors = [];
const vc = new VirtualConsole();
vc.on("jsdomError", (e) => { if (!String(e.message).match(/jszip|jspdf|tesseract|pdf\.js|pdf\.worker|mermaid|opencv/i)) errors.push(e.message); });
const savedFiles = [];
let claudeAnswer = [];
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

(async () => {
  const dom = new JSDOM(full, {
    runScripts: "dangerously", resources: "usable", pretendToBeVisual: true, url: "https://example.com/t", virtualConsole: vc,
    beforeParse(window) {
      window.JSZip = JSZipNode;
      window.jspdf = { jsPDF: jsPDF };
      const sample = () => Promise.resolve({ text: "{}", truncated: false });
      sample.limits = () => Promise.resolve({ images: { maxCount: 5 } });
      sample.json = () => Promise.resolve(claudeAnswer);
      window.claude = { use: (n) => Promise.resolve(n === "sample" ? sample : n === "downloads" ? { save: (req) => { savedFiles.push(req); return Promise.resolve({ status: "saved" }); } } : null) };
    },
  });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const fire = (el, type) => el.dispatchEvent(new dom.window.Event(type, { bubbles: true }));
  async function waitUntil(fn, t) { const s = Date.now(); while (Date.now() - s < t) { if (fn()) return true; await wait(20); } return false; }
  await wait(500);
  const doc = dom.window.document, win = dom.window;
  const checks = [];
  function check(l, ok) { checks.push([l, ok]); console.log((ok ? "OK  " : "FAIL") + " - " + l); }
  const $ = (id) => doc.getElementById(id);
  const nav = (v) => doc.querySelector('.nav-item[data-view="' + v + '"]').click();
  async function session() { savedFiles.length = 0; fire($("session-export-btn"), "click"); await waitUntil(() => savedFiles.length === 1, 8000); return JSON.parse(savedFiles[0].data); }
  async function load(s) {
    const imp = $("session-import-input");
    Object.defineProperty(imp, "files", { value: [new win.File([JSON.stringify(s)], "s.json")], configurable: true });
    fire(imp, "change");
    if (await waitUntil(() => !$("confirm-modal-overlay").hidden, 15000)) fire($("confirm-modal-ok-btn"), "click");
    await waitUntil(() => $("confirm-modal-overlay").hidden, 5000);
    await wait(400);
  }
  const ch = (title, text) => ({ title, level: 1, fullText: text, cleanText: text, markedText: text });

  // ===================== (1) + (4) Begriffs-Erweiterung =====================
  let s = await session();
  const T1 = "Die Kennung XYZ steht im Vertrag. Die    Vertragsübersicht zeigt alles.\nAnschließend speichern.";
  const T2 = "Die\tVertragsübersicht listet Verträge.\nAnschließend prüfen.";
  const T3 = "Über die  Vertragsübersicht wird gekündigt.\nAnschließend schließen.";
  s.final.manuals = [{ id: 1, filename: "H.docx", addedAt: "1.12.2026", pageCount: 1, design: null, chapters: [ch("1 Vertrag", T1), ch("2 Liste", T2), ch("3 Ende", T3)] }];
  // Stand aus denselben Kapiteln (wie nach „Master zusammenführen“)
  s.final.versions = [{ id: 1, name: "Stand 1", createdAt: "1.12.2026", status: "Entwurf", statusChangedAt: "1.12.2026", history: [], config: {}, origin: "FINAL", improvements: {}, improvementStatus: {}, reviews: [], notes: [],
    chapters: [{ title: "1 Vertrag", level: 1, text: T1, markedText: T1, screenIds: [] }, { title: "2 Liste", level: 1, text: T2, markedText: T2, screenIds: [] }, { title: "3 Ende", level: 1, text: T3, markedText: T3, screenIds: [] }] }];
  s.final.activeVersionId = 1;
  s.lexAuto = { autoAccept: false, autoAi: false };
  s.abbrevTranslations = []; s.glossaryTranslations = []; s.synonyms = [];
  await load(s); await wait(1700);
  s = await session();
  check("(1) Kapitel aus Handbuch-Datei und Stand zählen einmal: einmal erwähntes Kürzel XYZ wird nicht aufgenommen", !s.abbrevTranslations.some((e) => e.term === "XYZ") && s.lexAuto.lastRun.texts === 3);
  const vu = s.glossaryTranslations.find((e) => e.term === "Vertragsübersicht");
  check("(4) Begriff nach mehreren Leerzeichen/Tab wird gezählt (3 Kapitel)", !!vu && vu.lexCount === 3);
  check("(4) Wort am Zeilenanfang (nach Zeilenumbruch) gilt als Satzanfang", !s.glossaryTranslations.some((e) => e.term === "Anschließend"));

  // ===================== (2) Markt-Filter auf gelöschten Markt =====================
  const xml = `<?xml version="1.0"?><rss><channel>
    <item><key>MK-1</key><summary>Änderung für die Schweiz</summary><description>Gilt in der Schweiz.</description><status>Offen</status></item>
    <item><key>MK-2</key><summary>Allgemeine Änderung</summary><description>Ohne Markt.</description><status>Offen</status></item>
  </channel></rss>`;
  nav("import");
  const input = $("file-input");
  Object.defineProperty(input, "files", { value: [new win.File([xml], "m.xml", { type: "text/xml" })], configurable: true });
  fire(input, "change"); await wait(500);
  nav("verarbeitung"); await wait(80);
  const radios = () => Array.from(doc.querySelectorAll('input[type="radio"][name$="-markt"]'));
  const ch2 = radios().find((r) => r.value === "markt:Schweiz"); ch2.checked = true; fire(ch2, "change"); await wait(80);
  const count = () => { const m = doc.body.textContent.match(/aktiv: [^\n]*?\((\d+) Tickets\)/); return m ? m[1] : "alle"; };
  check("(2) Vorher: Filter Schweiz -> 1 Ticket", count() === "1");
  s = await session(); s.labels = s.labels.filter((l) => !(l.category === "Markt" && l.de === "Schweiz")); await load(s);
  nav("verarbeitung"); await wait(80);
  s = await session();
  check("(2) Markt aus den Stammdaten gelöscht: Filter aufgehoben, „Alle Märkte“ gewählt, alle Tickets", s.activeMarktFilter.length === 0 && radios().some((r) => r.value === "markt:" && r.checked) && !/Markt: Schweiz/.test((doc.body.textContent.match(/aktiv: [^\n]*/) || [""])[0]));
  check("(2) Hinweis im Protokoll", /Markt-Filter „Schweiz“ aufgehoben/.test(doc.body.textContent));

  // ===================== (3) Kapitel-Antwort von Claude =====================
  s = await session();
  s.final.manuals = [{ id: 1, filename: "H.docx", addedAt: "1.12.2026", pageCount: 1, design: null, chapters: [ch("1 Vertrag anlegen", "Text A."), ch("11 Vertrag kündigen", "Text B."), ch("2 Kundenliste", "Text C.")] }];
  s.final.versions = []; s.final.activeVersionId = null;
  s.uploadedImages = [{ id: 701, filename: "a.png", dataUrl: PNG, description: "", chapter: "" }, { id: 702, filename: "b.png", dataUrl: PNG, description: "", chapter: "" }, { id: 703, filename: "c.png", dataUrl: PNG, description: "", chapter: "" }];
  s.lexAuto = { enabled: false, autoAccept: false, autoAi: false };
  await load(s); nav("final"); await wait(100);
  claudeAnswer = [{ nr: 1, kapitel: "Vertrag", sicher: 80, grund: "mehrdeutig" }, { nr: 2, kapitel: "vertrag kündigen", sicher: 80, grund: "ohne Nummer" }, { nr: 3, kapitel: "Kundenliste", sicher: 80, grund: "Teil" }];
  fire($("final-bilder-ai-btn"), "click");
  await waitUntil(() => /angesehen/.test($("final-bilder-ai-note").textContent), 4000); await wait(20);
  const sug = (id) => doc.querySelector('#final-bilder-tbody [data-final-bilder-row="' + id + '"]').children[2].textContent;
  check("(3) Mehrdeutige Antwort („Vertrag“ passt auf 2 Kapitel): kein Vorschlag statt eines falschen", /kein Vorschlag/.test(sug(701)));
  check("(3) Antwort ohne Nummerierung wird dem richtigen Kapitel zugeordnet", sug(702).includes("11 Vertrag kündigen") && sug(702).includes("Claude"));
  check("(3) Eindeutiger Teiltreffer bleibt möglich", sug(703).includes("2 Kundenliste"));

  // ===================== (5) Markierung in der Bildunterschrift =====================
  s = await session();
  const CH = "Vertrag anlegen.\n[Bild]\nWeiter geht es.";
  s.final.versions = [{ id: 1, name: "Basis", createdAt: "1.12.2026", status: "Entwurf", statusChangedAt: "1.12.2026", history: [], config: {}, origin: "FINAL", improvements: {}, improvementStatus: {}, reviews: [], notes: [],
    chapters: [{ title: "1 Vertrag anlegen", level: 1, text: CH, markedText: CH, screenIds: [701] }] }];
  s.final.activeVersionId = 1;
  s.uploadedImages.find((i) => i.id === 701).description = "Maske zum Anlegen";
  await load(s); nav("final"); await wait(100);
  const cs = $("final-result-chapter-select"); cs.value = "1 Vertrag anlegen"; fire(cs, "change"); await wait(30);
  const cap = $("final-result-master-output").querySelector("figcaption");
  const r = doc.createRange(); r.setStart(cap.firstChild, 0); r.setEnd(cap.firstChild, 5);
  win.getSelection().removeAllRanges(); win.getSelection().addRange(r);
  fire($("final-reserve-intern-btn"), "click"); await wait(40);
  if (!$("confirm-modal-overlay").hidden) { fire($("confirm-modal-ok-btn"), "click"); await wait(250); }
  s = await session();
  const c1 = s.final.versions[0].chapters[0];
  check("(5) Ein Wort der Bildunterschrift markiert: das Bild wird vorgemerkt", c1.screenIds.length === 0 && !c1.text.includes("[Bild]") && s.final.reserved.length === 1 && s.final.reserved[0].screenIds.join() === "701");

  check("Keine Skriptfehler", errors.length === 0);
  if (errors.length) console.log(errors.slice(0, 5));
  const failed = checks.filter((c) => !c[1]);
  console.log("\n" + (checks.length - failed.length) + "/" + checks.length + " Checks bestanden");
  process.exit(failed.length ? 1 : 0);
})();
