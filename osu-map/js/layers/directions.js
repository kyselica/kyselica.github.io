// Walking directions: "how long does it take to walk from here to there?" The building card (and the place and bus
// stop cards) offer Directions; the other end is picked on the map or from search (app.ui.pick), and the answer is a
// card that leads with the minutes, and the route drawn along the real footpaths, which a small walker traces once.
//
// Routing is A* on the walk graph (data.walk, the footpaths the simulated students walk), with a binary heap, from all
// the path nodes at or near one end's footprint to all those near the other's (a building is not a point: the route
// leaves by whichever side is quickest). The adjacency is built once, lazily, off the first frame. Walking pace 1.35
// m/s, stairs slower; minutes rounded up. The route lives in the URL as ?walk=<from>_<to> (see parseEnd).
//
// Either end can be "My location" (app.me, ui/locate.js): a route from where the reader stands, which follows them as
// they walk (re-routed only after they have moved REROUTE_M, and never moving the map). Their position is never in the
// link: that end is written as nothing (?walk=_b123), and such a link opens with the other end set and this one waiting.
//
// Layer "directions" (z 84.5): above the night tint and the lit windows, under the clouds, the weather and the labels.
// The line is composed once per still view into a canvas the size of the map, rubbed out where a building stands in
// front of it (and half rubbed out under tree crowns), and copied 1:1 after; a faint dashed ghost of it shows through
// whatever hides it. A still route asks for no frames.

const SPEED = 1.35;                  // m/s, an unhurried walk
const STEPS_SLOW = 1.6;              // stairs take longer than their length
const ACCESS_SLOW = 1.25;            // a straight leg off the mapped paths (across a lawn, a car park) is less certain
const NEAR_R = 22;                   // metres round a footprint (or a point) whose path nodes count as its doors
const CLASS_BREAK = 15;              // minutes between classes at Ohio State (9:10–10:05, then 10:20…), for the note
const REROUTE_M = 35;                // a route from "My location" is worked out again once the reader has moved this far
const ME_NAME = "My location";
const FT = 3.28084, MI = 1609.344;

// ================================================================================================================ routing
/**
 * The walk graph made searchable: CSR adjacency, a node grid, connected components. Pure (no DOM): tools can import it.
 * route(a, b) with ends { x, y, rings? } (rings: a footprint's [outer, ...holes] as flat [x,y]* arrays).
 */
export function makeRouter(walk) {
  const N = walk.nodes.length / 2, E = walk.edges.length;
  const nx = new Float64Array(N), ny = new Float64Array(N);
  for (let i = 0; i < N; i++) { nx[i] = walk.nodes[2 * i]; ny[i] = walk.nodes[2 * i + 1]; }
  // adjacency (both directions), cost = seconds-ish metres: length, stairs slower
  const deg = new Int32Array(N + 1);
  for (const e of walk.edges) { deg[e[0]]++; deg[e[1]]++; }
  const off = new Int32Array(N + 1);
  for (let i = 0; i < N; i++) off[i + 1] = off[i] + deg[i];
  const nb = new Int32Array(2 * E), eo = new Int32Array(2 * E), fill = off.slice(0, N);
  const eLen = new Float64Array(E), eCost = new Float64Array(E);
  for (let k = 0; k < E; k++) {
    const e = walk.edges[k], a = e[0], b = e[1];
    // never shorter than the chord (A*'s straight-line estimate must stay below every real cost)
    const len = Math.max(+e[2] || 0, Math.hypot(nx[a] - nx[b], ny[a] - ny[b]), 0.05);
    eLen[k] = len;
    eCost[k] = len * (e[4] === "steps" ? STEPS_SLOW : 1);
    nb[fill[a]] = b; eo[fill[a]++] = k;
    nb[fill[b]] = a; eo[fill[b]++] = k;
  }
  // components: a route can only join nodes of one; the biggest is the campus network
  const comp = new Int32Array(N).fill(-1), compSize = [];
  const stack = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    if (comp[s] >= 0) continue;
    const c = compSize.length;
    let sp = 0, n = 0;
    stack[sp++] = s; comp[s] = c;
    while (sp) {
      const u = stack[--sp]; n++;
      for (let j = off[u]; j < off[u + 1]; j++) { const v = nb[j]; if (comp[v] < 0) { comp[v] = c; stack[sp++] = v; } }
    }
    compSize.push(n);
  }
  let main = 0;
  for (let c = 1; c < compSize.length; c++) if (compSize[c] > compSize[main]) main = c;
  // node grid
  const CELL = 40, grid = new Map();
  for (let i = 0; i < N; i++) {
    const k = Math.floor(nx[i] / CELL) * 65536 + Math.floor(ny[i] / CELL);
    let a = grid.get(k);
    if (!a) grid.set(k, (a = []));
    a.push(i);
  }
  function nodesNear(x0, y0, x1, y1, out) {
    out.length = 0;
    for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++)
      for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) {
        const a = grid.get(gx * 65536 + gy);
        if (a) for (const i of a) if (nx[i] >= x0 && nx[i] <= x1 && ny[i] >= y0 && ny[i] <= y1) out.push(i);
      }
    return out;
  }

  // search state, reused
  const seen = new Int32Array(N);
  const goal = new Float64Array(N), goalIdx = new Int32Array(N);
  let epoch = 0;
  let hN = new Int32Array(1024), hK = new Float64Array(1024), hSize = 0;
  const push = (n, k) => {
    if (hSize === hN.length) { const a = new Int32Array(hSize * 2), b = new Float64Array(hSize * 2); a.set(hN); b.set(hK); hN = a; hK = b; }
    let i = hSize++;
    while (i > 0) { const p = (i - 1) >> 1; if (hK[p] <= k) break; hN[i] = hN[p]; hK[i] = hK[p]; i = p; }
    hN[i] = n; hK[i] = k;
  };
  const pop = () => {
    const top = hN[0], n = hN[--hSize], k = hK[hSize];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= hSize) break;
      if (c + 1 < hSize && hK[c + 1] < hK[c]) c++;
      if (hK[c] >= k) break;
      hN[i] = hN[c]; hK[i] = hK[c]; i = c;
    }
    hN[i] = n; hK[i] = k;
    return top;
  };

  /** the path nodes that serve as an end's doors: { node, acc (m, straight), ax, ay (where the leg meets the end) } */
  const tmp = [];
  function doors(end) {
    const rings = end.rings && end.rings[0] && end.rings[0].length >= 6 ? end.rings : null;
    let bx0 = end.x, by0 = end.y, bx1 = end.x, by1 = end.y;
    if (rings) {
      const f = rings[0];
      bx0 = by0 = Infinity; bx1 = by1 = -Infinity;
      for (let i = 0; i < f.length; i += 2) { bx0 = Math.min(bx0, f[i]); bx1 = Math.max(bx1, f[i]); by0 = Math.min(by0, f[i + 1]); by1 = Math.max(by1, f[i + 1]); }
    }
    let out = [];
    for (let R = NEAR_R; R <= 1600; R *= 2) {
      out = [];
      let onMain = false;
      for (const i of nodesNear(bx0 - R, by0 - R, bx1 + R, by1 + R, tmp)) {
        const d = rings ? ringDist(rings, nx[i], ny[i]) : { d: Math.hypot(nx[i] - end.x, ny[i] - end.y), x: end.x, y: end.y };
        if (d.d > R) continue;
        out.push({ node: i, acc: d.d, ax: d.d > 0 ? d.x : nx[i], ay: d.d > 0 ? d.y : ny[i] });
        if (comp[i] === main) onMain = true;
      }
      // beyond the first ring, only the nearest few: a far end needs one way in, not every path in the district
      if (onMain) {
        if (R > NEAR_R) { out.sort((a, b) => a.acc - b.acc); out = out.filter((d, k) => k < 12 || d.acc <= out[0].acc + 25); }
        return out;
      }
    }
    return out;
  }

  function route(A, B) {
    const da = doors(A), db = doors(B);
    if (!da.length || !db.length) return null;
    epoch++;
    hSize = 0;
    // targets, and the box they lie in (for the estimate)
    let tx0 = Infinity, ty0 = Infinity, tx1 = -Infinity, ty1 = -Infinity;
    for (let k = 0; k < db.length; k++) {
      const n = db[k].node, c = db[k].acc * ACCESS_SLOW;
      if (seen[n] !== -epoch || c < goal[n]) { seen[n] = -epoch; goal[n] = c; goalIdx[n] = k; }
      tx0 = Math.min(tx0, nx[n]); tx1 = Math.max(tx1, nx[n]); ty0 = Math.min(ty0, ny[n]); ty1 = Math.max(ty1, ny[n]);
    }
    const isGoal = (n) => seen[n] === -epoch;
    const h = (n) => Math.hypot(Math.max(tx0 - nx[n], 0, nx[n] - tx1), Math.max(ty0 - ny[n], 0, ny[n] - ty1));
    const vis = new Map();   // node → { g, e, from, src, done }: only the nodes the search touches
    for (let k = 0; k < da.length; k++) {
      const n = da[k].node, c = da[k].acc * ACCESS_SLOW;
      const cur = vis.get(n);
      if (cur && cur.g <= c) continue;
      vis.set(n, { g: c, e: -1, from: -1, src: k });
      push(n, c + h(n));
    }
    let best = Infinity, bestN = -1;
    while (hSize) {
      const k = hK[0], u = pop();
      if (k >= best) break;
      const vu = vis.get(u);
      if (vu.done) continue;
      vu.done = true;
      if (isGoal(u)) { const t = vu.g + goal[u]; if (t < best) { best = t; bestN = u; } }
      for (let j = off[u]; j < off[u + 1]; j++) {
        const v = nb[j], e = eo[j], gv = vu.g + eCost[e];
        const vv = vis.get(v);
        if (vv && (vv.done || vv.g <= gv)) continue;
        if (vv) { vv.g = gv; vv.e = e; vv.from = u; vv.src = vu.src; }
        else vis.set(v, { g: gv, e, from: u, src: vu.src });
        push(v, gv + h(v));
      }
    }
    if (bestN < 0) return null;
    // walk back
    const nodes = [];
    for (let n = bestN; n >= 0; n = vis.get(n).from) nodes.push(n);
    nodes.reverse();
    const s = da[vis.get(bestN).src], t = db[goalIdx[bestN]];
    const pts = [s.ax, s.ay];
    const add = (x, y) => { const L = pts.length; if (Math.abs(pts[L - 2] - x) > 0.05 || Math.abs(pts[L - 1] - y) > 0.05) pts.push(x, y); };
    add(nx[nodes[0]], ny[nodes[0]]);
    let pathLen = 0, cost = 0, stairs = 0;
    for (let k = 1; k < nodes.length; k++) {
      const e = vis.get(nodes[k]).e, ed = walk.edges[e], f = ed[3];
      pathLen += eLen[e]; cost += eCost[e];
      if (ed[4] === "steps") stairs++;
      const fwd = ed[0] === nodes[k - 1];
      if (f && f.length >= 4) {
        if (fwd) for (let i = 2; i < f.length; i += 2) add(f[i], f[i + 1]);
        else for (let i = f.length - 4; i >= 0; i -= 2) add(f[i], f[i + 1]);
      }
      add(nx[nodes[k]], ny[nodes[k]]);
    }
    add(t.ax, t.ay);
    const len = s.acc + pathLen + t.acc;
    return { pts: Float64Array.from(pts), len, secs: (s.acc + cost + t.acc) / SPEED, accA: s.acc, accB: t.acc, stairs, nodes: nodes.length };
  }

  return { route, doors, N, E, components: compSize.length, mainSize: compSize[main], comp, main };
}

/** distance from (x, y) to a footprint (0 inside it), and the nearest point of its outline */
function ringDist(rings, x, y) {
  let inside = false;
  for (const f of rings) if (pointIn(f, x, y)) inside = !inside;
  if (inside) return { d: 0, x, y };
  let best = Infinity, bx = x, by = y;
  for (const f of rings) {
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      const ax = f[j], ay = f[j + 1], dx = f[i] - ax, dy = f[i + 1] - ay, L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
      const px = ax + dx * t, py = ay + dy * t, d = Math.hypot(x - px, y - py);
      if (d < best) { best = d; bx = px; by = py; }
    }
  }
  return { d: best, x: bx, y: by };
}
function pointIn(f, x, y) {
  let c = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const xi = f[i], yi = f[i + 1], xj = f[j], yj = f[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** "7 min walk", "0.4 mi", "850 ft" */
export function walkMinutes(secs) { return Math.max(1, Math.ceil(secs / 60 - 1e-9)); }
export function fmtDistance(m) {
  if (m < 0.1 * MI) return `${Math.max(10, Math.round((m * FT) / 10) * 10).toLocaleString("en-US")} ft`;
  return `${(m / MI).toFixed(m < 10 * MI ? (m < 0.95 * MI ? 2 : 1) : 0).replace(/^0\./, "0.")} mi`;
}

// ================================================================================================================ the module
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SWAP_SVG = `<svg class="ico" viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 3.5v12.5M3.5 13l3 3 3-3M13.5 16.5V4M10.5 7l3-3 3 3"/></svg>`;
const SEARCH_SVG = `<svg class="ico" aria-hidden="true"><use href="#i-search"/></svg>`;
const WALK_SVG = `<svg class="ico" aria-hidden="true"><use href="#i-walk"/></svg>`;
const LOCATE_SVG = `<svg class="ico" aria-hidden="true"><use href="#i-locate"/></svg>`;

const CSS = `
.wd { display: flex; flex-direction: column; gap: 10px; }
.wd-route { position: relative; display: flex; align-items: center; gap: 6px; }
.wd-ends { flex: 1; min-width: 0; list-style: none; margin: 0; padding: 0; position: relative; }
.wd-ends::before { content: ""; position: absolute; left: 13px; top: 24px; bottom: 24px; border-left: 2px dotted color-mix(in srgb, var(--scarlet) 55%, transparent); }
.wd-end { display: flex; align-items: center; gap: 4px; }
.wd-mk { flex: none; width: 28px; display: grid; place-items: center; position: relative; z-index: 1; }
.wd-mk::before { content: ""; width: 9px; height: 9px; border-radius: 50%; background: var(--card); box-shadow: 0 0 0 2.5px var(--scarlet); }
.wd-end[data-end="to"] .wd-mk::before { width: 12px; height: 12px; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); background: var(--scarlet); box-shadow: inset 0 0 0 3.5px var(--scarlet), inset 0 0 0 10px var(--card); }
.wd-endbtn { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 1px; min-height: 44px; justify-content: center;
  padding: 4px 10px; border: 1px solid transparent; border-radius: 10px; background: none; text-align: left; cursor: pointer; }
.wd-endbtn:hover { background: var(--hover); }
.wd-lab { font: 600 10px/1 var(--sans); letter-spacing: .09em; text-transform: uppercase; color: var(--mute); }
.wd-name { max-width: 100%; font: 500 14px/1.3 var(--sans); color: var(--ink); overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow-wrap: anywhere; }
.wd-on .wd-endbtn { border: 1.5px dashed var(--scarlet); background: var(--hover-strong); }
.wd-on .wd-name { color: var(--scarlet); font-weight: 500; font-style: italic; font-family: var(--serif); }
.wd-swap { flex: none; width: 38px; height: 38px; display: grid; place-items: center; border: 1px solid var(--line); border-radius: 50%; background: var(--card); color: var(--mute); cursor: pointer; transition: color .15s, border-color .15s, transform .25s; }
.wd-swap:hover { color: var(--scarlet); border-color: var(--scarlet); }
.wd-swap:active { transform: rotate(180deg); }
.wd-swap .ico { width: 18px; height: 18px; }
.wd-swap[disabled] { opacity: .4; cursor: default; color: var(--mute); border-color: var(--line); }
.wd-pick, .wd-res { display: flex; flex-direction: column; gap: 8px; }
.wd-pick[hidden], .wd-res[hidden] { display: none; }
.wd-hint { margin: 0; font-size: 12.5px; line-height: 1.45; color: var(--text); }
.wd-row { display: flex; flex-wrap: wrap; gap: 6px; }
.wd-btn { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 13px; border: 1px solid var(--line); border-radius: 999px; background: var(--card); color: var(--ink); font: 500 12.5px/1 var(--sans); cursor: pointer; transition: border-color .15s, background .15s; }
.wd-btn .ico { width: 16px; height: 16px; color: var(--scarlet); margin-left: -3px; }
.wd-btn:hover { border-color: var(--scarlet); background: var(--hover-strong); }
.wd-btn[hidden] { display: none; }
.wd-me[aria-busy="true"] .ico { animation: wd-ask 1.1s ease-in-out infinite; }
@keyframes wd-ask { 50% { opacity: .35; } }
.wd-quiet { border-color: transparent; color: var(--mute); background: none; }
.wd-quiet:hover { color: var(--ink); border-color: var(--line); background: var(--hover); }
.wd-cc { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 4px 10px; padding: 9px 11px; border-radius: 10px; background: var(--well); }
.wd-meter { display: flex; gap: 2px; }
.wd-meter i { width: 5px; height: 12px; border-radius: 2px; background: color-mix(in srgb, var(--mute) 22%, transparent); }
.wd-meter i.on { background: var(--ink); }
.wd-cc.over .wd-meter i.on { background: var(--scarlet); }
.wd-cc.tight .wd-meter i.on:nth-last-child(-n+3) { background: var(--scarlet); }
.wd-note { margin: 0; font-size: 12.5px; line-height: 1.4; color: var(--text); }
.wd-note b { font-weight: 600; color: var(--ink); }
.wd-fine { margin: 0; font-size: 11.5px; line-height: 1.45; color: var(--mute); }
.wd-acts { display: flex; justify-content: flex-end; gap: 6px; }
.wd-sr { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (pointer: coarse) {
  .wd-btn { min-height: 40px; padding: 0 15px; font-size: 13.5px; }
  .wd-swap { width: 44px; height: 44px; }
  .wd-endbtn { min-height: 48px; }
}
@media (prefers-reduced-motion: reduce) { .wd-swap, .wd-swap:active { transition: none; transform: none; } .wd-me[aria-busy="true"] .ico { animation: none; opacity: .5; } }
`;

export function init(app) {
  const { data, view, geo } = app;
  const ui = app.ui;
  if (!ui || !ui.card || !ui.pick || !ui.placeToken || !data.walk || !data.walk.edges || !data.walk.edges.length) return;
  const B = data.buildings, W = data.world;
  const motionMQ = matchMedia("(prefers-reduced-motion: reduce)");
  const phoneMQ = matchMedia("(max-width: 640px)");
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);

  // the walk graph, made searchable once: after the first full map, while the reader looks (or at the first route)
  let router = null;
  // ("walk-ready": ui.js's nearest bus stops wait for it to time their walks, rather than build it as a card opens)
  const getRouter = () => router || ((router = makeRouter(data.walk)), app.emit("walk-ready"), router);
  const warm = () => (window.requestIdleCallback || ((fn) => setTimeout(fn, 1500)))(() => getRouter(), { timeout: 6000 });
  if (app.status && app.status.loaded) warm(); else app.on("ready", warm);

  // ---------------------------------------------------------------------------------------------- ends
  // An end: { kind: "building"|"stop"|"point", name, x, y, z, rings? (a building's footprint), token (its URL form) }
  // The URL form, and the names of points, are the ones ?place= uses too (ui/places.js: ui.placeToken, placeOf, nameOfPoint)
  const onSlab = (x, y) => x >= W.x0 && x <= W.x1 && y >= W.y0 && y <= W.y1;
  const pointToken = (x, y) => ui.placeToken({ kind: "point", x, y });
  function centroid(f) { let sx = 0, sy = 0; const n = f.length / 2; for (let i = 0; i < f.length; i += 2) { sx += f[i]; sy += f[i + 1]; } return [sx / n, sy / n]; }

  /** "My location": where the reader stands (app.me), never in the link (its URL form is empty) */
  const meEnd = () => (app.me ? { kind: "me", name: ME_NAME, x: app.me.x, y: app.me.y, z: 0, acc: app.me.accuracy || 0, token: "" } : null);
  const isMe = (e) => !!e && e.kind === "me";
  const canLocate = () => !!(app.me || (app.locate && app.locate.available));

  function endOf(place) {
    if (!place) return null;
    if (place.kind === "me") return meEnd();
    if (place.kind === "building" && B[place.bi] && B[place.bi].p && B[place.bi].p[0]) {
      const b = B[place.bi];
      const [x, y] = centroid(b.p[0]);
      return { kind: "building", bi: place.bi, name: place.name || b.n || "Building", x, y, z: place.z || b.h || 0, rings: b.p, token: ui.placeToken({ kind: "building", bi: place.bi, x, y }) };
    }
    if (!Number.isFinite(place.x) || !Number.isFinite(place.y) || !onSlab(place.x, place.y)) return null;
    const { x, y } = place;
    if (place.kind === "stop" && place.stop != null) {
      return { kind: "stop", stop: String(place.stop), name: place.name || "Bus stop", x, y, z: 0, token: ui.placeToken({ kind: "stop", stop: place.stop, x, y }) };
    }
    // nobody walks into a lake: a spot on the water is reached at its shore
    // (a pond or a lake; not the river, whose shore runs the length of the map)
    const water = areaAt(x, y, true), pond = water && Math.max(water._bb[2] - water._bb[0], water._bb[3] - water._bb[1]) < 700;
    return { kind: "point", name: place.name || nameOfPoint(x, y), x, y, z: 0, rings: pond ? water.p : null, token: pointToken(x, y) };
  }
  const areaAt = (x, y, waterOnly) => ui.areaAt(x, y, waterOnly);
  /** a spot of open ground, named by what it is in or near: "The Oval", "Mirror Lake", "Near Neil Avenue" */
  const nameOfPoint = (x, y) => ui.nameOfPoint(x, y);
  /** an end from its URL form (b<building id> · s<stop id> · p<lat><lon>); undefined: a stop, before the bus data */
  function parseEnd(t) {
    const p = ui.placeOf(t);
    return p === undefined ? undefined : p ? endOf(p) : null;
  }

  // ---------------------------------------------------------------------------------------------- state
  // from / to: ends · picking: which end the map and search are choosing ("from" | "to" | null) · res: the route
  // (or { same: true }, or { none: true }) · prev: the whole state to go back to when a change of one end is cancelled
  const S = { from: null, to: null, picking: null, pickH: null, res: null, prev: null, h: null, els: null, asking: false };
  const anim = { t0: -1, dur: 0, pending: false };
  let keyAt = -Infinity;     // the last key press (a pick made from the keyboard moves focus on into the card)
  window.addEventListener("keydown", () => { keyAt = performance.now(); }, true);
  document.addEventListener("pointerdown", () => { keyAt = -Infinity; }, true);

  function compute() {
    S.res = null;
    if (!S.from || !S.to) return;
    if (S.from.token === S.to.token) { S.res = { same: true }; return; }
    const r = getRouter().route(S.from, S.to);
    if (!r) { S.res = { none: true }; return; }
    // cumulative ground length, for the walker and the line drawing itself
    const n = r.pts.length / 2, cum = new Float64Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(r.pts[2 * i] - r.pts[2 * i - 2], r.pts[2 * i + 1] - r.pts[2 * i - 1]);
    r.cum = cum; r.total = cum[n - 1] || 0;
    r.min = walkMinutes(r.secs);
    S.res = r;
    scr = new Float32Array(r.pts.length);
    occ.res = null;
  }

  /** Directions from a place (a card's action), or, while one end is being chosen, that end. */
  function fromPlace(place, ctx) {
    const end = endOf(place);
    if (!end) { ui.toast("That place isn't on the map"); return; }
    if (ctx && ctx.cardId && ctx.cardId !== "directions") ui.closeCard(ctx.cardId);
    if (S.picking && S.h && S.h.open) { setEnd(S.picking, end); return; }
    if (S.pickH) { S.pickH.cancel(); S.pickH = null; }
    S.picking = null; S.prev = null; S.res = null;
    if (ui.setParam) ui.setParam("walk", null);     // the route that was shown is gone: so is its link
    // a reader who is on the map (they pressed locate) most likely wants to walk there from where they stand
    const me = meEnd();
    if (me) {
      S.from = me; S.to = end;
      openCard();
      compute();
      showRoute(true);
      return;
    }
    S.from = end; S.to = null;
    openCard();
    startPick("to");
  }
  /** the pick row's "From my location": now, or once locate.js has found the reader (its own prompt and toasts) */
  function useMe(which) {
    // (the end it replaces is kept with it, for a position that goes again before there is a route)
    const mine = () => Object.assign(meEnd(), { was: S[which] && !isMe(S[which]) ? S[which] : null });
    if (app.me) { setEnd(which, mine()); return; }
    if (!app.locate || !app.locate.available || S.asking) return;
    S.asking = true;
    render();
    app.locate.start({ glide: false }).then((me) => {
      S.asking = false;
      // (still choosing that end: the reader may have picked a place, or closed the card, meanwhile)
      if (me && S.picking === which && S.h && S.h.open) setEnd(which, mine());
      else render();
    });
  }

  function startPick(which) {
    // changing one end of a route: Esc (or Cancel) goes back to it
    if (!S.prev && S.from && S.to) S.prev = { from: S.from, to: S.to };
    S.picking = which;
    const other = which === "to" ? S.from : S.to;
    S.pickH = ui.pick({
      prompt: which === "to" ? `Walking from ${other ? (isMe(other) ? "where you are" : other.name) : "here"}: where to? Type a name, or pick a building on the map.` : `Walking to ${other ? (isMe(other) ? "where you are" : other.name) : "there"}: from where? Type a name, or pick a building on the map.`,
      onPick: (place) => {
        const end = endOf(place);
        if (!end) { ui.toast("Pick a building or a spot on the map"); return false; }
        setEnd(which, end);
        return true;
      },
      onCancel: () => cancelPick(),
    });
    render();
    say(which === "to" ? "Choose where to walk to: click a building on the map, or search by name." : "Choose where to walk from: click a building on the map, or search by name.");
  }
  function setEnd(which, end) {
    if (S.pickH) { S.pickH.cancel(); S.pickH = null; }
    S.picking = null;
    S[which] = end;
    const other = which === "to" ? "from" : "to";
    if (!S[other]) { startPick(other); return; }
    S.prev = null;
    compute();
    showRoute(true);
    // a place picked from the search list with the keyboard: the reader goes on in the card
    if (S.h && S.h.open && performance.now() - keyAt < 1000 && (document.activeElement === document.body || !document.activeElement)) S.h.titleEl.focus({ preventScroll: true });
  }
  function cancelPick() {
    S.pickH = null;
    S.picking = null;
    if (S.prev) { S.from = S.prev.from; S.to = S.prev.to; S.prev = null; compute(); showRoute(false, false); return; }
    clear();
  }
  function swap() {
    [S.from, S.to] = [S.to, S.from];
    if (S.prev) S.prev = { from: S.prev.to, to: S.prev.from };
    compute();
    if (S.picking) {
      // the end being chosen moves with the swap
      const which = S.picking === "to" ? "from" : "to", keep = S.prev;
      if (S.pickH) S.pickH.cancel();
      startPick(which);
      S.prev = keep;
      requestDraw();
      return;
    }
    showRoute(false, false);
  }
  function clear() {
    if (S.pickH) S.pickH.cancel();
    Object.assign(S, { from: null, to: null, picking: null, pickH: null, res: null, prev: null, asking: false });
    ui.setParam && ui.setParam("walk", null);
    if (S.h && S.h.open) { const h = S.h; S.h = null; h.close(); }
    S.h = null; S.els = null;
    requestDraw();
  }

  /** the route is in: update the card and the link, frame it, let the walker go */
  function showRoute(fly, walk = true) {
    render();
    const r = S.res;
    // (an end at "My location" is written as nothing: the link holds only the other end; both ends at one place are no
    // walk to send, by search, a click or a hand-written link alike)
    if (ui.setParam) ui.setParam("walk", r && !r.none && !r.same && (S.from.token || S.to.token) ? `${S.from.token}_${S.to.token}` : null);
    if (r && r.pts) {
      say(`${r.min} minute walk from ${spokenName(S.from)} to ${spokenName(S.to)}, ${spokenDistance(r.len)}.`);
      anim.t0 = -1; anim.pending = walk && !motionMQ.matches;
      anim.dur = clamp(1100 + r.total * 1.6, 1400, 3400);
      if (fly) frameRoute(false);
    } else if (r && r.same) say(`Both ends are ${S.from.name}.`);
    else if (r && r.none) say("No mapped path joins these two places.");
    requestDraw();
  }
  const spokenName = (e) => (isMe(e) ? "your location" : e.name);
  const spokenDistance = (m) => fmtDistance(m).replace(/ mi$/, " miles").replace(/ ft$/, " feet");

  // ---------------------------------------------------------------------------------------------- the card
  function openCard() {
    if (!S.h || !S.h.open) {
      S.els = buildBody();
      S.h = ui.card({ id: "directions", title: "Walking directions", subtitle: "", body: S.els.root, anchor: null, onClose: onCardClose });
    }
    render();
  }
  function onCardClose() {
    // closing the card (its ×, Esc, a swipe down) clears the route
    S.h = null;
    if (S.from || S.to) clear();
  }
  function buildBody() {
    const root = document.createElement("div");
    root.className = "wd";
    root.innerHTML =
      `<div class="wd-route"><ol class="wd-ends">` +
      `<li class="wd-end" data-end="from"><span class="wd-mk" aria-hidden="true"></span><button type="button" class="wd-endbtn"><span class="wd-lab">From</span><span class="wd-name"></span></button></li>` +
      `<li class="wd-end" data-end="to"><span class="wd-mk" aria-hidden="true"></span><button type="button" class="wd-endbtn"><span class="wd-lab">To</span><span class="wd-name"></span></button></li>` +
      `</ol><button type="button" class="wd-swap" aria-label="Swap start and destination" title="Swap">${SWAP_SVG}</button></div>` +
      `<div class="wd-pick"><p class="wd-hint"></p><div class="wd-row"><button type="button" class="wd-btn wd-me" hidden>${LOCATE_SVG}<span></span></button><button type="button" class="wd-btn wd-search">${SEARCH_SVG}Search by name</button><button type="button" class="wd-btn wd-quiet wd-cancel">Cancel</button></div></div>` +
      `<div class="wd-res" hidden><div class="wd-cc"><span class="wd-meter" aria-hidden="true">${"<i></i>".repeat(CLASS_BREAK)}</span><p class="wd-note"></p></div><p class="wd-fine"></p>` +
      `<div class="wd-acts"><button type="button" class="wd-btn wd-quiet wd-clear">Clear route</button></div></div>` +
      `<p class="wd-sr" role="status" aria-live="polite"></p>`;
    const q = (sel) => root.querySelector(sel);
    const els = {
      root, from: q('[data-end="from"]'), to: q('[data-end="to"]'), swap: q(".wd-swap"), pick: q(".wd-pick"), hint: q(".wd-hint"), me: q(".wd-me"),
      res: q(".wd-res"), cc: q(".wd-cc"), meter: [...root.querySelectorAll(".wd-meter i")], note: q(".wd-note"), fine: q(".wd-fine"), sr: q(".wd-sr"),
    };
    root.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const end = b.closest(".wd-end");
      if (end) {
        const which = end.dataset.end;
        // a second press on the end being chosen goes back to how it was
        if (S.picking === which) { if (S.pickH) S.pickH.cancel(); cancelPick(); return; }
        if (S.pickH) S.pickH.cancel();
        startPick(which);
        return;
      }
      if (b.classList.contains("wd-swap")) swap();
      else if (b.classList.contains("wd-me")) { if (S.picking) useMe(S.picking); }
      else if (b.classList.contains("wd-search")) ui.focusSearch();
      else if (b.classList.contains("wd-cancel")) { if (S.pickH) S.pickH.cancel(); cancelPick(); }
      else if (b.classList.contains("wd-clear")) clear();
    });
    return els;
  }
  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  function render() {
    const E = S.els, h = S.h;
    if (!E || !h || !h.open) return;
    for (const which of ["from", "to"]) {
      const li = E[which], end = S[which], on = S.picking === which;
      li.classList.toggle("wd-on", on);
      const label = on ? "Pick a place…" : end ? (isMe(end) && !app.me ? "Where you were" : end.name) : "—";
      setText(li.querySelector(".wd-name"), label);
      li.querySelector(".wd-endbtn").setAttribute("aria-label", `${which === "to" ? "To" : "From"}: ${on ? "choosing now. Press to cancel" : end ? `${isMe(end) ? (app.me ? "your location" : "where you were") : end.name}. Change` : "not set. Choose"}`);
    }
    E.swap.disabled = !(S.from || S.to);
    E.pick.hidden = !S.picking;
    // "From my location" while choosing an end (not when the other end is already the reader); without a position yet,
    // pressing it asks for one, as the locate button does
    const other = S.picking === "to" ? S.from : S.picking === "from" ? S.to : null;
    const offerMe = !!S.picking && !isMe(other) && canLocate();
    E.me.hidden = !offerMe;
    if (offerMe) {
      setText(E.me.lastChild, S.asking ? "Finding you…" : `${S.picking === "to" ? "To" : "From"} my location`);
      E.me.setAttribute("aria-busy", String(S.asking));
    }
    if (S.picking) setText(E.hint, phoneMQ.matches ? "Tap a building, a bus stop or a spot on the map, or search for it by name." : "Click a building, a bus stop or a spot on the map, or search for it by name.");
    const r = !S.picking ? S.res : null;
    E.res.hidden = !r;
    let title = "Walking directions", sub = S.picking === "to" ? "Where to?" : S.picking === "from" ? "From where?" : "";
    if (r && r.pts) {
      title = `${r.min} min walk`;
      sub = `${fmtDistance(r.len)} on foot`;
      const over = r.min > CLASS_BREAK, tight = !over && r.min > CLASS_BREAK - 3;
      E.cc.classList.toggle("over", over); E.cc.classList.toggle("tight", tight); E.cc.hidden = false;
      E.meter.forEach((m, i) => m.classList.toggle("on", i < r.min));
      E.note.innerHTML = over ? `More than a <b>${CLASS_BREAK}-minute</b> class change: leave early, or catch a bus.`
        : tight ? `Just makes a <b>${CLASS_BREAK}-minute</b> class change. No stopping for coffee.`
          : `Easy between classes: <b>${CLASS_BREAK - r.min} min</b> to spare in a ${CLASS_BREAK}-minute change.`;
      const fine = ["On mapped footpaths at an easy 3 mph"];
      if (r.stairs) fine.push("with steps on the way");
      const far = [[S.from, r.accA], [S.to, r.accB]].filter(([, a]) => a > 45);
      let text = fine.join(", ") + ".";
      for (const [end, a] of far) text += isMe(end) ? ` You are ${fmtDistance(a)} from the nearest mapped path.` : ` The last ${fmtDistance(a)} to ${end.name} are off the mapped paths.`;
      // where the reader is comes from their phone, give or take its accuracy; a route that has stopped following says so
      const me = isMe(S.from) ? S.from : isMe(S.to) ? S.to : null;
      if (me && !app.me) text += " Location is off, so this is from where you were.";
      else if (me) text += ` It follows you as you walk${me.acc > 25 ? `; your position is good to about ${fmtDistance(me.acc)}` : ""}.`;
      setText(E.fine, text);
      E.fine.hidden = false;
    } else if (r && r.same) {
      title = "Already there";
      sub = "";
      E.cc.hidden = true;
      setText(E.fine, `Both ends are ${S.from.name}. Change one of them to see a walk.`);
    } else if (r && r.none) {
      title = "No walking route";
      sub = "";
      E.cc.hidden = true;
      setText(E.fine, "No mapped footpath joins these two places. Try a building nearby.");
    }
    h.update({ title, subtitle: sub });
  }
  function say(text) { if (S.els) { S.els.sr.textContent = ""; setTimeout(() => { if (S.els) S.els.sr.textContent = text; }, 60); } }

  // ---------------------------------------------------------------------------------------------- framing
  /** the part of the map that the bar, the buttons and the card leave open (CSS px) */
  function freeArea() {
    const cr = app.canvas.getBoundingClientRect();
    const bar = document.getElementById("bar"), btns = document.getElementById("map-btns");
    const br = bar && bar.getBoundingClientRect(), bt = btns && btns.getBoundingClientRect();
    let x0 = 16, y0 = Math.max(16, br && br.height ? br.bottom - cr.top + 14 : 70), x1 = view.w - (bt && bt.width ? Math.max(16, cr.right - bt.left + 12) : 16), y1 = view.h - 44;
    const el = S.h && S.h.open ? S.h.el : null;
    if (el) {
      if (phoneMQ.matches) y1 = Math.min(y1, view.h - el.offsetHeight - 14);
      else { const r = el.getBoundingClientRect(); if (r.width) x0 = Math.max(x0, r.right - cr.left + 24); }
    }
    if (x1 - x0 < 120) { x0 = 16; x1 = view.w - 16; }
    if (y1 - y0 < 120) { y0 = 16; y1 = view.h - 16; }
    return [x0, y0, x1, y1];
  }
  /** glide so the whole route shows in the open part of the map (when it doesn't already, or is too small to read) */
  function frameRoute(force, instant = false) {
    const r = S.res;
    if (!r || !r.pts) return;
    const [fx0, fy0, fx1, fy1] = freeArea();
    const o = geo.ROTS[view.rot], SIN = geo.SIN_T, p = r.pts;
    let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity, inside = true;
    for (let i = 0; i < p.length; i += 2) {
      const X = p[i] * o.R[0] + p[i + 1] * o.R[1], Y = -(p[i] * o.D[0] + p[i + 1] * o.D[1]) * SIN;
      if (X < X0) X0 = X; if (X > X1) X1 = X; if (Y < Y0) Y0 = Y; if (Y > Y1) Y1 = Y;
      const px = (X - view.X) * view.s + view.w / 2, py = (Y - view.Y) * view.s + view.h / 2;
      if (px < fx0 || px > fx1 || py < fy0 + 26 || py > fy1) inside = false;
    }
    const small = Math.max(X1 - X0, Y1 - Y0) * view.s < 70;
    if (!force && inside && !small) return;
    // room above the end marks (a pin stands ~26 px tall)
    const aw = Math.max(60, fx1 - fx0 - 40), ah = Math.max(60, fy1 - fy0 - 40 - 26);
    const s = clamp(Math.min(aw / Math.max(1, X1 - X0), ah / Math.max(1, Y1 - Y0)), view.minS, 4.5);
    const cx = (fx0 + fx1) / 2, cy = (fy0 + 26 + fy1) / 2;
    const VX = (X0 + X1) / 2 - (cx - view.w / 2) / s, VY = (Y0 + Y1) / 2 - (cy - view.h / 2) / s;
    const [gx, gy] = geo.unproj(VX, VY, view.rot, 0);
    view.flyTo({ x: gx, y: gy }, { s, instant, duration: instant ? undefined : 900 });
  }

  // ---------------------------------------------------------------------------------------------- hooks into the UI
  ui.addPlaceAction({
    id: "directions", label: "Directions", icon: "walk", run: fromPlace,
    get title() { return app.me ? "Walking directions here from where you are" : "Walking directions from here"; },
  });

  // ---------------------------------------------------------------------------------------------- following the reader
  // A route from (or to) "My location" follows app.me: worked out again only once the reader has moved REROUTE_M from
  // where it was last worked out (a phone's fixes wander by a few metres), quietly (no glide, no walker; spoken only when
  // the minutes change). Location switched off keeps the route, from where they were, until they change that end.
  app.on("me", (me) => {
    const which = isMe(S.from) ? "from" : isMe(S.to) ? "to" : null;
    // gone before there was a route (a cached fix, then the browser said no): no "where you were" to walk from, so that
    // end goes back to what it was and is chosen again
    if (which && !me && !(S.res && S.res.pts) && S.h && S.h.open) {
      if (S.pickH) { S.pickH.cancel(); S.pickH = null; }
      S[which] = S[which].was || null; S.res = null;
      startPick(which);
      requestDraw();
      return;
    }
    if (!which || !me) { render(); requestDraw(); return; }
    const e = S[which];
    e.acc = me.accuracy || 0;
    if (Math.hypot(me.x - e.x, me.y - e.y) < REROUTE_M) { render(); return; }
    e.x = me.x; e.y = me.y;
    const other = S[which === "from" ? "to" : "from"];
    if (!other || S.picking) { render(); requestDraw(); return; }
    const was = S.res && S.res.pts ? S.res.min : null;
    compute();
    anim.pending = false;
    render();
    if (S.res && S.res.pts && S.res.min !== was) say(`Now ${S.res.min} minute${S.res.min === 1 ? "" : "s"} on foot.`);
    requestDraw();
  });

  // ---------------------------------------------------------------------------------------------- drawing
  // night as the sky layer sees it (with "Real sky & weather" off the map is in daylight)
  const nightLevel = () => { if (!app.layerEnabled("sky")) return 0; const w = app.weather; return w && Number.isFinite(w.night) ? clamp(w.night, 0, 1) : 0; };
  let scr = new Float32Array(0);                       // the route in CSS px, this frame
  const occ = { res: null, rot: -1, bld: [], tree: [] };  // what stands in front of it, per rotation
  const OC = { c: null, g: null, bb: [0, 0, 0, 0] };
  let styleVer = 0;
  app.on("style", () => { styleVer++; });
  const EMPTY = [], DOTS = [0.01, 9];
  const CAM = { k: 1, lod: 1, ox: 0, oy: 0 };
  const K = { X: NaN, Y: 0, s: 0, rot: 0, W: 0, H: 0, dpr: 0, col: -1, style: -1, prog: -1, res: null };
  const P = [0, 0];
  const g2s = (x, y, z) => {
    const o = geo.ROTS[view.rot];
    const X = x * o.R[0] + y * o.R[1], Y = -((x * o.D[0] + y * o.D[1]) * geo.SIN_T + (z || 0) * geo.COS_T);
    P[0] = (X - view.X) * view.s + view.w / 2; P[1] = (Y - view.Y) * view.s + view.h / 2;
    return P;
  };

  function requestDraw() { app.requestRender("directions"); }

  /** buildings (and tree crowns) that stand in front of the route somewhere, back to front, for the turn r */
  function occludersFor(r) {
    const res = S.res;
    if (occ.res === res && occ.rot === r) return occ;
    occ.res = res; occ.rot = r; occ.bld = []; occ.tree = [];
    const sc = app.scene, o = geo.ROTS[r], SIN = geo.SIN_T, p = res.pts, M = 1.6, nB = sc.B, nT = sc.T;
    const bld = new Set(), tree = new Set();
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2], ay = p[i - 1], bx = p[i], by = p[i + 1];
      const pieces = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 5));
      for (let q = 0; q < pieces; q++) {
        const x0 = ax + ((bx - ax) * q) / pieces, y0 = ay + ((by - ay) * q) / pieces;
        const x1 = ax + ((bx - ax) * (q + 1)) / pieces, y1 = ay + ((by - ay) * (q + 1)) / pieces;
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
    const rank = sc.forRot(r).rank;
    occ.bld = [...bld].sort((a, b) => rank[a] - rank[b]);
    occ.tree = [...tree].sort((a, b) => rank[a] - rank[b]);
    return occ;
  }

  // colours, day → night (the line sits above the night tint: lighter scarlet on a dark rim after dark)
  const C = { key: -1, rim: "", bead: "", band: "", thread: "", walker: "", walkerRim: "" };
  function colours(night) {
    const k = Math.round(night * 8) / 8;
    if (C.key === k) return C;
    C.key = k;
    const mix = (a, b) => `rgba(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(",")})`;
    C.rim = mix([251, 248, 241, 0.95], [30, 27, 36, 0.9]);
    C.bead = mix([179, 32, 42, 1], [242, 120, 126, 1]);
    C.band = mix([251, 248, 241, 0.5], [24, 22, 34, 0.35]);
    C.thread = mix([179, 32, 42, 0.5], [242, 120, 126, 0.55]);
    C.walker = mix([42, 38, 34, 1], [251, 248, 241, 1]);
    C.walkerRim = mix([251, 248, 241, 1], [30, 27, 36, 1]);
    return C;
  }
  // bead sizes by zoom: smaller far out, a little larger at street level
  const beadScale = () => clamp(0.82 + 0.1 * Math.log2(Math.max(0.05, view.s)), 0.62, 1.12);

  /** the route projected to CSS px; returns the index of the last whole point drawn and the point the line reaches */
  const tip = [0, 0];
  function project(upto) {
    const r = S.res, p = r.pts, n = p.length / 2, o = geo.ROTS[view.rot], SIN = geo.SIN_T, s = view.s, hw = view.w / 2, hh = view.h / 2;
    for (let i = 0; i < n; i++) {
      scr[2 * i] = (p[2 * i] * o.R[0] + p[2 * i + 1] * o.R[1] - view.X) * s + hw;
      scr[2 * i + 1] = (-(p[2 * i] * o.D[0] + p[2 * i + 1] * o.D[1]) * SIN - view.Y) * s + hh;
    }
    if (upto >= r.total) { tip[0] = scr[2 * n - 2]; tip[1] = scr[2 * n - 1]; return n - 1; }
    const L = Math.max(0, upto), cum = r.cum;
    let k = 0;
    while (k < n - 2 && cum[k + 1] < L) k++;
    const seg = cum[k + 1] - cum[k], t = seg > 0 ? (L - cum[k]) / seg : 0;
    tip[0] = scr[2 * k] + (scr[2 * k + 2] - scr[2 * k]) * t;
    tip[1] = scr[2 * k + 1] + (scr[2 * k + 3] - scr[2 * k + 1]) * t;
    return k;
  }
  function trace(g, k) {
    g.beginPath();
    g.moveTo(scr[0], scr[1]);
    for (let i = 1; i <= k; i++) g.lineTo(scr[2 * i], scr[2 * i + 1]);
    g.lineTo(tip[0], tip[1]);
  }

  // the beads, composed with what stands in front of them rubbed out
  function compose(ctx, k, col, sc) {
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
    // the box of what is drawn, device px (the line's points and its tip, padded by the beads)
    let x0 = tip[0], y0 = tip[1], x1 = tip[0], y1 = tip[1];
    for (let i = 0; i <= k; i++) { const x = scr[2 * i], y = scr[2 * i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const pad = 12;
    bb[0] = clamp(Math.floor((x0 - pad) * d), 0, W); bb[1] = clamp(Math.floor((y0 - pad) * d), 0, H);
    bb[2] = clamp(Math.ceil((x1 + pad) * d), 0, W); bb[3] = clamp(Math.ceil((y1 + pad) * d), 0, H);
    if (bb[2] <= bb[0] || bb[3] <= bb[1]) return;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.lineJoin = "round"; g.lineCap = "round";
    trace(g, k);
    g.setLineDash(EMPTY);
    g.strokeStyle = col.band; g.lineWidth = 9 * sc; g.stroke();
    DOTS[1] = 9 * sc;
    g.setLineDash(DOTS);
    g.lineDashOffset = 0;
    g.strokeStyle = col.rim; g.lineWidth = 7.4 * sc; g.stroke();
    g.strokeStyle = col.bead; g.lineWidth = 4.6 * sc; g.stroke();
    g.setLineDash(EMPTY);
    // whatever stands in front rubs the beads out: buildings wholly, tree crowns by half
    if (view.s * d >= 0.8) {
      const o = occludersFor(view.rot);
      if (o.bld.length || o.tree.length) {
        const cam = CAM;
        cam.k = view.s * d; cam.lod = Math.pow(2, app.tiles.levelFor(view));
        cam.ox = Math.round((view.X * view.s - view.w / 2) * d); cam.oy = Math.round((view.Y * view.s - view.h / 2) * d);
        g.save();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.beginPath(); g.rect(bb[0], bb[1], bb[2] - bb[0], bb[3] - bb[1]); g.clip();
        g.globalCompositeOperation = "destination-out";
        if (o.bld.length) app.renderer.drawObjects(g, view.rot, cam, o.bld, app.tileStyle);
        g.globalAlpha = 0.55;
        if (o.tree.length) app.renderer.drawObjects(g, view.rot, cam, o.tree, app.tileStyle);
        g.restore();
      }
    }
  }

  // is a ground point hidden behind a building? (its mark is then drawn faded, as seen through it)
  const markBox = [0, 0, 0, 0];
  function hidden(x, y, px, py) {
    if (view.s * view.dpr < 0.8) return false;
    markBox[0] = px - 3; markBox[1] = py - 3; markBox[2] = px + 3; markBox[3] = py + 3;
    return app.inFront(x, y, markBox, 0.5, { buildingsOnly: true }).length > 0;
  }
  const hid = { a: false, b: false };
  function drawMarks(ctx, col, sc, walkerAt) {
    const r = S.res;
    // the start: a ring; the end: a pin
    let ax, ay, bx, by;
    if (r && r.pts) {
      const n = r.pts.length / 2;
      ax = scr[0]; ay = scr[1]; bx = scr[2 * n - 2]; by = scr[2 * n - 1];
      if (walkerAt < 1) { bx = NaN; }
    } else {
      // one end chosen (or both, with no line between them): marks on the ends themselves
      if (S.from) { g2s(S.from.x, S.from.y, S.from.kind === "building" ? S.from.z : 0); ax = P[0]; ay = P[1]; }
      if (S.to) { g2s(S.to.x, S.to.y, S.to.kind === "building" ? S.to.z : 0); bx = P[0]; by = P[1]; }
    }
    if (Number.isFinite(ax)) {
      ctx.globalAlpha = r && r.pts && hid.a ? 0.5 : 1;
      ctx.beginPath(); ctx.ellipse(ax + 0.5, ay + 1.5, 7 * sc, 2.8 * sc, 0, 0, Math.PI * 2); ctx.fillStyle = "rgba(40, 28, 18, .25)"; ctx.fill();
      ctx.beginPath(); ctx.arc(ax, ay, 6.2 * sc, 0, Math.PI * 2); ctx.fillStyle = "#fbf8f1"; ctx.fill();
      ctx.lineWidth = 2.6 * sc; ctx.strokeStyle = col.bead; ctx.stroke();
      ctx.beginPath(); ctx.arc(ax, ay, 2.3 * sc, 0, Math.PI * 2); ctx.fillStyle = col.bead; ctx.fill();
    }
    if (Number.isFinite(bx)) {
      ctx.globalAlpha = r && r.pts && hid.b ? 0.5 : 1;
      const k = Math.max(0.85, sc);
      ctx.beginPath(); ctx.ellipse(bx + 1, by, 6.5 * k, 2.6 * k, 0, 0, Math.PI * 2); ctx.fillStyle = "rgba(40, 28, 18, .28)"; ctx.fill();
      const cy = by - 17 * k, R = 7.5 * k, a = Math.acos(7.5 / 17);
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.arc(bx, cy, R, Math.PI / 2 + a, Math.PI / 2 - a + Math.PI * 2, false); ctx.closePath();
      ctx.fillStyle = col.bead; ctx.fill();
      ctx.lineWidth = 1.6; ctx.strokeStyle = "#fbf8f1"; ctx.stroke();
      ctx.beginPath(); ctx.arc(bx, cy, 2.8 * k, 0, Math.PI * 2); ctx.fillStyle = "#fbf8f1"; ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // a picture of the map (share.js sets app.snapshot) never shows where the reader is: a route from or to "My location"
  // starts (or ends) on them, so it is left out of the picture whole, as locate.js leaves out their dot
  const meHidden = () => !!app.snapshot && (isMe(S.from) || isMe(S.to));
  let wantFps = 0, lastProg = 1;
  app.addLayer({
    id: "directions", z: 84.5,
    fps: () => wantFps,
    draw(ctx, f) {
      wantFps = 0;
      const r = S.res, night = nightLevel(), col = colours(night), sc = beadScale();
      lastProg = 1;
      if (!r || !r.pts || meHidden()) return;
      // the walk starts once the view has settled (a glide to frame the route comes first)
      let prog = 1;
      if (anim.pending) {
        if (view.anim) { prog = 0; wantFps = 0; }
        else {
          if (anim.t0 < 0) anim.t0 = f.t;
          const t = (f.t - anim.t0) / anim.dur;
          if (t >= 1) anim.pending = false;
          else { prog = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; wantFps = 60; }
        }
      }
      const k = project(prog * r.total);
      // the thread shows through whatever hides the beads
      ctx.lineJoin = "round"; ctx.lineCap = "round";
      trace(ctx, k);
      ctx.strokeStyle = col.thread; ctx.lineWidth = 1.6 * sc; ctx.stroke();
      // beads: composed once per still view (and while anything moves, every frame)
      const cw = app.canvas.width, ch = app.canvas.height;
      if (K.X !== view.X || K.Y !== view.Y || K.s !== view.s || K.rot !== view.rot || K.W !== cw || K.H !== ch || K.dpr !== view.dpr ||
        K.col !== col.key || K.style !== styleVer || K.prog !== prog || K.res !== r) {
        compose(ctx, k, col, sc);
        const p = r.pts, n = p.length / 2;
        hid.a = hidden(p[0], p[1], scr[0], scr[1]);
        hid.b = hidden(p[2 * n - 2], p[2 * n - 1], scr[2 * n - 2], scr[2 * n - 1]);
        K.X = view.X; K.Y = view.Y; K.s = view.s; K.rot = view.rot; K.W = cw; K.H = ch; K.dpr = view.dpr; K.col = col.key; K.style = styleVer; K.prog = prog; K.res = r;
      }
      const bb = OC.bb, w = bb[2] - bb[0], h = bb[3] - bb[1];
      if (w > 0 && h > 0) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(OC.c, bb[0], bb[1], w, h, bb[0], bb[1], w, h);
        ctx.restore();
      }
      lastProg = prog;
      // the walker
      if (prog > 0 && prog < 1) {
        const x = tip[0], y = tip[1], bob = Math.sin(f.t / 70) * 0.8;
        ctx.beginPath(); ctx.ellipse(x, y + 1.5, 4.5, 1.8, 0, 0, Math.PI * 2); ctx.fillStyle = "rgba(40, 28, 18, .3)"; ctx.fill();
        ctx.beginPath(); ctx.arc(x, y - 3 + bob, 4.4, 0, Math.PI * 2); ctx.fillStyle = col.walker; ctx.fill();
        ctx.lineWidth = 1.8; ctx.strokeStyle = col.walkerRim; ctx.stroke();
      }
    },
  });
  // the start and end marks stand over the labels, as the search pin does
  app.addLayer({
    id: "directions-marks", z: 95,
    draw(ctx) {
      if ((!S.from && !S.to) || meHidden()) return;
      const r = S.res;
      if (r && r.pts && scr.length !== r.pts.length) return;
      drawMarks(ctx, colours(nightLevel()), beadScale(), r && r.pts ? lastProg : 1);
    },
  });
  app.on("rotate", () => { K.X = NaN; });

  // for tests and the console
  app.directions = {
    get state() { return { from: S.from && S.from.name, to: S.to && S.to.name, picking: S.picking, fromMe: isMe(S.from), toMe: isMe(S.to), res: S.res && (S.res.pts ? { min: S.res.min, len: Math.round(S.res.len), secs: Math.round(S.res.secs), stairs: S.res.stairs, accA: S.res.accA, accB: S.res.accB } : S.res) }; },
    get router() { return getRouter(); },
    get ready() { return !!router; },      // is the walk graph built? (else "walk-ready" comes when it is)
    /** the walk between two ends { x, y, rings? } (ui.js: the nearest bus stops) → { secs, min, len } | null */
    walk(a, b) { const r = getRouter().route(a, b); return r ? { secs: r.secs, min: walkMinutes(r.secs), len: r.len } : null; },
    me: () => useMe(S.picking || "from"),
    from(place) { fromPlace(place); },
    building(nameOrIndex) { const i = typeof nameOrIndex === "number" ? nameOrIndex : B.findIndex((b) => b && b.n === nameOrIndex); return i >= 0 && ui.buildingPlace ? ui.buildingPlace(i) : null; },
    pick(place) { if (S.picking) { const e = endOf(place); if (e) setEnd(S.picking, e); } },
    swap, clear, frame: () => frameRoute(true),
    occluders: () => (S.res && S.res.pts ? { bld: occludersFor(view.rot).bld.length, tree: occ.tree.length } : null),
  };

  // the link: ?walk=<from>_<to> (restored once the map can name both ends; a bus stop waits for the bus data)
  const wanted = app.params.get("walk");
  if (wanted) {
    // a view in the link (?at= or #lat,lon,m) is kept; otherwise the route is framed. The address as it was loaded: ui.js
    // may already have written the opening view into the hash.
    let loaded = location;
    try { const nav = performance.getEntriesByType("navigation")[0]; if (nav && nav.name) loaded = new URL(nav.name); } catch { /* keep location */ }
    const viewGiven = !!app.params.get("at") || /^-?\d+\.\d+,-?\d+\.\d+,/.test(loaded.hash.slice(1));
    let tries = 0;
    const restore = () => {
      const [a = "", b = ""] = wanted.split("_");
      const A = a ? parseEnd(a) : null, Bn = b ? parseEnd(b) : null;
      if ((A === undefined || Bn === undefined) && tries++ < 1) { app.on("transit", once); return; }
      // a route that started (or ended) at someone's "My location": the link holds only the other end. It opens with
      // that end set and this one waiting to be chosen, "From my location" among the ways to choose it (it asks only
      // when pressed)
      const blank = !a && Bn ? "from" : !b && A ? "to" : null;
      if (blank) {
        const end = blank === "from" ? Bn : A;
        S[blank === "from" ? "to" : "from"] = end;
        openCard();
        startPick(blank);
        if (!viewGiven) view.flyTo({ x: end.x, y: end.y }, { m: app.mobile ? 420 : 700, instant: true });
        return;
      }
      if (!A || !Bn) { ui.setParam && ui.setParam("walk", null); ui.toast("That walking route isn't on the map any more"); return; }
      S.from = A; S.to = Bn;
      openCard();
      compute();
      showRoute(false);
      if (S.res && S.res.pts) frameRoute(!viewGiven, true);
    };
    let done = false;
    const once = () => { if (done) return; done = true; app.off && app.off("transit", once); restore(); };
    restore();
  }

}
