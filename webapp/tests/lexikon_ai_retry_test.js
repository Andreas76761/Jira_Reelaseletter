// v2.197.0: automatische Ergänzung durch Claude – ein fehlgeschlagener Aufruf (z. B. Anfragelimit) lässt die Einträge offen,
// der nächste Durchgang füllt sie; nach 3 unlesbaren Antworten fragt die App nicht mehr automatisch nach.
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
let mode = "limit";
let calls = 0;

function fakeClaude(input) {
  calls++;
  if (mode === "limit") return Promise.reject({ code: "rate_limited", message: "Anfragelimit erreicht" });
  if (mode === "garbage") return Promise.resolve({ text: "Leider keine Antwort.", truncated: false });
  const out = {};
  (String(input).split("BEGRIFFE:\n")[1] || "").split("\n").forEach((l) => {
    const m = l.match(/^- ([^|(]+?)\s*(?:\(|\|)/);
    if (m) out[m[1].trim()] = { de: "Bedeutung " + m[1].trim(), en: "EN", sk: "SK", hi: "HI", fr: "FR" };
  });
  return Promise.resolve({ text: JSON.stringify(out), truncated: false });
}

(async () => {
  const dom = new JSDOM(full, {
    runScripts: "dangerously", resources: "usable", pretendToBeVisual: true, url: "https://example.com/t", virtualConsole: vc,
    beforeParse(window) {
      window.JSZip = JSZipNode;
      window.jspdf = { jsPDF: jsPDF };
      window.claude = {
        use: (name) => {
          if (name === "sample") return Promise.resolve((input) => fakeClaude(input));
          if (name === "downloads") return Promise.resolve({ save: (req) => { savedFiles.push(req); return Promise.resolve({ status: "saved" }); } });
          return Promise.resolve(null);
        },
      };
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
  const visit = async () => { nav("dashboard"); await wait(30); nav("abkuerzungen"); await wait(1800); };

  let s = await session();
  s.lexAuto = { enabled: false, autoAccept: true, autoAi: true };
  s.abbrevTranslations = [{ term: "MO", de: "", en: "", sk: "", hi: "", fr: "", fixed: false }, { term: "QS", de: "", en: "", sk: "", hi: "", fr: "", fixed: false }];
  await load(s);
  await visit();
  s = await session();
  check("Anfragelimit: Claude wurde gefragt, Einträge bleiben offen und nicht als „gesehen“ markiert", calls >= 1 && s.abbrevTranslations.every((e) => e.de === "" && !e.lexAiTried));
  mode = "ok";
  await visit();
  s = await session();
  check("Nächster Durchgang: Einträge werden doch noch ergänzt", s.abbrevTranslations.every((e) => e.de.startsWith("Bedeutung ") && e.en === "EN" && e.lexAiTried));

  // unlesbare Antworten: nach 3 Versuchen nicht mehr automatisch
  s.abbrevTranslations.push({ term: "ZZ", de: "", en: "", sk: "", hi: "", fr: "", fixed: false });
  await load(s);
  mode = "garbage"; calls = 0;
  for (let i = 0; i < 4; i++) await visit();
  s = await session();
  const zz = s.abbrevTranslations.find((e) => e.term === "ZZ");
  check("Unlesbare Antworten: nach 3 Versuchen keine weiteren automatischen Anfragen", calls === 3 && zz.de === "" && !!zz.lexAiTried && zz.lexAiFails === 3);

  check("Keine Skriptfehler", errors.length === 0);
  if (errors.length) console.log(errors.slice(0, 5));
  const failed = checks.filter((c) => !c[1]);
  console.log("\n" + (checks.length - failed.length) + "/" + checks.length + " Checks bestanden");
  process.exit(failed.length ? 1 : 0);
})();
