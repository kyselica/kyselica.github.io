// Entry point: start the core, then each feature module in turn. A module that fails is logged and skipped.
// Modules load with main.js's own ?v= (index.html sets it for each release): kyseli.ca's scripts are cached for four
// hours, and a new URL is how a release reaches returning visitors.
import { createApp } from "./core/app.js";

const V = new URL(import.meta.url).search;
// (except a module other modules import by its plain URL: a ?v= copy would be a second, separate instance of it)
const SHARED = new Set(["./layers/life.js"]);   // imported by sports, squirrels, birds, leaves, snow, curios
// Which live feeds the host's api/ serves (site/api/feeds: none on a static host; tools/serve.mjs and Cloudflare Pages
// answer for themselves), asked now, beside everything else, so planes.js and events.js never ask a host for a feed it
// hasn't got (a 404 is a console error on every visit). {} when the host doesn't say: then they try.
const feeds = fetch("api/feeds").then((r) => (r.ok ? r.json() : {})).then((j) => (j && typeof j === "object" ? j : {}), () => ({}));
// Nov 28 – Dec 5, 2026: every M crossed out (before the engine, so its first text is too)
try { await import(`./rivalry.js${V}`); } catch (e) { console.error("module ./rivalry.js failed:", e); }

const MODULES = ["./ui/ui.js", "./ui/locate.js", "./ui/share.js", "./ui/keys.js", "./ui/places.js", "./layers/buses.js", "./layers/atmosphere.js", "./layers/life.js", "./layers/sports.js",
  "./layers/squirrels.js", "./layers/birds.js", "./layers/leaves.js", "./layers/snow.js", "./layers/steam.js", "./layers/curios.js",
  "./layers/calendar.js", "./ui/seek.js",
  "./layers/labels.js", "./layers/planes.js", "./layers/events.js", "./layers/sound.js", "./layers/directions.js", "./ui/tour.js", "./ui/clock.js", "./rivalry.js"];
// Fetch them all at once without running any (a modulepreload fetches and compiles; they still run and init one at a
// time, in order, below): one by one, the two dozen requests (ui.js's three imports and life.js's one among them) took longer
// than the map on a slow phone network. Not until the campus data is in (index.html preloads it), so they never slow
// the map itself down.
function preloadModules() {
  const urls = [...MODULES, "./ui/find.js", "./ui/building-codes.js", "./ui/lore.js"].map((p) => (SHARED.has(p) ? p : p + V));
  urls.push("./layers/rovers.js");   // life.js imports it by its plain URL
  for (const u of urls) {
    const l = document.createElement("link");
    l.rel = "modulepreload";
    l.href = new URL(u, import.meta.url).href;
    document.head.append(l);
  }
}
const dataLink = document.querySelector('link[rel="preload"][href$="campus.json"]');
if (!dataLink || performance.getEntriesByName(dataLink.href).length) preloadModules();
else { dataLink.addEventListener("load", preloadModules, { once: true }); dataLink.addEventListener("error", preloadModules, { once: true }); }

const app = await createApp({ canvas: document.getElementById("map") });
app.feeds = feeds;
for (const path of MODULES) {
  try {
    const mod = await import(SHARED.has(path) ? path : path + V);
    if (mod.init) await mod.init(app);
  } catch (e) {
    console.error(`module ${path} failed:`, e);
  }
}
app.emit("modules-ready", app);
