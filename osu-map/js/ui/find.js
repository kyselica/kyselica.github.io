// What a search query means, beyond the plain name match ui.js does: the same name spelled another way (Ave/Avenue,
// Lab/Laboratories, 18th/Eighteenth, "the", apostrophes), a street address, a class location with its room ("DL 113",
// "Hitchcock Hall 0131"), and a need ("coffee", "somewhere to eat"). Pure functions and data, no DOM: ui.js uses them,
// and so does tools/building-codes.mjs (which must canonicalise names exactly as the page does).

/** lower case, no accents, "&" → "and", anything else that isn't a letter or a digit → one space (as ui.js's norm) */
export const norm = (s) => {
  s = String(s || "").toLowerCase();
  if (/[^\x00-\x7f]/.test(s)) s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");     // most names are plain ASCII: skip the slow part
  return s.replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
};

// Abbreviations, spelled out. Both the names in the index and the query go through canon(), so either spelling finds the
// other. ("st" is "saint" when it starts a name — "St. John Arena" — and "street" anywhere else.)
const WORDS = {
  ave: "avenue", av: "avenue", rd: "road", dr: "drive", blvd: "boulevard", ln: "lane", ct: "court", pl: "place",
  cir: "circle", pkwy: "parkway", hwy: "highway", sq: "square", mall: "mall",
  n: "north", s: "south", e: "east", w: "west",
  lab: "laboratory", labs: "laboratory", laboratories: "laboratory", bldg: "building", bld: "building",
  ctr: "center", cntr: "center", centre: "center", lib: "library", rec: "recreation", med: "medical", hosp: "hospital",
  univ: "university", sciences: "science", sci: "science", psych: "psychology", math: "mathematics", chem: "chemistry",
  engr: "engineering", eng: "engineering", phys: "physics", ag: "agricultural", vet: "veterinary",
  dept: "department", natl: "national", intl: "international", mt: "mount",
};
const ONES = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh",
  "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const TENTHS = ["", "", "twentieth", "thirtieth", "fortieth", "fiftieth", "sixtieth", "seventieth", "eightieth", "ninetieth"];
/** 18 → "eighteenth", 21 → "twenty first" (street names: "W 18th Ave" is "West Eighteenth Avenue") */
function ordinal(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return n % 10 ? `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}` : TENTHS[n / 10];
  return null;
}

/** A name or a query in one canonical spelling: abbreviations spelled out, ordinals in words, no leading "the". */
export function canon(s) {
  const t = norm(String(s || "").replace(/['’‘`]/g, "")).split(" ").filter(Boolean);
  if (t.length > 1 && t[0] === "the") t.shift();
  const out = [];
  for (let i = 0; i < t.length; i++) {
    let w = t[i];
    const o = /^(\d{1,2})(st|nd|rd|th)$/.exec(w);
    if (o && +o[1] > 0) w = ordinal(+o[1]) || w;
    else if (w === "st") w = i === 0 && t.length > 1 ? "saint" : "street";
    else if (WORDS[w]) w = WORDS[w];
    out.push(w);
  }
  return out.join(" ");
}

// ------------------------------------------------------------------------------------------------ addresses
const DIRS = new Set(["north", "south", "east", "west"]);
const SUFFIX = new Set(["avenue", "street", "road", "drive", "boulevard", "lane", "court", "place", "circle", "parkway", "highway",
  "square", "mall", "way", "terrace", "alley", "trail", "pike", "walk", "row", "plaza"]);
/** "Neil Avenue Mall" → { dir: "", core: "neil", suffix: "avenue mall" } */
function streetParts(tokens) {
  let a = 0, b = tokens.length;
  let dir = b - a > 1 && DIRS.has(tokens[a]) ? tokens[a++] : "";
  // "College Road North": a compass word after the suffix
  if (!dir && b - a > 2 && DIRS.has(tokens[b - 1]) && SUFFIX.has(tokens[b - 2])) dir = tokens[--b];
  while (b - a > 1 && SUFFIX.has(tokens[b - 1])) b--;
  return { dir, core: tokens.slice(a, b).join(" "), suffix: tokens.slice(b).join(" ") };
}

/**
 * A building's address from the map data ("1858 Neil Avenue Mall", "1509-1515 West 6th Avenue", "93;113;129 West Twelfth
 * Avenue") as { nums: [[lo, hi]…], dir, core, suffix }, or null when it doesn't start with a house number.
 */
export function parseAddress(a) {
  const m = /^\s*(\d+[a-z]?(?:\s*[-–,;&/]\s*\d+[a-z]?)*)\s+(.+)$/i.exec(String(a || ""));
  if (!m) return null;
  const nums = [];
  for (const part of m[1].split(/\s*[,;&/]\s*/)) {
    const r = part.split(/\s*[-–]\s*/).map((x) => parseInt(x, 10)).filter(Number.isFinite);
    if (r.length) nums.push([Math.min(...r), Math.max(...r)]);
  }
  const t = canon(m[2]).split(" ").filter(Boolean);
  if (!nums.length || !t.length) return null;
  return { nums, ...streetParts(t) };
}

/**
 * A query that reads as a street address ("1858 neil ave", "1739 N High St, Columbus, OH 43210"):
 * { num, dir, core, suffix } — or null. The city, state, ZIP and a suite or apartment are dropped.
 */
export function parseAddressQuery(raw) {
  const t = canon(raw).split(" ").filter(Boolean);
  if (t.length < 2 || !/^\d{1,5}[a-z]?$/.test(t[0]) || !/[a-z]/.test(t.slice(1).join(""))) return null;
  const num = parseInt(t[0], 10);
  let rest = t.slice(1);
  // "suite 200", "apt 3b", "# 12" (the # is already gone)
  for (let i = 1; i < rest.length; i++) if (/^(suite|ste|apt|apartment|unit|room|rm|floor|fl)$/.test(rest[i])) { rest = rest.slice(0, i); break; }
  let changed = true;
  while (changed && rest.length > 1) {
    changed = false;
    const last = rest[rest.length - 1];
    if (/^\d{5}(\d{4})?$/.test(last) || /^(usa|us|oh|ohio|columbus)$/.test(last)) { rest = rest.slice(0, -1); changed = true; }
  }
  if (!rest.length || /^\d+$/.test(rest[0]) && rest.length === 1) return null;
  return { num, ...streetParts(rest) };
}

/**
 * How well an address answers an address query: 0 none · 1 the street matches but not the number · 2 the number is
 * one of the building's (or in its range) — plus small marks off for a street typed only in part or a missing word.
 * The compass word and the suffix may be left out ("1858 Neil", "160 Woodruff"), but must agree when both are given.
 */
export function addressMatch(q, a) {
  if (!a) return 0;
  if (q.dir && a.dir && q.dir !== a.dir) return 0;
  let street;
  if (a.core === q.core) street = 1;
  else if (q.core.length >= 2 && a.core.startsWith(q.core) && !q.suffix) street = 0.8;      // still typing the name
  else return 0;
  if (q.suffix && a.suffix && !a.suffix.split(" ").includes(q.suffix.split(" ")[0])) street -= 0.15;   // Ave for a Street
  const hit = a.nums.some(([lo, hi]) => q.num >= lo && q.num <= hi);
  return (hit ? 2 : 1) * street;
}

// ------------------------------------------------------------------------------------------------ class locations
/**
 * A trailing room ("Dreese 113", "dreese lab rm 113", "Hitchcock Hall 0131", "DL0113") split off the place:
 * { place, room } — or null. A query that starts with a number is an address, not a room.
 */
export function splitRoom(raw) {
  const t = norm(raw).split(" ").filter(Boolean);
  if (!t.length || /^\d/.test(t[0])) return null;
  // "rm 113", "room 113", "room b110" anywhere
  for (let i = 0; i + 1 < t.length; i++) {
    if (/^(rm|room|rom)$/.test(t[i]) && /\d/.test(t[i + 1]) && /^[a-z]?\d{1,4}[a-z]?$/.test(t[i + 1])) {
      const rest = t.slice(0, i).concat(t.slice(i + 2));
      return rest.length ? { place: rest.join(" "), room: t[i + 1] } : null;
    }
  }
  const last = t[t.length - 1];
  if (t.length > 1 && /^[a-z]?\d{2,4}[a-z]?$/.test(last) && /\d{2}/.test(last)) return { place: t.slice(0, -1).join(" "), room: last };
  // a schedule's glued form: DL0113, hi131
  const g = t.length === 1 && /^([a-z]{2,5})(\d{3,4}[a-z]?)$/.exec(last);
  if (g) return { place: g[1], room: g[2], glued: true };
  return null;
}
/** "0131" → "0131", "b110" → "B110" (as typed: schedules write rooms with their leading zeros) */
export const roomLabel = (r) => String(r).toUpperCase();

// ------------------------------------------------------------------------------------------------ categories
/**
 * Needs the map can answer from its own data. `poi` and `am` are OpenStreetMap amenity/shop kinds (app.data.pois[].k, a
 * building's am); `parking` takes the parking garages (buildings of kind parking). Nothing here says anything the data
 * doesn't: no opening hours, no "open now".
 */
export const CATEGORIES = [
  { id: "coffee", chip: "Coffee", title: "Coffee and cafés", one: "café", poi: ["cafe", "coffee"], am: ["cafe"],
    words: ["coffee", "cafe", "cafes", "coffee shop", "coffee shops", "coffeeshop", "espresso", "latte", "caffeine"] },
  { id: "food", chip: "Food", title: "Places to eat", one: "place to eat", poi: ["restaurant", "fast_food"], am: ["restaurant", "fast_food"],
    words: ["food", "eat", "eats", "places to eat", "place to eat", "somewhere to eat", "something to eat", "where to eat", "restaurant",
      "restaurants", "lunch", "dinner", "breakfast", "brunch", "dining", "dining hall", "dining halls", "hungry", "takeout", "take out"] },
  { id: "library", chip: "Libraries", title: "Libraries", one: "library", poi: ["library"], am: ["library"],
    words: ["libraries", "library", "a library", "study", "somewhere to study", "place to study"] },
  { id: "parking", chip: "Parking", title: "Parking garages", one: "garage", parking: true,
    words: ["parking", "parking garage", "parking garages", "garages", "car park", "where to park", "park my car", "parking deck"] },
  { id: "groceries", chip: "Groceries", title: "Groceries and convenience stores", one: "store", poi: ["supermarket", "convenience"], am: [],
    words: ["groceries", "grocery", "grocery store", "grocery stores", "supermarket", "supermarkets", "convenience store", "convenience stores", "convenience", "snacks"] },
  { id: "pharmacy", chip: "Pharmacies", title: "Pharmacies", one: "pharmacy", poi: ["pharmacy", "chemist"], am: ["pharmacy"],
    words: ["pharmacy", "pharmacies", "drugstore", "drug store", "drugstores", "prescriptions", "medicine"] },
];
const CAT_WORDS = new Map();
for (const c of CATEGORIES) for (const w of [c.chip, ...c.words]) CAT_WORDS.set(canon(w), c);
/** the category a whole query asks for ("Coffee", "somewhere to eat", "a library"), or null */
export function categoryOf(raw) {
  const c = canon(raw);
  return CAT_WORDS.get(c) || CAT_WORDS.get(c.replace(/^(a|an|some|find|nearest|nearby|closest) /, "").replace(/ (near me|nearby|near here|on campus)$/, "")) || null;
}
/** the category a place of OSM kind k (a POI's k or a building's am) belongs to, or null */
export function categoryOfKind(k, building) {
  if (!k) return null;
  for (const c of CATEGORIES) if ((building ? c.am : c.poi)?.includes(k)) return c;
  return null;
}
