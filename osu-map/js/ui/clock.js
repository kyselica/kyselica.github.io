// The campus clock: see the campus at another time. The status line's clock is the way in (a button, made so through
// app.ui.clockButton); it opens a small panel above it (a bottom sheet on a phone) with
//  · a time-of-day slider across the 24 hours of the campus date, its track coloured by the sun for that date
//    (night, dawn, day, dusk) with sunrise and sunset marked; the light follows while you drag;
//  · a time-lapse (a day in 4 or 2 minutes) that runs the clock fast, play and pause;
//  · named moments, one tap each (a combination of hour, season and sky worth seeing);
//  · the season (today's, or one of the five the tiles can draw), the sky (the live weather, or one of atmosphere.js's
//    presets) and snow on the ground;
//  · "Back to live", which drops every override.
// While anything is overridden the status line says so: a scarlet "Preview" chip next to the time (one tap: back to
// live), and the clock in scarlet when the time is simulated. The buses and aircraft stay live, and the panel says so.
// The scene is kept in the address bar with the switches that always set it up at start (time, speed, season, weather,
// snow), so a reload or the Share button's link shows the same scene; back to live removes them.
//
// Everything goes through the runtime APIs: app.setClock (core/app.js), app.setWeather (atmosphere.js) and
// app.setTileStyle (season). A time change only re-grades the light (no tiles are drawn again); a season or snow
// change re-renders the tiles, so those are applied a moment after the last tap, and the panel says it is repainting.
// Frames: none of its own, except while a time-lapse runs (the "clock-lapse" layer asks for them then).

import { seasonFor } from "../core/app.js";

const TZ = "America/New_York";
const MIN = 60e3, HOUR = 3600e3;
const SEASONS = [["auto", "Today’s"], ["spring", "Spring"], ["summer", "Summer"], ["autumn", "Autumn"], ["late-autumn", "Late autumn"], ["winter", "Winter"]];
const SKIES = [["real", "Real"], ["clear", "Clear"], ["cloudy", "Cloudy"], ["overcast", "Overcast"], ["rain", "Rain"], ["snow", "Snow"], ["fog", "Fog"], ["storm", "Storm"]];
// a day in 4 or 2 minutes; a clock at least LAPSE_MIN times faster than real counts as a running time-lapse
const LAPSE = [[360, "4 min"], [720, "2 min"]];
const LAPSE_MIN = 240;
const STYLE_DELAY = 280;   // ms after the last season / sky / snow tap before the tiles are asked to repaint
// One tap each. Times are worked out for the campus date shown, from its own sunrise and sunset. A moment of a season
// (`months`) first moves the date to the same day of the nearest of those months, unless it is in one already, so the
// sun, the calendar scenes and the events are that day's too: Golden hour from a December day is an October afternoon.
const MOMENTS = [
  { id: "golden", label: "Golden hour", sub: "October, clear", season: "autumn", sky: "clear", months: [10], at: (d) => d.set - 18 * MIN },
  { id: "snowy", label: "Snowy evening", sub: "Lamps lit, snow falling", season: "winter", sky: "snow", months: [12, 1, 2], at: (d) => d.set + 50 * MIN },
  { id: "storm", label: "Summer storm", sub: "Thunder at 3 pm", season: "summer", sky: "storm", months: [6, 7, 8], at: (d) => d.start + 15 * HOUR },
  { id: "fog", label: "Foggy dawn", sub: "Spring, first light", season: "spring", sky: "fog", months: [4], at: (d) => d.rise - 12 * MIN },
  // (the snow preset, not a clear sky: its 28°F keeps the snowmen standing; the clear one is 52°F)
  { id: "snowday", label: "Snow day", sub: "Sledding at 1 pm", season: "winter", sky: "snow", months: [12, 1, 2], at: (d) => d.start + 13 * HOUR },
  { id: "midnight", label: "Midnight", sub: "Clear, the lamps lit", season: "auto", sky: "clear", at: (d) => d.start },
];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ------------------------------------------------------------------------------------------------ campus time
const PARTS = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
const HM = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const DATE = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });
function parts(ms) {
  const o = { y: 0, mo: 0, d: 0, h: 0, mi: 0, s: 0 };
  for (const p of PARTS.formatToParts(ms)) {
    if (p.type === "year") o.y = +p.value; else if (p.type === "month") o.mo = +p.value; else if (p.type === "day") o.d = +p.value;
    else if (p.type === "hour") o.h = +p.value % 24; else if (p.type === "minute") o.mi = +p.value; else if (p.type === "second") o.s = +p.value;
  }
  return o;
}
/** minutes east of UTC on campus at ms (−300 in winter, −240 in summer) */
function offsetMin(ms) {
  const p = parts(ms);
  return Math.round((Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000) / MIN);
}
/** ms of midnight on campus on the campus date of ms */
function dayStart(ms) {
  const p = parts(ms), wall = Date.UTC(p.y, p.mo - 1, p.d);
  let t = wall - offsetMin(ms) * MIN;
  t = wall - offsetMin(t) * MIN;   // the offset at midnight itself (a DST day)
  return t;
}
/** "2026-12-14T19:40-05:00": the campus wall clock, with its offset (whoever opens the link, wherever) */
function isoCampus(ms) {
  ms = Math.round(ms / MIN) * MIN;
  const p = parts(ms), off = offsetMin(ms), a = Math.abs(off), pad = (n) => String(n).padStart(2, "0");
  return `${p.y}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}${off <= 0 ? "-" : "+"}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}
const fmtHM = (ms) => HM.format(ms).replace(/\s?([AP])M$/, (m, a) => (a === "A" ? " am" : " pm"));

// the colour of the sky at a sun altitude (the slider's track): night, the blue hour, twilight (cooler at dawn,
// rosier at dusk), the golden hour, plain day
const SKY_DUSK = [[-18, 34, 40, 68], [-11, 46, 52, 92], [-6, 92, 84, 136], [-2.5, 176, 120, 142], [0.5, 228, 150, 112], [5, 240, 188, 116], [12, 245, 222, 164], [24, 247, 238, 208]];
const SKY_DAWN = [[-18, 34, 40, 68], [-11, 46, 52, 92], [-6, 96, 96, 150], [-2.5, 170, 150, 186], [0.5, 226, 174, 160], [5, 240, 200, 140], [12, 245, 222, 164], [24, 247, 238, 208]];
function skyRGB(alt, dawn) {
  const T = dawn ? SKY_DAWN : SKY_DUSK;
  if (alt <= T[0][0]) return T[0].slice(1);
  for (let i = 1; i < T.length; i++) {
    if (alt <= T[i][0]) {
      const a = T[i - 1], b = T[i], t = (alt - a[0]) / (b[0] - a[0]);
      return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
    }
  }
  return T[T.length - 1].slice(1);
}

// ================================================================================================ the module
export function init(app) {
  const ui = app.ui;
  if (!ui || !ui.clockButton || !app.setClock) return;
  const body = document.body;
  const reduceMQ = matchMedia("(prefers-reduced-motion: reduce)");
  const isPhone = () => matchMedia("(max-width: 640px)").matches;
  const hasWeather = typeof app.setWeather === "function";

  // ---------------------------------------------------------------- what is overridden (the start: the page's switches)
  const P = app.params;
  let seasonPref = SEASONS.some(([k]) => k === P.get("season") && k !== "auto") ? P.get("season") : "auto";
  let lapseSpeed = LAPSE[0][0];
  let moment = null;   // the moment last applied, until something else is changed
  // ?speed= of a time-lapse on a reader who asked for less motion: shown paused, not playing by itself
  // (where the link starts it: the modules before this one took a few seconds of a fast clock to load)
  if (reduceMQ.matches && app.clock.speed >= LAPSE_MIN) {
    const t0 = P.get("time") ? new Date(P.get("time")).getTime() : NaN;
    app.setClock({ time: Number.isFinite(t0) ? t0 : app.now(), speed: 0 });
  }
  if (app.clock.speed >= LAPSE_MIN) lapseSpeed = app.clock.speed >= 540 ? 720 : 360;
  const wo = () => (hasWeather && app.weatherOverride) || { preset: null, snow: null };
  const lapsing = () => app.clock.speed >= LAPSE_MIN;
  const previewing = () => app.clock.simulated || seasonPref !== "auto" || wo().preset != null || wo().snow != null;

  // ---------------------------------------------------------------- the day shown (the campus date of the clock)
  let day = null;   // { start, end, rise, set, key }
  function dayOf(ms) {
    const start = dayStart(ms), end = dayStart(start + 26 * HOUR);
    if (day && day.start === start) return day;
    let rise = NaN, set = NaN;
    if (app.sun) {
      let t = start;
      for (let k = 0; k < 3; k++) {
        const ev = app.sun.next(t);
        if (!ev || ev.ms >= end) break;
        if (ev.rise && !Number.isFinite(rise)) rise = ev.ms; else if (!ev.rise && !Number.isFinite(set)) set = ev.ms;
        t = ev.ms + MIN;
      }
    }
    // (no sun helper: the usual hours, near enough for the moments)
    if (!Number.isFinite(rise)) rise = start + 7 * HOUR;
    if (!Number.isFinite(set)) set = start + 17.5 * HOUR;
    return (day = { start, end, rise, set });
  }
  const minutesOf = (ms, d) => clamp(Math.round((ms - d.start) / MIN), 0, 1439);

  // ---------------------------------------------------------------- the panel
  injectStyle();
  const panel = document.createElement("div");
  panel.className = "clk-panel";
  panel.id = "clk-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Campus clock");
  panel.hidden = true;
  const chip = (group, [k, label]) => `<button type="button" class="clk-chip" data-${group}="${k}" aria-pressed="false">${esc(label)}</button>`;
  panel.innerHTML = `
    <div class="clk-grip" aria-hidden="true"></div>
    <div class="clk-head">
      <h2>Campus clock</h2>
      <span class="clk-mode" aria-hidden="true"></span>
      <button type="button" class="clk-x" aria-label="Close the campus clock"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg></button>
    </div>
    <div class="clk-now"><span class="clk-time" aria-hidden="true"></span><span class="clk-date"></span></div>
    <div class="clk-track">
      <input type="range" class="clk-range" min="0" max="1439" step="1" aria-label="Time of day on campus">
      <div class="clk-marks" aria-hidden="true"></div>
    </div>
    <div class="clk-lapse">
      <button type="button" class="clk-play"><svg class="clk-pi" viewBox="0 0 20 20" aria-hidden="true"><path class="clk-p1" d="M7 4.6v10.8L15.6 10z"/><path class="clk-p2" d="M6.4 4.8h2.4v10.4H6.4zM11.2 4.8h2.4v10.4h-2.4z"/></svg><span>Time-lapse</span></button>
      <div class="clk-speed" role="group" aria-label="Time-lapse speed: a day in"><span class="clk-speed-l" aria-hidden="true">A day in</span>${LAPSE.map(([v, l]) => `<button type="button" class="clk-chip" data-speed="${v}" aria-pressed="false" aria-label="${esc(l)}">${esc(l)}</button>`).join("")}</div>
    </div>
    <h3 class="clk-h" id="clk-h-mo">Moments</h3>
    <div class="clk-moments" role="group" aria-labelledby="clk-h-mo">${MOMENTS.map((m) => `<button type="button" class="clk-mo" data-mo="${m.id}" aria-pressed="false"><b>${esc(m.label)}</b><span>${esc(m.sub)}</span></button>`).join("")}</div>
    <h3 class="clk-h" id="clk-h-se">Season</h3>
    <div class="clk-seg" role="group" aria-labelledby="clk-h-se">${SEASONS.map((s) => chip("season", s)).join("")}</div>
    ${hasWeather ? `<h3 class="clk-h" id="clk-h-sky">Sky</h3>
    <div class="clk-seg" role="group" aria-labelledby="clk-h-sky">${SKIES.map((s) => chip("sky", s)).join("")}</div>
    <label class="tg clk-snow"><input type="checkbox"><span class="tg-sw"></span><span class="tg-label">Snow on the ground</span><span class="tg-count"></span></label>` : ""}
    <p class="clk-busy" role="status"></p>
    <div class="clk-foot">
      <p class="clk-note"><span class="clk-dot" aria-hidden="true"></span>Buses and aircraft are always the real ones, right now.</p>
      <button type="button" class="clk-live">Back to live</button>
    </div>`;
  document.body.append(panel);
  const $ = (sel) => panel.querySelector(sel);
  const range = $(".clk-range"), marks = $(".clk-marks"), timeEl = $(".clk-time"), dateEl = $(".clk-date"), modeEl = $(".clk-mode");
  const playBtn = $(".clk-play"), liveBtn = $(".clk-live"), busyEl = $(".clk-busy"), snowBox = $(".clk-snow input"), snowNote = $(".clk-snow .tg-count");

  // ---------------------------------------------------------------- the way in: the status clock (and the Preview chip)
  // (e.detail is 0 for a keyboard press: then the focus goes into the panel, to the slider)
  let clockBtn = ui.clockButton((b, e) => toggle(b, !!e && e.detail === 0));
  const btnEl = () => (clockBtn && clockBtn.isConnected ? clockBtn : (clockBtn = document.querySelector(".st-clock-btn")));
  let open = false;
  function toggle(b, viaKeyboard = false) { if (open) close(viaKeyboard); else openPanel(viaKeyboard); }
  function openPanel(focusInside = false) {
    if (open) return;
    open = true;
    if (ui.closePanel) ui.closePanel();
    // a phone has one bottom sheet at a time: the cards make way
    if (isPhone() && ui.closeCard) ui.closeCard();
    panel.hidden = false;
    const b = btnEl();
    if (b) b.setAttribute("aria-expanded", "true");
    render();
    if (focusInside) range.focus();
  }
  function close(returnFocus = false) {
    if (!open) return;
    open = false;
    panel.hidden = true;
    const b = btnEl();
    if (b) { b.setAttribute("aria-expanded", "false"); if (returnFocus) b.focus(); }
  }
  panel.querySelector(".clk-x").addEventListener("click", () => close(true));
  // Esc closes it (before a card or a panel of the bar: it is the newest thing open) and returns to the clock
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !open || e.defaultPrevented) return;
    e.stopPropagation();
    close(true);
  }, true);
  // a press elsewhere closes it, except on the map on a wide screen (watch the light change while you drag the map about)
  document.addEventListener("pointerdown", (e) => {
    if (!open) return;
    const t = e.target;
    if (panel.contains(t) || (t.closest && t.closest(".st-clock-btn, .clk-st"))) return;
    if (!isPhone() && t === app.canvas) return;
    close(false);
  }, true);
  // a card opened while the panel is up: on a phone (one bottom sheet at a time), and on a wide screen when the card
  // would sit under the panel (both at the left), the panel makes way for the newer thing
  const underPanel = () => {
    const p = panel.getBoundingClientRect();
    return [...document.querySelectorAll("#cards > .card:not(.closing)")].some((c) => { const r = c.getBoundingClientRect(); return r.width && r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top; });
  };
  app.on("card-open", () => { if (open && (isPhone() || underPanel())) close(false); });

  // the Preview chip in the status line: one tap, back to live
  function updateChip() {
    if (!previewing()) { ui.status("preview", ""); return; }
    ui.status("preview", `<button type="button" class="clk-st" aria-label="Previewing another time or sky. Back to live" title="Previewing another time or sky. Click to go back to live">Preview<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8"/></svg></button>`);
  }
  document.addEventListener("click", (e) => {
    const b = e.target && e.target.closest && e.target.closest(".clk-st");
    if (!b) return;
    const hadFocus = document.activeElement === b;
    backToLive();
    if (hadFocus || e.detail === 0) { const c = btnEl(); if (c) c.focus(); }
  });

  // ---------------------------------------------------------------- the time
  // a drag sends many inputs: the clock moves once per animation frame at most (each move draws one frame)
  let pendingMin = null, rafPending = 0;
  function setMinutes(m) {
    pendingMin = clamp(Math.round(m), 0, 1439);
    if (!rafPending) rafPending = requestAnimationFrame(applyMinutes);
    shown(pendingMin);
  }
  function applyMinutes() {
    rafPending = 0;
    if (pendingMin == null) return;
    const d = day || dayOf(app.now().getTime());
    const t = Math.min(d.start + pendingMin * MIN, d.end - MIN);
    pendingMin = null;
    moment = null;
    // a preview holds its moment (the clock stops there); a running time-lapse runs on from it
    app.setClock({ time: t, speed: lapsing() ? app.clock.speed : 0 });
    changed();
  }
  range.addEventListener("input", () => setMinutes(+range.value));
  range.addEventListener("keydown", (e) => {
    const k = e.key, big = e.shiftKey ? 60 : 5;
    let m = +range.value;
    if (k === "ArrowLeft" || k === "ArrowDown") m -= big;
    else if (k === "ArrowRight" || k === "ArrowUp") m += big;
    else if (k === "PageDown") m -= 60;
    else if (k === "PageUp") m += 60;
    else if (k === "Home") m = 0;
    else if (k === "End") m = 1439;
    else return;
    e.preventDefault();
    range.value = String(clamp(m, 0, 1439));
    setMinutes(+range.value);
  });
  // the shown time (the big one and the slider's spoken value) while the clock catches up
  function shown(m) {
    const d = day || dayOf(app.now().getTime());
    const t = d.start + m * MIN, txt = fmtHM(t);
    const [hm, ap] = txt.split(" ");
    timeEl.innerHTML = `<b>${esc(hm)}</b> ${esc(ap || "")}`;
    range.setAttribute("aria-valuetext", `${txt}, ${DATE.format(t)}`);
  }

  // ---------------------------------------------------------------- the time-lapse
  // asks for frames only while it runs (the light sweeps on every frame); nothing otherwise
  app.addLayer({ id: "clock-lapse", z: 0, fps: () => (lapsing() ? (app.mobile ? 20 : 30) : 0) });
  function play(on) {
    moment = null;
    if (on) app.setClock({ speed: lapseSpeed });
    else app.setClock({ time: app.now(), speed: 0 });
    changed();
  }
  playBtn.addEventListener("click", () => play(!lapsing()));
  panel.querySelectorAll("[data-speed]").forEach((b) => b.addEventListener("click", () => {
    lapseSpeed = +b.dataset.speed;
    if (lapsing()) app.setClock({ speed: lapseSpeed });
    changed();
  }));
  // the panel follows the running clock (a few times a second is plenty for the thumb and the text)
  let lastFollow = 0;
  app.on("frame", () => {
    if (!open || !lapsing()) return;
    const n = performance.now();
    if (n - lastFollow < 120) return;
    lastFollow = n;
    renderTime();
  });

  // ---------------------------------------------------------------- season, sky, snow (applied a moment after the last tap)
  let styleTimer = 0, want = null;   // { season?, sky?, snow? } not yet applied
  function queue(patch) {
    want = Object.assign(want || {}, patch);
    clearTimeout(styleTimer);
    styleTimer = setTimeout(applyStyle, STYLE_DELAY);
    if (patch.season !== undefined || patch.snow !== undefined) setBusy(true);
  }
  function applyStyle() {
    styleTimer = 0;
    const w = want; want = null;
    if (!w) return;
    const ver = app.tiles.ver;
    if (w.season !== undefined) {
      const s = w.season === "auto" ? seasonFor(app.now()) : w.season;
      if (app.tileStyle.season !== s) app.setTileStyle({ season: s });
    }
    if (hasWeather && (w.sky !== undefined || w.snow !== undefined)) {
      const o = {};
      if (w.sky !== undefined) o.preset = w.sky === "real" ? null : w.sky;
      if (w.snow !== undefined) o.snow = w.snow;
      app.setWeather(o);
    }
    if (app.tiles.ver !== ver) { busyTiles = true; busySince = performance.now(); setBusy(true); }
    else if (!busyTiles) setBusy(false);
    changed();
  }
  // "Repainting…" until the base tiles of the view are all in at the new style
  let busyTiles = false, busySince = 0;
  function setBusy(on) {
    const txt = on ? "Repainting the map…" : "";
    if (busyEl.textContent !== txt) busyEl.textContent = txt;
    busyEl.classList.toggle("on", !!on);
  }
  app.on("frame", () => {
    if (!busyTiles) return;
    if (app.tiles.complete(app.view, ["base"]) || performance.now() - busySince > 30000) { busyTiles = false; if (!want) setBusy(false); }
  });
  panel.querySelectorAll("[data-season]").forEach((b) => b.addEventListener("click", () => {
    seasonPref = b.dataset.season; moment = null;
    queue({ season: seasonPref });
    render();
  }));
  let skyPref = wo().preset || "real";
  panel.querySelectorAll("[data-sky]").forEach((b) => b.addEventListener("click", () => {
    skyPref = b.dataset.sky; moment = null;
    queue({ sky: skyPref });
    render();
  }));
  let snowPref = wo().snow;   // null: as the sky has it
  if (snowBox) snowBox.addEventListener("change", () => {
    snowPref = snowBox.checked ? 0.8 : 0; moment = null;
    queue({ snow: snowPref });
    render();
  });

  // ---------------------------------------------------------------- moments
  /** the campus day for a moment: today's, or the same day of the nearest month the moment belongs to */
  function momentDay(m) {
    const now = app.now().getTime(), p = parts(now);
    if (!m.months || m.months.includes(p.mo)) return dayOf(now);
    let best = now, gap = Infinity;
    for (const mo of m.months) for (let y = p.y - 1; y <= p.y + 1; y++) {
      const dd = Math.min(p.d, new Date(Date.UTC(y, mo, 0)).getUTCDate());
      const t = dayStart(Date.UTC(y, mo - 1, dd, 17));   // (17:00 UTC: midday on campus, that date)
      if (Math.abs(t - now) < gap) { gap = Math.abs(t - now); best = t; }
    }
    return dayOf(best);
  }
  function applyMoment(m) {
    const d = momentDay(m);
    moment = m.id;
    seasonPref = m.season; skyPref = m.sky; snowPref = m.snow ?? null;
    app.setClock({ time: Math.round(m.at(d) / MIN) * MIN, speed: 0 });
    queue({ season: m.season, sky: m.sky, snow: snowPref });
    changed();
  }
  panel.querySelectorAll("[data-mo]").forEach((b) => b.addEventListener("click", () => {
    const m = MOMENTS.find((x) => x.id === b.dataset.mo);
    if (m) applyMoment(m);
  }));

  // ---------------------------------------------------------------- back to live
  function backToLive() {
    seasonPref = "auto"; skyPref = "real"; snowPref = null; moment = null;
    const ver = app.tiles.ver;
    app.setClock(null);
    // (all at once, not a moment later: nothing to wait for)
    clearTimeout(styleTimer); styleTimer = 0; want = null;
    if (hasWeather) app.setWeather({ preset: null, snow: null });
    const s = seasonFor(app.now());
    if (app.tileStyle.season !== s) app.setTileStyle({ season: s });
    if (app.tiles.ver !== ver) { busyTiles = true; busySince = performance.now(); }
    setBusy(busyTiles);
    changed();
    if (ui.toast) ui.toast("Back to the live campus");
  }
  liveBtn.addEventListener("click", () => {
    backToLive();
    // the button goes quiet once live: keep the keyboard in the panel
    range.focus();
  });

  // ---------------------------------------------------------------- the season follows the date while it is "today's"
  app.on("clock", () => {
    if (seasonPref === "auto" && !want) {
      const s = seasonFor(app.now());
      if (app.tileStyle.season !== s) queue({ season: "auto" });
    }
    if (open) render();
    updateChip();
  });
  app.on("weather", () => { if (open) renderSky(); });
  app.on("style", () => { if (open) renderSky(); });

  // ---------------------------------------------------------------- the address bar keeps the scene
  let urlTimer = 0;
  function changed() {
    updateChip();
    if (open) render();
    clearTimeout(urlTimer);
    urlTimer = setTimeout(writeURL, 350);
  }
  function writeURL() {
    const sp = new URLSearchParams(location.search);
    for (const k of ["time", "speed", "season", "weather", "snow"]) sp.delete(k);
    if (app.clock.simulated) {
      sp.set("time", isoCampus(app.now().getTime()));
      if (app.clock.speed !== 1) sp.set("speed", String(app.clock.speed));
    }
    if (seasonPref !== "auto") sp.set("season", seasonPref);
    const o = wo();
    if (o.preset) sp.set("weather", o.preset);
    if (o.snow != null) sp.set("snow", String(o.snow));
    const qs = sp.toString().replace(/%3A/gi, ":").replace(/%2C/gi, ",").replace(/=(?=&|$)/g, "");
    try { history.replaceState(history.state, "", `${location.pathname}${qs ? "?" + qs : ""}${location.hash}`); } catch { /* sandboxed */ }
  }

  // ---------------------------------------------------------------- drawing the panel
  let trackKey = "";
  function renderTrack(d) {
    const key = `${d.start}|${body.dataset.ui}`;
    if (key === trackKey) return;
    trackKey = key;
    const stops = [], span = d.end - d.start, N = 96;
    for (let i = 0; i <= N; i++) {
      const t = d.start + (span * i) / N;
      const alt = app.sun ? app.sun.at(t).alt : Math.sin(((t - d.start) / span - 0.25) * Math.PI * 2) * 30;
      const [r, g, b] = skyRGB(alt, t < (d.rise + d.set) / 2);
      stops.push(`rgb(${r | 0},${g | 0},${b | 0}) ${((i / N) * 100).toFixed(2)}%`);
    }
    range.style.setProperty("--clk-track", `linear-gradient(90deg, ${stops.join(",")})`);
    const pct = (t) => clamp(((t - d.start) / span) * 100, 0, 100);
    const mk = (t, cls, label, icon) => `<span class="clk-mk ${cls}" style="--x:${pct(t).toFixed(2)}%"><span class="clk-mk-l">${icon}${esc(label)}</span></span>`;
    const up = `<svg viewBox="0 0 20 20"><path d="M4 14.5h12M6.6 14.5a3.4 3.4 0 0 1 6.8 0M10 4.5v4M8 6.4l2-2 2 2"/></svg>`;
    const down = `<svg viewBox="0 0 20 20"><path d="M4 14.5h12M6.6 14.5a3.4 3.4 0 0 1 6.8 0M10 4.5v4M8 6.6l2 2 2-2"/></svg>`;
    marks.innerHTML = `<span class="clk-q" style="--x:25%"></span><span class="clk-q" style="--x:50%"></span><span class="clk-q" style="--x:75%"></span>` +
      mk(d.rise, "rise", fmtHM(d.rise), up) + mk(d.set, "set", fmtHM(d.set), down) + `<span class="clk-realnow"></span>`;
    // where the real clock stands, when it is on this date
    realNowAt();
  }
  function realNowAt() {
    const el = marks.querySelector(".clk-realnow");
    if (!el || !day) return;
    const t = Date.now(), on = app.clock.simulated && t >= day.start && t < day.end;
    el.hidden = !on;
    if (on) el.style.setProperty("--x", `${(((t - day.start) / (day.end - day.start)) * 100).toFixed(2)}%`);
  }
  function renderTime() {
    const ms = app.now().getTime(), d = dayOf(ms);
    renderTrack(d);
    const m = minutesOf(ms, d);
    if (pendingMin == null && !dragging && +range.value !== m) range.value = String(m);
    if (pendingMin == null) shown(m);
    dateEl.textContent = DATE.format(ms);
    const lap = lapsing();
    // (its name says what a press does, Play or Pause, so it is not also a pressed/unpressed toggle: that would read
    // "Pause the time-lapse, pressed")
    playBtn.toggleAttribute("data-on", lap);
    playBtn.querySelector("span").textContent = lap ? "Pause" : "Time-lapse";
    playBtn.setAttribute("aria-label", lap ? "Pause the time-lapse" : "Play a time-lapse of the day");
  }
  let dragging = false;
  range.addEventListener("pointerdown", () => { dragging = true; });
  window.addEventListener("pointerup", () => { dragging = false; }, true);
  function renderSky() {
    const ts = app.tileStyle || {};
    if (snowBox) {
      snowBox.checked = (ts.snow || 0) >= 0.3;
      snowNote.textContent = snowPref == null ? "with the sky" : "";
    }
    const real = panel.querySelector('[data-sky="real"]');
    if (real) {
      const W = app.weather || {};
      const t = W.source === "live" ? [W.tempF != null ? `${Math.round(W.tempF)}°F` : "", W.text].filter(Boolean).join(", ") : "";
      real.title = t ? `The live weather: ${t}` : "The live weather";
    }
  }
  function render() {
    renderTime();
    const pv = previewing();
    modeEl.textContent = pv ? "Preview" : "Live";
    modeEl.classList.toggle("pv", pv);
    panel.classList.toggle("is-preview", pv);
    liveBtn.hidden = !pv;
    for (const b of panel.querySelectorAll("[data-season]")) b.setAttribute("aria-pressed", String(b.dataset.season === seasonPref));
    const sky = skyPref;
    for (const b of panel.querySelectorAll("[data-sky]")) b.setAttribute("aria-pressed", String(b.dataset.sky === sky));
    for (const b of panel.querySelectorAll("[data-speed]")) b.setAttribute("aria-pressed", String(+b.dataset.speed === lapseSpeed));
    for (const b of panel.querySelectorAll("[data-mo]")) b.setAttribute("aria-pressed", String(b.dataset.mo === moment));
    renderSky();
    realNowAt();
  }
  app.on("theme", () => { trackKey = ""; if (open) render(); });

  // ---------------------------------------------------------------- a second way in: search
  if (ui.addSearchProvider) {
    const words = /^(clock|time|time-?lapse|night|dusk|dawn|sunrise|sunset|golden|midnight|season|seasons|winter|summer|spring|autumn|fall|preview|storm|thunder|fog|foggy|snowy)\b/i;
    ui.addSearchProvider((q) => {
      q = String(q || "").trim();
      if (!words.test(q)) return [];
      const out = [{ label: "Campus clock", sub: "See campus at another time, season or sky", kind: "clock", score: 0.78, go: () => openPanel(false) }];
      const ql = q.toLowerCase();
      for (const m of MOMENTS) {
        const hay = `${m.label} ${m.sub} ${m.season} ${m.sky}`.toLowerCase();
        if (hay.includes(ql) || ql.split(/\s+/).some((w) => w.length > 3 && hay.includes(w))) {
          out.push({ label: m.label, sub: `Campus clock · ${m.sub}`, kind: "moment", score: 0.74, go: () => { applyMoment(m); openPanel(false); } });
        }
      }
      return out;
    });
  }

  // ---------------------------------------------------------------- published
  app.clockPanel = { open: () => openPanel(false), close: () => close(false), toggle: () => toggle(null), backToLive, get previewing() { return previewing(); }, moments: MOMENTS.map((m) => m.id), moment: (id) => { const m = MOMENTS.find((x) => x.id === id); if (m) applyMoment(m); } };
  // a season asked for in the link while "today's" would differ, or a link's preview: the chip from the start
  updateChip();
}

// ------------------------------------------------------------------------------------------------ styles
function injectStyle() {
  if (document.getElementById("clk-style")) return;
  const st = document.createElement("style");
  st.id = "clk-style";
  st.textContent = `
/* the way in: the status line's clock, as a button */
.st-clock-btn { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 5px; height: 24px; margin: 0 -7px; padding: 0 7px; border-radius: 999px; cursor: pointer; color: inherit; font: inherit; white-space: nowrap; }
.st-clock-btn::after { content: ""; flex: none; width: 0; height: 0; margin-left: 1px; border-left: 3.5px solid transparent; border-right: 3.5px solid transparent; border-bottom: 4px solid currentColor; opacity: .5; }
.st-clock-btn:hover { background: var(--hover); }
.st-clock-btn[aria-expanded="true"] { background: var(--hover-strong); }
/* (dark: a tint under the grey date and the scarlet time drops them below 4.5:1, so a ring says it is open instead) */
body[data-ui="dark"] .st-clock-btn[aria-expanded="true"] { background: none; box-shadow: inset 0 0 0 1px var(--mute); }
.st-clock-btn[aria-expanded="true"]::after { transform: rotate(180deg); }
.st-clock-btn:focus-visible { outline: 2px solid var(--scarlet); outline-offset: 0; }
.clk-st { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 4px; height: 20px; padding: 0 6px 0 8px; border-radius: 999px; cursor: pointer;
  background: var(--scarlet); color: #fff; font: 600 10.5px/1 var(--sans); letter-spacing: .07em; text-transform: uppercase; }
.clk-st svg { width: 11px; height: 11px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; }
.clk-st:hover { background: var(--scarlet-deep); }
.clk-st:focus-visible { outline: 2px solid var(--scarlet); outline-offset: 2px; }
body[data-ui="dark"] .clk-st { color: #1c1a17; }
body[data-ui="dark"] .clk-st:hover { color: #fff; }
.st-preview { padding: 0 6px; }
@media (pointer: coarse) {
  .status:has(.st-clock-btn) { height: 34px; }
  .st-clock-btn { height: 30px; }
  .clk-st { height: 26px; padding: 0 8px 0 10px; }
}

/* the panel: above the status line; a bottom sheet on a phone */
.clk-panel { position: fixed; z-index: 30; left: var(--edge); bottom: calc(var(--edge) + var(--bottom) + 40px); width: 352px; max-width: calc(100vw - 2 * var(--edge));
  max-height: calc(100vh - var(--top) - var(--bar-h) - 2 * var(--edge) - 60px - var(--bottom)); overflow: auto; overscroll-behavior: contain; box-sizing: border-box;
  padding: 6px 14px 0; background: var(--card); border: 1px solid var(--line); border-radius: 13px; box-shadow: var(--shadow); color: var(--text);
  font: 400 13px/1.4 var(--sans); animation: clk-in .16s ease-out; }
.clk-panel[hidden] { display: none; }
@keyframes clk-in { from { opacity: 0; transform: translateY(6px); } }
.clk-grip { display: none; }
.clk-head { display: flex; align-items: center; gap: 8px; padding: 6px 0 2px; }
.clk-head h2 { margin: 0; font: 600 17px/1.2 var(--serif); color: var(--ink); }
.clk-mode { font: 600 10.5px/1 var(--sans); letter-spacing: .08em; text-transform: uppercase; color: var(--mute); display: inline-flex; align-items: center; gap: 5px; }
.clk-mode::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; opacity: .7; }
.clk-mode.pv { color: var(--scarlet); }
.clk-x { margin-left: auto; width: 32px; height: 32px; display: grid; place-items: center; border: 0; border-radius: 9px; background: none; color: var(--mute); margin-right: -8px; }
.clk-x:hover { background: var(--hover); color: var(--ink); }
.clk-x .ico { width: 18px; height: 18px; }
.clk-now { display: flex; align-items: baseline; gap: 10px; margin: 4px 0 6px; }
.clk-time { font: 400 15px/1 var(--serif); color: var(--mute); font-variant-numeric: lining-nums tabular-nums; }
.clk-time b { font: 600 30px/1 var(--serif); font-variation-settings: "opsz" 72; letter-spacing: -.01em; color: var(--ink); }
.is-preview .clk-time b { color: var(--scarlet); }
.clk-date { font: 500 12.5px/1 var(--sans); color: var(--mute); }

/* the slider: the day's sky as its track */
.clk-track { position: relative; padding: 4px 0 22px; }
.clk-range { -webkit-appearance: none; appearance: none; display: block; width: 100%; height: 30px; margin: 0; background: transparent; cursor: pointer; touch-action: none; }
.clk-range::-webkit-slider-runnable-track { height: 14px; border-radius: 7px; background: var(--clk-track, var(--line)); box-shadow: inset 0 0 0 1px rgba(40, 30, 20, .14), inset 0 1px 2px rgba(40, 30, 20, .18); }
.clk-range::-moz-range-track { height: 14px; border-radius: 7px; background: var(--clk-track, var(--line)); box-shadow: inset 0 0 0 1px rgba(40, 30, 20, .14), inset 0 1px 2px rgba(40, 30, 20, .18); }
.clk-range::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 22px; height: 22px; margin-top: -4px; border-radius: 50%; background: var(--card); border: 2px solid var(--ink); box-shadow: 0 2px 5px -1px rgba(40, 30, 20, .45); }
.clk-range::-moz-range-thumb { width: 18px; height: 18px; border-radius: 50%; background: var(--card); border: 2px solid var(--ink); box-shadow: 0 2px 5px -1px rgba(40, 30, 20, .45); }
.is-preview .clk-range::-webkit-slider-thumb { border-color: var(--scarlet); }
.is-preview .clk-range::-moz-range-thumb { border-color: var(--scarlet); }
.clk-range:focus { outline: none; }
.clk-range:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 3px var(--card), 0 0 0 5px var(--scarlet); }
.clk-range:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 3px var(--card), 0 0 0 5px var(--scarlet); }
.clk-marks { position: absolute; left: 11px; right: 11px; top: 4px; bottom: 0; pointer-events: none; }
.clk-q { position: absolute; left: var(--x); top: 25px; width: 1px; height: 4px; background: var(--mute); opacity: .5; }
.clk-mk { position: absolute; left: var(--x); top: 8px; width: 0; }
.clk-mk::before { content: ""; position: absolute; left: -.5px; top: 0; width: 1px; height: 14px; background: rgba(255, 255, 255, .75); mix-blend-mode: overlay; }
.clk-mk-l { position: absolute; top: 21px; left: 0; transform: translateX(-50%); display: inline-flex; align-items: center; gap: 2px; font: 500 11px/1 var(--sans); color: var(--mute); white-space: nowrap; font-variant-numeric: tabular-nums; }
.clk-mk-l svg { width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.clk-realnow { position: absolute; left: var(--x); top: 3px; width: 6px; height: 6px; margin-left: -3px; border-radius: 50%; background: var(--card); box-shadow: 0 0 0 1.5px var(--ink); }
.clk-realnow::after { content: "now"; position: absolute; left: 50%; bottom: 8px; transform: translateX(-50%); font: 600 9px/1 var(--sans); letter-spacing: .06em; text-transform: uppercase; color: var(--mute); }

/* time-lapse */
.clk-lapse { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 0 0 4px; }
.clk-play { display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 14px 0 10px; border: 1px solid var(--line); border-radius: 999px; background: var(--card); color: var(--ink); font: 500 13px/1 var(--sans); }
.clk-play:hover { border-color: var(--scarlet); }
.clk-play[data-on] { background: var(--scarlet); border-color: var(--scarlet); color: #fff; }
body[data-ui="dark"] .clk-play[data-on] { color: #1c1a17; }
.clk-pi { width: 16px; height: 16px; fill: currentColor; }
.clk-p2 { display: none; }
.clk-play[data-on] .clk-p1 { display: none; }
.clk-play[data-on] .clk-p2 { display: inline; }
.clk-speed { display: inline-flex; align-items: center; gap: 4px; }
.clk-speed-l { font-size: 12px; color: var(--mute); margin-right: 2px; }

/* chips: moments, seasons, skies */
.clk-h { margin: 12px 0 6px; font: 600 10.5px/1 var(--sans); letter-spacing: .09em; text-transform: uppercase; color: var(--mute); }
.clk-seg { display: flex; flex-wrap: wrap; gap: 5px; }
.clk-chip { min-height: 30px; padding: 0 11px; border: 1px solid var(--line); border-radius: 999px; background: var(--card); color: var(--text); font: 500 12.5px/1 var(--sans); }
.clk-chip:hover { border-color: var(--scarlet); color: var(--ink); }
.clk-chip[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--card); }
.clk-speed .clk-chip { min-height: 28px; padding: 0 9px; }
.clk-moments { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; }
.clk-mo { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--well); text-align: left; color: var(--text); }
.clk-mo b { font: 600 14px/1.2 var(--serif); color: var(--ink); }
.clk-mo span { font-size: 11.5px; color: var(--mute); }
.clk-mo:hover { border-color: var(--scarlet); }
.clk-mo[aria-pressed="true"] { border-color: var(--scarlet); box-shadow: inset 0 0 0 1px var(--scarlet); background: var(--card); }
.clk-snow { margin: 8px -10px 0; }
.clk-busy { margin: 6px 0 0; min-height: 0; font-size: 12px; color: var(--mute); display: flex; align-items: center; gap: 7px; }
.clk-busy:empty { display: none; }
.clk-busy.on::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--scarlet); animation: clk-pulse 1s ease-in-out infinite alternate; }
@keyframes clk-pulse { from { opacity: .25; } to { opacity: 1; } }
.clk-foot { position: sticky; bottom: 0; z-index: 1; display: flex; align-items: center; gap: 10px; margin-top: 12px; padding: 10px 0 12px; border-top: 1px solid var(--line); background: var(--card); }
.clk-note { flex: 1; margin: 0; font-size: 11.5px; line-height: 1.4; color: var(--mute); }
.clk-dot { display: inline-block; width: 7px; height: 7px; margin-right: 6px; border-radius: 50%; background: #3f9b4b; vertical-align: 0; }
.clk-live { flex: none; min-height: 34px; padding: 0 14px; border: 0; border-radius: 999px; background: var(--scarlet); color: #fff; font: 600 13px/1 var(--sans); box-shadow: var(--shadow-sm); }
.clk-live:hover { background: var(--scarlet-deep); }
body[data-ui="dark"] .clk-live { color: #1c1a17; }
body[data-ui="dark"] .clk-live:hover { color: #fff; }

@media (max-width: 640px) {
  .clk-panel { left: 0; right: 0; bottom: 0; width: auto; max-width: none; max-height: min(58vh, calc(100% - var(--top) - var(--bar-h) - 2 * var(--edge) - 8px)); z-index: 28;
    border-radius: 18px 18px 0 0; border-bottom: 0; padding: 0 16px; box-shadow: 0 -10px 30px -12px rgba(60, 40, 20, .35); animation: sheet-in .28s cubic-bezier(.2, .8, .3, 1); }
  .clk-grip { display: block; position: sticky; top: 0; z-index: 1; height: 14px; margin: 0 -16px; background: var(--card); }
  .clk-grip::before { content: ""; display: block; width: 38px; height: 4px; margin: 7px auto 0; border-radius: 2px; background: var(--line); }
  .clk-head { padding-top: 0; }
  .clk-x { width: 40px; height: 40px; }
  .clk-chip { min-height: 36px; padding: 0 13px; font-size: 13px; }
  .clk-speed .clk-chip { min-height: 36px; }
  .clk-play, .clk-live { min-height: 40px; height: 40px; }
  .clk-range { height: 40px; }
  .clk-range::-webkit-slider-thumb { width: 28px; height: 28px; margin-top: -7px; }
  .clk-range::-moz-range-thumb { width: 24px; height: 24px; }
  .clk-marks { left: 14px; right: 14px; top: 9px; }
  /* the moments: one row to swipe through, so the sheet stays short */
  .clk-moments { display: flex; gap: 8px; overflow-x: auto; overscroll-behavior-x: contain; scroll-snap-type: x proximity; margin: 0 -16px; padding: 0 16px 2px; scroll-padding: 0 16px; scrollbar-width: none; }
  .clk-moments::-webkit-scrollbar { display: none; }
  .clk-mo { flex: none; width: 41%; padding: 9px 10px; scroll-snap-align: start; }
  .clk-foot { padding-bottom: calc(10px + var(--bottom)); }
}
@media (prefers-reduced-motion: reduce) {
  .clk-panel { animation: none; }
  .clk-busy.on::before { animation: none; }
}
`;
  document.head.append(st);
}
