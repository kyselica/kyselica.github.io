// Share: the panel under the bar's Share button (a link to this view with a Copy button, "Save a picture" and, where the
// device has a share sheet, "Share…"), and the picture itself: the map exactly as it is drawn (the canvas only, no page
// chrome) with a slim caption band below in the site's look, saying what and when, and the OpenStreetMap credit the
// licence asks for (the page's credits are chrome, so the picture carries its own). Everything is made in the browser:
// nothing is uploaded, and the reader's position (app.me) is never in the link or the caption.
//
// Shortcut: P saves a picture.

const TZ = "America/New_York";
const SITE = "kyseli.ca/osu-map";
const CREDIT = "Map data © OpenStreetMap contributors";
const MAX_SIDE = 2048;                // the picture's long side, caption included (a 2× phone stays a few MB at most)
const INK = "#2a2622", TEXT = "#3a352e", MUTE = "#685f53", PAPER = "#f3eee2", LINE = "#e3dac2", SCARLET = "#b3202a";
const SERIF = '"Fraunces", Georgia, "Times New Roman", serif';
const SANS = '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const CSS = `
@media (min-width: 641px) { #panel-share { width: 340px; } }
.sh-link { display: flex; align-items: center; gap: 8px; margin: 2px 8px 6px; padding: 5px 5px 5px 11px; border-radius: 10px; background: var(--well); border: 1px solid var(--line); }
.sh-url { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 400 12.5px/1.3 var(--sans); color: var(--text); user-select: all; -webkit-user-select: all; cursor: text; }
.sh-copy { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px 0 10px; border: 0; border-radius: 8px; background: var(--scarlet); color: #fff; font: 600 13px/1 var(--sans); box-shadow: var(--shadow-sm); transition: background .15s; }
.sh-copy:hover { background: var(--scarlet-deep); }
.sh-copy .ico { width: 17px; height: 17px; }
.sh-copy .i-done { display: none; } .sh-copy.done .i-done { display: block; } .sh-copy.done .i-copy { display: none; }
body[data-ui="dark"] .sh-copy { color: #1c1a17; } body[data-ui="dark"] .sh-copy:hover { color: #fff; }
@media (pointer: coarse) { .sh-copy { height: 40px; } }
.sh-note { display: flex; gap: 7px; margin: 2px 10px 4px; font-size: 12px; line-height: 1.4; color: var(--mute); }
.sh-note .ico { width: 15px; height: 15px; margin-top: 1px; color: var(--scarlet); }
.sh-list { list-style: none; margin: 4px 0 0; padding: 0; }
.sh-act { width: 100%; display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 10px; padding: 7px 8px; border: 0; border-radius: 9px; background: none; text-align: left; }
.sh-act:hover { background: var(--hover); }
.sh-act[aria-busy="true"] { cursor: progress; }
.sh-ico { width: 30px; height: 30px; display: grid; place-items: center; border-radius: 8px; background: var(--well); color: var(--mute); transition: color .15s; }
.sh-act:hover .sh-ico { color: var(--scarlet); }
.sh-ico .ico { width: 17px; height: 17px; }
.sh-t { display: block; font: 500 13.5px/1.3 var(--sans); color: var(--ink); }
.sh-s { display: block; font-size: 12px; line-height: 1.35; color: var(--mute); }
.sh-s kbd { display: inline-block; min-width: 14px; padding: 0 4px; border: 1px solid var(--line); border-bottom-width: 2px; border-radius: 4px; font: 500 10.5px/1.4 var(--sans); text-align: center; color: var(--mute); background: var(--card); }
@media not (any-pointer: fine) { .sh-s kbd { display: none; } }
`;

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
const icon = (name, cls = "") => `<svg class="ico ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// the site's mark (the brand symbol in index.html: a slab of campus with the Oval), for the caption
const MARK = [
  ["M16 5 29 11.5 16 18 3 11.5z", "#dfe3bf", INK],
  ["M3 11.5 16 18v7.5L3 19z", "#b3202a"],
  ["M16 18 29 11.5V19l-13 6.5z", "#861820"],
  ["M16 9.4c3.1 0 5.4 1 5.4 2.1s-2.3 2.2-5.4 2.2-5.4-1-5.4-2.2 2.3-2.1 5.4-2.1z", "#a9c77f"],
];

export function init(app) {
  const ui = app.ui;
  const btn = document.getElementById("btn-share"), panel = document.getElementById("panel-share");
  if (!ui || !btn || !panel || !ui.addPanel) return;
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.append(st);

  const canNativeShare = typeof navigator.share === "function";
  const canShareFiles = canNativeShare && typeof navigator.canShare === "function" && typeof File === "function";

  // ---------------------------------------------------------------- the panel
  function render() {
    const url = ui.shareUrl();
    // what the link holds beyond the view: the card on top, or a walking route (ui/places.js)
    const what = ui.shareSubject ? ui.shareSubject() : null;
    panel.innerHTML = `<div class="panel-head"><h2>${esc(what ? what.title : "Share this view")}</h2><p>${esc(what ? what.sub : "A link to exactly what you see")}</p></div>` +
      `<div class="sh-link"><span class="sh-url" title="${esc(url)}">${esc(url.replace(/^https?:\/\//, ""))}</span>` +
      `<button type="button" class="sh-copy" aria-label="Copy the link">${icon("copy", "i-copy")}${icon("check", "i-done")}<span>Copy</span></button></div>` +
      (nearMe() ? `<p class="sh-note">${icon("locate")}<span>This view is centred on where you are, so the link shows where you are.</span></p>` : "") +
      (!what && ui.showSpot ? `<p class="sh-note">${icon("place")}<span>To send one spot, ${matchMedia("(hover: none) and (pointer: coarse)").matches ? "press and hold" : "right-click"} it on the map: the link then opens a pin there.</span></p>` : "") +
      `<ul class="sh-list">` +
      `<li><button type="button" class="sh-act" data-act="picture" aria-keyshortcuts="P">${`<span class="sh-ico">${icon("picture")}</span>`}` +
      `<span><span class="sh-t">Save a picture</span><span class="sh-s">The map as drawn now, with a caption <kbd aria-hidden="true">P</kbd></span></span></button></li>` +
      (canNativeShare ? `<li><button type="button" class="sh-act" data-act="native"><span class="sh-ico">${icon("share")}</span>` +
        `<span><span class="sh-t">Share…</span><span class="sh-s">${canShareFiles ? "The link and the picture, with your device" : "The link, with your device"}</span></span></button></li>` : "") +
      `</ul><p class="panel-foot">Made in your browser: nothing is uploaded. Your location dot is never in the link or the picture.</p>`;
    // a device with a share sheet gets the picture ready while the reader decides (the sheet must open within the tap)
    prepared = null;
    if (canShareFiles) requestAnimationFrame(() => { if (!panel.hidden) prepare(); });
  }
  ui.addPanel("share", { btn, panel, render });
  /** is the view centred on the reader's own position (locate.js)? Then the link says roughly where they are. */
  function nearMe() {
    const me = app.me;
    if (!me) return false;
    const [x, y] = app.view.centreGround();
    return Math.hypot(x - me.x, y - me.y) < Math.max(150, app.view.metresAcross() * 0.2);
  }

  panel.addEventListener("click", async (e) => {
    if (e.target.closest(".sh-copy")) { copy(e.target.closest(".sh-copy")); return; }
    const act = e.target.closest(".sh-act");
    if (!act || act.getAttribute("aria-busy") === "true") return;
    if (act.dataset.act === "picture") await busy(act, savePicture);
    else if (act.dataset.act === "native") await busy(act, nativeShare);
  });
  async function busy(el, fn) {
    el.setAttribute("aria-busy", "true");
    try { await fn(); } finally { el.removeAttribute("aria-busy"); }
  }

  let copiedTimer = 0;
  async function copy(b) {
    const url = ui.shareUrl();
    if (await ui.copyText(url)) {
      ui.toast("Link copied");
      b.classList.add("done");
      b.lastElementChild.textContent = "Copied";
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => { b.classList.remove("done"); b.lastElementChild.textContent = "Copy"; }, 1800);
    } else {
      // no clipboard here: select the link, so copying it by hand is one step
      const u = panel.querySelector(".sh-url");
      if (u) { const r = document.createRange(); r.selectNodeContents(u); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
      ui.toast("Couldn't copy: the link is selected, copy it from there");
    }
  }

  // ---------------------------------------------------------------- the picture
  const fileStamp = new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const capFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  const parts = (fmt, d) => Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));

  /** "Mon, Dec 14, 2026 · 7:30 pm" in Columbus */
  function whenText(d) {
    const p = parts(capFmt, d);
    return `${p.weekday}, ${p.month} ${p.day}, ${p.year} · ${p.hour}:${p.minute} ${String(p.dayPeriod || "").toLowerCase()}`.trim();
  }
  function fileName(d) {
    const p = parts(fileStamp, d);
    return `small-osu-${p.year}-${p.month}-${p.day}-${p.hour}${p.minute}.png`;
  }
  /**
   * Is the picture of something other than the campus right now? A previewed time, season or sky (the campus clock
   * panel, ui/clock.js, or the URL switches it starts from): read when the picture is taken, since a preview can be
   * dropped again without a reload.
   */
  function clockSimulated() {
    if (app.clockPanel) return !!app.clockPanel.previewing;
    return !!(app.clock && app.clock.simulated);
  }
  /** the place the picture is of: what the link opens (the card on top, a walking route), or the building (or place)
   *  on the card on top */
  function placeName() {
    const what = ui.shareSubject ? ui.shareSubject() : null;
    if (what && what.caption) return what.caption;
    for (const el of document.querySelectorAll("#cards .card:not(.closing)")) {
      const h = el._handle;
      if (!h || (h.id !== "building" && h.id !== "place")) return "";
      const t = el.querySelector(".card-title");
      return t ? t.textContent.trim() : "";
    }
    return "";
  }
  const weatherText = () => { const w = document.querySelector(".st-weather"); return w ? w.textContent.replace(/\s+/g, " ").trim() : ""; };

  /** the next frame the map draws, with app.snapshot set (ui.js leaves out the card's leader, as the card isn't in it) */
  function freshFrame() {
    return new Promise((res) => {
      let done = false;
      const finish = () => { if (done) return; done = true; off(); clearTimeout(to); res(); };
      // "frame" comes before the layers draw; a microtask after it runs once the whole frame is on the canvas
      const off = app.on("frame", () => { Promise.resolve().then(finish); });
      const to = setTimeout(finish, 700);        // a hidden tab draws nothing: take the canvas as it is
      app.snapshot = true;
      app.requestRender("snapshot");
    });
  }

  async function fontsReady() {
    if (!document.fonts || !document.fonts.load) return;
    const want = [`600 40px ${SERIF}`, `italic 500 40px ${SERIF}`, `500 20px ${SANS}`, `400 20px ${SANS}`];
    await Promise.race([Promise.all(want.map((f) => document.fonts.load(f).catch(() => null))), new Promise((r) => setTimeout(r, 1500))]);
  }

  function fit(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    let lo = 0, hi = text.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(text.slice(0, mid).trimEnd() + "…").width <= maxW) lo = mid; else hi = mid - 1; }
    return text.slice(0, lo).trimEnd() + "…";
  }

  /** → { blob, name, width, height } */
  async function makePicture() {
    await fontsReady();
    let src;
    try {
      await freshFrame();
      const cv = app.canvas;
      src = document.createElement("canvas");
      src.width = cv.width; src.height = cv.height;
      src.getContext("2d").drawImage(cv, 0, 0);
    } finally {
      app.snapshot = false;
      app.requestRender("snapshot-done");
    }
    const now = new Date(app.now());
    const sim = clockSimulated(), place = placeName(), wx = weatherText();

    // size: the canvas's own pixels, scaled down only when the long side would pass MAX_SIDE
    const k0 = Math.min(1, MAX_SIDE / Math.max(src.width, src.height * 1.12));
    const W = Math.round(src.width * k0), Hm = Math.round(src.height * k0);
    // type scales with the picture's long side, so a phone's tall picture stays readable when viewed on the phone
    const u = clamp(Math.max(W, Hm) / 1000, 1, 2);
    const pad = Math.round(15 * u), fT = Math.round(21 * u), fL = Math.round(13 * u), fC = Math.round(11 * u);
    const markS = Math.round(fT * 1.25), gap = Math.round(6 * u);
    const c = document.createElement("canvas"), g = c.getContext("2d");
    g.font = `500 ${fL}px ${SANS}`;
    const when = `${sim ? "Simulated: " : ""}${whenText(now)}${sim ? "" : " in Columbus"}`;
    const line2 = [when, wx].filter(Boolean).join(" · ");
    g.font = `400 ${fC}px ${SANS}`;
    const credW = Math.max(g.measureText(CREDIT).width, g.measureText(SITE).width);
    g.font = `500 ${fL}px ${SANS}`;
    const line2W = g.measureText(line2).width;
    g.font = `600 ${fT}px ${SERIF}`;
    const titleW = markS + gap * 1.5 + g.measureText("Small OSU").width;
    // wide pictures: title and when on the left, the credit on the right; narrow ones stack everything
    const leftW = W - 2 * pad - credW - 3 * pad;
    const side = leftW > Math.max(titleW, Math.min(line2W, leftW * 1.01));
    // the place beside the name when it fits, else on a line of its own (shortened only if even that is too narrow)
    g.font = `italic 500 ${fT}px ${SERIF}`;
    const placeW = place ? g.measureText("  ·  " + place).width : 0;
    const placeOwnLine = !!place && (!side || titleW + placeW > leftW);
    const lines = [fT * 1.15, placeOwnLine ? fT * 1.05 : 0, fL * 1.5, side ? 0 : fC * 1.45 * 2 + gap].filter(Boolean);
    const band = Math.round(pad * 2 + lines.reduce((a, b) => a + b, 0));
    c.width = W; c.height = Hm + band;

    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    g.drawImage(src, 0, 0, W, Hm);
    g.fillStyle = PAPER;
    g.fillRect(0, Hm, W, band);
    g.fillStyle = LINE;
    g.fillRect(0, Hm, W, Math.max(1, Math.round(u)));
    g.fillStyle = SCARLET;
    g.fillRect(0, Hm, Math.round(W * 0.06), Math.max(2, Math.round(2.5 * u)));

    let y = Hm + pad;
    g.textBaseline = "alphabetic";
    // the mark, then "Small OSU" (and the place beside it, in italic, when there is room)
    const mk = markS / 32, my = y + fT * 0.58 - markS / 2;
    g.save();
    g.translate(pad, my); g.scale(mk, mk);
    for (const [d, fill, stroke] of MARK) {
      const p = new Path2D(d);
      g.fillStyle = fill; g.fill(p);
      if (stroke) { g.lineWidth = 1.3; g.lineJoin = "round"; g.strokeStyle = stroke; g.stroke(p); }
    }
    g.restore();
    let x = pad + markS + gap * 1.5;
    const base1 = y + fT * 0.92;
    g.font = `600 ${fT}px ${SERIF}`;
    g.fillStyle = INK;
    g.fillText("Small OSU", x, base1);
    x += g.measureText("Small OSU").width;
    const rightEdge = side ? W - pad - credW - 2 * pad : W - pad;
    if (place && !placeOwnLine) {
      g.font = `italic 500 ${fT}px ${SERIF}`;
      g.fillStyle = MUTE;
      const dash = "  ·  ";
      g.fillText(dash, x, base1);
      x += g.measureText(dash).width;
      g.fillStyle = INK;
      g.fillText(fit(g, place, rightEdge - x), x, base1);
    }
    y += fT * 1.15;
    if (placeOwnLine) {
      g.font = `italic 500 ${Math.round(fT * 0.9)}px ${SERIF}`;
      g.fillStyle = INK;
      g.fillText(fit(g, place, (side ? leftW : W - 2 * pad)), pad, y + fT * 0.82);
      y += fT * 1.05;
    }
    // when, and the weather the status line shows
    g.font = `500 ${fL}px ${SANS}`;
    const base2 = y + fL * 1.12;
    let x2 = pad;
    if (sim) {
      g.fillStyle = SCARLET;
      g.fillText("Simulated:", x2, base2);
      x2 += g.measureText("Simulated: ").width;
    }
    g.fillStyle = TEXT;
    g.fillText(fit(g, line2.slice(sim ? "Simulated: ".length : 0), rightEdge - x2), x2, base2);
    y += fL * 1.5;
    // the credit the licence asks for, and where the map lives
    g.font = `400 ${fC}px ${SANS}`;
    if (side) {
      g.textAlign = "right";
      g.fillStyle = MUTE;
      g.fillText(CREDIT, W - pad, base1 - fT * 0.1);
      g.fillStyle = SCARLET;
      g.fillText(SITE, W - pad, base2);
      g.textAlign = "left";
    } else {
      y += gap;
      g.fillStyle = MUTE;
      g.fillText(fit(g, CREDIT, W - 2 * pad), pad, y + fC * 1.1);
      g.fillStyle = SCARLET;
      g.fillText(SITE, pad, y + fC * 1.1 + fC * 1.45);
    }

    const blob = await new Promise((res, rej) => {
      try { c.toBlob((b) => (b ? res(b) : rej(new Error("toBlob gave nothing"))), "image/png"); } catch (e) { rej(e); }
    });
    return { blob, name: fileName(now), width: c.width, height: c.height, simulated: sim, place, at: now };
  }

  // a picture made ahead for the share sheet, reused while the view and the minute are the same
  let prepared = null;
  const viewSig = () => `${app.view.X.toFixed(2)},${app.view.Y.toFixed(2)},${app.view.s.toFixed(4)},${app.view.rot},${Math.floor(app.now() / 60000)},${placeName()}`;
  function prepare() {
    const sig = viewSig();
    if (!prepared || prepared.sig !== sig) prepared = { sig, p: makePicture().catch((e) => { prepared = null; throw e; }) };
    return prepared.p;
  }

  let saving = false;
  async function savePicture() {
    if (saving) return;
    saving = true;
    try {
      const pic = await makePicture();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(pic.blob);
      a.download = pic.name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      ui.toast(`Picture saved: ${pic.name}`, 3000);
      lastPicture = pic;
    } catch (e) {
      console.warn("[share] picture", e);
      ui.toast("Couldn't make a picture of this view");
    } finally { saving = false; }
  }
  let lastPicture = null;

  async function nativeShare() {
    const url = ui.shareUrl(), place = placeName();
    const data = { title: "Small OSU", text: place ? `${place}, on Small OSU` : "The Ohio State campus, on Small OSU", url };
    if (canShareFiles) {
      try {
        const pic = await prepare();
        const file = new File([pic.blob], pic.name, { type: "image/png" });
        if (navigator.canShare({ files: [file] })) data.files = [file];
      } catch (e) { console.warn("[share] picture for the share sheet", e); }
    }
    try {
      await navigator.share(data);
    } catch (e) {
      if (e && e.name === "AbortError") return;                // the reader closed the sheet
      if (data.files) {                                        // some sheets take a link but not a file
        delete data.files;
        try { await navigator.share(data); return; } catch (e2) { if (e2 && e2.name === "AbortError") return; }
      }
      ui.toast("Couldn't open the share sheet");
    }
  }

  // P: save a picture (not while typing, nor with a modifier, nor inside a dialog that wants its keys)
  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.key !== "p" && e.key !== "P")) return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable || (t.closest && t.closest("dialog[open], .panel, .clk-panel")))) return;
    e.preventDefault();
    savePicture();
  });

  app.share = { savePicture, makePicture };
  Object.defineProperty(app.share, "debug", { value: { get last() { return lastPicture; } } });
}
