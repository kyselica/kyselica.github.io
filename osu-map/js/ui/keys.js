// The keyboard sheet: ? (or "Keyboard shortcuts" at the foot of the Layers panel) opens a small dialog listing every key
// the map answers to. It is set like the "Getting around" table on the About page (the same .keys grid and kbd styles
// in app.css), is modal (the page behind it is inert, so focus stays in it), closes with Esc, its close button or a
// click outside, and hands focus back to where it was. Touch-only devices get no link to it (a key press still opens it:
// a key press means there is a keyboard).
//
// The list is the truth of the key handlers in core/view.js (arrows, + −, Q E), ui/ui.js (/ and Ctrl K, Esc),
// ui/seek.js (S), ui/share.js (P), ui/tour.js (N B, on the history walk) and this module (?), and the right-click and D
// of ui/places.js: when a key is added there, add it here and to about.html's table (check.mjs's "keys" scenario compares
// the two).

const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");

const ROWS = [
  ["<kbd>←</kbd> <kbd>↑</kbd> <kbd>→</kbd> <kbd>↓</kbd>", "move around"],
  ["<kbd>+</kbd> <kbd>−</kbd>", "zoom in and out"],
  ["<kbd>Q</kbd> <kbd>E</kbd>", "turn the view a quarter turn"],
  [`<kbd>/</kbd> or <kbd>${MAC ? "⌘" : "Ctrl"}</kbd> <kbd>K</kbd>`, "search buildings, streets, places, stops and routes"],
  ["<kbd>↑</kbd> <kbd>↓</kbd> <kbd>Enter</kbd>", "in the search list: pick a result and go there"],
  ["<kbd>S</kbd>", "show me something: glide to something alive on the map right now"],
  ["<kbd>N</kbd> <kbd>B</kbd>", "on the history walk: on to the next stop, or back one"],
  ["<kbd>Esc</kbd>", "close the search list, the open panel or the top card"],
  ["<kbd>P</kbd>", "save a picture of the map as it is now"],
  ["Right-click", "a spot on the map: drop a pin there, for a link that opens it (press and hold on a touch screen)"],
  ["<kbd>D</kbd>", "drop a pin at the middle of the map, as a right-click there would"],
  ["<kbd>?</kbd>", "this list"],
];

const CSS = `
.keys-sheet { width: min(460px, calc(100vw - 32px)); max-height: calc(100vh - 48px); box-sizing: border-box; margin: auto; padding: 0; overflow: auto;
  background: var(--card); color: var(--text); border: 1px solid var(--line); border-radius: 14px; box-shadow: var(--shadow); }
.keys-sheet::backdrop { background: rgba(28, 22, 16, .32); }
body[data-ui="dark"] .keys-sheet::backdrop { background: rgba(0, 0, 0, .5); }
.keys-sheet[open] { animation: keys-in .16s ease-out; }
@keyframes keys-in { from { opacity: 0; transform: translateY(6px) scale(.985); } }
.keys-in { padding: 6px 18px 18px; }
.keys-head { display: flex; align-items: center; gap: 10px; padding: 12px 0 4px; }
.keys-head h2 { flex: 1; margin: 0; font: 600 19px/1.22 var(--serif); font-variation-settings: "opsz" 30; color: var(--ink); }
.keys-head .card-x { margin: 0 -8px 0 0; }
.keys-sheet .keys { font-size: 13.5px; line-height: 1.45; margin: 10px 0 4px; color: var(--text); align-items: baseline; }
.keys-sheet .keys dt { white-space: nowrap; color: var(--ink); }
.keys-sheet .keys dd { margin: 0; }
.keys-note { margin: 12px 0 0; padding-top: 10px; border-top: 1px solid var(--line); font-size: 12px; line-height: 1.45; color: var(--mute); }
.keys-note a { color: inherit; }
.keys-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 4px 10px 8px; padding-top: 8px; border-top: 1px solid var(--line); }
.keys-link { display: inline-flex; align-items: center; gap: 6px; padding: 4px 6px; margin-left: -6px; border: 0; border-radius: 7px; background: none; color: var(--mute); font: 500 12px/1 var(--sans); }
.keys-link:hover { color: var(--ink); background: var(--hover); }
.keys-link .ico { width: 16px; height: 16px; }
.keys-foot kbd { display: inline-block; min-width: 14px; padding: 0 5px; border: 1px solid var(--line); border-bottom-width: 2px; border-radius: 4px; font: 500 11px/1.45 var(--sans); text-align: center; color: var(--mute); background: var(--card); }
@media not (any-pointer: fine) { .keys-foot { display: none; } }
@media (max-width: 420px) { .keys-sheet .keys { grid-template-columns: 1fr; gap: 2px 0; } .keys-sheet .keys dd { margin-bottom: 8px; } }
`;

export function init(app) {
  const ui = app.ui;
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.append(st);

  let dlg = null, origin = null;
  function build() {
    dlg = document.createElement("dialog");
    dlg.className = "keys-sheet";
    dlg.setAttribute("aria-labelledby", "keys-title");
    dlg.innerHTML = `<div class="keys-in"><header class="keys-head"><h2 id="keys-title">Keyboard shortcuts</h2>` +
      `<button type="button" class="card-x" aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg></button></header>` +
      `<dl class="keys">${ROWS.map(([k, what]) => `<dt>${k}</dt><dd>${what}</dd>`).join("")}</dl>` +
      `<p class="keys-note">Tab moves between the buttons, and Enter or Space presses one. The map keys work whenever no card, panel or field has the focus.</p></div>`;
    document.body.append(dlg);
    dlg.querySelector(".card-x").addEventListener("click", close);
    // a click on the dialog box itself (not its content) is a click on the backdrop around it
    dlg.addEventListener("click", (e) => {
      if (e.target !== dlg) return;
      const r = dlg.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
    });
    // the page's own keys (Esc closing a card, / searching, the map keys) must not act behind the sheet
    dlg.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      // Tab goes round the sheet's own controls, never out to the page or the browser behind it
      if (e.key === "Tab") {
        const f = [...dlg.querySelectorAll("button, a[href], [tabindex='0']")];
        const i = f.indexOf(document.activeElement);
        e.preventDefault();
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      }
    });
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  }

  function open() {
    if (!dlg) build();
    if (dlg.open) return;
    const a = document.activeElement;
    origin = a && a !== document.body ? a : null;
    if (ui && ui.closePanel) ui.closePanel();
    dlg.showModal();
    dlg.querySelector(".card-x").focus();
  }
  function close() {
    if (!dlg || !dlg.open) return;
    dlg.close();
    const back = origin && origin.isConnected && origin.getClientRects().length ? origin : null;
    origin = null;
    if (back) back.focus({ preventScroll: true });
    else if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  }

  window.addEventListener("keydown", (e) => {
    if (e.key !== "?" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    // (not from inside a panel of the bar or the campus clock either: no map key acts behind an open dialog)
    if (t && t.closest && t.closest(".panel, .clk-panel")) return;
    e.preventDefault();
    open();
  });

  // the quiet way in: the foot of the Layers panel (pointer devices only: see the CSS)
  const layers = document.getElementById("panel-layers");
  if (layers) {
    const foot = document.createElement("div");
    foot.className = "keys-foot";
    foot.innerHTML = `<button type="button" class="keys-link"><svg class="ico" aria-hidden="true"><use href="#i-keys"/></svg>Keyboard shortcuts</button><kbd aria-hidden="true">?</kbd>`;
    layers.append(foot);
    foot.querySelector(".keys-link").addEventListener("click", () => {
      // focus comes back to the Layers button (the panel it was in has closed)
      const lb = document.getElementById("btn-layers");
      open();
      origin = lb;
    });
  }

  app.keys = { open, close, rows: ROWS.length };
}
