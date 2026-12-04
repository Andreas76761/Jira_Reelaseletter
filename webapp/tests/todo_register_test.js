// v2.200.0: Register „To-do“ – offene Aufgaben und Aktivitätenliste mit Status, Kategorie, Zuständig, Erstellt-, Fällig- und
// Erledigt-Datum; vorbelegt, filterbar, bearbeitbar, in der Sitzung gespeichert, Anzahl offener Aufgaben in der Navigation.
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

(async () => {
  const dom = new JSDOM(full, {
    runScripts: "dangerously", resources: "usable", pretendToBeVisual: true, url: "https://example.com/t", virtualConsole: vc,
    beforeParse(window) {
      window.JSZip = JSZipNode;
      window.jspdf = { jsPDF: jsPDF };
      window.claude = { use: (name) => Promise.resolve(name === "downloads" ? { save: (req) => { savedFiles.push(req); return Promise.resolve({ status: "saved" }); } } : null) };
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
  const rows = () => Array.from(doc.querySelectorAll("#todo-tbody tr"));
  const titles = () => rows().map((r) => r.querySelector(".todo-title").textContent);
  const row = (t) => rows().find((r) => r.querySelector(".todo-title").textContent.startsWith(t));
  const setFilter = async (v) => { $("todo-filter-select").value = v; fire($("todo-filter-select"), "change"); await wait(10); };
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const today = iso(new Date());

  // Navigation
  const items = Array.from(doc.querySelectorAll(".nav-item")).map((b) => b.getAttribute("data-view"));
  check("Navigation: To-do direkt unter Dashboard", items.indexOf("todo") === items.indexOf("dashboard") + 1);
  nav("todo"); await wait(50);
  check("Register To-do sichtbar", !doc.querySelector('[data-view-panel="todo"]').hidden);
  check("Vorbelegung: 5 offene Aufgaben (Standard-Ansicht offen + in Arbeit)", rows().length === 5 && titles()[0].startsWith("Praxistest"));
  check("Spalten Status, Kategorie, Zuständig, Erstellt, Fällig, Erledigt am", /Status.*Aufgabe.*Kategorie.*Zuständig.*Erstellt.*Fällig.*Erledigt am/.test(doc.querySelector("#todo-table thead").textContent));
  check("Erstellt-Datum wird deutsch angezeigt", row("Praxistest").children[4].textContent === "1.12.2026");
  check("Zusammenfassung: 5 offen, 1 zurückgestellt, 10 erledigt", /5offen/.test($("todo-chips").textContent.replace(/\s/g, "")) && /1zurückgestellt/.test($("todo-chips").textContent.replace(/\s/g, "")) && /10erledigt/.test($("todo-chips").textContent.replace(/\s/g, "")));
  await wait(500);
  const badge = () => { const b = doc.querySelector('.nav-item[data-view="todo"]'); return b.querySelector("[data-n]") ? b.querySelector("[data-n]").getAttribute("data-n") : b.getAttribute("data-n"); };
  check("Navigation zeigt Anzahl offener Aufgaben (6 inkl. zurückgestellt)", String(badge()) === "6");

  await setFilter("done");
  check("Aktivitätenliste: 10 erledigte Einträge, neueste zuerst, mit Erledigt-Datum", rows().length === 10 && titles()[0].startsWith("v2.199") && rows()[0].children[6].textContent === "1.12.2026" && rows().every((r) => r.classList.contains("todo-done")));
  await setFilter("later");
  check("Zurückgestellt: Vorschaubild", rows().length === 1 && titles()[0].startsWith("Vorschaubild"));
  await setFilter("all");
  check("Alle: 16 Einträge", rows().length === 16 && /16 von 16/.test($("todo-count-note").textContent));

  // Neue Aufgabe
  await setFilter("open");
  fire($("todo-add-btn"), "click"); await wait(10);
  check("Leere Aufgabe: Hinweis, nichts angelegt", /Bitte die Aufgabe/.test($("todo-note").textContent) && rows().length === 5);
  $("todo-title-input").value = "Release-Letter Dezember freigeben";
  $("todo-detail-input").value = "Mit Fachbereich abstimmen";
  $("todo-category-select").value = "Prüfung";
  $("todo-owner-input").value = "Team QS";
  $("todo-due-input").value = "2020-01-15";
  fire($("todo-add-btn"), "click"); await wait(10);
  const nr = row("Release-Letter");
  check("Neue Aufgabe angelegt: offen, heute erstellt, fällig, Zuständig", !!nr && nr.querySelector("[data-todo-status]").value === "offen" && nr.children[4].textContent === new Date().getDate() + "." + (new Date().getMonth() + 1) + "." + new Date().getFullYear() && nr.querySelector("[data-todo-due]").value === "2020-01-15" && nr.children[3].textContent === "Team QS" && nr.querySelector(".todo-detail").textContent === "Mit Fachbereich abstimmen");
  check("Überfällige Aufgabe markiert und gezählt, sortiert nach Fälligkeit zuerst", nr.classList.contains("todo-overdue") && /1überfällig/.test($("todo-chips").textContent.replace(/\s/g, "")) && titles()[0].startsWith("Release-Letter"));
  check("Formular geleert", $("todo-title-input").value === "" && $("todo-due-input").value === "");
  check("Zuständig-Filter enthält neuen Eintrag", Array.from($("todo-owner-filter").options).some((o) => o.value === "Team QS"));
  $("todo-owner-filter").value = "Team QS"; fire($("todo-owner-filter"), "change"); await wait(10);
  check("Filter Zuständig: nur Team QS", rows().length === 1);
  $("todo-owner-filter").value = ""; fire($("todo-owner-filter"), "change"); await wait(10);

  // Status ändern
  let sel = row("Word-, PDF").querySelector("[data-todo-status]");
  sel.value = "in Arbeit"; fire(sel, "change"); await wait(10);
  check("Status „in Arbeit“: steht oben", titles()[0].startsWith("Word-, PDF") && rows()[0].querySelector("[data-todo-status]").value === "in Arbeit");
  sel = row("Word-, PDF").querySelector("[data-todo-status]");
  sel.value = "erledigt"; fire(sel, "change"); await wait(10);
  check("Status „erledigt“: aus der offenen Liste verschwunden", !row("Word-, PDF"));
  await setFilter("done");
  check("… erscheint in der Aktivitätenliste mit heutigem Erledigt-Datum", !!row("Word-, PDF") && row("Word-, PDF").children[6].textContent === new Date().getDate() + "." + (new Date().getMonth() + 1) + "." + new Date().getFullYear());
  sel = row("Word-, PDF").querySelector("[data-todo-status]");
  sel.value = "offen"; fire(sel, "change"); await wait(10);
  let s = await session();
  check("Wieder offen: Erledigt-Datum gelöscht", s.todos.items.find((t) => t.title.startsWith("Word-, PDF")).done === "" && s.todos.items.find((t) => t.title.startsWith("Word-, PDF")).status === "offen");
  check("Protokoll vermerkt Statuswechsel", /To-do: „Word-, PDF.*offen → in Arbeit/.test(doc.body.textContent));

  // Fälligkeit in der Tabelle
  await setFilter("open");
  const due = row("Praxistest").querySelector("[data-todo-due]");
  due.value = "2099-03-01"; fire(due, "change"); await wait(10);
  s = await session();
  check("Fälligkeit in der Tabelle gesetzt und gespeichert", s.todos.items.find((t) => t.title.startsWith("Praxistest")).due === "2099-03-01");

  // Bearbeiten
  fire(row("Praxistest").querySelector("[data-todo-edit]"), "click"); await wait(10);
  check("Bearbeiten füllt das Formular", $("todo-title-input").value.startsWith("Praxistest") && $("todo-due-input").value === "2099-03-01" && $("todo-add-btn").textContent === "Änderung speichern" && !$("todo-cancel-btn").hidden);
  $("todo-title-input").value = "Praxistest mit echten Daten (Dezember)"; $("todo-owner-input").value = "Andrea";
  fire($("todo-add-btn"), "click"); await wait(10);
  s = await session();
  const p = s.todos.items.find((t) => t.title.startsWith("Praxistest"));
  check("Änderung gespeichert, keine Kopie angelegt", p.title === "Praxistest mit echten Daten (Dezember)" && p.owner === "Andrea" && p.created === "2026-12-01" && s.todos.items.filter((t) => t.title.startsWith("Praxistest")).length === 1 && $("todo-add-btn").textContent === "Aufgabe hinzufügen");

  // Löschen mit Bestätigung
  fire(row("Release-Letter").querySelector("[data-todo-delete]"), "click");
  await waitUntil(() => !$("confirm-modal-overlay").hidden, 2000);
  fire($("confirm-modal-ok-btn"), "click"); await waitUntil(() => $("confirm-modal-overlay").hidden, 3000); await wait(50);
  s = await session();
  check("Löschen nach Bestätigung", !row("Release-Letter") && !s.todos.items.some((t) => t.title.startsWith("Release-Letter")) && s.todos.items.length === 16);

  // Persistenz
  s.todos.items.push({ id: 99, title: "Aus Datei", status: "in Arbeit", category: "Test", owner: "X", created: "2026-11-30", due: "", done: "", detail: "" });
  s.todos.items.push({ id: 100, title: "  ", status: "offen" });
  s.todos.items.push({ id: 101, title: "Ungültig", status: "kaputt", category: "??", created: "gestern" });
  await load(s); nav("todo"); await wait(30);
  s = await session();
  const u = s.todos.items.find((t) => t.title === "Ungültig");
  check("Laden: Einträge übernommen, leere verworfen, ungültige Werte bereinigt", !!s.todos.items.find((t) => t.title === "Aus Datei") && s.todos.items.length === 18 && u.status === "offen" && u.category === "Sonstiges" && u.created === today && s.todos.nextId >= 102);
  check("Geladener Eintrag „in Arbeit“ oben", titles()[0] === "Aus Datei");
  delete s.todos; await load(s); nav("todo"); await wait(30);
  check("Ältere Sitzung ohne To-do: Vorbelegung", rows().length === 5);
  s = await session(); s.todos = { items: [] }; await load(s); nav("todo"); await wait(30);
  check("Leere Liste bleibt leer (keine erneute Vorbelegung)", rows().length === 0 && !$("todo-empty").hidden);

  nav("dashboard"); await wait(50);
  check("Dashboard-Speicher listet To-do", /To-do/.test(doc.body.textContent));

  check("Keine Skriptfehler", errors.length === 0);
  if (errors.length) console.log(errors.slice(0, 5));
  const failed = checks.filter((c) => !c[1]);
  console.log("\n" + (checks.length - failed.length) + "/" + checks.length + " Checks bestanden");
  process.exit(failed.length ? 1 : 0);
})();
