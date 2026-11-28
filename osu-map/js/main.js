// Entry point: start the core, then each feature module in turn. A module that fails is logged and skipped.
// Modules load with main.js's own ?v= (index.html sets it for each release): kyseli.ca's scripts are cached for four
// hours, and a new URL is how a release reaches returning visitors.
import { createApp } from "./core/app.js";

const V = new URL(import.meta.url).search;
// (except a module other modules import by its plain URL: a ?v= copy would be a second, separate instance of it)
const SHARED = new Set(["./layers/life.js"]);   // imported by sports, squirrels, birds, leaves, snow, curios
// Nov 28 – Dec 5, 2026: every M crossed out (before the engine, so its first text is too)
try { await import(`./rivalry.js${V}`); } catch (e) { console.error("module ./rivalry.js failed:", e); }

const MODULES = ["./ui/ui.js", "./layers/buses.js", "./layers/atmosphere.js", "./layers/life.js", "./layers/sports.js",
  "./layers/squirrels.js", "./layers/birds.js", "./layers/leaves.js", "./layers/snow.js", "./layers/steam.js", "./layers/curios.js",
  "./layers/labels.js", "./layers/planes.js", "./layers/events.js", "./layers/sound.js", "./rivalry.js"];

const app = await createApp({ canvas: document.getElementById("map") });
for (const path of MODULES) {
  try {
    const mod = await import(SHARED.has(path) ? path : path + V);
    if (mod.init) await mod.init(app);
  } catch (e) {
    console.error(`module ${path} failed:`, e);
  }
}
app.emit("modules-ready", app);
