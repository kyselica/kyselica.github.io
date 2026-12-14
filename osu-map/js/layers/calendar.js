// The campus calendar and its own small scenes: Light Up the Lake and finals week.
//
// Made up but plausible, like the rest of the whimsy: nothing here is a live feed. The scenes follow the campus clock
// (app.now(), read again whenever the minute changes, so a simulated clock or a jump of days is followed without a
// reload), the season and app.weather, and the academic dates in TERMS below.
//
// - Light Up the Lake ("lake-lights", z 82.2, after the night-lights tiles; follows the "sky" switch). Every winter the
//   student organisation Ohio Staters, Inc. strings tens of thousands of lights through the trees round Mirror Lake.
//   On the map they come on at dusk and go off at dawn, from the Thursday a week before Thanksgiving to the end of
//   January: warm white strings wrapped round the trunks and main limbs of the bare trees (render.js treeForm gives
//   their limbs exactly as drawn), garlands through leafy and evergreen crowns, warm pools of light on the grass or snow
//   beneath, and their reflection in the lake, or a soft sheen when birds.js says it is frozen. The still picture is
//   drawn once per view into a canvas on the base map's pixel grid and laid over the night tint with "lighter"; whatever
//   stands in front of a lit tree is rubbed out of it in the tiles' own draw order (renderer.silhouette, as atmosphere.js
//   does for the floodlit towers), so the light never shows through a building or a tree in front. While the view zooms
//   the picture is only stretched; it is drawn again once the view holds still. Zoomed in, a few bulbs glint now and then
//   (8 fps, only while on screen, never with prefers-reduced-motion). A click on the lit trees or the lake opens a card.
// - Finals week (no layer of its own). The night-lights tiles take a style key, finals (core/render.js litShare; it
//   redraws only the lights tiles, core/tiles.js): Thompson Library and the 18th Avenue Library light every window all
//   night while the classroom buildings round them go mostly dark. The status line gains a quiet "Finals week" marker
//   that opens a card with the term's dates. life.js reads app.calendar.walkers and .classes: fewer walkers by day and
//   more late at night in finals week, far fewer over the break, no class-change rush outside term.
// - Commencement ("commencement", z 36.2, under the night tint; follows the "people" switch). On the registrar's
//   commencement day, for a ceremony whose place and hour are in GRAD below (checked on the university's pages), the
//   graduates walk to the venue in black gowns and flat caps with their families from about two and a half hours before,
//   stand round its doors in little groups before and after, throw their caps when it ends and walk away again. The walks
//   are the game-day crowd's own routes to the venue (events.js, app.events.crowd: the venues, their walk graphs and
//   routes); the walkers are drawn here, in the game-day fans' manner with a gown and a cap. The status line gains a
//   "Commencement" part that opens a card (where, when, a link to the commencement page; the scene is a simulation).
// - Winter break and summer break (no drawing; life.js already thins the walkers out): a quiet status part that opens a
//   card with the first day of the next term and the buses' reduced break service.
// - Orton Hall's bells live in sound.js (bells()), since they need the Sound switch; the cards ring its "chime" cue.
//
// app.calendar = { date, term, phase: "classes"|"finals"|"break"|"recess"|null, finals, examDay, examN, examOf, break,
//   classes, walkers, commencement, grad ({ term, venue, at } or null), breakName ("Winter break"|"Summer break"|
//   "Between terms"|null), nextStart, lakeSeason, lakeLights (0..1, how lit right now), forced: { lake, finals, commencement },
//   terms, debug } — one object updated in place; "calendar" is emitted when any of it changes.
// Test switches: ?lake=lights|off · ?finals=1|0 · ?commencement=1|0 (each forces its scene on or off whatever the date,
// hour and weather; the lights still follow their Layers switch; a forced commencement is the next one in GRAD, held
// on the campus clock's own day at its usual hour).
import { addFinder } from "./life.js";

const TAU = Math.PI * 2;
const TZ = "America/New_York";

// The academic calendar (Columbus campus), from the University Registrar's five-year view of the academic calendar,
// https://registrar.osu.edu/academic-calendar/academic-calendar-5-year-view-2023-2028/ (checked December 14, 2026; the
// page says it was last updated November 18, 2026). Add a term only from dates checked there; outside these dates the
// scenes simply do not happen. The page gives no times of day, so none are claimed.
//   start: first day of classes · last: last day of classes · exams: the final examination days · grad: commencement ·
//   recess: [first, last] days with no classes inside the term (spring break)
//   quiet: summer term, whose finals are "given during the last class meeting": no finals week on the map
const TERMS = [
  { name: "Autumn 2025", start: "2025-08-26", last: "2025-12-10", exams: ["2025-12-12", "2025-12-15", "2025-12-16", "2025-12-17", "2025-12-18"], grad: "2025-12-21" },
  { name: "Spring 2026", start: "2026-01-12", last: "2026-04-27", exams: ["2026-04-29", "2026-04-30", "2026-05-01", "2026-05-04", "2026-05-05"], grad: "2026-05-10", recess: ["2026-03-16", "2026-03-20"] },
  { name: "Summer 2026", start: "2026-05-11", last: "2026-07-30", exams: ["2026-08-03", "2026-08-04", "2026-08-05"], grad: "2026-08-09", quiet: true },
  { name: "Autumn 2026", start: "2026-08-25", last: "2026-12-09", exams: ["2026-12-11", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"], grad: "2026-12-20" },
  { name: "Spring 2027", start: "2027-01-11", last: "2027-04-26", exams: ["2027-04-28", "2027-04-29", "2027-04-30", "2027-05-03", "2027-05-04"], grad: "2027-05-09", recess: ["2027-03-15", "2027-03-19"] },
  { name: "Autumn 2027", start: "2027-08-24", last: "2027-12-08", exams: ["2027-12-10", "2027-12-13", "2027-12-14", "2027-12-15", "2027-12-16"], grad: "2027-12-19" },
];
const REGISTRAR = "https://registrar.osu.edu/academic-calendar/academic-calendar-5-year-view-2023-2028/";
// Commencement: where and when, only for ceremonies checked on the university's own pages (a term not listed here has
// the status part and card on its day, but nothing drawn and no hour claimed).
//   Autumn 2026: Sunday, December 20, 2026, 2:00 p.m., Schottenstein Center; "approximately 2 1/2 to 3 hours"; no tickets.
//   Sources, read December 14, 2026: https://commencement.osu.edu/ and Ohio State News, "Business, civic leader Corrine
//   Burger to deliver autumn commencement address" (November 30, 2026), https://news.osu.edu/business-civic-leader-corrine-burger-to-deliver-autumn-commencement-address/
//   venue: a key of app.events.crowd.venues ("arena": the Schottenstein Center, "stadium": Ohio Stadium) · at: the hour
//   it begins (local) · len: minutes it runs on the map (2 h 45, inside the page's "2 1/2 to 3 hours")
const COMMENCEMENT_URL = "https://commencement.osu.edu/";
const GRAD = {
  "Autumn 2026": { venue: "arena", place: "the Schottenstein Center", at: 14, atText: "2 p.m.", len: 165 },
};
// Campus buses over a break: "CABS runs reduced service during academic breaks and no service on university holidays."
// (https://ttm.osu.edu/cabs, read December 14, 2026; the winter's own notice, https://ttm.osu.edu/winter-break, dated
// December 8, 2026: reduced service Monday – Friday, none overnight, at weekends or on December 24, 25 and January 1.)
const CABS_BREAK = "https://ttm.osu.edu/cabs", CABS_WINTER = "https://ttm.osu.edu/winter-break";
const DAY_START = 5;    // a campus day runs from 5 a.m. (the small hours belong to the night before)

// Light Up the Lake
const LAKE_NEAR = 30, LAKE_FAR = 42;   // trees this close to the shore are lit (and some out to LAKE_FAR)
const PAD = 160;                       // device px drawn beyond the screen's edge, so a short pan needn't redraw
const TWINKLE_FPS = 8;
const TW_CAP = 900;                    // glinting bulbs kept at most
const BULB = [255, 233, 188];          // warm white
const HALO = [255, 176, 92];
const MIRROR = [255, 190, 104];        // bulbs seen in the water: warmer (added to the blue they would turn white)

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function hashInt(a, b) {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d); h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}
const hash01 = (a, b) => hashInt(a, b) / 4294967296;
function makeCanvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function pointIn(f, x, y) {
  let inside = false;
  for (let i = 0, n = f.length, j = n - 2; i < n; j = i, i += 2) {
    const xi = f[i], yi = f[i + 1], xj = f[j], yj = f[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ------------------------------------------------------------------------------------------------ dates
const DAY_FMT = (() => { try { return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }); } catch { return null; } })();
const HOUR_FMT = (() => { try { return new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour12: false, hour: "numeric", minute: "numeric" }); } catch { return null; } })();
/** the campus date ("YYYY-MM-DD") of the instant ms − shiftH hours */
function isoDate(ms, shiftH = 0) {
  const d = new Date(ms - shiftH * 3600e3);
  if (DAY_FMT) return DAY_FMT.format(d);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function localHour(ms) {
  const d = new Date(ms);
  if (!HOUR_FMT) return d.getHours() + d.getMinutes() / 60;
  let h = 0, m = 0;
  for (const p of HOUR_FMT.formatToParts(d)) { if (p.type === "hour") h = +p.value % 24; else if (p.type === "minute") m = +p.value; }
  return h + m / 60;
}
const dayNum = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;
const isoOf = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], WDL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const wdOf = (iso) => new Date(dayNum(iso) * 864e5).getUTCDay();
const fmtDay = (iso, long) => `${(long ? WDL : WD)[wdOf(iso)]}, ${(long ? MONL : MON)[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}`;
/** the Thursday a week before Thanksgiving (the fourth Thursday of November) in year y, as "YYYY-MM-DD" */
function lakeStart(y) {
  const dow1 = new Date(Date.UTC(y, 10, 1)).getUTCDay();
  const thanksgiving = 1 + ((4 - dow1 + 7) % 7) + 21;
  return `${y}-11-${String(thanksgiving - 7).padStart(2, "0")}`;
}
/** is the night that began on campus date iso inside the lights' season (the Thursday before Thanksgiving … January 31)? */
function inLakeSeason(iso) {
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7);
  return m === 12 || m === 1 || (m === 11 && iso >= lakeStart(y));
}
/** the dates of the season the night of iso falls in (or the next one): [first night, last night] */
function lakeSeasonOf(iso) {
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7);
  const y0 = m === 1 ? y - 1 : y;
  return [lakeStart(y0), `${y0 + 1}-01-31`];
}

/** where campus date iso falls in TERMS */
function phaseOf(iso) {
  for (let i = 0; i < TERMS.length; i++) {
    const T = TERMS[i], lastExam = T.exams[T.exams.length - 1];
    if (iso >= T.start && iso <= T.last) {
      if (T.recess && iso >= T.recess[0] && iso <= T.recess[1]) return { term: T, phase: "recess" };
      return { term: T, phase: "classes" };
    }
    if (iso > T.last && iso <= lastExam) return { term: T, phase: T.quiet ? "exams" : "finals" };
    const N = TERMS[i + 1];
    if (N && iso > lastExam && iso < N.start) return { term: T, phase: "break", next: N };
  }
  return { term: null, phase: null };
}

export function init(app) {
  const { data, geo, view, scene } = app;
  if (!data || !geo || !view) return;
  const renderer = app.renderer;
  const P = app.params;
  const word = (k) => (P.get(k) || "").trim().toLowerCase();
  const FORCE_LAKE = /^(lights|on|1|true|yes)$/.test(word("lake")) ? 1 : /^(off|0|false|no)$/.test(word("lake")) ? -1 : 0;
  const FORCE_FINALS = P.has("finals") ? (/^(off|0|false|no)$/.test(word("finals")) ? -1 : 1) : 0;
  const FORCE_GRAD = P.has("commencement") ? (/^(off|0|false|no)$/.test(word("commencement")) ? -1 : 1) : 0;
  const reduceMQ = matchMedia("(prefers-reduced-motion: reduce)");
  let calm = reduceMQ.matches;
  if (reduceMQ.addEventListener) reduceMQ.addEventListener("change", (e) => { calm = e.matches; app.requestRender("calendar"); });
  app.whimsy = app.whimsy || {};
  app.whimsy.lakeLights = 0;

  // ================================================================================================ the state
  const cal = app.calendar = {
    date: "", term: null, phase: null, finals: false, examDay: false, examN: 0, examOf: 0, break: false, classes: true,
    walkers: 1, commencement: false, grad: null, breakName: null, nextStart: null, lakeSeason: false, lakeLights: 0,
    forced: { lake: FORCE_LAKE > 0, finals: FORCE_FINALS > 0, commencement: FORCE_GRAD > 0 },
    terms: TERMS,
  };
  let lastMin = -1, stateKey = "";
  function update(force) {
    const ms = app.now().getTime(), min = Math.floor(ms / 60000);
    if (!force && min === lastMin) return;
    lastMin = min;
    // the crowd at a commencement changes by the minute, the standing groups too (one frame a minute that day)
    if (cal.grad) app.requestRender("commencement");
    const iso = isoDate(ms, DAY_START), h = localHour(ms);
    const ph = phaseOf(iso);
    cal.date = iso;
    cal.term = ph.term ? ph.term.name : null;
    cal.phase = ph.phase;
    cal.finals = FORCE_FINALS > 0 || (FORCE_FINALS === 0 && ph.phase === "finals");
    const ex = ph.term ? ph.term.exams.indexOf(iso) : -1;
    cal.examDay = ph.phase === "finals" && ex >= 0;
    cal.examN = ex + 1; cal.examOf = ph.term ? ph.term.exams.length : 0;
    cal.break = ph.phase === "break";
    cal.classes = ph.phase === "classes" || ph.phase === null;
    // walkers: thinner by day in finals week (no classes to go to), more out late (the libraries, the walk home),
    // and far fewer once term is over
    const late = h >= 22 || h < 3, small = h >= 3 && h < 7, day = h >= 8 && h < 18;
    cal.walkers = cal.finals ? (late ? 1.6 : small ? 1.3 : day ? 0.82 : 1.1) : ph.phase === "break" ? 0.35 : ph.phase === "recess" ? 0.55 : 1;
    const gT = gradTerm(iso, ph);
    cal.commencement = FORCE_GRAD > 0 || (FORCE_GRAD === 0 && !!gT);
    cal.grad = cal.commencement && gT && GRAD[gT.name] ? { term: gT.name, venue: GRAD[gT.name].venue, at: GRAD[gT.name].at } : null;
    // the break's name, from the term that comes next (none on commencement day: that has its own part)
    const N = ph.phase === "break" && ph.next;
    cal.breakName = N && !cal.commencement ? (/^Spring/.test(N.name) ? "Winter break" : /^Autumn/.test(N.name) ? "Summer break" : "Between terms") : null;
    cal.nextStart = N ? N.start : null;
    cal.lakeSeason = FORCE_LAKE > 0 || (FORCE_LAKE === 0 && inLakeSeason(isoDate(ms, 12)));
    const key = `${iso}|${cal.phase}|${cal.finals}|${cal.walkers}|${cal.commencement}|${cal.breakName}|${cal.lakeSeason}`;
    if (key !== stateKey) {
      stateKey = key;
      // the night-lights tiles (only they are redrawn): the libraries all lit, the classrooms dark
      if (!!(app.tileStyle && app.tileStyle.finals) !== cal.finals) app.setTileStyle({ finals: cal.finals });
      statusLine();
      if (finCard) { if (cal.finals) finCard.update({ body: finalsBody(), subtitle: finalsSub() }); else finCard.close(); }
      if (gradCard) { if (cal.commencement) gradCard.update({ body: gradBody(), subtitle: gradSub() }); else gradCard.close(); }
      if (breakCard) { if (cal.breakName && cal.breakName === breakOf) breakCard.update({ body: breakBody(), subtitle: breakSub() }); else breakCard.close(); }
      app.requestRender("commencement");
      app.emit("calendar", cal);
    }
  }
  // The minute is looked at on every frame (cheap) and on a slow timer, so a clock that jumps is followed either way.
  app.on("frame", (f) => { if (Math.floor(f.now.getTime() / 60000) !== lastMin) update(false); });
  setInterval(() => { if (!document.hidden) update(false); }, 15000);

  // ================================================================================================ finals week
  function statusLine() {
    if (!app.ui || !app.ui.status) return;
    gradStatus();
    if (!cal.finals) { app.ui.status("finals", ""); return; }
    injectStyle();
    const tip = cal.examDay ? `Final exams, day ${cal.examN} of ${cal.examOf}` : "Finals week";
    app.ui.status("finals", `<button type="button" class="cal-st-btn" data-cal="finals" title="${esc(tip)}"><span class="cal-st-mark" aria-hidden="true"></span>Finals week</button>`);
  }
  document.addEventListener("click", (e) => {
    const b = e.target && e.target.closest && e.target.closest(".cal-st-btn[data-cal]");
    if (!b) return;
    if (b.dataset.cal === "finals") openFinals();
    else if (b.dataset.cal === "commencement") openGrad();
    else if (b.dataset.cal === "break") openBreak();
  });
  let finCard = null;
  const finalsTerm = () => {
    // the term whose finals these are (forced out of season: the next autumn or spring finals in the table, else the last)
    const ph = phaseOf(cal.date || isoDate(app.now().getTime(), DAY_START));
    if (ph.term && ph.phase === "finals") return ph.term;
    const t = TERMS.find((T) => !T.quiet && T.exams[T.exams.length - 1] >= cal.date);
    return t || TERMS[TERMS.length - 1];
  };
  function finalsSub() {
    const T = finalsTerm(), a = T.exams[0], b = T.exams[T.exams.length - 1];
    return `${T.name} · ${MON[+a.slice(5, 7) - 1]} ${+a.slice(8, 10)}–${a.slice(5, 7) === b.slice(5, 7) ? "" : MON[+b.slice(5, 7) - 1] + " "}${+b.slice(8, 10)}`;
  }
  function examRuns(T) {
    // consecutive exam days as ranges: "Friday, December 11" · "Monday, December 14 – Thursday, December 17"
    const out = [];
    let i = 0;
    while (i < T.exams.length) {
      let j = i;
      while (j + 1 < T.exams.length && dayNum(T.exams[j + 1]) === dayNum(T.exams[j]) + 1) j++;
      out.push(i === j ? [T.exams[i]] : [T.exams[i], T.exams[j]]);
      i = j + 1;
    }
    return out;
  }
  function finalsBody() {
    const T = finalsTerm(), today = cal.date;
    const N = TERMS[TERMS.indexOf(T) + 1];
    const el = document.createElement("div");
    el.className = "cal-card";
    const row = (label, html, on) => `<li class="${on ? "cal-now" : ""}"><span class="cal-dt">${esc(label)}</span><span class="cal-dd">${html}</span></li>`;
    const runs = examRuns(T).map((r) => (r.length === 1 ? esc(fmtDay(r[0])) : `${esc(fmtDay(r[0]))} – ${esc(fmtDay(r[1]))}`)).join("<br>");
    const inExams = today >= T.exams[0] && today <= T.exams[T.exams.length - 1];
    let kicker = "Finals week";
    if (cal.examDay) kicker = `Final exams · day ${cal.examN} of ${cal.examOf}`;
    else if (today > T.last && today < T.exams[0]) kicker = "A day to study";
    else if (inExams) kicker = "Between exams";
    const kind = cal.examDay && cal.examN === cal.examOf ? "Last day of exams. Whatever happens today, you made it through a whole term."
      : "Drink some water, take a lap round Mirror Lake, eat something warm, and get some real sleep before the big one. You know more than you think you do.";
    el.innerHTML =
      `<p class="cal-kicker">${esc(kicker)}</p>` +
      `<p class="cal-big">Good luck on your finals.</p>` +
      `<p class="cal-line">${esc(kind)}</p>` +
      `<ul class="cal-dates">` +
      row("Last day of classes", esc(fmtDay(T.last)), today === T.last) +
      row("Final exams", runs, inExams) +
      row("Commencement", esc(fmtDay(T.grad)), today === T.grad) +
      (N ? row(`${N.name.split(" ")[0]} classes begin`, esc(fmtDay(N.start) + (N.start.slice(0, 4) !== T.last.slice(0, 4) ? `, ${N.start.slice(0, 4)}` : "")), false) : "") +
      `</ul>` +
      `<p class="cal-note">On the map: Thompson Library and the 18th Avenue Library keep every window lit through the night, the classroom buildings round them go dark, and fewer people are about by day and more late at night. That part is a drawing, not a live feed; for opening hours see <a href="https://library.osu.edu/" target="_blank" rel="noopener">library.osu.edu</a>.</p>` +
      `<p class="cal-src">${FORCE_FINALS > 0 && !(today >= T.last && today <= T.exams[T.exams.length - 1]) ? "Finals week forced on (?finals=1). " : ""}Dates: the University Registrar's <a href="${REGISTRAR}" target="_blank" rel="noopener">academic calendar</a>.</p>`;
    return el;
  }
  function openFinals() {
    if (!app.ui || !app.ui.card) return;
    injectStyle();
    update(true);
    finCard = app.ui.card({ id: "finals", title: "Finals week", subtitle: finalsSub(), color: "#b3202a", body: finalsBody(), anchor: null, onClose: () => { finCard = null; } });
  }

  // ================================================================================================ commencement
  /** the term whose commencement is on campus date iso (forced: the next one in GRAD, else the last there) */
  function gradTerm(iso, ph) {
    if (FORCE_GRAD < 0) return null;
    if (ph.term && ph.term.grad === iso) return ph.term;
    if (FORCE_GRAD === 0) return null;
    const named = TERMS.filter((T) => GRAD[T.name]);
    return named.find((T) => T.grad >= iso) || named[named.length - 1] || null;
  }
  const gradT = () => TERMS.find((T) => T.name === (cal.grad ? cal.grad.term : "")) || gradTerm(cal.date, phaseOf(cal.date));
  /** minutes from the ceremony's start on the campus clock (NaN without a known hour) */
  function gradMin() {
    if (!cal.grad) return NaN;
    return localHour(app.now().getTime()) * 60 - cal.grad.at * 60;
  }
  function gradStatus() {
    if (!app.ui || !app.ui.status) return;
    injectStyle();
    app.ui.status("commencement", cal.commencement
      ? `<button type="button" class="cal-st-btn" data-cal="commencement" title="Commencement day"><span class="cal-st-cap" aria-hidden="true"></span>Commencement</button>` : "");
    app.ui.status("break", cal.breakName
      ? `<button type="button" class="cal-st-btn cal-st-quiet" data-cal="break" title="${esc(cal.breakName)}: classes begin ${esc(fmtDay(cal.nextStart, true))}">${esc(cal.breakName)}</button>` : "");
  }
  let gradCard = null, breakCard = null, breakOf = null;     // breakOf: the break the open card is about
  function gradSub() {
    const T = gradT(), G = T && GRAD[T.name];
    return T ? `${T.name}${G ? ` · ${G.place.replace(/^the /, "")}` : ""}` : "Commencement";
  }
  function gradBody() {
    const T = gradT(), G = T && GRAD[T.name], el = document.createElement("div");
    el.className = "cal-card";
    const m = gradMin(), on = cal.grad && T && cal.date === T.grad || FORCE_GRAD > 0;
    let kicker = "Commencement day";
    if (G && on && Number.isFinite(m)) kicker = m < 0 ? "Commencement · this afternoon" : m < G.len ? "Commencement · under way" : "Commencement · this evening";
    const when = T ? `${fmtDay(T.grad, true)}, ${T.grad.slice(0, 4)}` : "";
    const where = G ? `The ${T.name.split(" ")[0].toLowerCase()} ceremony is at ${G.place} and begins at ${G.atText}; it lasts about two and a half to three hours.` : "Where and when: see the university's commencement page.";
    el.innerHTML =
      `<p class="cal-kicker">${esc(kicker)}</p>` +
      `<p class="cal-big">Congratulations, graduates.</p>` +
      `<p class="cal-line">${esc(when)}. ${esc(where)}</p>` +
      `<p class="cal-note">${G ? "On the map: graduates in black gowns and caps walk to the arena with their families, gather round its doors before and after, and throw their caps when it is over. That is a simulation of the day, not a view of it." : "Nothing of the day is drawn on the map: the university's pages checked for this site don't give this ceremony's place and hour."} For the day itself, see <a href="${COMMENCEMENT_URL}" target="_blank" rel="noopener">commencement.osu.edu</a>.</p>` +
      `<p class="cal-src">${FORCE_GRAD > 0 && !(T && cal.date === T.grad) ? "Commencement forced on (?commencement=1). " : ""}Date: the University Registrar's <a href="${REGISTRAR}" target="_blank" rel="noopener">academic calendar</a>${G ? `; place and hour: <a href="${COMMENCEMENT_URL}" target="_blank" rel="noopener">commencement.osu.edu</a>, read December 14, 2026` : ""}.</p>`;
    return el;
  }
  function openGrad() {
    if (!app.ui || !app.ui.card) return;
    injectStyle();
    update(true);
    const v = gradVenue();
    gradCard = app.ui.card({ id: "commencement", title: "Commencement", subtitle: gradSub(), color: "#b3202a", body: gradBody(),
      anchor: v ? { x: v.x, y: v.y, z: v.z } : null, onClose: () => { gradCard = null; } });
    try { if (app.sound && app.sound.cue && v) app.sound.cue("chime", { x: v.x, y: v.y }); } catch (e) { /* sound is optional */ }
  }
  function breakSub() {
    const n = cal.nextStart;
    return n ? `Classes begin ${MON[+n.slice(5, 7) - 1]} ${+n.slice(8, 10)}` : "";
  }
  function breakBody() {
    const el = document.createElement("div"), n = cal.nextStart, winter = cal.breakName === "Winter break";
    el.className = "cal-card";
    const nx = n ? phaseOf(n).term : null;
    el.innerHTML =
      `<p class="cal-kicker">${esc(cal.breakName || "Break")}</p>` +
      `<p class="cal-big">Classes are out.</p>` +
      `<p class="cal-line">${n ? `${esc(nx ? nx.name : "The next term")} classes begin on ${esc(fmtDay(n, true))}, ${n.slice(0, 4)}. ` : ""}The campus buses (CABS) run a reduced service over the break (<a href="${winter ? CABS_WINTER : CABS_BREAK}" target="_blank" rel="noopener">ttm.osu.edu</a>).</p>` +
      `<p class="cal-note">On the map the paths are quieter than in term: the walkers are simulated, fewer of them over a break, not counted.</p>` +
      `<p class="cal-src">Dates: the University Registrar's <a href="${REGISTRAR}" target="_blank" rel="noopener">academic calendar</a>. Buses: Transportation and Traffic Management, read December 14, 2026.</p>`;
    return el;
  }
  function openBreak() {
    if (!app.ui || !app.ui.card || !cal.breakName) return;
    injectStyle();
    breakOf = cal.breakName;
    breakCard = app.ui.card({ id: "break", title: cal.breakName, subtitle: breakSub(), color: "#6d6e71", body: breakBody(), anchor: null, onClose: () => { breakCard = null; } });
  }

  // ---------------------------------------------------------------- the day at the venue
  // Graduates (black gowns, flat caps) and their families, walking the game-day crowd's routes in and out, and little
  // groups standing round the doors. How many, from minutes m since the start and E, the minutes it runs:
  //   walking in: from 2½ h before to the start · standing: the last hour before, and the 1½ h after · out: the hour after
  const crowd = () => (app.events && app.events.crowd) || null;
  function gradVenue() { const c = crowd(), G = cal.grad; return c && G ? c.venues[G.venue] || null : null; }
  function gradWant(m, E) {
    const inF = smooth(-150, -90, m) * (1 - smooth(-25, 0, m));
    const outF = smooth(E - 4, E + 8, m) * (1 - smooth(E + 35, E + 75, m));
    const standF = Math.max(0.7 * smooth(-100, -50, m) * (1 - smooth(-20, 0, m)), smooth(E - 2, E + 6, m) * (1 - smooth(E + 50, E + 90, m)));
    return [Math.round(700 * inF), Math.round(560 * outF), Math.round(STAND_CAP * standF)];
  }
  const STAND_CAP = 300, GCAP = 1200;
  const GOWN = "#1b1b20", FAMILY = ["#6d6e71", "#2f3036", "#2f3e5c", "#b3202a", "#4d6a8f", "#b59a72", "#e8e0cc", "#7b2d3a", "#3f7f86", "#5f6b4a"];
  const gw = [];          // walkers: { r, s, v, lat, fam (0: a graduate), col, ph, out, occ, occT }
  let stand = null, standVenue = "", gSeeding = false, gSimT = 0, gWalkVis = false, gTossVis = false, gOn = false;
  let gR = 1;
  const grng = () => { gR = (gR + 0x6d2b79f5) >>> 0; let t = gR; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  /** the groups standing round the doors: a graduate and one to four family round them, a few metres out from a door */
  function standSlots(S, v) {
    const out = [], nd = (data.walk && data.walk.nodes) || [], ring = data.buildings[v.i].p[0], gates = S.tree.gates || [];
    if (!gates.length) return out;
    let q = 0, guard = 0;
    while (out.length < STAND_CAP && guard++ < 4000) {
      const gi = gates[(hashInt(q, 31) % gates.length)], a = hash01(q, 32) * TAU, d = 3 + hash01(q, 33) * 16;
      const cx = nd[2 * gi] + Math.cos(a) * d, cy = nd[2 * gi + 1] + Math.sin(a) * d;
      q++;
      if (pointIn(ring, cx, cy)) continue;
      const n = 2 + Math.floor(hash01(q, 34) * 4);
      for (let k = 0; k < n && out.length < STAND_CAP; k++) {
        const b = (k / n) * TAU + hash01(q, 35 + k), rr = k ? 0.7 + hash01(q, 40 + k) * 0.5 : 0;
        out.push({ x: cx + Math.cos(b) * rr, y: cy + Math.sin(b) * rr, fam: k, col: FAMILY[hashInt(q, 50 + k) % FAMILY.length], toss: k === 0 && hash01(q, 60) < 0.7, tp: hash01(q, 61) });
      }
    }
    return out;
  }
  function spawnGroup(S, out, seeded) {
    const c = crowd();
    const r = c && c.routeOf(S, out, grng);
    if (!r) return 0;
    const n = 1 + Math.floor(grng() * 4), s0 = seeded ? grng() * r.L * 0.95 : out ? 2 + grng() * 10 : 0, v = 1.05 + grng() * 0.3, lat = (grng() - 0.5) * 2.4;
    for (let k = 0; k < n && gw.length < GCAP; k++) {
      gw.push({ r, s: Math.max(0, s0 - k * (0.5 + grng() * 0.6)), v, lat: lat + (k % 2 ? 0.55 : -0.55) * Math.ceil(k / 2), fam: k, col: FAMILY[(grng() * FAMILY.length) | 0], ph: grng() * TAU, out, occ: 0, occT: 0, x: 0, y: 0 });
    }
    return n;
  }
  function placeW(w) {
    const r = w.r, cum = r.cum, Pp = r.P;
    let k = w.k || 0;
    while (k < cum.length - 2 && cum[k + 1] < w.s) k++;
    w.k = k;
    const sl = cum[k + 1] - cum[k] || 1, t = (w.s - cum[k]) / sl;
    const ax = Pp[2 * k], ay = Pp[2 * k + 1], bx = Pp[2 * k + 2], by = Pp[2 * k + 3], ux = (bx - ax) / sl, uy = (by - ay) / sl;
    const wd = Math.min(1, (w.s + 4) / 14, (r.L - w.s) / 10);   // (spread out at the doors, a single file at the far end)
    w.x = ax + (bx - ax) * t - uy * w.lat * wd; w.y = ay + (by - ay) * t + ux * w.lat * wd;
  }
  // the camera, as events.js projects its fans
  let PA = 0, PB = 0, PC = 0, PD = 0, PE = 0, PF = 0, PK = 0;
  function camera() {
    const o = geo.ROTS[view.rot], s = view.s;
    PA = s * o.R[0]; PB = s * o.R[1]; PC = -s * geo.SIN_T * o.D[0]; PD = -s * geo.SIN_T * o.D[1];
    PE = view.w / 2 - view.X * s; PF = view.h / 2 - view.Y * s; PK = s * geo.COS_T;
  }
  function hiddenAt(x, y, h) {
    const o = geo.ROTS[view.rot], U = x * o.R[0] + y * o.R[1], Y = -(x * o.D[0] + y * o.D[1]) * geo.SIN_T - h * geo.COS_T;
    const b = scene.pickBuilding(view.rot, U, Y);
    return b >= 0 && scene.inFront(view.rot, b, x, y, 0);
  }
  const Q = [];   // people to draw this frame: [px, py, fam, col, ph, cap lift (m)]
  function gradDraw(ctx, f) {
    gWalkVis = gTossVis = false; gOn = false; Q.length = 0;
    const v = gradVenue(), c = crowd();
    if (!v || !c || !app.layerEnabled("people") || !scene) { gw.length = 0; return; }
    const G = GRAD[cal.grad.term], m = gradMin(), E = G.len;
    const [wi, wo, ws] = Number.isFinite(m) ? gradWant(m, E) : [0, 0, 0];
    const s = view.s, [gx, gy] = view.screenToGround(view.w / 2, view.h / 2), reach = Math.hypot(view.w, view.h) / s / 2 + 1200;
    if (!(wi + wo + ws) || s < 0.45 || Math.hypot(gx - v.x, gy - v.y) > reach) { gw.length = 0; gSeeding = true; return; }
    const S = c.sceneOf(cal.grad.venue);
    if (!S) return;   // (built in a moment: events.js asks for a frame when it is)
    gOn = true;
    if (standVenue !== cal.grad.venue) { stand = standSlots(S, v); standVenue = cal.grad.venue; }
    const dt = Math.min(0.25, f.dt || 0);
    gSimT += dt;
    // walkers in and out: new groups at the far end of a route (or along it, the first time the venue is seen)
    let hin = 0, hout = 0;
    for (const w of gw) if (w.out) hout++; else hin++;
    const seeding = gSeeding;
    for (let o = 0; o < 2; o++) {
      const want = o ? wo : wi;
      let have = o ? hout : hin, n = seeding ? want - have : Math.min(want - have, Math.ceil((want / 240) * Math.max(dt, 0.05) * 60));
      for (let g = 0; g < 400 && n > 0; g++) { const k = spawnGroup(S, !!o, seeding); if (!k) break; n -= k; have += k; }
    }
    gSeeding = false;
    for (let i = gw.length - 1; i >= 0; i--) {
      const w = gw[i];
      w.s += w.v * dt; w.ph += w.v * dt * 5.5;
      if (w.s >= w.r.L) { gw[i] = gw[gw.length - 1]; gw.pop(); continue; }
      placeW(w);
    }
    // what shows, back to front
    camera();
    Q.length = 0;
    const W = view.w, H = view.h, mg = 6;
    const toss = !calm && m > E && m < E + 14;
    if (s >= 0.5) {
      for (const w of gw) {
        const px = PA * w.x + PB * w.y + PE, py = PC * w.x + PD * w.y + PF;
        if (px < -mg || px > W + mg || py < -mg || py > H + 2 * PK + mg) continue;
        if (s >= 0.6) { if (gSimT >= w.occT) { w.occ = hiddenAt(w.x, w.y, 0.9) ? 1 : 0; w.occT = gSimT + 0.4 + grng() * 0.25; } if (w.occ) continue; }
        Q.push([px, py, w.fam, w.col, w.ph, 0]);
        gWalkVis = true;
      }
      const t = performance.now() / 1000;
      for (let i = 0; i < ws && i < stand.length; i++) {
        const p = stand[i], px = PA * p.x + PB * p.y + PE, py = PC * p.x + PD * p.y + PF;
        if (px < -mg || px > W + mg || py < -mg || py > H + 2 * PK + mg) continue;
        if (p.occ === undefined || p.occR !== view.rot) { p.occ = hiddenAt(p.x, p.y, 0.9); p.occR = view.rot; }
        if (p.occ) continue;
        // caps in the air for a few minutes once it is over: up and back down, each in its own time
        let lift = 0;
        if (toss && p.toss) { const per = 3.4 + p.tp * 2, ph = ((t + p.tp * 17) % per) / per; if (ph < 0.4) { const u = ph / 0.4; lift = 4 * u * (1 - u) * 3.2; } gTossVis = true; }
        Q.push([px, py, p.fam, p.col, 0, lift]);
      }
    }
    if (!Q.length) return;
    Q.sort((a, b) => a[1] - b[1]);
    drawGrads(ctx, s);
  }
  function drawGrads(ctx, s) {
    const k = PK;
    if (s < 1.6) {
      // from afar a stroke each: gowns black, families in their coats
      const w = Math.max(1.3, 0.6 * s), h = Math.max(2, 1.7 * k);
      for (const p of Q) { ctx.fillStyle = p[2] ? p[3] : GOWN; ctx.fillRect(p[0] - w / 2, p[1] - h, w, h); }
      return;
    }
    const bw = Math.max(1, 0.46 * s), lw = Math.max(0.6, 0.17 * s), hs = Math.max(1, 0.26 * s);
    ctx.fillStyle = "rgba(38,50,60,.22)"; ctx.beginPath();
    for (const p of Q) ctx.rect(p[0] - bw * 0.3, p[1] - 0.12 * s, bw * 1.3, 0.3 * s);
    ctx.fill();
    for (const p of Q) {
      const x = p[0], y = p[1], sw = Math.sin(p[4]) * 0.16 * s, grad = !p[2];
      // legs (under a gown only the shins show)
      const legTop = grad ? y - 0.42 * k : y - 0.86 * k, legH = y - legTop;
      ctx.fillStyle = "#353a46";
      ctx.fillRect(x - bw * 0.42 + sw, legTop, lw, legH); ctx.fillRect(x + bw * 0.42 - lw - sw, legTop, lw, legH);
      // a gown to below the knee, a little wider at the hem; or a coat
      ctx.fillStyle = grad ? GOWN : p[3];
      if (grad) { ctx.beginPath(); ctx.moveTo(x - bw * 0.5, y - 1.42 * k); ctx.lineTo(x + bw * 0.5, y - 1.42 * k); ctx.lineTo(x + bw * 0.62, y - 0.4 * k); ctx.lineTo(x - bw * 0.62, y - 0.4 * k); ctx.fill(); }
      else ctx.fillRect(x - bw / 2, y - 1.42 * k, bw, 0.62 * k);
      ctx.fillStyle = "#d9a882"; ctx.fillRect(x - hs / 2, y - 1.44 * k - hs, hs, hs);
      if (grad) {
        // the mortarboard: a flat square wider than the head, in the hand's reach or up in the air
        const cw = Math.max(2, hs * 1.9), ch = Math.max(1, 0.09 * s), cy = y - 1.44 * k - hs - ch - p[5] * k;
        ctx.fillStyle = GOWN; ctx.fillRect(x - cw / 2, cy, cw, ch); ctx.fillRect(x - hs * 0.4, cy + ch, hs * 0.8, Math.max(0.6, 0.06 * s));
        ctx.fillStyle = "#c9a227"; ctx.fillRect(x + cw * 0.28, cy + ch, Math.max(0.6, 0.05 * s), Math.max(1, 0.2 * s));
      }
    }
  }
  app.addLayer({
    id: "commencement", z: 36.2,
    draw: (ctx, f) => { update(false); gradDraw(ctx, f); },
    // walkers ~1.2 m/s, as the game-day fans: 6 fps from afar to 24 up close; caps in the air 12; standing still: none
    fps: () => (!gOn ? 0 : Math.max(gWalkVis ? Math.max(6, Math.min(24, Math.round(3 * view.s))) : 0, gTossVis ? 12 : 0)),
  });

  addFinder(app, {
    id: "commencement", label: "Commencement", layers: ["people"], rarity: 0.9,
    words: ["commencement", "graduation", "graduates", "graduate", "caps and gowns", "cap and gown", "ceremony"],
    find() {
      update(false);
      const v = gradVenue(), G = cal.grad && GRAD[cal.grad.term], m = gradMin();
      if (!v || !G || !Number.isFinite(m)) return [];
      const [wi, wo, ws] = gradWant(m, G.len), inside = m >= 0 && m < G.len;
      if (!(wi + wo + ws) && !inside) return [];
      const what = inside ? "the ceremony under way (simulated)" : m < 0 ? "graduates and families arriving (simulated)" : "graduates and families after the ceremony (simulated)";
      return [{ x: v.x, y: v.y, z: 0, key: "commencement", title: "Commencement", what, where: G.place, scale: 3.2, weight: 3, rare: true, mark: true,
        open: () => { openGrad(); return true; } }];
    },
  });

  // ================================================================================================ Light Up the Lake
  const lakeArea = (data.areas || []).find((a) => a.k === "water" && /mirror lake/i.test(a.n || "") && a.p && a.p[0]);
  const LT = [];                        // the lit trees
  const litOf = new Int32Array(scene ? scene.N : 0).fill(-1);   // scene object id → index in LT
  let lakeCx = 0, lakeCy = 0;
  if (lakeArea && scene && renderer && renderer.treeForm) {
    const ring = lakeArea.p[0], n = ring.length / 2;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = ring[2 * i], y = ring[2 * i + 1];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      lakeCx += x / n; lakeCy += y / n;
    }
    const shore = (x, y) => { let b = Infinity; for (let i = 0, j = n - 1; i < n; j = i++) b = Math.min(b, segDist(x, y, ring[2 * j], ring[2 * j + 1], ring[2 * i], ring[2 * i + 1])); return b; };
    const tr = data.trees, T = tr.length / 5;
    for (let t = 0; t < T; t++) {
      const x = tr[5 * t], y = tr[5 * t + 1];
      if (x < x0 - LAKE_FAR || x > x1 + LAKE_FAR || y < y0 - LAKE_FAR || y > y1 + LAKE_FAR) continue;
      if (pointIn(ring, x, y)) continue;
      const d = shore(x, y);
      if (d > LAKE_FAR || (d > LAKE_NEAR && hash01(t, 5) > (LAKE_FAR - d) / (LAKE_FAR - LAKE_NEAR))) continue;
      litOf[scene.B + t] = LT.length;
      LT.push({ t, id: scene.B + t, x, y, rad: tr[5 * t + 2], h: tr[5 * t + 3], d, reflect: d < 24, warm: hash01(t, 7), seed: hashInt(t, 9) });
    }
  }

  // per rotation: the screen-metre box of everything the lights touch, and the lake's outline
  const geomR = [];
  function geomFor(r) {
    if (geomR[r]) return geomR[r];
    const S = scene.forRot(r), bb = S.objBB, o = geo.ROTS[r];
    let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity;
    for (const L of LT) {
      const i = 4 * L.id, X = L.x * o.R[0] + L.y * o.R[1], Yg = -(L.x * o.D[0] + L.y * o.D[1]) * geo.SIN_T, R = L.rad * 2;
      X0 = Math.min(X0, bb[i], X - R); Y0 = Math.min(Y0, bb[i + 1]); X1 = Math.max(X1, bb[i + 2], X + R); Y1 = Math.max(Y1, bb[i + 3], Yg + R * 0.5);
    }
    const rings = lakeArea.p.map((f) => {
      const out = new Float32Array(f.length);
      for (let k = 0; k < f.length; k += 2) { out[k] = f[k] * o.R[0] + f[k + 1] * o.R[1]; out[k + 1] = -(f[k] * o.D[0] + f[k + 1] * o.D[1]) * geo.SIN_T; }
      for (let k = 0; k < out.length; k += 2) { X0 = Math.min(X0, out[k]); X1 = Math.max(X1, out[k]); Y0 = Math.min(Y0, out[k + 1]); Y1 = Math.max(Y1, out[k + 1]); }
      return out;
    });
    return (geomR[r] = { box: [X0 - 4, Y0 - 4, X1 + 4, Y1 + 4], rings });
  }

  // ---------------------------------------------------------------- sprites
  const POOL = makeCanvas(64, 64), GLOW = makeCanvas(64, 64), GLINT = makeCanvas(32, 32);
  {
    let g = POOL.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,196,120,.9)"); gr.addColorStop(0.35, "rgba(255,178,100,.5)"); gr.addColorStop(1, "rgba(255,160,80,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    g = GLOW.getContext("2d"); gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,226,170,1)"); gr.addColorStop(0.3, "rgba(255,190,110,.55)"); gr.addColorStop(1, "rgba(255,170,90,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    g = GLINT.getContext("2d"); gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, "rgba(255,250,236,1)"); gr.addColorStop(0.18, "rgba(255,236,190,.85)"); gr.addColorStop(0.5, "rgba(255,200,130,.25)"); gr.addColorStop(1, "rgba(255,190,120,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
    // a faint four-point star through it
    g.globalCompositeOperation = "lighter"; g.fillStyle = "rgba(255,236,200,.35)";
    g.fillRect(15.4, 3, 1.2, 26); g.fillRect(3, 15.4, 26, 1.2);
  }
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;

  // ---------------------------------------------------------------- the strings on one tree
  // Into paths in the cache's device px (px = X·k − ox): halo (strokes along the strings), front and back bulbs (rects).
  // Glinting bulbs are listed in TWX/TWY/TWP.
  const FORM = {};
  const TWX = new Float32Array(TW_CAP), TWY = new Float32Array(TW_CAP), TWP = new Float32Array(TW_CAP);
  let nTW = 0;
  let P_halo = null, P_front = null, P_back = null, P_crown = null;
  // a bulb: a little square, front ones bright, those round the back dimmer
  let bulbPx = 1.5, twShare = 0;
  function bulb(x, y, front, L, li) {
    const p = front ? P_front : P_back, h = bulbPx * (front ? 0.5 : 0.4);
    p.rect(x - h, y - h, 2 * h, 2 * h);
    if (front && twShare > 0 && nTW < TW_CAP) {
      const hs = hash01(L.seed, li);
      if (hs < twShare) { TWX[nTW] = x; TWY[nTW] = y; TWP[nTW] = hs / twShare; nTW++; }
    }
  }
  function strings(L, li, r, style, k, ox, oy, lod) {
    const F = renderer.treeForm(L.t, r, style, FORM);
    const X = F.X * k - ox, Y = F.Yg * k - oy;
    // bulbs about 0.11 m apart up close; from afar a couple of device pixels apart (they read as a glowing line)
    const sp = Math.max(0.11 * k, 1.8), pitch = 0.42 * k;   // device px: bulb spacing, one turn of a wrap
    let n = 0;
    if (F.kind === 0) {
      const ax = F.ax * k, ay = F.ay * k, sgn = ax < 0 ? -1 : 1, aax = Math.abs(ax);
      // the trunk, wrapped from knee height to the fork
      {
        const bx = 0, by = -0.04, ex = F.lean, ey = F.fork;
        const x0 = X + bx * ax, y0 = Y + by * ay, x1 = X + ex * ax, y1 = Y + ey * ay;
        const len = Math.hypot(x1 - x0, y1 - y0), m = Math.max(2, Math.round(len / (sp * 0.75)));
        P_halo.moveTo(x0, y0); P_halo.lineTo(x1, y1);
        const ph0 = (L.seed & 1023) / 1023 * TAU;
        for (let i = 0; i < m; i++) {
          const s = (i + 0.5) / m, w = (F.tw0 + (F.tw1 - F.tw0) * s) * aax;
          const a = ph0 + (s * len / pitch) * TAU, c = Math.cos(a);
          bulb(x0 + (x1 - x0) * s + w * Math.sin(a) * sgn, y0 + (y1 - y0) * s + w * 0.5 * c, c > -0.1, L, n++);
        }
      }
      // the main limbs (and their first branches from mid zoom), as drawn
      const segs = F.segs, maxLevel = lod >= 0.9 ? 2 : lod >= 0.45 ? 1 : 0;
      for (let q = 0; q < segs.length; q += 7) {
        const level = segs[q + 6];
        if (level > maxLevel) continue;
        const x0 = X + segs[q] * ax, y0 = Y + segs[q + 1] * ay, cx = X + segs[q + 2] * ax, cy = Y + segs[q + 3] * ay, x1 = X + segs[q + 4] * ax, y1 = Y + segs[q + 5] * ay;
        P_halo.moveTo(x0, y0); P_halo.quadraticCurveTo(cx, cy, x1, y1);
        const len = (Math.hypot(x1 - x0, y1 - y0) + Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy)) / 2;
        const m = Math.max(1, Math.round(len / sp)), w = (level === 1 ? 0.011 : 0.006) * aax, ph0 = hash01(L.seed, q) * TAU;
        for (let i = 0; i < m; i++) {
          const s = (i + 0.5) / m, u = 1 - s;
          const bx = u * u * x0 + 2 * u * s * cx + s * s * x1, by = u * u * y0 + 2 * u * s * cy + s * s * y1;
          let tx = 2 * u * (cx - x0) + 2 * s * (x1 - cx), ty = 2 * u * (cy - y0) + 2 * s * (y1 - cy);
          const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
          const a = ph0 + (s * len / pitch) * TAU, c = Math.cos(a), off = w * Math.sin(a);
          bulb(bx - ty * off, by + tx * off, c > -0.2, L, n++);
        }
      }
    } else if (F.kind === 1) {
      // a leafy crown: lights tucked all through it (scattered evenly, a third of them round the back), and its glow
      const R = F.rad * k, cx = X, cy = F.cy * k - oy;
      P_crown.push(cx, cy, R);
      const m = Math.max(6, Math.min(400, Math.round((Math.PI * R * R) / (sp * sp * 3.2))));
      const ga = Math.PI * (3 - Math.sqrt(5)), ph0 = (L.seed & 1023) / 1023 * TAU;
      for (let i = 0; i < m; i++) {
        // a sunflower spiral, jittered: even but not in rows
        const rr = Math.sqrt((i + 0.5) / m) * 0.9, a = ph0 + i * ga, j = hash01(L.seed, i + 7);
        const x = cx + (Math.cos(a) * rr + (j - 0.5) * 0.08) * R, y = cy + (Math.sin(a) * rr * 0.94 + (hash01(L.seed, i + 911) - 0.5) * 0.08) * R;
        bulb(x, y, j > 0.33, L, n++);
      }
    } else {
      // an evergreen: a garland spiralling up the cone
      const ax = F.ax * k, ay = F.ay * k, turns = 4.5, yb = F.yb, yt = -0.94;
      const len = turns * Math.PI * Math.abs(ax) + Math.abs((yt - yb) * ay), m = Math.max(8, Math.round(len / sp));
      const ph0 = (L.seed & 1023) / 1023 * TAU;
      for (let i = 0; i <= m; i++) {
        const s = i / m, wv = (1 - s) * 0.9, a = ph0 + s * turns * TAU, c = Math.cos(a);
        const x = X + Math.sin(a) * wv * ax, y = Y + (yb + (yt - yb) * s) * ay + c * wv * Math.abs(ax) * 0.25;
        if (i === 0) P_halo.moveTo(x, y); else P_halo.lineTo(x, y);
        bulb(x, y, c > -0.15, L, n++);
      }
    }
    return n;
  }

  // ---------------------------------------------------------------- the picture
  const C = { c: null, g: null, ok: false, key: "", x0: 0, y0: 0, x1: 0, y1: 0, k: 0, bulbs: 0, tw: 0, onScreen: false };
  let styleVer = 0;
  app.on("style", () => { styleVer++; });
  function frozen() { try { return !!(app.birds && app.birds.frozen); } catch { return false; } }
  function looks() {
    const W = app.weather || {}, st = app.tileStyle || {};
    const snow = Math.max(st.snow || 0, clamp01(((W.snowDepthM || 0) - 0.005) / 0.05));
    return { fog: Math.round(clamp01(Math.max(W.fog || 0, 0.6 * (W.rain || 0), 0.5 * (W.snow || 0))) * 4) / 4, snow: Math.round(snow * 4) / 4, ice: frozen() };
  }
  function devCanvas(Wd, Hd) {
    if (!C.c) { C.c = makeCanvas(Wd, Hd); C.g = C.c.getContext("2d"); }
    else if (C.c.width !== Wd || C.c.height !== Hd) { C.c.width = Wd; C.c.height = Hd; }
    const g = C.g;
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    g.clearRect(0, 0, Wd, Hd);
    return g;
  }
  function freeCanvas() { if (C.c && C.c.width > 1) { C.c.width = 1; C.c.height = 1; } C.ok = false; C.key = ""; nTW = 0; if (RB) { RB.width = 1; RB.height = 1; } }

  function render(r, k, lod, x0, y0, x1, y1, lk, twinkle) {
    const g = devCanvas(x1 - x0, y1 - y0), style = app.tileStyle || {};
    const S = scene.forRot(r), G = geomFor(r);
    const ox = x0, oy = y0, cam = { k, lod, ox, oy };
    const X0 = x0 / k, Y0 = y0 / k, X1 = x1 / k, Y1 = y1 / k;
    const fog = lk.fog;
    bulbPx = Math.max(1.1, Math.min(3.2, 0.075 * k)) * (1 - 0.15 * fog);
    twShare = twinkle ? 0.035 : 0;
    nTW = 0;
    // which lit trees show here, and their strings
    const trees = [];
    for (let li = 0; li < LT.length; li++) {
      const L = LT[li], i = 4 * L.id, bb = S.objBB;
      const R = L.rad * 2;
      const X = L.x * geo.ROTS[r].R[0] + L.y * geo.ROTS[r].R[1];
      if (Math.max(bb[i + 2], X + R) < X0 || Math.min(bb[i], X - R) > X1 || bb[i + 1] > Y1 || bb[i + 3] + R < Y0) {
        if (!(L.reflect && !lk.ice)) continue;   // (its reflection may still be on screen)
      }
      trees.push(li);
    }
    const paths = new Array(LT.length);
    let bulbs = 0;
    for (const li of trees) {
      P_halo = new Path2D(); P_front = new Path2D(); P_back = new Path2D(); P_crown = [];
      if (lod >= 0.22) bulbs += strings(LT[li], li, r, style, k, ox, oy, lod);
      else renderer.treeForm(LT[li].t, r, style, FORM);
      paths[li] = { halo: P_halo, front: P_front, back: P_back, crown: P_crown, X: FORM.X * k - ox, Y: FORM.Yg * k - oy, kind: FORM.kind, cy: FORM.cy * k - oy };
    }
    // the glow round the strings: a few pixels wide from afar (the strings read as lines of light), narrower for the
    // size of a bulb up close (where each bulb shows)
    const haloW = Math.max(2.2, Math.min(9, 0.5 * k)) * (1 + 0.9 * fog), haloW2 = Math.max(1.2, Math.min(3.5, 0.2 * k));
    const closeUp = smooth(6, 16, k), mid = smooth(1.5, 6, k);   // (from afar the bulbs run together: warmer, softer)
    const far = lod < 0.45;
    g.globalCompositeOperation = "lighter";
    g.lineCap = "round"; g.lineJoin = "round";

    // 1. on the ground: warm pools under the trees (brighter on snow), then the lake: reflections, or a sheen on the ice
    const poolA = (0.22 + 0.2 * lk.snow) * (1 + 0.4 * fog);
    for (const li of trees) {
      const L = LT[li], p = paths[li], R = L.rad * (1.8 + 0.5 * fog) * k;
      g.globalAlpha = Math.min(1, poolA * (0.8 + 0.4 * L.warm));
      g.drawImage(POOL, p.X - R, p.Y - R * 0.5, 2 * R, R);
    }
    g.save();
    g.beginPath();
    for (const f of G.rings) { g.moveTo(f[0] * k - ox, f[1] * k - oy); for (let q = 2; q < f.length; q += 2) g.lineTo(f[q] * k - ox, f[q + 1] * k - oy); }
    g.clip("evenodd");
    if (lk.ice) {
      // ice: no mirror, only a soft glow lying on it where the reflection of the crown would be
      for (const li of trees) {
        const L = LT[li], p = paths[li];
        if (!L.reflect) continue;
        const R = L.rad * 2 * k, cy = p.Y + L.h * 0.5 * geo.COS_T * k;
        g.globalAlpha = 0.13;
        g.drawImage(POOL, p.X - R, cy - R * 1.1, 2 * R, R * 2.2);
      }
    } else {
      for (const li of trees) {
        const L = LT[li], p = paths[li];
        if (!L.reflect) continue;
        // the mirror image about the tree's foot, a little stretched down the water and softened
        // (each bulb drawn out into a short streak down the water)
        g.setTransform(1, 0, 0, -1.06, 0, p.Y * 2.06);
        g.globalAlpha = 0.07 * (1 + fog); g.strokeStyle = rgba(HALO, 1); g.lineWidth = haloW * 1.6; g.stroke(p.halo);
        g.fillStyle = rgba(MIRROR, 1);
        for (let q = 0; q < 3; q++) {
          g.setTransform(1, 0, 0, -1.06, 0, p.Y * 2.06 + q * bulbPx * 1.1);
          g.globalAlpha = [0.26, 0.15, 0.08][q] * (1 - 0.4 * fog); g.fill(p.front);
        }
        if (far) { g.globalAlpha = 0.35; g.drawImage(GLOW, p.X - L.rad * 1.3 * k, p.Y - (L.h * 0.6 + L.rad * 1.3) * k * geo.COS_T, L.rad * 2.6 * k, L.rad * 2.6 * k); }
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    g.restore();
    g.globalCompositeOperation = "lighter";

    // 2. everything standing here, back to front: each rubs out the light behind it, then a lit tree adds its own
    const ids = scene.query(r, "objects", X0, Y0, X1, Y1);
    for (const id of ids) {
      if (id < scene.B && data.buildings[id].hidden) continue;
      const li = litOf[id];
      g.globalCompositeOperation = "destination-out";
      g.globalAlpha = 1;
      g.fillStyle = "#000";
      g.fill(renderer.silhouette(new Path2D(), r, cam, id, style));
      if (id >= scene.B && id < scene.B + scene.T && li < 0 && renderer.treeBare(id - scene.B, style)) {
        // a bare crown's twigs dim the light behind them a little
        const F = renderer.treeForm(id - scene.B, r, style, FORM);
        g.globalAlpha = 0.28;
        g.beginPath(); g.ellipse(F.X * k - ox, (F.Yg + F.ccy * F.ay) * k - oy, F.rx * Math.abs(F.ax) * k * 0.85, F.ry * F.ay * k * 0.85, 0, 0, TAU); g.fill();
      }
      if (li < 0 || !paths[li]) continue;
      const p = paths[li], L = LT[li];
      g.globalCompositeOperation = "lighter";
      if (far) {
        // from afar, each lit tree is a warm glow
        const R = L.rad * (1.2 + 0.4 * fog) * k, cy = p.kind === 1 ? p.cy : p.Y - L.h * 0.62 * geo.COS_T * k;
        g.globalAlpha = 0.85;
        g.drawImage(GLOW, p.X - R, cy - R, 2 * R, 2 * R);
      }
      for (let q = 0; q < p.crown.length; q += 3) {
        const R = p.crown[q + 2] * 1.25;
        g.globalAlpha = 0.22;
        g.drawImage(GLOW, p.crown[q] - R, p.crown[q + 1] - R, 2 * R, 2 * R);
      }
      const warm = 0.85 + 0.3 * L.warm;
      g.strokeStyle = rgba(HALO, 1);
      g.globalAlpha = (0.2 - 0.07 * mid - 0.05 * closeUp) * warm * (1 + 0.5 * fog); g.lineWidth = haloW; g.stroke(p.halo);
      g.globalAlpha = (0.22 - 0.1 * closeUp) * warm; g.lineWidth = haloW2; g.stroke(p.halo);
      g.fillStyle = rgba(BULB, 1);
      const bA = (0.55 + 0.45 * mid) * (1 - 0.25 * fog);
      g.globalAlpha = 0.5 * bA; g.fill(p.back);
      g.globalAlpha = bA; g.fill(p.front);
    }
    g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;

    // (the bulbs that glint are sorted once the view holds still: see glintsSeen)
    C.bulbs = bulbs; C.tw = 0; C.seen = false;
    Object.assign(C, { ok: true, x0, y0, x1, y1, k });
  }
  // the bulbs that glint: only those nothing stands in front of, read back from the picture once per picture and only
  // for a still view (nobody sees a glint mid-pan, and the readback is most of a picture's cost). The part of the
  // picture they lie in is copied to a small canvas of its own that is meant to be read, so the picture itself stays
  // on the GPU and Chrome has no repeated readback to warn about.
  let RB = null;
  function glintsSeen() {
    C.seen = true;
    if (!nTW) return;
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (let q = 0; q < nTW; q++) { a = Math.min(a, TWX[q]); b = Math.min(b, TWY[q]); c = Math.max(c, TWX[q]); d = Math.max(d, TWY[q]); }
    const ix = Math.max(0, Math.floor(a)), iy = Math.max(0, Math.floor(b)), jx = Math.min(C.x1 - C.x0, Math.ceil(c) + 1), jy = Math.min(C.y1 - C.y0, Math.ceil(d) + 1);
    const w = jx - ix, h = jy - iy;
    let px = null, m = 0;
    if (w > 0 && h > 0) try {
      if (!RB) { RB = makeCanvas(w, h); RB.g = RB.getContext("2d", { willReadFrequently: true }); }
      if (RB.width < w || RB.height < h) { RB.width = Math.max(RB.width, w); RB.height = Math.max(RB.height, h); }
      RB.g.globalCompositeOperation = "copy";
      RB.g.drawImage(C.c, ix, iy, w, h, 0, 0, w, h);
      px = RB.g.getImageData(0, 0, w, h).data;
    } catch { px = null; }
    if (px) for (let q = 0; q < nTW; q++) {
      const xx = Math.round(TWX[q]) - ix, yy = Math.round(TWY[q]) - iy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h || px[4 * (yy * w + xx) + 3] < 150) continue;
      TWX[m] = TWX[q]; TWY[m] = TWY[q]; TWP[m] = TWP[q]; m++;
    }
    nTW = m; C.tw = m;
  }

  // ---------------------------------------------------------------- the layer
  const baseOffX = () => Math.round((view.X * view.s - view.w / 2) * view.dpr);
  const baseOffY = () => Math.round((view.Y * view.s - view.h / 2) * view.dpr);
  let lightsA = 0, twOn = false, shownBox = [0, 0, 0, 0];
  /** how lit the lights are right now (0 off … 1 full night), and how much their glow shows against the daylight */
  function intensity() {
    const W = app.weather || {};
    if (!cal.lakeSeason || !app.layerEnabled("sky")) return 0;
    const night = Number.isFinite(W.night) ? W.night : 0;
    // switched on at dusk, off at dawn (forced: on whatever the hour, dimmer by day)
    return FORCE_LAKE > 0 ? Math.max(0.55, smooth(0.04, 0.5, night)) : smooth(0.04, 0.5, night);
  }
  app.addLayer({
    id: "lake-lights", z: 82.2,
    draw(ctx, f) {
      twOn = false;
      if (!LT.length) return;
      update(false);
      const I = intensity();
      cal.lakeLights = Math.round(I * 100) / 100;
      if (I <= 0.01) { if (C.ok) freeCanvas(); app.whimsy.lakeLights = 0; C.onScreen = false; return; }
      const r = view.rot, k = f.s * f.dpr, G = geomFor(r);
      const offX = baseOffX(), offY = baseOffY(), Wd = ctx.canvas.width, Hd = ctx.canvas.height;
      // the box on the base map's grid (device px), and the part of it on screen
      const bx0 = Math.floor(G.box[0] * k) - 2, by0 = Math.floor(G.box[1] * k) - 2, bx1 = Math.ceil(G.box[2] * k) + 2, by1 = Math.ceil(G.box[3] * k) + 2;
      const sx0 = Math.max(bx0, offX), sy0 = Math.max(by0, offY), sx1 = Math.min(bx1, offX + Wd), sy1 = Math.min(by1, offY + Hd);
      if (sx1 <= sx0 || sy1 <= sy0) { C.onScreen = false; app.whimsy.lakeLights = 0; return; }
      C.onScreen = true;
      const lod = Math.pow(2, app.tiles.levelFor(view)), lk = looks();
      const twinkle = !calm && f.s >= 2;
      const key = `${k}|${lod}|${r}|${styleVer}|${lk.fog}|${lk.snow}|${lk.ice}|${twinkle}`;
      const sameK = C.ok && C.k === k;
      const stale = !C.ok || C.key !== key || sx0 < C.x0 || sy0 < C.y0 || sx1 > C.x1 || sy1 > C.y1;
      // while the view zooms, the last picture is stretched; it is drawn again once the view holds still
      if (stale && !(C.ok && f.moving && !sameK && C.k > 0)) {
        C.key = key;
        render(r, k, lod, Math.max(bx0, offX - PAD), Math.max(by0, offY - PAD), Math.min(bx1, offX + Wd + PAD), Math.min(by1, offY + Hd + PAD), lk, twinkle);
      }
      if (C.ok && !C.seen && !f.moving) glintsSeen();
      const sc = k / C.k, dx = C.x0 * sc - offX, dy = C.y0 * sc - offY;
      // the glow reads warmer and stronger in the dark than against the day
      const W = app.weather || {}, night = Number.isFinite(W.night) ? W.night : 0;
      lightsA = I * (0.55 + 0.45 * night);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = lightsA;
      if (sc === 1) ctx.drawImage(C.c, dx, dy);
      else ctx.drawImage(C.c, 0, 0, C.c.width, C.c.height, dx, dy, C.c.width * sc, C.c.height * sc);
      // a few bulbs glint (each now and then, for a moment)
      if (twinkle && sc === 1 && C.seen && nTW && I > 0.3) {
        twOn = true;
        const t = performance.now() / 1000, gs = Math.max(5, Math.min(14, bulbPx * 4.5));
        for (let q = 0; q < nTW; q++) {
          const per = 3.2 + 3.5 * TWP[q], ph = ((t + TWP[q] * 97.3) % per) / per;
          if (ph > 0.16) continue;
          const b = Math.sin((ph / 0.16) * Math.PI);
          const x = TWX[q] + dx, y = TWY[q] + dy;
          if (x < -gs || y < -gs || x > Wd + gs || y > Hd + gs) continue;
          ctx.globalAlpha = lightsA * b * 0.9;
          ctx.drawImage(GLINT, x - gs, y - gs, 2 * gs, 2 * gs);
        }
      }
      ctx.restore();
      shownBox[0] = (Math.max(sx0, C.x0 * sc) - offX) / f.dpr; shownBox[1] = (Math.max(sy0, C.y0 * sc) - offY) / f.dpr;
      shownBox[2] = (Math.min(sx1, C.x1 * sc) - offX) / f.dpr; shownBox[3] = (Math.min(sy1, C.y1 * sc) - offY) / f.dpr;
      app.whimsy.lakeLights = Math.round(lightsA * smooth(20, 260, Math.sqrt(Math.max(0, (shownBox[2] - shownBox[0]) * (shownBox[3] - shownBox[1])))) * 100) / 100;
    },
    // still, like the night lights (the dusk brings them up by the weather's timer), but for the glints
    fps() { return twOn ? TWINKLE_FPS : 0; },
  });

  // clicks: on a lit tree or the lake while the lights show. A layer of its own under the animals, the people and the
  // curios (z 24), so a squirrel on a lit trunk or a duck on the water still gets its own click.
  const LAKE_T = { kind: "lake" };
  app.addLayer({
    id: "lake-lights-hit", z: 24,
    hit(px, py) {
      if (!C.onScreen || lightsA < 0.1 || !LT.length) return null;
      const s = view.s, X = (px - view.w / 2) / s + view.X, Y = (py - view.h / 2) / s + view.Y, r = view.rot;
      const G = geomFor(r);
      if (X < G.box[0] || X > G.box[2] || Y < G.box[1] || Y > G.box[3]) return null;
      const bb = scene.forRot(r).objBB;
      for (const L of LT) {
        const i = 4 * L.id;
        if (X >= bb[i] && X <= bb[i + 2] && Y >= bb[i + 1] && Y <= bb[i + 3]) return LAKE_T;
      }
      let inside = false;
      for (const f of G.rings) if (pointIn(f, X, Y)) inside = !inside;
      return inside ? LAKE_T : null;
    },
    onClick() { openLake(); },
  });

  let lakeCard = null;
  function lakeBody() {
    const el = document.createElement("div");
    el.className = "cal-card";
    const iso = isoDate(app.now().getTime(), 12), [a, b] = lakeSeasonOf(iso);
    const on = lightsA > 0.1;
    const line = on ? "On tonight, from dusk to dawn." : cal.lakeSeason ? "Up for the season: they come on at dusk." : `Next up from ${fmtDay(a)}.`;
    el.innerHTML =
      `<p class="cal-kicker">A winter tradition at Mirror Lake</p>` +
      `<p class="cal-big">Tens of thousands of lights in the trees</p>` +
      `<p class="cal-line">${esc(line)}</p>` +
      `<p class="cal-note">Every winter since the early 2000s, the student organisation Ohio Staters, Inc. has strung the trees round Mirror Lake with lights: some 40,000 to 60,000 of them in recent years. They are switched on at a ceremony in the last full week of classes before Thanksgiving and stay up through the winter, and the hollow fills with people taking pictures.</p>` +
      `<p class="cal-src">The lights on this map are a drawing, not a live feed: they come on at dusk from the Thursday a week before Thanksgiving to the end of January (this season ${esc(fmtDay(a))}, ${a.slice(0, 4)} – ${esc(fmtDay(b))}, ${b.slice(0, 4)}).${FORCE_LAKE > 0 ? " Forced on (?lake=lights)." : ""} Lights by Ohio Staters, Inc.</p>`;
    return el;
  }
  function openLake() {
    if (!app.ui || !app.ui.card) return;
    injectStyle();
    lakeCard = app.ui.card({
      id: "lake-lights", title: "Light Up the Lake", subtitle: "Mirror Lake · simulated", color: "#b3202a", body: lakeBody(),
      anchor: { x: lakeCx, y: lakeCy, z: 4 }, onClose: () => { lakeCard = null; },
    });
    try { if (app.sound && app.sound.cue) app.sound.cue("chime", { x: lakeCx, y: lakeCy }); } catch (e) { /* sound is optional */ }
  }

  // ================================================================================================ finding them (ui/seek.js)
  // "The lake lights" while they are on (the same season and dusk-to-dawn intensity that draws them), and in finals week
  // after dark "The libraries, lit late" (Thompson, whose windows the tiles light all night).
  addFinder(app, {
    id: "lakelights", label: "The lake lights", layers: ["sky"], rarity: 0.95,
    words: ["lights", "lake lights", "holiday lights", "christmas lights", "light up the lake", "mirror lake lights", "string lights", "fairy lights"],
    find() {
      update(false);
      if (!LT.length || intensity() < 0.3) return [];
      return [{ x: lakeCx, y: lakeCy, z: 0, key: "lakelights", title: "Light Up the Lake", what: "the trees round Mirror Lake, lit for the season", where: "", scale: 2.6, weight: 3, rare: true,
        open: () => { openLake(); return true; } }];
    },
  });
  const thompson = (data.buildings || []).findIndex((b) => b && b.n === "William Oxley Thompson Memorial Library" && b.p && b.p[0]);
  addFinder(app, {
    id: "finals", label: "Libraries lit late", layers: ["sky-lights"], rarity: 0.85,
    words: ["finals", "finals week", "library lights", "libraries", "studying", "exams"],
    find() {
      update(false);
      const W = app.weather || {};
      if (!cal.finals || thompson < 0 || !(W.night > 0.5)) return [];
      const r = data.buildings[thompson].p[0];
      let x = 0, y = 0;
      for (let k = 0; k < r.length; k += 2) { x += r[k]; y += r[k + 1]; }
      x /= r.length / 2; y /= r.length / 2;
      return [{ x, y, z: 20, key: "finals", title: "Finals week", what: "Thompson Library, every window lit", where: "", scale: 2.2, weight: 2, rare: true, mark: true,
        open: () => { openFinals(); return true; } }];
    },
  });

  // ================================================================================================ styles
  function injectStyle() {
    if (document.getElementById("cal-style")) return;
    const st = document.createElement("style");
    st.id = "cal-style";
    st.textContent = `
      .cal-st-btn { all: unset; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; border-radius: 999px; padding: 3px 2px; color: inherit; }
      .cal-st-btn:hover { color: var(--scarlet); }
      .cal-st-btn:focus-visible { outline: 2px solid var(--scarlet); outline-offset: 2px; }
      .cal-st-mark { width: 9px; height: 7px; border: 1.5px solid currentColor; border-top-width: 2.5px; border-radius: 1.5px; opacity: .75; position: relative; flex: none; }
      .cal-st-mark::after { content: ""; position: absolute; left: 3px; top: -1px; bottom: -1px; border-left: 1.5px solid var(--scarlet); }
      .cal-st-cap { width: 10px; height: 3px; background: currentColor; opacity: .8; position: relative; flex: none; margin-bottom: 3px; transform: skewX(-25deg); }
      .cal-st-cap::after { content: ""; position: absolute; right: 0; top: 2px; height: 5px; border-left: 1.5px solid var(--scarlet); }
      .cal-st-quiet { opacity: .85; }
      .cal-card { font: 13px/1.45 "Inter", system-ui, sans-serif; }
      .cal-card a { color: var(--scarlet); }
      .cal-kicker { margin: 0; font-size: 11px; letter-spacing: .06em; text-transform: uppercase; color: var(--mute, #7a7064); }
      .cal-big { margin: 2px 0 6px; font: italic 500 21px/1.15 "Fraunces", Georgia, serif; color: var(--ink, #2a2622); }
      .cal-line { margin: 0 0 8px; }
      .cal-dates { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
      .cal-dates li { display: grid; grid-template-columns: 1fr; padding: 3px 8px; border-radius: 6px; }
      .cal-dates li.cal-now { background: var(--hover-strong, rgba(179,32,42,.08)); box-shadow: inset 2px 0 0 var(--scarlet); }
      .cal-dt { color: var(--mute, #7a7064); font-size: 12px; }
      .cal-dd { min-width: 0; }
      .cal-note { margin: 9px 0 0; padding: 7px 10px; border-radius: 8px; background: var(--well, #f1ebdd); font-size: 12.5px; }
      .cal-src { margin: 8px 0 0; font-size: 11px; color: var(--mute, #7a7064); }
    `;
    document.head.append(st);
  }

  // ================================================================================================ test hooks
  Object.defineProperty(cal, "debug", {
    enumerable: false,
    value: {
      lake: () => ({ trees: LT.length, bulbs: C.bulbs, glints: C.seen ? nTW : 0, cache: C.ok ? [C.c.width, C.c.height] : null, on: cal.lakeLights, shown: C.onScreen }),
      openLake, openFinals, openGrad, openBreak,
      grad: () => ({ venue: cal.grad && cal.grad.venue, minutes: Math.round(gradMin()), walkers: gw.length, standing: stand ? Math.min(stand.length, Number.isFinite(gradMin()) && cal.grad ? gradWant(gradMin(), GRAD[cal.grad.term].len)[2] : 0) : 0, shown: Q.length, on: gOn }),
      phaseOf, inLakeSeason, lakeStart,
    },
  });

  update(true);
}
