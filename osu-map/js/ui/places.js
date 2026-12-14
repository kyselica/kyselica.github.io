// Places in the link: "meet me here". While the top card is about a place (a building, a named place, a bus stop, or a
// spot of open ground), the address bar and the Share link carry it as ?place=<token>, and the tab title names it;
// closing the card takes both away again. Opening such a link opens that card, with its pin or highlight, as if the
// reader had clicked it: in the link's own view when it has one (?at= or #lat,lon,m), else framed as a search result is.
//
// One scheme for a place in a URL, shared with walking directions (?walk=<from>_<to>, directions.js) through app.ui:
//   b<building id>   the OSM-derived id in campus.json (w…/r…), never an index: it survives a rebuild of the data
//   s<stop id>       a bus stop (known only once the bus data is in)
//   p<lat><lon>      a ground point, 5 decimals (p39.99955-83.01275). A named area, a point of interest or a landmark the
//                    data leaves unnamed is the point its card stands on, and comes back as that card; any other point is
//                    a spot, named again from what is there. The link never holds words: nothing it says is shown as is.
//
// A spot of open ground gets its own small card and pin from a right-click (or a press and hold on a touch screen, or D
// from the keyboard, at the middle of the view):
// a plain click on open ground closes cards and panels, and a double click zooms, so neither can be spared for it.
//
// While a walking route is shown, ?walk= is what the link shares, and ?place= is left out; the same while the history
// walk is on (?tour=, tour.js: it opens each stop's card itself). The address bar is
// rewritten in place (history.replaceState, as for the view): cards are not pages, and Back leaves the map.

const TOKEN = /^[bsp][A-Za-z0-9.+-]{1,40}$/;
const ID_OK = /^[A-Za-z0-9-]+$/;   // an id that can stand in the URL as it is ("_" joins a route's two ends)
const HOLD_MS = 550, HOLD_SLOP = 9;  // a press and hold: this long, moving no more than this many px
const SITE = "Small OSU";

const CSS = `
.sp-line { display: flex; align-items: center; gap: 8px; margin: 2px 0 10px; font: 400 13px/1.4 var(--sans); color: var(--text); }
.sp-line .ico { flex: none; width: 16px; height: 16px; color: var(--mute); }
.sp-ll { font-variant-numeric: tabular-nums; user-select: all; -webkit-user-select: all; }
.sp-note { margin: 10px 0 0; font-size: 12px; line-height: 1.4; color: var(--mute); }
`;

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

export function init(app) {
  const ui = app.ui;
  const { data, view, geo } = app;
  if (!ui || !ui.card || !ui.setParam || !ui.topPlace) return;
  const B = data.buildings || [], W = data.world;
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);

  // ---------------------------------------------------------------------------------------------- the scheme
  let idIndex = null;
  function buildingById(id) {
    if (!idIndex) { idIndex = new Map(); for (let i = 0; i < B.length; i++) if (B[i] && B[i].id != null && !idIndex.has(String(B[i].id))) idIndex.set(String(B[i].id), i); }
    const i = idIndex.get(String(id));
    return i == null ? -1 : i;
  }
  const onSlab = (x, y) => Number.isFinite(x) && Number.isFinite(y) && x >= W.x0 && x <= W.x1 && y >= W.y0 && y <= W.y1;
  const pointToken = (x, y) => { const [lat, lon] = geo.toLatLon(x, y); return `p${lat.toFixed(5)}${lon >= 0 ? "+" : ""}${lon.toFixed(5)}`; };

  /** a place's URL form: b<building id> · s<stop id> · p<lat><lon> (null when it isn't on the map) */
  function placeToken(place) {
    if (!place) return null;
    if (place.kind === "building" && B[place.bi]) {
      const id = String(B[place.bi].id ?? "");
      if (ID_OK.test(id)) return "b" + id;
    }
    if (place.kind === "stop" && place.stop != null && ID_OK.test(String(place.stop))) return "s" + place.stop;
    return onSlab(place.x, place.y) ? pointToken(place.x, place.y) : null;
  }
  /** a place from its URL form: { kind, bi?|stop?, name?, x, y, z } · null when it isn't on the map · undefined for a
   *  stop while the bus data is still on its way (a stop the live feed doesn't know is gone; one the saved routes
   *  don't know may yet come with it). A point comes back unnamed: whoever shows it names it. */
  function placeOf(t) {
    if (!t || !TOKEN.test(t)) return null;
    let m;
    if ((m = /^p(-?\d{1,3}\.\d{1,7})([-+]\d{1,3}\.\d{1,7})$/.exec(t))) {
      const [x, y] = geo.toXY(+m[1], +m[2]);
      return onSlab(x, y) ? { kind: "point", x, y, z: 0 } : null;
    }
    if (t[0] === "b") {
      const i = buildingById(t.slice(1));
      // (the id names the footprint that stands for the whole building already)
      return i >= 0 && B[i].p && B[i].p[0] && ui.buildingPlace ? ui.buildingPlace(i) : null;
    }
    if (t[0] === "s") {
      const stops = app.transit && app.transit.stops;
      if (!stops || !stops.size) return undefined;
      const st = stops.get(t.slice(1));
      if (!st) return app.transit.ok ? null : undefined;
      const [x, y] = Number.isFinite(st.x) ? [st.x, st.y] : geo.toXY(+st.lat, +st.lon);
      return { kind: "stop", stop: st.id, name: st.name, x, y, z: 0 };
    }
    return null;
  }

  // ---------------------------------------------------------------------------------------------- naming a point
  const ringBox = (f) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < f.length; i += 2) { x0 = Math.min(x0, f[i]); x1 = Math.max(x1, f[i]); y0 = Math.min(y0, f[i + 1]); y1 = Math.max(y1, f[i + 1]); } return [x0, y0, x1, y1]; };
  function pointIn(f, x, y) {
    let c = false;
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      const xi = f[i], yi = f[i + 1], xj = f[j], yj = f[j + 1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  /** distance from (x, y) to an outline (0 inside it) */
  function ringDist(f, x, y) {
    if (pointIn(f, x, y)) return 0;
    let best = Infinity;
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      const ax = f[j], ay = f[j + 1], dx = f[i] - ax, dy = f[i + 1] - ay, L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
      best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
    return best;
  }
  /** the smallest area round a ground point: a named one, or (waterOnly) a body of water */
  function areaAt(x, y, waterOnly) {
    let best = null, bestA = Infinity;
    for (const a of data.areas || []) {
      if (!a || !a.p || !a.p[0] || (waterOnly ? a.k !== "water" : !a.n)) continue;
      const bb = a._bb || (a._bb = ringBox(a.p[0]));
      if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3] || !pointIn(a.p[0], x, y)) continue;
      const A = (bb[2] - bb[0]) * (bb[3] - bb[1]);
      if (A < bestA) { bestA = A; best = a; }
    }
    return best;
  }
  function nearestPoi(x, y, r) {
    let poi = null;
    for (const p of data.pois || []) if (p && p.n) { const d = Math.hypot(p.x - x, p.y - y); if (d < r) { r = d; poi = p; } }
    return poi ? { n: poi.n, d: r } : null;
  }
  /** a spot of open ground as a route's end names it: "The Oval", "Mirror Lake", "Near Neil Avenue" */
  function nameOfPoint(x, y) {
    const poi = nearestPoi(x, y, 12);
    // (a café chosen from search comes back from a link as its own spot: it names itself before the lawn it stands on)
    if (poi && poi.d < 3) return poi.n;
    const area = areaAt(x, y, false);
    if (area) return area.n;
    if (poi) return poi.n;
    const st = ui.streetNear ? ui.streetNear(x, y) : "";
    return st ? `Near ${st}` : "Spot on the map";
  }
  /** a nearby named building: { n, d } (its outline within r metres) */
  function buildingNear(x, y, r) {
    let best = null;
    for (const b of B) {
      if (!b || !b.n || !b.p || !b.p[0]) continue;
      const bb = b._bb || (b._bb = ringBox(b.p[0]));
      if (x < bb[0] - r || x > bb[2] + r || y < bb[1] - r || y > bb[3] + r) continue;
      const d = ringDist(b.p[0], x, y);
      if (d < r) { r = d; best = { n: b.n, d }; }
    }
    return best;
  }
  const lowerThe = (n) => n.replace(/^The /, "the ");
  /** a spot card's title, from what is there: "On the Oval", "At Mirror Lake", "Near Orton Hall", "On Neil Avenue" */
  function spotTitle(x, y) {
    const poi = nearestPoi(x, y, 3);
    if (poi) return `At ${poi.n}`;
    const area = areaAt(x, y, false);
    if (area) {
      if (area.k === "water") return `At ${lowerThe(area.n)}`;
      return `${/\b(park|gardens?|arboretum|grove|courtyard|playground)\b/i.test(area.n) ? "In" : "On"} ${lowerThe(area.n)}`;
    }
    const water = areaAt(x, y, true);
    const b = buildingNear(x, y, 45);
    if (b) return b.d === 0 ? `At ${b.n}` : `Near ${b.n}`;
    const near = nearestPoi(x, y, 30);
    if (near) return `Near ${near.n}`;
    if (water) return "By the water";
    const st = ui.streetNear ? ui.streetNear(x, y) : "";
    if (st) return `Near ${st}`;
    return "A spot on the map";
  }

  // ---------------------------------------------------------------------------------------------- the spot card
  const fmtLL = (x, y) => {
    const [lat, lon] = geo.toLatLon(x, y);
    return `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? "N" : "S"}, ${Math.abs(lon).toFixed(5)}° ${lon >= 0 ? "E" : "W"}`;
  };
  let spot = null;   // { x, y, title } while its card is open
  function showSpot(x, y, { fly = false } = {}) {
    if (!onSlab(x, y)) return null;
    const title = spotTitle(x, y);
    spot = { x, y, title };
    const wrap = document.createElement("div");
    wrap.innerHTML = `<p class="sp-line">${icon("place")}<span class="sp-ll">${esc(fmtLL(x, y))}</span></p>`;
    // the actions get the bare point: walking directions name it their own way
    const acts = ui.placeActions ? ui.placeActions({ kind: "point", x, y, z: 0 }, "spot") : null;
    if (acts) wrap.append(acts);
    const tip = document.createElement("p");
    tip.className = "sp-note";
    tip.textContent = `Share now sends a link that opens this pin. ${touchFirst() ? "Press and hold" : "Right-click (or move the map and press D)"} somewhere else to move it.`;
    wrap.append(tip);
    if (fly) ui.flyTo(x, y, 300);
    ui.pin({ x, y, z: 0, card: "spot" });
    return ui.card({
      id: "spot", title, subtitle: "Spot on the map", body: wrap, anchor: { x, y, z: 0 },
      place: { kind: "point", name: title, x, y, z: 0 },
      onClose: () => { spot = null; },
    });
  }
  const touchFirst = () => matchMedia("(hover: none) and (pointer: coarse)").matches;

  // Right-click (or press and hold) on the map: a building opens its card as a click would; open ground gets a spot card.
  // While a picker is waiting (walking directions' other end) the spot goes to it, as a click on open ground would.
  const canvas = app.canvas;
  function spotAt(clientX, clientY) {
    const r = canvas.getBoundingClientRect(), px = clientX - r.left, py = clientY - r.top;
    const bi = app.pickBuilding(px, py);
    if (bi >= 0) { app.emit("pick-building", { index: bi, building: B[bi], px, py }); return; }
    const ground = view.screenToGround(px, py);
    if (ui.picking) { app.emit("click-empty", { px, py, ground }); return; }
    if (!onSlab(ground[0], ground[1])) { ui.toast("That's past the edge of the map"); return; }
    showSpot(ground[0], ground[1]);
  }
  let heldAt = -Infinity;
  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    if (performance.now() - heldAt < 1200) return;      // Android sends one for a press and hold too: one card, not two
    if (hold) { endHold(); heldAt = performance.now(); }
    spotAt(e.clientX, e.clientY);
  });
  // press and hold: one finger (or pen), still, for HOLD_MS; a second finger, a move or lifting it first cancels
  let hold = null;
  const endHold = () => { if (hold) { clearTimeout(hold.timer); hold = null; } };
  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    if (hold || !e.isPrimary) { endHold(); return; }
    const x = e.clientX, y = e.clientY;
    hold = { id: e.pointerId, x, y, timer: setTimeout(() => {
      hold = null;
      heldAt = performance.now();
      try { if (navigator.vibrate) navigator.vibrate(12); } catch { /* no buzz */ }
      spotAt(x, y);
    }, HOLD_MS) };
  });
  canvas.addEventListener("pointermove", (e) => { if (hold && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > HOLD_SLOP) endHold(); });
  for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(ev, (e) => { if (hold && e.pointerId === hold.id) endHold(); });
  // D: the keyboard's right-click, at the middle of the view (move the map there with the arrows first). Not while
  // typing, nor with focus in a panel or the campus clock, nor behind the keyboard sheet, as for the other letter keys.
  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.key !== "d" && e.key !== "D")) return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    if (document.querySelector("dialog[open]") || (t && t.closest && t.closest(".panel, .clk-panel"))) return;
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    spotAt(r.left + r.width / 2, r.top + r.height / 2);
  });

  // ---------------------------------------------------------------------------------------------- the link and the tab title
  const baseTitle = document.title;
  const struck = /̶/.test(baseTitle);        // rivalry week crosses out the Ms in the tab title too
  const walkShown = () => new URLSearchParams(location.search).has("walk");
  const tourShown = () => new URLSearchParams(location.search).has("tour");   // the history walk (tour.js) opens its stops' cards itself
  let current = null;      // { token, title, kind, id }
  let written;             // what is in the address bar now (setParam also tells Share)
  function sync() {
    const t = ui.topPlace();
    const token = t ? placeToken(t.place) : null;
    const was = current && current.id;
    current = token ? { token, title: t.title || t.place.name || "", kind: t.place.kind, id: t.id } : null;
    const v = current && !walkShown() && !tourShown() ? current.token : null;
    if (v !== written) { written = v; ui.setParam("place", v); }
    const name = current ? current.title : "";
    document.title = name ? `${struck ? name.replace(/[mM](?!̶)/g, "$&̶") : name} · ${SITE}` : baseTitle;
    // the spot's pin comes back when its card is on top again (another card's pin may have replaced it)
    if (current && current.id === "spot" && was !== "spot" && spot) ui.pin({ x: spot.x, y: spot.y, z: 0, card: "spot" });
  }
  for (const ev of ["card-open", "card-close", "card-top", "tour"]) app.on(ev, sync);

  /** what the Share link holds now, in words, for share.js: { title, sub, caption } or null for the plain view */
  function shareSubject() {
    if (walkShown()) {
      const s = app.directions && app.directions.state;
      if (s && s.from && s.to) return { title: "Share this walk", sub: `A link that opens the route from ${s.from} to ${s.to}`, caption: `${s.from} to ${s.to}` };
      return null;
    }
    if (tourShown() && app.tour && app.tour.state.on) {
      const t = app.tour.state;
      return { title: "Share the history walk", sub: `A link that opens the walk at stop ${t.stop}, ${t.name}`, caption: `The history walk · stop ${t.stop}, ${t.name}` };
    }
    if (!current) return null;
    if (current.kind === "point" && current.id === "spot") return { title: "Share this spot", sub: `A link that opens this pin, ${current.title.replace(/^./, (c) => c.toLowerCase())}`, caption: current.title };
    return { title: `Share ${current.title}`, sub: "A link that opens this card", caption: current.title };
  }

  // ---------------------------------------------------------------------------------------------- opening a link
  // (after every module has loaded: labels.js must hear the building's selection, buses.js has the stops)
  const wanted = app.params.get("place");
  function restore() {
    if (!wanted) return;
    // a route in the link is what it shares: the card is left out (see the header)
    if (app.params.get("walk") || app.params.get("tour") || !TOKEN.test(wanted)) { ui.setParam("place", null); return; }
    let loaded = location;
    try { const nav = performance.getEntriesByType("navigation")[0]; if (nav && nav.name) loaded = new URL(nav.name); } catch { /* keep location */ }
    const viewGiven = !!app.params.get("at") || /^-?\d+\.\d+,-?\d+\.\d+,/.test(loaded.hash.slice(1));
    const fly = !viewGiven;
    const open = (p) => {
      if (!p) { ui.setParam("place", null); return; }       // not on the map (any more): quietly nothing
      if (p.kind === "building") {
        if (fly) {
          const b = B[p.bi], area = b.p && b.p[0] ? Math.abs(ringArea(b.p[0])) : 400;
          ui.flyTo(p.x, p.y, Math.max(240, Math.min(900, Math.sqrt(area) * 6)), { z: (b.h || 0) * 0.5 });
        }
        ui.showBuilding(p.bi, { pin: true });
      } else if (p.kind === "stop") {
        if (!app.transit || !app.transit.openStop || !app.transit.openStop(p.stop, { fly })) ui.setParam("place", null);
      } else {
        const named = ui.placeAt ? ui.placeAt(p.x, p.y) : null;
        if (named) {
          named.go();
          if (!fly) view.anim = null;           // the link's own view stays: the card opens where it was sent from
        } else showSpot(p.x, p.y, { fly });
      }
    };
    const p = placeOf(wanted);
    if (p !== undefined) { open(p); return; }
    // a stop: wait for the bus data (25 s at most), then open it or quietly drop it
    const off = () => { app.off && app.off("transit", onTransit); clearTimeout(timer); };
    const onTransit = () => { const q = placeOf(wanted); if (q !== undefined) { off(); open(q); } };
    const timer = setTimeout(() => { off(); open(placeOf(wanted) || null); }, 25000);
    app.on("transit", onTransit);
  }
  const ringArea = (f) => { let a = 0; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) a += (f[j] + f[i]) * (f[j + 1] - f[i + 1]); return a / 2; };
  app.on("modules-ready", restore);

  // ---------------------------------------------------------------------------------------------- app.ui
  Object.assign(ui, { placeToken, placeOf, nameOfPoint, spotTitle, areaAt, buildingById, showSpot, shareSubject });
}
