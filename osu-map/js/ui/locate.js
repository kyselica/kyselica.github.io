// "Where am I": the locate button in the column of map buttons, the reader's own dot on the map, and app.me.
//
// The position is asked for only when the button is pressed (never on load), is kept in memory only (no request, no
// storage; no module writes it to a link or a picture) and is dropped when the button is pressed again or the page
// has been hidden for a while. One thing does follow from the button: the address bar and the Share link always hold
// the view, and the glide leaves the view centred on the reader, so that link shows where the map is looking, which
// is then where they are. The Share panel says so while it is (share.js nearMe). Other modules read it from app.me and hear of changes through the "me" event:
//
//   app.me = { x, y, lat, lon, accuracy (metres), at (ms since epoch) } | null      (ground metres, as everywhere)
//   app.on("me", (me) => …)                                                         (null when it is cleared)
//
// The dot is drawn in its own layer ("me", z 94.5): above the night tint, so it reads the same by day, at night and in
// snow, and above the buildings rather than hidden by them. Someone standing behind a building still needs to find
// themselves, so then the dot is drawn as a hollow, dashed ghost of itself instead of disappearing. It pulses a couple of
// times when it appears or moves (30 fps for those few seconds) and otherwise costs no frames.

const OVAL = { lat: 39.9995, lon: -83.0148 };
const HIDDEN_MS = 2 * 60 * 1000;      // a page hidden this long stops following (and forgets the position)
const IDLE_MS = 15000;                // after the reader moved the map, a new position re-centres only after this long
const PULSE_MS = 1400, PULSES = 2;
const SCARLET = "#b3202a", PAPER = "#fbf8f1";

const reduced = matchMedia("(prefers-reduced-motion: reduce)");

/** great-circle distance in metres */
function haversine(a, b) {
  const R = 6371008.8, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** "310 miles", "2.4 miles", "2,300 miles": two significant figures is all a far-away reader needs */
export function milesText(m) {
  const mi = m / 1609.344;
  if (mi < 10) return `${mi.toFixed(1)} miles`;
  const mag = 10 ** Math.max(0, Math.floor(Math.log10(mi)) - 1);
  return `${(Math.round(mi / mag) * mag).toLocaleString("en-US")} miles`;
}

// The button sits in its own group after the turn buttons, where an iPhone (no Fullscreen API) has a free slot. Phones
// that do have full screen get one button more in the column: on shorter ones the buttons slim down, below 720 px the
// full-screen button gives way, and below 620 px (a 320 × 568 phone) they slim further, so the column always ends above
// a bottom sheet (46 % of the height).
const CSS = `
#btn-locate[aria-pressed="true"] { color: var(--scarlet); --loc-fill: currentColor; }
#btn-locate.asking .ico { animation: loc-ask 1.1s ease-in-out infinite; }
@keyframes loc-ask { 50% { opacity: .35; } }
@media (max-width: 640px) and (max-height: 780px) and (pointer: coarse) {
  .map-btns:has(#locate-group:not([hidden])) .sq { width: 40px; height: 40px; }
  .map-btns:has(#locate-group:not([hidden])) { gap: 6px; }
}
@media (max-width: 640px) and (max-height: 720px) and (pointer: coarse) {
  .map-btns:has(#locate-group:not([hidden])) #fs-group { display: none; }
}
@media (max-width: 640px) and (max-height: 620px) and (pointer: coarse) {
  .map-btns:has(#locate-group:not([hidden])) .sq { width: 36px; height: 36px; }
  .map-btns:has(#locate-group:not([hidden])) { gap: 4px; }
}
@media (prefers-reduced-motion: reduce) { #btn-locate.asking .ico { animation: none; opacity: .5; } }
`;

export function init(app) {
  const { view, geo, data } = app;
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.append(st);
  const btn = document.getElementById("btn-locate");
  const group = document.getElementById("locate-group");
  app.me = null;
  // no geolocation, or a page served over plain http (the browser refuses there): no button at all
  if (!btn || !navigator.geolocation || !window.isSecureContext) { if (group) group.hidden = true; }

  const toast = (t, ms) => app.ui && app.ui.toast(t, ms);
  let watchId = null;
  let state = "off";                  // off · asking · on
  let fixes = 0;                      // positions received since the button was pressed
  let centredAt = null;               // where the map last glided to
  let lastUserMove = -Infinity;
  let pulseT0 = -Infinity;
  let hiddenTimer = 0;
  let glide = true;                   // false while asked by another module (directions.js) that frames the map itself
  let waiting = [];                   // app.locate.start() promises, settled by the first answer (a fix, off the map, an error)
  const settle = (me) => { const w = waiting; waiting = []; for (const f of w) f(me); };

  function setState(s) {
    state = s;
    if (!btn) return;
    btn.setAttribute("aria-pressed", String(s !== "off"));
    btn.classList.toggle("asking", s === "asking");
    btn.setAttribute("aria-busy", String(s === "asking"));
    const tip = s === "off" ? "Show where I am" : "Stop showing where I am";
    btn.dataset.tip = tip;
  }
  setState("off");

  function publish(me) {
    app.me = me;
    app.emit("me", me);
    app.requestRender("me");
  }

  function stop(clear = true) {
    if (watchId != null) { try { navigator.geolocation.clearWatch(watchId); } catch { /* already gone */ } }
    watchId = null;
    fixes = 0;
    centredAt = null;
    glide = true;
    setState("off");
    if (clear && app.me) publish(null);
    settle(null);
  }

  function start() {
    setState("asking");
    fixes = 0;
    try {
      watchId = navigator.geolocation.watchPosition(onFix, onError, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    } catch { onError({ code: 2 }); }
  }

  const inWorld = (x, y) => { const w = data.world; return x >= w.x0 && x <= w.x1 && y >= w.y0 && y <= w.y1; };

  function onFix(pos) {
    if (state === "off") return;
    const c = pos && pos.coords;
    if (!c || !Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) return;
    const lat = c.latitude, lon = c.longitude;
    const [x, y] = geo.toXY(lat, lon);
    const accuracy = Number.isFinite(c.accuracy) ? Math.max(0, c.accuracy) : 0;
    fixes++;
    if (!inWorld(x, y)) {
      // off the map: never move it; say how far away the reader is, and let go
      const d = haversine({ lat, lon }, OVAL), walkedOff = fixes > 1;   // (stop() resets the count)
      stop(true);
      toast(walkedOff ? "You've walked off the map, so it stopped following you" :
        d < 16093 ? `You're just off the map, about ${milesText(d)} from the Oval` : `You're about ${milesText(d)} from the Oval`, 4200);
      return;
    }
    const prev = app.me;
    const moved = !prev || Math.hypot(x - prev.x, y - prev.y) > Math.max(4, Math.min(accuracy, prev.accuracy) * 0.5);
    setState("on");
    publish({ x, y, lat, lon, accuracy, at: Number.isFinite(pos.timestamp) ? pos.timestamp : Date.now() });
    settle(app.me);
    if (moved) pulseT0 = performance.now();
    if (fixes === 1) {
      if (glide) glideTo(x, y, true);
      if (accuracy > 400) toast(`Found you roughly: give or take ${accuracy > 1609 ? milesText(accuracy) : `${Math.round(accuracy * 3.28084 / 100) * 100} ft`}`, 3600);
    } else if (moved && glide) glideTo(x, y, false);
  }

  /** first fix: glide to the reader; later: only if they walked out of the middle of the screen and left the map alone */
  function glideTo(x, y, first) {
    if (view.pointers.size) return;                       // never pull the map from under a finger
    const [px, py] = view.groundToScreen(x, y, 0);
    if (!first) {
      if (performance.now() - lastUserMove < IDLE_MS) return;
      const mx = view.w * 0.22, my = view.h * 0.22;
      if (px > mx && px < view.w - mx && py > my && py < view.h - my) return;
    }
    // zoomed far out (or far in): to a street-level view that still shows the accuracy ring
    const me = app.me, across = view.metresAcross();
    const want = Math.max(app.mobile ? 320 : 520, Math.min(2400, (me ? me.accuracy : 0) * 5));
    const m = first && (across > want * 2.2 || across < want * 0.35) ? want : across;
    centredAt = { x, y };
    view.flyTo({ x, y }, { m });        // (eased; instant when the reader prefers reduced motion)
  }

  function onError(err) {
    const code = err && err.code;
    if (state === "on" && code !== 1) return;          // a slow fix while following: keep the last one
    stop(true);
    toast(code === 1 ? "Location is turned off for this page"
      : code === 3 ? "Finding you took too long. Try again in a moment"
        : "Couldn't find where you are just now", 3600);
  }

  if (btn && !(group && group.hidden)) {
    btn.addEventListener("click", () => { if (state === "off") start(); else stop(true); });
  }

  // the reader moving the map themselves holds off re-centring for a while
  const userMoved = () => { lastUserMove = performance.now(); };
  app.canvas.addEventListener("pointerdown", userMoved, { passive: true });
  app.canvas.addEventListener("wheel", userMoved, { passive: true });
  window.addEventListener("keydown", (e) => { if (/^(Arrow\w+|[-+=_qQeE])$/.test(e.key)) userMoved(); }, true);

  // a page hidden for long lets go of the GPS (and the position): it should not keep the phone's location on in a pocket
  document.addEventListener("visibilitychange", () => {
    clearTimeout(hiddenTimer);
    if (document.hidden && state !== "off") hiddenTimer = setTimeout(() => { if (document.hidden) stop(true); }, HIDDEN_MS);
  });

  // ---------------------------------------------------------------- the dot
  const R = [0, 0, 0, 0];
  let fps = 0;
  app.addLayer({
    id: "me", z: 94.5,
    fps: () => fps,
    draw(ctx) {
      fps = 0;
      const me = app.me;
      if (!me || app.snapshot) return;            // (a picture of the map, share.js, never shows where the reader is)
      const [px, py] = view.groundToScreen(me.x, me.y, 0);
      const s = view.s;
      const rx = me.accuracy * s, ry = rx * geo.SIN_T;
      if (px < -rx - 40 || px > view.w + rx + 40 || py < -ry - 40 || py > view.h + ry + 40) return;
      // the accuracy ring, on the ground (a circle seen at the map's tilt)
      if (rx > 9) {
        ctx.beginPath();
        ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(179, 32, 42, .11)";
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = "rgba(179, 32, 42, .5)";
        ctx.stroke();
      }
      // behind a building (seen from this side): a hollow ghost instead of a dot, so it doesn't read as on the roof
      R[0] = px - 7; R[1] = py - 7; R[2] = px + 7; R[3] = py + 7;
      const behind = s * view.dpr >= 0.8 && app.inFront(me.x, me.y, R, 1.5, { buildingsOnly: true }).length > 0;
      const age = performance.now() - pulseT0;
      if (!reduced.matches && age >= 0 && age < PULSE_MS * PULSES) {
        fps = 30;
        const ph = (age / PULSE_MS) % 1;
        ctx.beginPath();
        ctx.ellipse(px, py, 9 + ph * 22, (9 + ph * 22) * 0.72, 0, 0, Math.PI * 2);
        ctx.globalAlpha = 0.55 * (1 - ph);
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = SCARLET;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      // a soft shadow under it, so it sits on the map rather than floating over it
      ctx.beginPath();
      ctx.ellipse(px + 1, py + 3, 9, 3.6, 0, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(40, 28, 18, .22)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(px, py, 8.6, 0, Math.PI * 2);
      ctx.fillStyle = behind ? "rgba(251, 248, 241, .72)" : PAPER;
      ctx.fill();
      if (behind) {
        ctx.setLineDash([2.4, 2.2]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = SCARLET;
        ctx.beginPath();
        ctx.arc(px, py, 5.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.beginPath();
        ctx.arc(px, py, 5.6, 0, Math.PI * 2);
        ctx.fillStyle = SCARLET;
        ctx.fill();
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(42, 38, 34, .35)";
      ctx.beginPath();
      ctx.arc(px, py, 9.1, 0, Math.PI * 2);
      ctx.stroke();
    },
  });

  // For other modules (directions.js: "From my location"): the same flow as pressing the button, with its permission
  // prompt and its toasts for off the map, denied and too slow. start() resolves with app.me, or null when there is no
  // position to be had; { glide: false } leaves the map where it is (the caller frames it), for as long as it follows.
  app.locate = {
    get available() { return !!btn && !(group && group.hidden); },
    get on() { return state !== "off"; },
    start({ glide: g = true } = {}) {
      if (!this.available) return Promise.resolve(null);
      if (app.me) return Promise.resolve(app.me);
      const p = new Promise((res) => waiting.push(res));
      if (state === "off") { glide = g; start(); }
      return p;
    },
  };
  // test hook (non-enumerable, like the other modules' debug objects)
  Object.defineProperty(app.locate, "debug", {
    value: { get state() { return state; }, get fixes() { return fixes; }, stop: () => stop(true), centredAt: () => centredAt },
  });
}
