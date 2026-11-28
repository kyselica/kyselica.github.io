// Rivalry week. Ohio State beat Michigan on Nov 28, 2026, so for a week every M on the site is crossed out, the way
// campus tapes over the Ms on its signs: a scarlet slash over each M and m in the page text, over every M the map's
// canvases draw (labels, score chips, bus and plane tags), and in the tab title. And the final score stays over Ohio
// Stadium all week.
//
// It runs from Nov 28 to the end of Saturday, Dec 5 (Columbus time) and does nothing after that. To retire it, delete
// this file, its import and MODULES entry in main.js, and its <script> in about.html.
//
// main.js imports it before the engine starts, so the loading screen and the first label sprites are crossed out too,
// then runs init(app) after events.js. Test switch: ?rivalry=on|off; otherwise the clock decides, ?time= included.

const FROM = Date.parse("2026-11-28T00:00:00-05:00");
const UNTIL = Date.parse("2026-12-06T00:00:00-05:00");
const SCARLET = "#ba0c2f";
const IS_M = /[mM]/;

const params = new URLSearchParams(location.search);
const forced = params.get("rivalry");
const active = (() => {
  if (forced === "on" || forced === "1") return true;
  if (forced === "off" || forced === "0") return false;
  const t = params.get("time") ? new Date(params.get("time")).getTime() : NaN;
  const now = Number.isFinite(t) ? t : Date.now();
  return now >= FROM && now < UNTIL;
})();

// ------------------------------------------------------------------------------------------------ page text
// Each M becomes <x-m>M</x-m>; the slash is its ::after, so the text itself (copying, find in page, screen readers) is
// untouched, and a hairline of the panel colour round it keeps it visible on scarlet buttons and route chips. A tag of
// its own rather than a <span>, so the page's span rules (.ld-words span, .ui-stat span…) leave it alone. The text
// node keeps the part before its first M, so code that holds on to it still finds it in the page.
const NO_XM = "script, style, noscript, textarea, select, option, title, template, svg, canvas, x-ms, [data-no-xm]";
const CSS = `
x-m { position: relative; }
x-m::after { content: ""; position: absolute; left: -0.1em; right: -0.1em; top: calc(50% - 0.05em); height: max(1.5px, 0.11em);
  border-radius: 1px; background: var(--scarlet, ${SCARLET}); box-shadow: 0 0 0 0.75px var(--card, #fbf8f1);
  transform: rotate(-30deg); pointer-events: none; }
x-m.lo::after { top: calc(50% + 0.08em); }
`;

function crossNode(t) {
  // the whole run goes into one <x-ms> first: in a flex container (the status line, a card's walk time) each piece
  // would otherwise be a flex item of its own, with the gap between them
  const run = document.createElement("x-ms");
  t.parentNode.insertBefore(run, t);
  run.append(t);
  for (;;) {
    const i = t.data.search(IS_M);
    if (i < 0) return;
    const m = i ? t.splitText(i) : t;
    const rest = m.data.length > 1 ? m.splitText(1) : null;
    const s = document.createElement("x-m");
    if (m.data === "m") s.className = "lo";
    m.parentNode.insertBefore(s, m);
    s.append(m);
    if (!rest) return;
    t = rest;
  }
}
const strikeAttr = (s) => s.replace(/[mM](?!\u0336)/g, "$&\u0336");
function crossTip(el) {
  const v = el.getAttribute("data-tip");
  if (v && IS_M.test(v)) { const n = strikeAttr(v); if (n !== v) el.setAttribute("data-tip", n); }
}
function cross(root) {
  if (!root || !root.parentNode) return;
  if (root.nodeType === 3) {
    if (IS_M.test(root.data) && root.parentElement && !root.parentElement.closest(NO_XM)) crossNode(root);
    return;
  }
  if (root.nodeType !== 1 || root.closest(NO_XM)) return;
  const found = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (IS_M.test(n.data) && !n.parentElement.closest(NO_XM) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  while (w.nextNode()) found.push(w.currentNode);
  for (const n of found) crossNode(n);
  if (root.hasAttribute("data-tip")) crossTip(root);
  for (const el of root.querySelectorAll("[data-tip]")) crossTip(el);
}

function crossPage() {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  const t = document.title, n = strikeAttr(t);
  if (n !== t) document.title = n;
  cross(document.body);
  // and whatever the page writes later: cards, panels, the status line, search results, toasts
  const mo = new MutationObserver((recs) => {
    for (const r of recs) {
      if (r.type === "childList") for (const n of r.addedNodes) cross(n);
      else if (r.type === "characterData") cross(r.target);
      else if (r.type === "attributes") crossTip(r.target);
    }
    mo.takeRecords();   // the x-ms and x-m this pass inserted
  });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-tip"] });
}

// ------------------------------------------------------------------------------------------------ canvas text
// fillText draws the text, then a slash over each M, measured the way the text was set: alignment, baseline,
// letter-spacing, a maxWidth squeeze, the current transform. Every layer's text goes through here, the label sprites too.
function slashes(g, s, x, y, maxW) {
  const align = g.textAlign, rtl = g.direction === "rtl";
  g.save();
  g.textAlign = "left";
  const W = g.measureText(s).width;
  const k = maxW > 0 && W > maxW ? maxW / W : 1;
  let x0 = x;
  if (align === "center") x0 -= (W * k) / 2;
  else if (align === "right" || (align === "end" && !rtl) || (align === "start" && rtl)) x0 -= W * k;
  const p = new Path2D();   // its own path: the caller's current path is left alone
  let lw = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== "m" && c !== "M") continue;
    const pre = i ? g.measureText(s.slice(0, i)).width : 0, m = g.measureText(c);
    const a = x0 + (pre - m.actualBoundingBoxLeft) * k, b = x0 + (pre + m.actualBoundingBoxRight) * k;
    const top = y - m.actualBoundingBoxAscent, bot = y + m.actualBoundingBoxDescent;
    const cx = (a + b) / 2, cy = (top + bot) / 2, L = (b - a) * 0.62;
    p.moveTo(cx - L * 0.866, cy + L * 0.5);
    p.lineTo(cx + L * 0.866, cy - L * 0.5);
    if (!lw) lw = Math.max(1.4, (bot - top) * 0.15);
  }
  g.shadowBlur = 0; g.shadowColor = "transparent";
  if (g.setLineDash) g.setLineDash([]);
  g.lineCap = "round";
  // a pale edge first, so the slash still shows on a coloured tag or chip
  g.strokeStyle = "rgba(255, 252, 245, 0.7)"; g.lineWidth = lw + 1.2;
  g.stroke(p);
  g.strokeStyle = SCARLET; g.lineWidth = lw;
  g.stroke(p);
  g.restore();
}
function patchCanvas(P) {
  if (!P || !P.fillText || P.fillText.xm) return;
  const fill = P.fillText;
  const crossed = function (text, x, y, maxWidth) {
    fill.apply(this, arguments);
    const s = String(text);
    if (IS_M.test(s)) { try { slashes(this, s, +x, +y, maxWidth); } catch { /* the text itself is drawn */ } }
  };
  crossed.xm = true;
  P.fillText = crossed;
}

// ------------------------------------------------------------------------------------------------ the final
// events.js keeps the score chip over the stadium (as long as it is a win over Michigan) until the week is out
export function init(app) {
  if (!active || !app.events || !app.events.keepFinal) return;
  const until = forced === "on" || forced === "1" ? Infinity : UNTIL;
  app.events.keepFinal((g) => g.sport === "football" && g.away.abbr === "MICH" && g.home.score > g.away.score &&
    Math.abs(g.date.getTime() - FROM) < 2 * 86400000, until);
}

if (active) {
  patchCanvas(window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype);
  patchCanvas(window.OffscreenCanvasRenderingContext2D && OffscreenCanvasRenderingContext2D.prototype);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", crossPage, { once: true });
  else crossPage();
}
