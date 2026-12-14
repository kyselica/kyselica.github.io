// The history walk: a self-guided loop on foot round the Oval and Mirror Lake, one lore.js landmark per stop.
//
// The stops are data beside the lore (lore.js TOUR), each found as the lore is: by name and position, never by an index.
// Starting the walk (the chip under an empty search box, typed words such as "history walk", a stop's own card, or a
// ?tour= link) shows a small panel: which stop of how many, back and next, the walk to the next stop in real minutes on
// the mapped footpaths (the walking router of layers/directions.js), and a way out. Next glides the map on to the next
// stop and opens its card, whose history is lore.js's own paragraph: the panel adds no words of its own beyond a compass
// direction and the name of the lawn a leg crosses, both read off the map.
//
// On foot: while the locate button is on (app.me), the panel says how far the reader is from the stop, and "You're
// here" once they are within a few tens of metres; it never advances by itself, and never asks for the position.
//
// Layers: "tour" (z 84.4, just under a walking-directions route) draws the whole loop, the leg being walked in beads and
// the others in a quieter dotted line, composed once per still view with whatever stands in front of it rubbed out;
// "tour-marks" (z 94.4, under the reader's dot) the numbered stops, which can be clicked. Neither asks for frames.

const V = new URL(import.meta.url).search;
const { LORE, TOUR = [], MATCH_M = 250 } = await import(`./lore.js${V}`);
const { makeRouter, walkMinutes } = await import(`../layers/directions.js${V}`);

const ARRIVE_M = 30;            // within this of a stop's footprint (plus up to 30 m of GPS uncertainty) is "here"
const ME_EVERY = 1500;          // ms between two routings from the reader's position
const MI = 1609.344, FT = 3.28084;
const C8 = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const LAWNS = new Set(["park", "grass", "garden", "plaza", "pedestrian", "village_green", "recreation_ground"]);

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

/** a footprint's centre of area */
function centroid(f) {
  let A = 0, X = 0, Y = 0;
  for (let i = 0, n = f.length / 2; i < n; i++) {
    const j = (i + 1) % n, c = f[2 * i] * f[2 * j + 1] - f[2 * j] * f[2 * i + 1];
    A += c; X += (f[2 * i] + f[2 * j]) * c; Y += (f[2 * i + 1] + f[2 * j + 1]) * c;
  }
  return A ? [X / (3 * A), Y / (3 * A)] : [f[0], f[1]];
}
function pointIn(f, x, y) {
  let c = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const xi = f[i], yi = f[i + 1], xj = f[j], yj = f[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** metres from (x, y) to a footprint's outline, 0 inside it */
function ringDist(rings, x, y) {
  if (pointIn(rings[0], x, y)) return 0;
  let best = Infinity;
  const f = rings[0];
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const ax = f[j], ay = f[j + 1], dx = f[i] - ax, dy = f[i + 1] - ay, L = dx * dx + dy * dy;
    const t = L ? clamp(((x - ax) * dx + (y - ay) * dy) / L, 0, 1) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}
const box = (f) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < f.length; i += 2) { x0 = Math.min(x0, f[i]); x1 = Math.max(x1, f[i]); y0 = Math.min(y0, f[i + 1]); y1 = Math.max(y1, f[i + 1]); } return [x0, y0, x1, y1]; };
/** "0.6 mi", "900 ft": rounded, for "about" */
function aboutDistance(m) {
  if (m < 0.2 * MI) return `${Math.max(50, Math.round((m * FT) / 50) * 50).toLocaleString("en-US")} ft`;
  return `${(m / MI).toFixed(1)} mi`;
}

export function init(app) {
  const ui = app.ui, { data, view, geo } = app;
  if (!ui || !ui.card || !ui.showBuilding || !data || !data.walk || !TOUR.length) return;
  const B = data.buildings;
  const phoneMQ = matchMedia("(max-width: 640px)");
  const $ = (id) => document.getElementById(id);
  injectStyle();
  injectIcon();

  // ============================================================================================== the stops
  // stop: { name (lore name), short, kind: "building"|"area", bi?, x, y (ground: the footprint's middle), mz (height of
  // its number), rings (footprint, for the router and "you're here"), lore }
  const stops = [];
  for (const t of TOUR) {
    const [tx, ty] = geo.toXY(t.at[0], t.at[1]);
    const e = LORE.find((l) => { if (l.n !== t.n) return false; const [lx, ly] = geo.toXY(l.at[0], l.at[1]); return Math.hypot(lx - tx, ly - ty) <= MATCH_M; });
    if (!e) { console.warn(`[tour] "${t.n}" matches no history line`); continue; }
    const [ex, ey] = geo.toXY(e.at[0], e.at[1]);
    const list = e.k === "a" ? data.areas || [] : e.k === "b" ? B : [];
    let best = -1, bd = MATCH_M;
    list.forEach((o, i) => {
      if (!o || o.n !== e.n || !o.p || !o.p[0]) return;
      const c = centroid(o.p[0]), d = Math.hypot(c[0] - ex, c[1] - ey);
      if (d <= bd) { bd = d; best = i; }
    });
    if (best < 0) { console.warn(`[tour] "${t.n}" is not on the map`); continue; }
    const s = { name: e.n, short: t.short || e.n, lore: e };
    if (e.k === "a") {
      const a = list[best], [cx, cy] = centroid(a.p[0]);
      Object.assign(s, { kind: "area", area: a, x: cx, y: cy, mz: 0, rings: a.p });
    } else {
      const p = ui.buildingPlace ? ui.buildingPlace(best) : null, bi = p ? p.bi : best, [cx, cy] = centroid(B[bi].p[0]);
      Object.assign(s, { kind: "building", bi, x: cx, y: cy, mz: p ? p.z : B[bi].h || 0, rings: B[bi].p });
    }
    stops.push(s);
  }
  const N = stops.length;
  if (N < 2) return;

  // ---------------------------------------------------------------- the legs, along the real footpaths
  let ownRouter = null;
  const router = () => (app.directions && app.directions.router) || ownRouter || (ownRouter = makeRouter(data.walk));
  const end = (s) => ({ x: s.x, y: s.y, rings: s.rings });
  let legs = null;          // legs[k]: stop k → stop k+1 (the last back to the first) | null where no path joins them
  const loop = { len: 0, secs: 0, min: 0 };
  function getLegs() {
    if (legs) return legs;
    const R = router();
    legs = stops.map((a, k) => {
      const r = R.route(end(a), end(stops[(k + 1) % N]));
      if (!r) return null;
      const n = r.pts.length / 2, cum = new Float64Array(n);
      for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(r.pts[2 * i] - r.pts[2 * i - 2], r.pts[2 * i + 1] - r.pts[2 * i - 1]);
      return { pts: r.pts, len: r.len, secs: r.secs, min: walkMinutes(r.secs), words: legWords(r.pts, cum[n - 1]), scr: new Float32Array(r.pts.length) };
    });
    loop.len = legs.reduce((t, l) => t + (l ? l.len : 0), 0);
    loop.secs = legs.reduce((t, l) => t + (l ? l.secs : 0), 0);
    loop.min = Math.round(loop.secs / 60);
    return legs;
  }
  /** "south across the Oval": the way the leg heads, and the lawn it mostly crosses (read off the map), or "" */
  let lawns = null;
  function legWords(p, L) {
    if (!(L >= 60)) return "";
    const n = p.length / 2, dx = p[2 * n - 2] - p[0], dy = p[2 * n - 1] - p[1];
    const dir = C8[Math.round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) / 45) % 8];
    if (!lawns) lawns = (data.areas || []).filter((a) => a && a.n && a.p && a.p[0] && LAWNS.has(a.k)).map((a) => ({ n: a.n, f: a.p[0], bb: box(a.p[0]) }));
    const share = new Map();
    for (let k = 1; k < n; k++) {
      const mx = (p[2 * k - 2] + p[2 * k]) / 2, my = (p[2 * k - 1] + p[2 * k + 1]) / 2, d = Math.hypot(p[2 * k] - p[2 * k - 2], p[2 * k + 1] - p[2 * k - 1]);
      for (const a of lawns) if (mx >= a.bb[0] && mx <= a.bb[2] && my >= a.bb[1] && my <= a.bb[3] && pointIn(a.f, mx, my)) share.set(a.n, (share.get(a.n) || 0) + d);
    }
    let name = "", most = 0;
    for (const [k, v] of share) if (v > most && !stops.some((s) => s.name === k)) { most = v; name = k; }
    if (!name || most < 0.5 * L) return dir;
    const the = /^the /i.test(name) ? "the " + name.slice(4) : /(oval|quad|green|commons|plaza|lawn|mall)$/i.test(name) ? "the " + name : name;
    return `${dir} across ${the}`;
  }
  // worked out while the reader looks, after the first full map (the router is built then too)
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 2000));
  const warm = () => idle(() => { try { getLegs(); } catch (e) { console.warn("[tour] legs", e); } }, { timeout: 8000 });
  if (app.status && app.status.loaded) warm(); else app.on("ready", warm);

  // ============================================================================================== state
  const S = { on: false, i: 0, hinted: false, me: null, meAt: -Infinity };
  const ourCards = new Set();
  let opening = false;
  app.on("card-open", (id) => { if (opening) ourCards.add(id); else ourCards.delete(id); });
  app.on("card-close", (id) => ourCards.delete(id));

  function go(k, opts = {}) {
    if (!Number.isFinite(k)) return;
    getLegs();
    k = clamp(Math.round(k), 0, N - 1);
    const first = !S.on;
    S.on = true;
    S.i = k;
    if (!first) S.hinted = true;
    ui.setParam && ui.setParam("tour", String(k + 1));
    app.emit("tour", k + 1);     // (places.js leaves ?place= out while the walk is on: the walk opens its stops' cards itself)
    // the card the tour opened for the last stop goes, unless this stop's card takes its place
    const id = stops[k].kind === "building" ? "building" : "place";
    for (const c of [...ourCards]) if (c !== id) ui.closeCard(c);
    const keep = opts.keep && opts.keep.isConnected ? opts.keep : null;
    stripEl.hidden = false;
    S.meAt = -Infinity;
    computeMe();
    render();
    openCard(k);
    // the card's own focus (a key press opens it focused) gives way to the panel's button the reader is pressing on with
    if (keep) keep.focus({ preventScroll: true });
    placeStrip();
    requestAnimationFrame(() => { if (!S.on || S.i !== k) return; placeStrip(); frame(k, !!opts.instant); });
    say(`Stop ${k + 1} of ${N}: ${stops[k].short}. ${legText(k)}`);
    app.requestRender("tour");
  }
  const start = (k) => go(Number.isFinite(k) ? k : S.on ? S.i : 0, { keep: null });
  function next(keep) {
    if (!S.on) return;
    if (S.i === N - 1) { finish(); return; }
    go(S.i + 1, { keep });
  }
  function back(keep) { if (S.on && S.i > 0) go(S.i - 1, { keep }); }
  function leave() {
    if (!S.on) return;
    S.on = false;
    S.hinted = false;
    ui.setParam && ui.setParam("tour", null);
    app.emit("tour", 0);
    const had = stripEl.contains(document.activeElement);
    stripEl.hidden = true;
    if (had) { const c = topCard(); const t = c && c.querySelector(".card-title"); if (t) t.focus({ preventScroll: true }); else document.activeElement.blur(); }
    app.requestRender("tour");
  }
  function finish() {
    getLegs();
    leave();
    ui.toast(`That's the history walk: ${N} stops, about ${aboutDistance(loop.len)} and ${loop.min} min of walking.`, 5200);
  }

  /** this stop's own card, as its search result or a click opens it */
  function openCard(k) {
    const s = stops[k];
    opening = true;
    try {
      if (s.kind === "building") ui.showBuilding(s.bi);
      else {
        // an area's card is the one its search result opens (ui.js keeps it); its glide gives way to the tour's framing
        const r = (ui.search(s.name) || []).find((r) => r.label === s.name && Number.isFinite(r.x) && Math.hypot(r.x - s.x, r.y - s.y) <= MATCH_M);
        // (and its pin: the stop's own number marks it)
        if (r) { r.go(); view.anim = null; ui.pin && ui.pin(null); }
      }
    } catch (e) { console.warn("[tour] card", e); }
    finally { opening = false; }
  }
  const topCard = () => document.querySelector("#cards > .card:not(.closing)");

  // ---------------------------------------------------------------- framing: the stop and the leg out of it, in the open
  /** the part of the map that the bar, the buttons, the card and the panel leave open (canvas CSS px) */
  function freeArea() {
    const cr = app.canvas.getBoundingClientRect(), W = view.w, H = view.h;
    const rect = (el) => (el && el.getClientRects().length ? el.getBoundingClientRect() : null);
    const bar = rect($("bar")), btns = rect($("map-btns")), strip = S.on ? rect(stripEl) : null, card = topCard();
    // (room for a name over the roof, and a number hangs ~25 px below it)
    let x0 = 16, y0 = (bar ? bar.bottom - cr.top : 56) + 14 + 24, x1 = W - 16, y1 = H - 44;
    if (btns) x1 = Math.min(x1, btns.left - cr.left - 12);
    if (strip && strip.height) y1 = Math.min(y1, strip.top - cr.top - 12);
    if (card) {
      if (phoneMQ.matches) y1 = Math.min(y1, H - card.offsetHeight - 14);
      else { const r = card.getBoundingClientRect(); if (r.width) x0 = Math.max(x0, r.right - cr.left + 24); }
    }
    if (x1 - x0 < 100) { x0 = 16; x1 = W - 16; }
    if (y1 - y0 < 70) { y0 = 16; y1 = H - 16; }
    return [x0, y0, x1, y1];
  }
  function frame(k, instant) {
    const s = stops[k], leg = legs && legs[k], r = view.rot;
    const [fx0, fy0, fx1, fy1] = freeArea();
    let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity;
    const add = (x, y, z) => { const [X, Y] = geo.proj(x, y, z, r); X0 = Math.min(X0, X); X1 = Math.max(X1, X); Y0 = Math.min(Y0, Y); Y1 = Math.max(Y1, Y); };
    add(s.x, s.y, s.mz); add(s.x, s.y, 0);
    // the leg out of it (not the last one's way home: that crosses the whole loop)
    if (leg && k < N - 1) { for (let i = 0; i < leg.pts.length; i += 2) add(leg.pts[i], leg.pts[i + 1], 0); const t = stops[k + 1]; add(t.x, t.y, t.mz); }
    const fw = fx1 - fx0, fh = fy1 - fy0, bw = Math.max(1, X1 - X0), bh = Math.max(1, Y1 - Y0);
    const sMax = phoneMQ.matches ? 2.6 : 3.2, sMin = phoneMQ.matches ? 0.7 : 0.9;
    const sc = clamp(Math.min((fw - 60) / bw, (fh - 60) / bh), sMin, sMax);
    let cX = (X0 + X1) / 2, cY = (Y0 + Y1) / 2;
    // when the leg can't fit, the stop itself goes in the middle
    if (bw * sc > fw - 16 || bh * sc > fh - 10) [cX, cY] = geo.proj(s.x, s.y, s.mz * 0.5, r);
    const VX = cX - ((fx0 + fx1) / 2 - view.w / 2) / sc, VY = cY - ((fy0 + fy1) / 2 - view.h / 2) / sc;
    const [gx, gy] = geo.unproj(VX, VY, r, 0);
    view.flyTo({ x: gx, y: gy }, { s: sc, instant });
  }

  // ============================================================================================== the panel
  const stripEl = document.createElement("section");
  stripEl.className = "tour";
  stripEl.hidden = true;
  stripEl.setAttribute("aria-label", "History walk");
  stripEl.innerHTML =
    `<span class="tour-n" aria-hidden="true"></span>` +
    `<div class="tour-what"><span class="tour-k"></span><span class="tour-name"></span></div>` +
    `<button type="button" class="tour-x" aria-label="Leave the history walk" title="Leave the walk">${icon("close")}</button>` +
    `<p class="tour-leg"></p><p class="tour-me"></p>` +
    `<div class="tour-nav"><button type="button" class="tour-btn tour-prev"><svg class="ico" viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5"/></svg><span class="tour-bl">Back</span></button>` +
    `<button type="button" class="tour-btn tour-next"><span class="tour-bl">Next</span><svg class="ico" viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5l5 5-5 5"/></svg></button></div>` +
    `<p class="tour-sr" role="status" aria-live="polite"></p>`;
  // straight after the cards in the document, so Tab goes from the stop's card to the walk's own buttons
  if ($("cards")) $("cards").after(stripEl); else document.body.append(stripEl);
  const q = (sel) => stripEl.querySelector(sel);
  const E = { n: q(".tour-n"), k: q(".tour-k"), name: q(".tour-name"), leg: q(".tour-leg"), me: q(".tour-me"), prev: q(".tour-prev"), next: q(".tour-next"), nextL: q(".tour-next .tour-bl"), sr: q(".tour-sr") };
  q(".tour-x").addEventListener("click", leave);
  E.prev.addEventListener("click", (e) => back(e.detail === 0 ? E.prev : null));
  E.next.addEventListener("click", (e) => next(e.detail === 0 ? E.next : null));
  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };

  function legText(k) {
    const leg = legs && legs[k];
    if (!leg) return "";
    const to = stops[(k + 1) % N].short, way = leg.words ? ` ${leg.words}` : "";
    return k === N - 1 ? `${leg.min} min${way} back to ${to}, where the walk began` : `${leg.min} min${way} to ${to}`;
  }
  function render() {
    if (!S.on) return;
    const k = S.i, s = stops[k], last = k === N - 1;
    setText(E.n, String(k + 1));
    E.k.innerHTML = `<span class="tour-kl">History walk · </span>Stop ${k + 1} of ${N}`;
    setText(E.name, s.short);
    setText(E.leg, legText(k));
    E.prev.disabled = k === 0;
    E.prev.setAttribute("aria-label", k ? `Back to stop ${k}, ${stops[k - 1].short}` : "Back (this is the first stop)");
    setText(E.nextL, last ? "Finish" : "Next");
    E.next.setAttribute("aria-label", last ? "Finish the history walk" : `Next stop: ${stops[k + 1].short}`);
    // on foot
    let me = "", here = false;
    if (S.me && S.me.here) { here = true; me = last ? "You're here, at the last stop." : `You're here. Next is ${stops[k + 1].short}.`; }
    else if (S.me && S.me.min) me = `You're about ${S.me.min} min away on foot.`;
    else if (S.me && S.me.d) me = `You're about ${aboutDistance(S.me.d)} away.`;
    else if (!S.hinted || !phoneMQ.matches) {
      me = (k === 0 && legs ? `${N} stops, about ${aboutDistance(loop.len)} and ${loop.min} min of walking in all. ` : "") +
        "On campus? With the locate button on, the walk follows you.";
    }
    setText(E.me, me);
    E.me.hidden = !me;
    E.me.classList.toggle("here", here);
    stripEl.classList.toggle("here", here);
  }
  function say(text) { E.sr.textContent = ""; setTimeout(() => { E.sr.textContent = text; }, 60); }

  // where the panel sits: desktop, bottom right above the credits; phone, on top of the card's sheet (or above the
  // status line with no card), clear of the map buttons
  function placeStrip() {
    if (!S.on || stripEl.hidden) return;
    const H = window.innerHeight, foot = $("status") && $("status").closest(".map-footer");
    const fr = foot ? foot.getBoundingClientRect() : null;
    let bottom = fr && fr.height ? H - fr.top + 8 : 52, hide = false;
    const phone = phoneMQ.matches;
    if (phone) {
      const c = topCard();
      if (c) { bottom = c.offsetHeight + 8; hide = c.classList.contains("full"); }
    }
    stripEl.style.bottom = `${Math.round(bottom)}px`;
    stripEl.style.visibility = hide ? "hidden" : "";
    stripEl.style.right = "";
    if (phone) {
      const b = $("map-btns"), br = b && b.getClientRects().length ? b.getBoundingClientRect() : null, r = stripEl.getBoundingClientRect();
      if (br && r.top < br.bottom + 6) stripEl.style.right = `${Math.round(window.innerWidth - br.left + 6)}px`;
    }
  }
  const sizes = typeof ResizeObserver === "function" ? new ResizeObserver(() => placeStrip()) : null;
  const watchCard = () => { if (!sizes) return; sizes.disconnect(); const c = topCard(); if (c) sizes.observe(c); };
  app.on("card-open", () => { watchCard(); placeStrip(); });
  app.on("card-close", () => { setTimeout(() => { watchCard(); placeStrip(); }, 260); });
  app.on("chrome", placeStrip);
  window.addEventListener("resize", () => { placeStrip(); render(); });
  // a sheet dragged up to full height and back changes only its class
  if (typeof MutationObserver === "function" && $("cards")) new MutationObserver(placeStrip).observe($("cards"), { subtree: true, attributes: true, attributeFilter: ["class"] });

  // ---------------------------------------------------------------- on foot
  function computeMe() {
    const me = app.me;
    if (!S.on || !me) { S.me = null; return; }
    const now = performance.now();
    if (now - S.meAt < ME_EVERY && S.me && S.me.i === S.i) return;
    S.meAt = now;
    const s = stops[S.i], d = ringDist(s.rings, me.x, me.y);
    if (d <= ARRIVE_M + Math.min(Number(me.accuracy) || 0, 30)) { S.me = { i: S.i, here: true }; return; }
    let r = null;
    try { r = router().route({ x: me.x, y: me.y }, end(s)); } catch (e) { console.warn("[tour] route from here", e); }
    S.me = r ? { i: S.i, min: walkMinutes(r.secs), d } : { i: S.i, d };
  }
  let meTimer = 0;
  app.on("me", () => {
    if (!S.on) return;
    computeMe();
    render();
    // a position that arrives inside the pause is looked at once the pause is over
    clearTimeout(meTimer);
    meTimer = setTimeout(() => { if (S.on) { S.meAt = -Infinity; computeMe(); render(); } }, ME_EVERY + 50);
  });

  // ============================================================================================== drawing
  const nightLevel = () => { if (!app.layerEnabled("sky")) return 0; const w = app.weather; return w && Number.isFinite(w.night) ? clamp(w.night, 0, 1) : 0; };
  const C = { key: -1 };
  function colours(night) {
    const k = Math.round(night * 8) / 8;
    if (C.key === k) return C;
    C.key = k;
    const mix = (a, b) => `rgba(${a.map((v, i) => Math.round((v + (b[i] - v) * k) * (i === 3 ? 100 : 1)) / (i === 3 ? 100 : 1)).join(",")})`;
    C.rim = mix([251, 248, 241, 0.95], [30, 27, 36, 0.9]);
    C.bead = mix([179, 32, 42, 1], [242, 120, 126, 1]);
    C.soft = mix([179, 32, 42, 0.62], [242, 120, 126, 0.7]);
    C.band = mix([251, 248, 241, 0.5], [24, 22, 34, 0.35]);
    C.thread = mix([179, 32, 42, 0.5], [242, 120, 126, 0.55]);
    C.threadSoft = mix([179, 32, 42, 0.26], [242, 120, 126, 0.3]);
    C.num = mix([179, 32, 42, 1], [226, 84, 92, 1]);
    return C;
  }
  const beadScale = () => clamp(0.82 + 0.1 * Math.log2(Math.max(0.05, view.s)), 0.62, 1.12);
  let styleVer = 0;
  app.on("style", () => { styleVer++; });
  app.on("rotate", () => { K.X = NaN; });

  function project() {
    const o = geo.ROTS[view.rot], SIN = geo.SIN_T, s = view.s, hw = view.w / 2, hh = view.h / 2;
    for (const L of legs) {
      if (!L) continue;
      const p = L.pts, out = L.scr;
      for (let i = 0; i < p.length; i += 2) {
        out[i] = (p[i] * o.R[0] + p[i + 1] * o.R[1] - view.X) * s + hw;
        out[i + 1] = (-(p[i] * o.D[0] + p[i + 1] * o.D[1]) * SIN - view.Y) * s + hh;
      }
    }
  }
  function trace(g, L) {
    const p = L.scr;
    g.beginPath();
    g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
  }

  // what stands in front of each leg, per rotation (buildings rub it out wholly, tree crowns by half)
  const occ = { legs: null, rot: -1, per: [], all: null };
  function occludersOf(L, r) {
    const sc = app.scene, o = geo.ROTS[r], SIN = geo.SIN_T, M = 1.6, nB = sc.B, nT = sc.T;
    const bld = new Set(), tree = new Set(), p = L.pts;
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2], ay = p[i - 1], bx = p[i], by = p[i + 1];
      const pieces = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 5));
      for (let qq = 0; qq < pieces; qq++) {
        const x0 = ax + ((bx - ax) * qq) / pieces, y0 = ay + ((by - ay) * qq) / pieces;
        const x1 = ax + ((bx - ax) * (qq + 1)) / pieces, y1 = ay + ((by - ay) * (qq + 1)) / pieces;
        const X0 = x0 * o.R[0] + y0 * o.R[1], Y0 = -(x0 * o.D[0] + y0 * o.D[1]) * SIN, X1 = x1 * o.R[0] + y1 * o.R[1], Y1 = -(x1 * o.D[0] + y1 * o.D[1]) * SIN;
        const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, halfW = Math.abs(X1 - X0) / 2 + M;
        for (const id of sc.query(r, "objects", Math.min(X0, X1) - M, Math.min(Y0, Y1) - M, Math.max(X0, X1) + M, Math.max(Y0, Y1) + M)) {
          if (id >= nB + nT || bld.has(id) || tree.has(id)) continue;
          if (id < nB && B[id].hidden) continue;
          if (!sc.inFront(r, id, mx, my, halfW)) continue;
          (id < nB ? bld : tree).add(id);
        }
      }
    }
    return { bld, tree };
  }
  /** the occluders of leg k (or of the whole loop, k < 0), back to front */
  function occludersFor(r, k) {
    if (occ.legs !== legs || occ.rot !== r) { occ.legs = legs; occ.rot = r; occ.per = []; occ.all = null; }
    const rank = app.scene.forRot(r).rank, sorted = (set) => [...set].sort((a, b) => rank[a] - rank[b]);
    const raw = (j) => occ.per[j] || (occ.per[j] = legs[j] ? occludersOf(legs[j], r) : { bld: new Set(), tree: new Set() });
    if (k >= 0) { const o = raw(k); return o.sorted || (o.sorted = { bld: sorted(o.bld), tree: sorted(o.tree) }); }
    if (!occ.all) {
      const bld = new Set(), tree = new Set();
      for (let j = 0; j < legs.length; j++) { const o = raw(j); for (const id of o.bld) bld.add(id); for (const id of o.tree) tree.add(id); }
      occ.all = { bld: sorted(bld), tree: sorted(tree) };
    }
    return occ.all;
  }

  const OC = { c: null, g: null, bb: [0, 0, 0, 0] };
  const CAM = { k: 1, lod: 1, ox: 0, oy: 0 };
  const EMPTY = [], DOTS = [0.01, 9];
  // moving: only the leg being walked is composed (with what stands in front of it); the rest of the loop, a thin thread
  // until the view is still again (rubbing the whole kilometre out every frame of a pan cost ~20 ms)
  function compose(col, sc, moving) {
    const W = app.canvas.width, H = app.canvas.height, d = view.dpr;
    if (!OC.c || OC.c.width !== W || OC.c.height !== H) {
      OC.c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(W, H) : Object.assign(document.createElement("canvas"), { width: W, height: H });
      OC.g = OC.c.getContext("2d");
      OC.bb[0] = 0; OC.bb[1] = 0; OC.bb[2] = W; OC.bb[3] = H;
    }
    const g = OC.g, bb = OC.bb;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
    if (bb[2] > bb[0] && bb[3] > bb[1]) g.clearRect(bb[0], bb[1], bb[2] - bb[0], bb[3] - bb[1]);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < legs.length; k++) { const L = legs[k]; if (!L || (moving && k !== S.i)) continue; const p = L.scr; for (let i = 0; i < p.length; i += 2) { if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i]; if (p[i + 1] < y0) y0 = p[i + 1]; if (p[i + 1] > y1) y1 = p[i + 1]; } }
    const pad = 12;
    bb[0] = clamp(Math.floor((x0 - pad) * d), 0, W); bb[1] = clamp(Math.floor((y0 - pad) * d), 0, H);
    bb[2] = clamp(Math.ceil((x1 + pad) * d), 0, W); bb[3] = clamp(Math.ceil((y1 + pad) * d), 0, H);
    if (bb[2] <= bb[0] || bb[3] <= bb[1]) return;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.lineJoin = "round"; g.lineCap = "round";
    // the rest of the loop: small dots on a cream rim
    DOTS[1] = 7 * sc;
    for (let k = 0; k < legs.length && !moving; k++) {
      const L = legs[k];
      if (!L || k === S.i) continue;
      trace(g, L);
      g.setLineDash(DOTS);
      g.strokeStyle = col.rim; g.lineWidth = 5.4 * sc; g.stroke();
      g.strokeStyle = col.soft; g.lineWidth = 3 * sc; g.stroke();
    }
    // the leg being walked: beads, as a walking route is drawn
    const cur = legs[S.i];
    if (cur) {
      trace(g, cur);
      g.setLineDash(EMPTY);
      g.strokeStyle = col.band; g.lineWidth = 9 * sc; g.stroke();
      DOTS[1] = 9 * sc;
      g.setLineDash(DOTS);
      g.strokeStyle = col.rim; g.lineWidth = 7.4 * sc; g.stroke();
      g.strokeStyle = col.bead; g.lineWidth = 4.6 * sc; g.stroke();
    }
    g.setLineDash(EMPTY);
    if (view.s * d >= 0.8) {
      const o = occludersFor(view.rot, moving ? S.i : -1);
      if (o.bld.length || o.tree.length) {
        CAM.k = view.s * d; CAM.lod = Math.pow(2, app.tiles.levelFor(view));
        CAM.ox = Math.round((view.X * view.s - view.w / 2) * d); CAM.oy = Math.round((view.Y * view.s - view.h / 2) * d);
        g.save();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.beginPath(); g.rect(bb[0], bb[1], bb[2] - bb[0], bb[3] - bb[1]); g.clip();
        g.globalCompositeOperation = "destination-out";
        if (o.bld.length) app.renderer.drawObjects(g, view.rot, CAM, o.bld, app.tileStyle);
        g.globalAlpha = 0.55;
        if (o.tree.length) app.renderer.drawObjects(g, view.rot, CAM, o.tree, app.tileStyle);
        g.restore();
      }
    }
  }

  const K = { X: NaN, Y: 0, s: 0, rot: 0, W: 0, H: 0, dpr: 0, col: -1, style: -1, i: -1, legs: null, mv: false };
  app.addLayer({
    id: "tour", z: 84.4,
    fps: () => 0,
    draw(ctx, f) {
      if (!S.on || !legs) return;
      const mv = !!(f && f.moving) || !!view.anim;
      const col = colours(nightLevel()), sc = beadScale();
      project();
      // a thread over everything, so a stretch behind a building still reads
      ctx.lineJoin = "round"; ctx.lineCap = "round";
      for (let k = 0; k < legs.length; k++) {
        const L = legs[k];
        if (!L) continue;
        trace(ctx, L);
        ctx.strokeStyle = k === S.i ? col.thread : col.threadSoft;
        ctx.lineWidth = (k === S.i ? 1.6 : 1.1) * sc;
        ctx.stroke();
      }
      const cw = app.canvas.width, ch = app.canvas.height;
      if (K.X !== view.X || K.Y !== view.Y || K.s !== view.s || K.rot !== view.rot || K.W !== cw || K.H !== ch || K.dpr !== view.dpr ||
        K.col !== col.key || K.style !== styleVer || K.i !== S.i || K.legs !== legs || K.mv !== mv) {
        compose(col, sc, mv);
        Object.assign(K, { X: view.X, Y: view.Y, s: view.s, rot: view.rot, W: cw, H: ch, dpr: view.dpr, col: col.key, style: styleVer, i: S.i, legs, mv });
      }
      const bb = OC.bb, w = bb[2] - bb[0], h = bb[3] - bb[1];
      if (w > 0 && h > 0) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(OC.c, bb[0], bb[1], w, h, bb[0], bb[1], w, h);
        ctx.restore();
      }
    },
  });

  // the numbered stops: a small disc on each (under a building's name on its roof), the current one larger and filled
  const marks = [];         // [{ k, x, y, r }] as last drawn, CSS px: what a click can hit
  const P = [0, 0];
  const g2s = (x, y, z) => { const [X, Y] = geo.proj(x, y, z, view.rot); P[0] = (X - view.X) * view.s + view.w / 2; P[1] = (Y - view.Y) * view.s + view.h / 2; return P; };
  function drawMark(ctx, k, col, sz, far) {
    const s = stops[k], cur = k === S.i;
    g2s(s.x, s.y, s.mz);
    const px = P[0], py = P[1];
    if (px < -40 || py < -60 || px > view.w + 40 || py > view.h + 40) return;
    if (far && !cur) {
      ctx.beginPath(); ctx.arc(px, py, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = "#fbf8f1"; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = col.num; ctx.stroke();
      marks.push({ k, x: px, y: py, r: 6 });
      return;
    }
    // hung just below the roof point: labels.js writes the building's name just above it (and the card's mark sits on it)
    const R = (cur ? 11.5 : 9) * sz, cy = py + R + (cur ? 3 : 0);
    ctx.beginPath(); ctx.arc(px + 0.6, cy + 1.4, R + 0.5, 0, Math.PI * 2); ctx.fillStyle = "rgba(40, 28, 18, .22)"; ctx.fill();
    ctx.beginPath(); ctx.arc(px, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = cur ? col.num : "#fbf8f1"; ctx.fill();
    ctx.lineWidth = cur ? 2 : 1.8; ctx.strokeStyle = cur ? "#fbf8f1" : col.num; ctx.stroke();
    ctx.fillStyle = cur ? "#fff" : "#2a2622";
    ctx.font = `600 ${Math.round((cur ? 12.5 : 10.5) * sz)}px Inter, system-ui, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(k + 1), px, cy + 0.5);
    marks.push({ k, x: px, y: cy, r: R });
  }
  app.addLayer({
    id: "tour-marks", z: 94.4,
    draw(ctx) {
      marks.length = 0;
      if (!S.on) return;
      const col = colours(nightLevel()), sz = clamp(0.9 + 0.08 * Math.log2(Math.max(0.05, view.s)), 0.8, 1.1), far = view.s < 0.45;
      ctx.save();
      for (let k = 0; k < N; k++) if (k !== S.i) drawMark(ctx, k, col, sz, far);
      drawMark(ctx, S.i, col, sz, far);
      ctx.restore();
    },
    hit(px, py) {
      if (!S.on) return null;
      for (let j = marks.length - 1; j >= 0; j--) { const m = marks[j]; if (Math.hypot(px - m.x, py - m.y) <= m.r + 4) return { stop: m.k }; }
      return null;
    },
    onClick(t) { if (t && Number.isFinite(t.stop)) go(t.stop); },
  });

  // ============================================================================================== ways in
  // under an empty search box: one quiet chip
  ui.addSearchRow && ui.addSearchRow({
    id: "tour",
    html() {
      let sub = `${N} stops`;
      try { getLegs(); sub += ` · about ${loop.min} min`; } catch { /* the router isn't ready: the count alone */ }
      const label = S.on ? `Back to the history walk · stop ${S.i + 1}` : "The history walk";
      return `<div class="tour-block"><p class="res-hint">On foot, round the old heart of campus</p><div class="res-try tour-srow">` +
        `<button type="button" class="chip-btn tour-chip" data-row="tour" data-act="go">${icon("tour")}<span>${esc(label)}</span><span class="tour-chip-sub">${esc(sub)}</span></button></div></div>`;
    },
    act() { start(); },
  });
  // typed: "tour", "history walk", "walking tour"…
  const WORDS = ["history walk", "history tour", "historic walk", "historical walk", "walking tour", "campus tour", "history", "historic", "tour",
    "self guided tour", "heritage walk", "old campus", "walk"].map(norm);
  ui.addSearchProvider && ui.addSearchProvider((query) => {
    const qn = norm(query);
    if (qn.length < 4) return [];
    let m = 0;
    for (const w of WORDS) { if (w === qn) { m = 2; break; } if (w.startsWith(qn) && w !== "walk") m = 1; }
    if (!m) return [];
    let walk;
    try { getLegs(); walk = loop.min; } catch { /* no minutes yet */ }
    return [{ label: "The history walk", sub: `${N} stops round the Oval and Mirror Lake, each with its history`, kind: "tour", key: "tour|walk",
      score: m === 2 ? 0.62 : 0.45, walk, go: () => start() }];
  });
  // on a stop's own card: "Stop 3 on the history walk"
  const stopOf = (p) => (p && p.name ? stops.findIndex((s) => s.name === p.name && Math.hypot(s.x - p.x, s.y - p.y) <= MATCH_M) : -1);
  ui.addPlaceAction && ui.addPlaceAction({
    id: "tour", icon: "tour",
    label: (p) => `Stop ${stopOf(p) + 1} on the history walk`,
    test: (p) => { const k = stopOf(p); return k >= 0 && !(S.on && S.i === k); },
    run: (p) => { const k = stopOf(p); if (k >= 0) go(k); },
  });
  // N and B step it, while it is on (not while typing, nor behind a dialog)
  window.addEventListener("keydown", (e) => {
    if (!S.on || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (k !== "n" && k !== "N" && k !== "b" && k !== "B") return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    if (document.querySelector("dialog[open]") || (t && t.closest && t.closest(".panel, .clk-panel"))) return;
    e.preventDefault();
    if (k === "n" || k === "N") next(); else back();
  });

  // ---------------------------------------------------------------- the link: ?tour=<stop number>
  const wanted = app.params.get("tour");
  if (wanted != null) {
    let done = false;
    const restore = () => {
      if (done) return;
      done = true;
      const k = parseInt(wanted, 10);
      if (k >= 1 && k <= N) go(k - 1, { instant: true });
      else ui.setParam && ui.setParam("tour", null);
    };
    if (app.status && app.status.modules) restore(); else app.on("modules-ready", restore);
  }

  // for tests and the console
  app.tour = {
    get state() { return { on: S.on, stop: S.on ? S.i + 1 : 0, name: S.on ? stops[S.i].short : null, leg: S.on ? legText(S.i) : "", me: S.me ? { ...S.me } : null }; },
    get stops() { return stops.map((s) => s.short); },
    get legs() { getLegs(); return legs.map((l, k) => (l ? { from: stops[k].short, to: stops[(k + 1) % N].short, min: l.min, m: Math.round(l.len), secs: Math.round(l.secs), words: l.words } : null)); },
    get loop() { getLegs(); return { m: Math.round(loop.len), mi: +(loop.len / MI).toFixed(2), min: loop.min, secs: Math.round(loop.secs) }; },
    start, go: (n) => go(n - 1), next: () => next(), back: () => back(), leave,
  };
}

function injectIcon() {
  if (document.getElementById("i-tour")) return;
  const host = document.getElementById("i-search")?.parentNode;
  if (!host) return;
  // a signpost
  host.insertAdjacentHTML("beforeend", `<symbol id="i-tour" viewBox="0 0 20 20"><path d="M9.5 17.6V2.6"/><path d="M9.5 4.2h5.4l1.9 2.1-1.9 2.1H9.5"/><path d="M9.5 10.4H4.6l-1.9 2.1 1.9 2.1h4.9"/></symbol>`);
}

function injectStyle() {
  if (document.getElementById("tour-style")) return;
  const st = document.createElement("style");
  st.id = "tour-style";
  st.textContent = `
    .tour { position: fixed; z-index: 16; right: var(--edge, 10px); bottom: 52px; width: 330px; max-width: calc(100vw - 2 * var(--edge, 10px)); box-sizing: border-box;
      display: grid; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-areas: "n what x" "leg leg leg" "me me me" "nav nav nav"; column-gap: 10px; align-items: center;
      padding: 10px 8px 10px 12px; background: var(--card); color: var(--text); border: 1px solid var(--line); border-radius: 13px; box-shadow: var(--shadow);
      font: 13px/1.4 var(--sans); animation: tour-in .2s cubic-bezier(.2, .8, .3, 1); }
    .tour[hidden] { display: none; }
    @keyframes tour-in { from { opacity: 0; transform: translateY(6px); } }
    .tour-n { grid-area: n; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; background: var(--badge, #b3202a); color: #fff;
      font: 600 13px/1 var(--sans); font-variant-numeric: tabular-nums; box-shadow: 0 0 0 2px var(--card), 0 0 0 3px color-mix(in srgb, var(--scarlet) 45%, transparent); }
    .tour-what { grid-area: what; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
    .tour-k { font: 600 10px/1 var(--sans); letter-spacing: .09em; text-transform: uppercase; color: var(--mute); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tour-name { font: 600 16.5px/1.2 var(--serif); font-variation-settings: "opsz" 30; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tour-x { grid-area: x; align-self: start; display: grid; place-items: center; width: 30px; height: 30px; margin: -2px 0 0; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--mute); cursor: pointer; }
    .tour-x:hover, .tour-x:focus-visible { background: var(--hover); color: var(--ink); }
    .tour-x .ico { width: 16px; height: 16px; }
    .tour-leg { grid-area: leg; margin: 8px 4px 0 0; font-size: 12.5px; color: var(--text); }
    .tour-leg:empty { display: none; }
    .tour-me { grid-area: me; margin: 4px 4px 0 0; font-size: 12px; color: var(--mute); }
    .tour-me[hidden] { display: none; }
    .tour-me.here { color: var(--scarlet); font-weight: 600; }
    .tour-nav { grid-area: nav; display: flex; justify-content: flex-end; gap: 6px; margin-top: 9px; }
    .tour-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-height: 32px; padding: 0 12px; border: 1px solid var(--line); border-radius: 999px;
      background: var(--card); color: var(--ink); font: 500 12.5px/1 var(--sans); cursor: pointer; transition: border-color .15s, background .15s; }
    .tour-btn .ico { width: 16px; height: 16px; stroke-width: 1.9; }
    .tour-prev { padding-left: 8px; } .tour-next { padding-right: 8px; }
    .tour-btn:hover { border-color: var(--scarlet); background: var(--hover-strong); }
    .tour-btn[disabled] { opacity: .45; cursor: default; border-color: var(--line); background: var(--card); }
    .tour-next { background: var(--badge, #b3202a); border-color: var(--badge, #b3202a); color: #fff; }
    .tour-next:hover, .tour-next:focus-visible { background: var(--scarlet-deep, #8f1a22); border-color: var(--scarlet-deep, #8f1a22); }
    body[data-ui="dark"] .tour-next:hover, body[data-ui="dark"] .tour-next:focus-visible { background: #c42a34; border-color: #c42a34; }
    .tour.here .tour-next { box-shadow: 0 0 0 3px color-mix(in srgb, var(--scarlet) 28%, transparent); }
    .tour-sr { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .tour-block { margin: 2px 8px 0; border-top: 1px solid var(--line); }
    .tour-block .res-hint { padding: 9px 2px 4px; }
    .tour-srow { padding: 4px 0 10px; }
    .tour-chip { display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px 5px 8px; }
    .tour-chip .ico { width: 15px; height: 15px; color: var(--scarlet); }
    .tour-chip-sub { color: var(--mute); font-weight: 400; }
    @media (pointer: coarse) { .tour-btn { min-height: 40px; } .tour-x { width: 36px; height: 36px; } }
    @media (max-width: 640px) {
      /* a phone: one row of controls on top of the card's sheet; the words under it */
      .tour { z-index: 25; left: var(--edge, 8px); right: var(--edge, 8px); width: auto; max-width: none; padding: 7px 6px 8px 6px; border-radius: 14px;
        grid-template-columns: auto minmax(0, 1fr) auto auto; grid-template-areas: "prev what next x" "leg leg leg leg" "me me me me"; column-gap: 8px; }
      .tour-nav { display: contents; }
      .tour-prev { grid-area: prev; } .tour-next { grid-area: next; }
      .tour-btn { width: 40px; height: 40px; min-height: 0; padding: 0; }
      .tour-bl { display: none; }
      .tour-btn .ico { width: 19px; height: 19px; }
      .tour-n, .tour-kl { display: none; }
      .tour-name { font-size: 15px; line-height: 1.15; white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow-wrap: anywhere; }
      .tour-x { align-self: center; margin: 0; }
      .tour-leg { margin: 5px 4px 0 6px; font-size: 12px; line-height: 1.35; }
      .tour-me { margin: 2px 4px 0 6px; font-size: 11.5px; line-height: 1.35; }
    }
    @media (prefers-reduced-motion: reduce) { .tour { animation: none; } .tour-btn { transition: none; } }
  `;
  document.head.append(st);
}
