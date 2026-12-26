// Gemeinsame Ressourcen-Einstellung fuer JSDOM-Tests. Die App laedt Google-Fonts
// (CSS + Schriftdateien) von aussen. Ohne Netz meldet JSDOM das als
// Seitenfehler ("Could not load link"), und einige Tests zaehlen das als
// JavaScript-Fehler. Dieser Interceptor beantwortet genau diese Anfragen mit
// einer leeren Antwort, alle anderen Ressourcen laufen unveraendert weiter.
const { requestInterceptor } = require("jsdom");

const OFFLINE_PREFIXES = ["https://fonts.googleapis.com/", "https://fonts.gstatic.com/"];

function offlineResources() {
  return {
    interceptors: [
      requestInterceptor((request) => {
        if (OFFLINE_PREFIXES.some((p) => request.url.startsWith(p))) {
          return new Response("", { headers: { "Content-Type": "text/css" } });
        }
        return undefined;
      }),
    ],
  };
}

module.exports = { offlineResources };
