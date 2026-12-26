// Prueft den Vorlagen-Hinweis: Wird ticket_cockpit.html (nur Platzhalter) direkt
// geoeffnet, erscheint eine Anleitung statt eines leeren Bildschirms. Die gebaute
// Datei (ticket_cockpit.build.html) darf dagegen keinen Hinweis und keinen
// Seitenfehler zeigen. Der zweite Fall faengt Fehler wie die Ersetzung des
// Platzhalters innerhalb von Code ab (der Build ersetzt jedes Vorkommen).
const fs = require("fs");
const path = require("path");
const { JSDOM, VirtualConsole } = require("jsdom");

function load(file) {
  const html = fs.readFileSync(path.join(__dirname, "..", file), "utf-8");
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => {
    const msg = String(e.message);
    if (/\.min\.js|umd\.min\.js/.test(msg)) return; // externe CDN-Skripte
    errors.push(msg.split("\n")[0]);
  });
  const dom = new JSDOM(html, {
    runScripts: "dangerously", resources: require("./offline_loader").offlineResources(), pretendToBeVisual: true,
    url: "https://example.com/template-hint", virtualConsole: vc,
    beforeParse(window) { window.JSZip = require("jszip"); },
  });
  return new Promise((resolve) => setTimeout(() => resolve({ doc: dom.window.document, errors }), 400));
}

(async () => {
  const checks = [];
  const check = (label, ok) => { checks.push(ok); console.log((ok ? "OK  " : "FAIL") + " - " + label); };

  const tpl = await load("ticket_cockpit.html");
  const tplAlert = tpl.doc.querySelector('[role="alert"]');
  check("Vorlage: Hinweis-Banner erscheint", !!tplAlert && /Vorlage/.test(tplAlert.textContent));
  check("Vorlage: Hinweis nennt build-webapp", !!tplAlert && /build-webapp/.test(tplAlert.textContent));

  const built = await load("ticket_cockpit.build.html");
  check("Build: kein Vorlagen-Hinweis", !built.doc.querySelector('[role="alert"]'));
  check("Build: keine Laufzeitfehler beim Laden", built.errors.length === 0);
  if (built.errors.length) built.errors.forEach((e) => console.log("   " + e));

  const failed = checks.filter((c) => !c).length;
  if (failed) { console.error("\nTEMPLATE-HINWEIS-TEST FEHLGESCHLAGEN (" + failed + ")"); process.exit(1); }
  console.log("\nALLE TEMPLATE-HINWEIS-TESTS BESTANDEN");
})().catch((e) => { console.error("FEHLER: " + e.stack); process.exit(1); });
