// "Show me something": the map's life, found through search.
//
// The map is full of small simulated scenes (squirrels, ducks, pickup games, delivery robots, curios, snow days, the
// lake lights…) that are worked out only near the view and drawn only zoomed in, so a visitor who never zooms in never
// meets them. Each whimsy module therefore registers a finder (layers/life.js addFinder; ARCHITECTURE.md, "Finding
// life") that says where its scenes are now, anywhere on the map, from the same hashes and schedules that decide what it
// draws. This module asks them, on demand only:
//
// - Under an empty search box, a third row: "Show me something" and a chip for each kind of thing that is out right now
//   (worked out a finder at a time after the panel opens, so it never holds the box up). A chip goes to the best of its
//   kind (rare, then near the middle of the view).
// - Typed, the same words find them ("squirrel", "frisbee", "lights"…) as results that say what and where.
// - "Show me something" (the chip, the S key, the first-visit tip) picks one: never what it just showed, favouring the
//   rare, the seasonal and the near over what is always about.
// - Choosing one glides there (jumps with reduced motion), zoomed in far enough that the thing is simulated and plainly
//   drawn, then opens the thing's own card when it has one, or rings the spot for a moment and says what it is.
// - Buses, aircraft, today's events and a game day have APIs of their own (app.transit, app.planes, app.events): their
//   finders are here, and their own search providers already answer their words, so typing finds them as before.
//
// Nothing here runs per frame: the mark layer asks for frames only while its ring shows.
import { addFinder } from "../layers/life.js";

const STORE = "smallosu.";
const TIP_KEY = "seekTip";
const CACHE_MS = 8000;       // a finder's answer is reused this long (or until the clock, a switch, the sky or the style changes)
const MAX_CHIPS = 6;
const MARK_MS = 2600;
const OVAL = { lat: 39.9995, lon: -83.0148 };

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const store = {
  get(k, d) { try { const v = localStorage.getItem(STORE + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(STORE + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

export function init(app) {
  const ui = app.ui, { view, geo, data } = app;
  if (!ui || !view || !geo || !data) return;
  const W = (app.whimsy = app.whimsy || {});
  W.finders = W.finders || [];
  W.addFinder = (f) => addFinder(app, f);
  const reduceMQ = matchMedia("(prefers-reduced-motion: reduce)");
  const world = data.world;
  injectStyle();
  injectIcon();

  // ============================================================================================== the live layers' finders
  const lat2xy = (lat, lon) => geo.toXY(lat, lon);
  const onSlab = (x, y, m = 0) => world && x > world.x0 + m && x < world.x1 - m && y > world.y0 + m && y < world.y1 - m;
  addFinder(app, {
    id: "buses", label: "A bus", layers: ["buses"], rarity: 0.05, words: [],
    find() {
      const T = app.transit;
      if (!T || !Array.isArray(T.vehicles)) return [];
      const out = [];
      for (const v of T.vehicles) {
        if (!v || !Number.isFinite(v.lat) || !Number.isFinite(v.lon)) continue;
        const [x, y] = lat2xy(v.lat, v.lon);
        if (!onSlab(x, y, 150)) continue;
        const r = (T.routes || []).find((q) => q.code === v.routeCode);
        out.push({ x, y, z: 3, key: `bus${v.id}`, title: "A bus", what: `${r ? r.name : "Route " + v.routeCode}${v.destination ? " to " + v.destination : ""}`, where: "",
          scale: 3.2, open: () => !!T.openVehicle(v.id, { fly: false }) });
      }
      return out;
    },
  });
  addFinder(app, {
    id: "planes", label: "A plane overhead", layers: ["planes"], rarity: 0.25, words: [],
    find() {
      const P = app.planes;
      if (!P) return [];
      return P.list.filter((p) => p.alpha > 0.5 && Number.isFinite(p.x) && onSlab(p.x, p.y, 300)).map((p) => ({
        x: p.x, y: p.y, z: p.zc || 0, key: `plane${p.hex}`, title: p.flight ? `Flight ${String(p.flight).trim()}` : "An aircraft",
        what: [p.type, Number.isFinite(p.alt) ? `${Math.round(p.alt).toLocaleString("en-US")} ft up` : ""].filter(Boolean).join(", "), where: "overhead",
        go: () => P.open(p.hex),
      }));
    },
  });
  const MIN = 60000;
  addFinder(app, {
    id: "events", label: "An event today", layers: ["events"], rarity: 0.15, words: [],
    find() {
      const E = app.events;
      if (!E) return [];
      const now = app.now().getTime(), day = dayOf(now), out = [];
      for (const e of E.list) {
        const s = +new Date(e.start), end = e.end ? +new Date(e.end) : s + 60 * MIN;
        if (!e.place || !Number.isFinite(s) || end < now || dayOf(s) !== day) continue;
        const p = E.geocode(e.place);
        if (!p || !onSlab(p.x, p.y)) continue;
        out.push({ x: p.x, y: p.y, z: 10, key: `ev${e.id}`, title: e.title, what: s <= now ? "on now" : `at ${hm(s)}`, where: `at ${e.place}`, weight: s <= now ? 2 : 1,
          go: () => E.openEvent(e.id) });
        if (out.length >= 12) break;
      }
      return out;
    },
  });
  addFinder(app, {
    id: "gameday", label: "Game day", layers: ["gameday"], rarity: 0.9, words: [],
    find() {
      const E = app.events;
      if (!E) return [];
      const out = [];
      for (const g of E.games) {
        if (g.state !== "in" && !(g.state === "pre" && dayOf(+new Date(g.date)) === dayOf(app.now().getTime()))) continue;
        const p = E.geocode(g.venue === "stadium" ? "Ohio Stadium" : "Schottenstein Center");
        if (!p) continue;
        out.push({ x: p.x, y: p.y, z: 20, key: `game${g.id}`, title: g.title, what: g.state === "in" ? "being played now" : `today at ${hm(+new Date(g.date))}`, where: "", rare: true,
          go: () => E.openGame(g.id) });
      }
      return out;
    },
  });

  // ============================================================================================== where, in words
  // the smallest named lawn, park, plaza or water a point is in (or beside, for water), else the nearest named building,
  // else the street: "on the Oval", "by Mirror Lake", "by Orton Hall", "on Neil Avenue"
  let named = null;
  function namedAreas() {
    if (named) return named;
    named = [];
    for (const a of data.areas || []) {
      if (!a || !a.n || !a.p || !a.p[0] || !/^(park|grass|water|plaza|meadow|garden|pitch)$/.test(a.k)) continue;
      const f = a.p[0];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < f.length; k += 2) { x0 = Math.min(x0, f[k]); x1 = Math.max(x1, f[k]); y0 = Math.min(y0, f[k + 1]); y1 = Math.max(y1, f[k + 1]); }
      named.push({ a, bb: [x0, y0, x1, y1], A: (x1 - x0) * (y1 - y0) });
    }
    return named;
  }
  const B = data.buildings || [];
  let bCentres = null;
  function whereOf(x, y) {
    let best = null;
    for (const r of namedAreas()) {
      const m = r.a.k === "water" ? 20 : 0;
      if (x < r.bb[0] - m || x > r.bb[2] + m || y < r.bb[1] - m || y > r.bb[3] + m || (best && r.A >= best.A)) continue;
      const inside = inRing(r.a.p[0], x, y);
      if (inside || r.a.k === "water") best = { ...r, inside };
    }
    if (best) {
      const n = best.a.n.replace(/^The /, "the ");
      return best.a.k === "water" ? (best.inside ? `on ${n}` : `by ${n}`) : `on ${n}`;
    }
    if (!bCentres) {
      bCentres = [];
      for (let i = 0; i < B.length; i++) {
        const b = B[i];
        if (!b || !b.n || (b.part && !b.hidden) || !b.p || !b.p[0]) continue;
        const f = b.p[0];
        let cx = 0, cy = 0;
        for (let k = 0; k < f.length; k += 2) { cx += f[k]; cy += f[k + 1]; }
        bCentres.push(cx / (f.length / 2), cy / (f.length / 2), i);
      }
    }
    let bd = 400, bn = "";
    for (let k = 0; k < bCentres.length; k += 3) {
      const d = Math.hypot(bCentres[k] - x, bCentres[k + 1] - y);
      if (d < bd) { bd = d; bn = B[bCentres[k + 2]].n; }
    }
    if (bn && bd < 110) return `by ${bn}`;
    const st = ui.streetNear ? ui.streetNear(x, y) : "";
    return st ? `on ${st}` : bn ? `near ${bn}` : "";
  }

  // ============================================================================================== asking the finders
  const cache = new Map();          // finder id → { at, items }
  const failedOnce = new Set();
  const timing = {};
  const clear = () => cache.clear();
  for (const ev of ["clock", "layers", "weather", "style", "calendar"]) app.on(ev, clear);
  const layersOn = (f) => !Array.isArray(f.layers) || f.layers.every((id) => app.layerEnabled(id));
  const nearNow = () => { const [x, y] = view.centreGround(); return { x, y }; };
  function run(f, near, fresh) {
    const c = cache.get(f.id);
    if (!fresh && c && performance.now() - c.at < CACHE_MS) return c.items;
    let items = [];
    if (layersOn(f)) {
      const t0 = performance.now();
      try {
        const r = f.find(near);
        if (Array.isArray(r)) items = r.filter((it) => it && Number.isFinite(it.x) && Number.isFinite(it.y));
      } catch (e) { if (!failedOnce.has(f.id)) { failedOnce.add(f.id); console.warn(`[seek] finder ${f.id}`, e); } }
      timing[f.id] = +(performance.now() - t0).toFixed(1);
    }
    for (const it of items) {
      it.finder = f;
      it.title = it.title || f.label;
      if (it.sub == null) it.sub = [it.what, it.where == null ? whereOf(it.x, it.y) : it.where].filter(Boolean).join(" ");
    }
    cache.set(f.id, { at: performance.now(), items });
    return items;
  }
  // how much an item is worth showing: the finder's rarity, a rare moment, its own weight, and how near it is
  const worth = (it, near) => (0.25 + (it.finder.rarity || 0) + (it.rare ? 0.4 : 0)) * (1 + 0.15 * Math.min(3, it.weight || 1)) *
    (0.35 + Math.exp(-Math.hypot(it.x - near.x, it.y - near.y) / 900));
  const byNear = (near) => (a, b) => Math.hypot(a.x - near.x, a.y - near.y) / (1 + 0.3 * (a.weight || 1)) - Math.hypot(b.x - near.x, b.y - near.y) / (1 + 0.3 * (b.weight || 1));

  // ---------------------------------------------------------------- the row under an empty box
  // Worked out a finder at a time (a timer between each) after the panel opens; the row shows "Show me something" at
  // once and its chips as they come.
  let rowState = { at: -1e9, chips: [], busy: false, gen: 0 };
  function chipsFrom(groups, near) {
    const out = [], labels = new Set(), perGroup = {};
    groups.sort((a, b) => b.score - a.score);
    for (const g of groups) {
      if (out.length >= MAX_CHIPS) break;
      const f = g.f, grp = f.group || f.id;
      if (labels.has(f.label) || (perGroup[grp] || 0) >= (f.group ? 2 : 1)) continue;
      labels.add(f.label); perGroup[grp] = (perGroup[grp] || 0) + 1;
      out.push(f);
    }
    return out;
  }
  async function computeRow() {
    if (rowState.busy) return;
    rowState.busy = true;
    const gen = ++rowState.gen, near = nearNow(), groups = [];
    try {
      for (const f of W.finders) {
        const items = run(f, near);
        if (items.length) {
          let best = 0;
          for (const it of items) best = Math.max(best, worth(it, near));
          groups.push({ f, score: best });
        }
        await new Promise((r) => setTimeout(r, 0));
        if (gen !== rowState.gen) return;
      }
      rowState.chips = chipsFrom(groups, near);
      rowState.at = performance.now();
      patchRow();
    } finally { rowState.busy = false; }
  }
  const rowFresh = () => performance.now() - rowState.at < CACHE_MS;
  function rowInner() {
    const any = `<button type="button" class="chip-btn seek-any" data-row="seek" data-act="any" title="Show me something (S)">${icon("paw")}<span>Show me something</span><kbd class="seek-kbd" aria-hidden="true">S</kbd></button>`;
    const chips = rowFresh() ? rowState.chips.map((f) => `<button type="button" class="chip-btn seek-chip" data-row="seek" data-act="f:${esc(f.id)}">${esc(f.label)}</button>`).join("") : "";
    return any + chips + (rowFresh() ? "" : `<span class="seek-wait" aria-hidden="true">Looking round…</span>`);
  }
  function patchRow() {
    const el = document.querySelector("#search-hint .seek-row");
    if (!el) return;
    const had = document.activeElement && el.contains(document.activeElement) ? document.activeElement.dataset.act : null;
    el.innerHTML = rowInner();
    if (had) { const b = el.querySelector(`[data-act="${had}"]`); if (b) b.focus({ preventScroll: true }); }
  }
  ui.addSearchRow({
    id: "seek",
    html() {
      if (!rowFresh()) setTimeout(computeRow, 0);
      return `<div class="seek-block"><p class="res-hint seek-head"><span class="seek-dot" aria-hidden="true"></span>Out on the map right now</p>` +
        `<div class="res-try seek-row">${rowInner()}</div></div>`;
    },
    act(name) {
      if (name === "any") return showSomething();
      const f = W.finders.find((q) => `f:${q.id}` === name);
      if (!f) return;
      const near = nearNow(), items = run(f, near).slice();
      if (!items.length) { ui.toast(`${f.label}: nothing out right now`); return; }
      // the best of its kind: worth it, and not the one just shown
      items.sort((a, b) => worth(b, near) - worth(a, near));
      const it = items.find((q) => !recentKeys.includes(q.key)) || items[0];
      goTo(it);
    },
  });

  // ---------------------------------------------------------------- typed
  // A finder's words, whole ("ducks", "rubber duck") or begun (4 letters or more: "squir"): its items as results that say
  // what and where, nearest first, under anything else that matches the same letters. Nothing for any other query.
  const ANY = ["show me something", "surprise me", "something alive", "anything alive", "whats out", "what s out", "life", "wildlife", "animals", "critters", "creatures"];
  function wordMatch(words, qn) {
    let m = 0;
    for (const w of words) {
      if (w === qn) return 2;
      if (qn.length >= 4 && w.startsWith(qn)) m = 1;
    }
    return m;
  }
  ui.addSearchProvider((q) => {
    const qn = norm(q);
    if (qn.length < 3) return [];
    const out = [], near = nearNow();
    const am = wordMatch(ANY, qn);
    if (am) out.push({ label: "Show me something", sub: "Something alive on the map, wherever it is", kind: "life", key: "life|any", score: am === 2 ? 0.6 : 0.43, go: () => showSomething() });
    for (const f of W.finders) {
      const m = f.words && f.words.length ? wordMatch(f.words, qn) : 0;
      // an item's own words (a sport, say) find it too; then only the items that match come up
      if (!m && !f.itemWords) continue;
      const items = run(f, near).slice().sort(byNear(near)), subs = new Set();
      let k = 0;
      for (const it of items) {
        const mi = Math.max(m, it.words ? wordMatch(it.words, qn) : 0);
        // two the same in words would only puzzle: the nearer one stands for both
        if (!mi || subs.has(it.title + "|" + it.sub)) continue;
        subs.add(it.title + "|" + it.sub);
        out.push({ label: it.title, sub: it.sub, kind: "life", key: `life|${f.id}|${it.key || k}`, score: (mi === 2 ? 0.58 : 0.42) - k * 0.01, go: () => goTo(it) });
        if (++k >= 4) break;
      }
    }
    return out;
  });

  // ============================================================================================== going there
  const recentIds = [], recentKinds = [], recentKeys = [];
  const kindOf = (f) => f.group || f.id;        // the curios count as one kind here
  function remember(it) {
    recentIds.unshift(it.finder.id); recentIds.length = Math.min(recentIds.length, 3);
    recentKinds.unshift(kindOf(it.finder)); recentKinds.length = Math.min(recentKinds.length, 3);
    if (it.key) { recentKeys.unshift(it.key); recentKeys.length = Math.min(recentKeys.length, 10); }
  }
  let trip = null, tripTimer = 0;
  function cancelTrip() { trip = null; clearInterval(tripTimer); tripTimer = 0; }
  // the cards trips opened: the next trip puts them away, so pressing on doesn't pile cards up
  const ourCards = new Set();
  let saidEl = null;
  let opening = false;
  app.on("card-open", (id) => { if (opening) ourCards.add(id); else ourCards.delete(id); });
  app.on("card-close", (id) => ourCards.delete(id));
  const opened = (fn) => { opening = true; try { return fn(); } finally { opening = false; } };
  function goTo(it) {
    if (!it) return;
    remember(it);
    cancelTrip();
    // a card closed from the keyboard hands its focus back (to the search box, say): here the reader is going on, not back
    const had = document.activeElement;
    for (const id of ourCards) ui.closeCard(id);
    ourCards.clear();
    const now = document.activeElement;
    if (now && now !== had && now !== document.body) now.blur();
    // and the last arrival's words go with it
    if (saidEl && saidEl.isConnected) { const el = saidEl; el.classList.add("out"); setTimeout(() => el.remove(), 280); }
    saidEl = null;
    if (typeof it.go === "function") { try { opened(it.go); } catch (e) { console.warn("[seek] go", e); } return; }
    const s = it.scale || 6;
    ui.flyTo(it.x, it.y, view.w / s, { z: it.z || 0 });
    trip = { it, t0: performance.now(), arrived: 0, opened: false, marked: false, said: false };
    tripTimer = setInterval(step, 120);
    step();
  }
  // the reader took the map over mid-glide (a drag, a wheel, a key): let it be
  const takeOver = () => { if (trip && !trip.arrived) cancelTrip(); };
  app.canvas.addEventListener("pointerdown", takeOver, true);
  app.canvas.addEventListener("wheel", takeOver, { capture: true, passive: true });
  function step() {
    const T = trip;
    if (!T) return;
    const now = performance.now(), it = T.it;
    if (!T.arrived) {
      if (view.anim || view.zoomTarget) { if (now - T.t0 > 9000) cancelTrip(); return; }
      T.arrived = now;
    }
    const since = now - T.arrived;
    if (!T.opened && typeof it.open === "function" && since < 3200) {
      let ok = false;
      try { ok = !!opened(it.open); } catch (e) { console.warn("[seek] open", e); }
      if (ok) T.opened = true;
    }
    // no card of its own (or none yet): ring the spot and say what it is
    if (!T.marked && (it.mark || typeof it.open !== "function" || (!T.opened && since > 1300))) {
      T.marked = true;
      showMark(it);
      if (!T.opened && !T.said) {
        T.said = true;
        ui.toast(`${it.title}${it.sub ? " · " + it.sub : ""}`, 4200);
        saidEl = [...document.querySelectorAll(".toast")].pop() || null;
      }
    }
    if ((T.opened && (T.marked || !it.mark)) || since > 3300) cancelTrip();
  }

  // ---------------------------------------------------------------- "Show me something"
  function showSomething() {
    const near = nearNow(), groups = [];
    for (const f of W.finders) {
      const items = run(f, near);
      if (items.length) groups.push({ f, items });
    }
    if (!groups.length) { ui.toast("Nothing out on the map just now: try again in a while"); return; }
    // never the kind just shown (when there is anything else), never the same thing twice running
    let pool = groups.filter((g) => !recentKinds.includes(kindOf(g.f)));
    if (!pool.length) pool = groups.filter((g) => kindOf(g.f) !== recentKinds[0]);
    if (!pool.length) pool = groups;
    // curios come in many kinds: together they count about as much as one kind of creature
    const nGroup = {};
    for (const g of pool) if (g.f.group) nGroup[g.f.group] = (nGroup[g.f.group] || 0) + 1;
    const cand = [];
    for (const g of pool) {
      const fresh = g.items.filter((it) => !recentKeys.includes(it.key));
      if (!fresh.length) continue;
      fresh.sort((a, b) => worth(b, near) - worth(a, near));
      const it = fresh[0];
      cand.push({ it, w: worth(it, near) / (g.f.group ? Math.sqrt(nGroup[g.f.group]) : 1) });
    }
    if (!cand.length) { ui.toast("Nothing new out on the map just now"); return; }
    let r = Math.random() * cand.reduce((s, c) => s + c.w, 0);
    for (const c of cand) { r -= c.w; if (r <= 0) return goTo(c.it); }
    goTo(cand[cand.length - 1].it);
  }
  // S, when nothing else wants the key
  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || (e.key !== "s" && e.key !== "S")) return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    // (nor in a panel of the bar or the campus clock: the letter belongs to the dialog the reader is in)
    if (document.querySelector("dialog[open]") || (t && t.closest && t.closest(".panel, .clk-panel"))) return;
    e.preventDefault();
    hideTip();
    showSomething();
  });

  // ============================================================================================== the mark
  // A scarlet ring on the spot for a couple of seconds (three soft pulses; with reduced motion one still ring that fades).
  const mark = { on: false, x: 0, y: 0, z: 0, t0: 0, ground: true };
  function showMark(it) {
    Object.assign(mark, { on: true, x: it.x, y: it.y, z: it.z || 0, t0: performance.now(), ground: !(it.z > 8) });
    app.requestRender("seek-mark");
  }
  app.addLayer({
    id: "seek-mark", z: 60,
    fps: () => (mark.on ? (reduceMQ.matches ? 8 : 30) : 0),
    draw(ctx) {
      if (!mark.on) return;
      const u = (performance.now() - mark.t0) / MARK_MS;
      if (u >= 1) { mark.on = false; return; }
      const [px, py] = view.groundToScreen(mark.x, mark.y, mark.z);
      if (px < -80 || py < -80 || px > view.w + 80 || py > view.h + 80) return;
      const sq = mark.ground ? 0.55 : 1, dark = !!(app.weather && app.weather.night > 0.5);
      const ring = (r, a, w) => {
        ctx.globalAlpha = a;
        ctx.beginPath(); ctx.ellipse(px, py, r, r * sq, 0, 0, Math.PI * 2);
        ctx.lineWidth = w + 3.5; ctx.strokeStyle = dark ? "rgba(28,26,23,.55)" : "rgba(251,248,241,.9)"; ctx.stroke();
        ctx.lineWidth = w; ctx.strokeStyle = dark ? "#ec6a71" : "#b3202a"; ctx.stroke();
      };
      ctx.save();
      const fade = 1 - smooth(0.72, 1, u);
      if (reduceMQ.matches) ring(24, fade, 2.4);
      else {
        for (let k = 0; k < 3; k++) {
          const p = u * 3 - k * 0.55;
          if (p < 0 || p > 1) continue;
          ring(12 + 40 * easeOut(p), (1 - p) * 0.9 * fade, 2.2);
        }
        ring(14, fade * smooth(0, 0.08, u), 2.4);
      }
      ctx.restore();
    },
  });

  // ============================================================================================== the first-visit tip
  // Once, ever: after the first visit's glide to the Oval ends by itself (not on a link to a view, not with ?nointro, not
  // when the reader has already set off somewhere), a small note under the bar points at it.
  const TIP_NAMES = [["squirrels", "squirrels"], ["ducks", "ducks"], ["geese", "geese"], ["dogs", "dogs"], ["starlings", "starlings"],
    ["robots", "delivery robots"], ["games", "pickup games"], ["sledding", "sledders"], ["snowballs", "snowball fights"], ["snowmen", "snowmen"], ["leafpiles", "leaf piles"]];
  let tipEl = null, tipTimer = 0;
  function hideTip() {
    if (!tipEl) return;
    const el = tipEl;
    tipEl = null; clearTimeout(tipTimer);
    el.classList.add("out");
    setTimeout(() => el.remove(), 260);
  }
  function showTip() {
    if (tipEl || store.get(TIP_KEY, 0)) return;
    store.set(TIP_KEY, 1);
    // the creatures first, by their plural names: "squirrels, ducks and dogs"
    const near = nearNow(), seen = [];
    for (const [id, many] of TIP_NAMES) {
      const f = W.finders.find((q) => q.id === id);
      if (seen.length < 3 && f && run(f, near).length) seen.push(many);
    }
    const list = seen.length > 1 ? `${seen.slice(0, -1).join(", ")} and ${seen[seen.length - 1]}` : seen[0];
    const el = document.createElement("div");
    el.className = "seek-tip";
    el.setAttribute("role", "status");
    el.innerHTML = `<span class="seek-tip-text">${list ? `There is life on this map: ${esc(list)}, out right now.` : "There is life on this map, out right now."}</span>` +
      `<button type="button" class="seek-tip-go">${icon("paw")}Show me something</button>` +
      `<button type="button" class="seek-tip-x" aria-label="Dismiss">${icon("close")}</button>`;
    el.querySelector(".seek-tip-go").addEventListener("click", () => { hideTip(); showSomething(); });
    el.querySelector(".seek-tip-x").addEventListener("click", hideTip);
    document.body.append(el);
    tipEl = el;
    tipTimer = setTimeout(hideTip, 16000);
  }
  if (app.intro && !app.params.has("walk") && !store.get(TIP_KEY, 0)) {
    let left = false, glided = false;
    const off = () => { left = true; };
    // the reader setting off on their own (as ui.js stops the glide for)
    app.canvas.addEventListener("pointerdown", off, { once: true, capture: true });
    app.canvas.addEventListener("wheel", off, { once: true, passive: true });
    app.on("card-open", off);
    window.addEventListener("keydown", off, { once: true, capture: true });
    document.getElementById("search-q")?.addEventListener("focus", off, { once: true });
    const t0 = performance.now();
    const watch = setInterval(() => {
      if (left || performance.now() - t0 > 60000) { clearInterval(watch); return; }
      if (view.anim) { glided = true; return; }
      if (!glided) return;
      clearInterval(watch);
      // ended where the glide was going (the Oval), not stopped short
      const [ox, oy] = geo.toXY(OVAL.lat, OVAL.lon), [cx, cy] = view.centreGround();
      if (Math.hypot(cx - ox, cy - oy) < 60) setTimeout(() => { if (!left && !view.anim) showTip(); }, 700);
    }, 200);
  }
  app.on("card-open", () => { if (tipEl) hideTip(); });
  document.getElementById("search-q")?.addEventListener("focus", () => { if (tipEl) hideTip(); });

  // ============================================================================================== for tests and the console
  W.find = (id, fresh = true) => {
    const near = nearNow(), out = {};
    for (const f of W.finders) if (!id || f.id === id) out[f.id] = run(f, near, fresh).map((it) => ({ title: it.title, sub: it.sub, x: Math.round(it.x), y: Math.round(it.y), z: Math.round(it.z || 0), scale: it.scale, key: it.key, card: typeof it.open === "function" }));
    return out;
  };
  W.seek = {
    get timing() { return { ...timing }; },
    get trip() { return trip ? { finder: trip.it.finder.id, title: trip.it.title, sub: trip.it.sub, arrived: !!trip.arrived, opened: trip.opened } : null; },
    get last() { return recentIds[0] || null; },
    get lastKey() { return recentKeys[0] || null; },
    get chips() { return rowState.chips.map((f) => f.label); },
    showSomething,
    go(id) { const f = W.finders.find((q) => q.id === id); if (!f) return false; const near = nearNow(), items = run(f, near, true).slice().sort(byNear(near)); if (!items.length) return false; goTo(items[0]); return true; },
    tip: showTip,
  };
  Object.defineProperty(W, "seek", { enumerable: false });
  Object.defineProperty(W, "find", { enumerable: false });
  Object.defineProperty(W, "addFinder", { enumerable: false });
  Object.defineProperty(W, "finders", { enumerable: false });
}

// ------------------------------------------------------------------------------------------------ helpers
function smooth(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
const easeOut = (t) => 1 - (1 - t) * (1 - t);
function inRing(f, x, y) {
  let c = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const xi = f[i], yi = f[i + 1], xj = f[j], yj = f[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const TZ_DAY = (() => { try { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }); } catch { return null; } })();
const TZ_HM = (() => { try { return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }); } catch { return null; } })();
const dayOf = (ms) => (TZ_DAY ? TZ_DAY.format(ms) : new Date(ms).toDateString());
const hm = (ms) => (TZ_HM ? TZ_HM.format(ms).replace(":00", "").replace(" AM", " am").replace(" PM", " pm") : new Date(ms).toLocaleTimeString());
const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

function injectIcon() {
  if (document.getElementById("i-paw")) return;
  const host = document.getElementById("i-search")?.parentNode;
  if (!host) return;
  host.insertAdjacentHTML("beforeend", `<symbol id="i-paw" viewBox="0 0 20 20"><circle cx="4.9" cy="9" r="1.75"/><circle cx="8.1" cy="5.2" r="1.75"/>` +
    `<circle cx="11.9" cy="5.2" r="1.75"/><circle cx="15.1" cy="9" r="1.75"/>` +
    `<path d="M10 10.4c-2.4 0-4.5 2.6-4.5 4.6 0 1.4 1.1 2.1 2.3 2.1.9 0 1.5-.5 2.2-.5s1.3.5 2.2.5c1.2 0 2.3-.7 2.3-2.1 0-2-2.1-4.6-4.5-4.6z"/></symbol>`);
}

function injectStyle() {
  if (document.getElementById("seek-style")) return;
  const st = document.createElement("style");
  st.id = "seek-style";
  st.textContent = `
    .seek-block { margin: 2px 8px 0; border-top: 1px solid var(--line); }
    .seek-head { display: flex; align-items: center; gap: 7px; padding: 9px 2px 4px; }
    .seek-dot { width: 7px; height: 7px; flex: none; border-radius: 50%; background: var(--scarlet); box-shadow: 0 0 0 3px var(--hover-strong); }
    .seek-row { padding: 4px 0 10px; align-items: center; }
    .seek-any { display: inline-flex; align-items: center; gap: 6px; background: var(--badge, #b3202a); border-color: var(--badge, #b3202a); color: #fff; padding: 5px 10px 5px 8px; }
    .seek-any:hover, .seek-any:focus-visible { background: var(--scarlet-deep); border-color: var(--scarlet-deep); color: #fff; }
    body[data-ui="dark"] .seek-any:hover, body[data-ui="dark"] .seek-any:focus-visible { background: #c42a34; border-color: #c42a34; }
    .seek-any .ico { width: 15px; height: 15px; stroke-width: 1.7; }
    .seek-kbd { margin-left: 2px; padding: 0 4px; border: 1px solid rgba(255, 255, 255, .45); border-radius: 4px; font: 500 10.5px/1.4 var(--sans); color: rgba(255, 255, 255, .9); }
    @media not (any-pointer: fine) { .seek-kbd { display: none; } }
    .seek-chip { background: var(--card); }
    .seek-wait { font: 12px/1 var(--sans); color: var(--mute); padding-left: 2px; }
    .seek-tip {
      position: fixed; z-index: 25; top: calc(var(--edge, 10px) + var(--top, 0px) + var(--bar-h, 46px) + 8px); left: var(--edge, 10px);
      max-width: min(360px, calc(100vw - 2 * var(--edge, 10px))); box-sizing: border-box;
      display: flex; align-items: flex-start; flex-wrap: wrap; gap: 8px 6px; padding: 8px 8px 10px 13px;
      border-radius: 14px; background: var(--card); color: var(--text); box-shadow: var(--shadow); border: 1px solid var(--line);
      font: 13px/1.4 var(--sans); animation: seek-in .24s cubic-bezier(.2, .8, .3, 1);
    }
    .seek-tip.out { opacity: 0; transform: translateY(-4px); transition: opacity .25s, transform .25s; }
    .seek-tip-text { flex: 1 1 calc(100% - 40px); min-width: 0; padding-top: 4px; }
    .seek-tip-x { order: 2; } .seek-tip-go { order: 3; }
    .seek-tip-go { display: inline-flex; align-items: center; gap: 6px; border: 0; border-radius: 999px; padding: 6px 11px 6px 9px; background: var(--badge, #b3202a); color: #fff; font: 600 12.5px/1 var(--sans); cursor: pointer; }
    .seek-tip-go:hover, .seek-tip-go:focus-visible { background: var(--scarlet-deep); }
    .seek-tip-go .ico { width: 15px; height: 15px; }
    .seek-tip-x { display: grid; place-items: center; width: 28px; height: 28px; border: 0; border-radius: 8px; background: none; color: var(--mute); cursor: pointer; padding: 0; }
    .seek-tip-x:hover, .seek-tip-x:focus-visible { background: var(--hover); color: var(--ink); }
    .seek-tip-x .ico { width: 16px; height: 16px; }
    @keyframes seek-in { from { opacity: 0; transform: translateY(-6px); } }
    @media (max-width: 640px) { .seek-tip { right: calc(var(--edge, 10px) + 58px); max-width: none; } }
    @media (prefers-reduced-motion: reduce) { .seek-tip { animation: none; } .seek-tip.out { transition: none; } }
  `;
  document.head.append(st);
}
