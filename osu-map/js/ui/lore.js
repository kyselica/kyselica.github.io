// A line of history for the best-known places on the map, shown on their building and place cards (ui.js).
//
// Every statement comes from the pages in `src`, read on the date given; none is from memory. University sources first
// (University Archives' walking tour and Buckeye Stroll, both at library.osu.edu); Wikipedia only next to a second
// source. Where two sources disagree on a number the number is left out.
//
// An entry is found by name and place, never by an index into campus.json, so it survives a rebuild of the data:
//   n     the name the card shows (the OSM name, or a ui.js LANDMARKS name such as "Ohio Stadium")
//   at    [lat, lon] near its middle; a card matches within MATCH_M metres (tools/check-lore.mjs checks every entry)
//   k     what carries it on the map: "b" a named building, "l" an unnamed footprint ui.js names (LANDMARKS), "a" a named area
//   text  one or two sentences
//   arch  the architect, when a source names one (OSM has no architect tags here)
//   y     the year to show as "built" (sources agree); 0 hides a year OSM has that the sources contradict
//   src   [[label, url, date read], …]

export const MATCH_M = 250;

const WT = "https://library.osu.edu/walking-tour/";          // University Archives Historical Walking Tour
const BS = "https://library.osu.edu/osu-buckeye-stroll/";    // Buckeye Stroll
const WP = "https://en.wikipedia.org/wiki/";
const READ = "2026-12-14";

export const LORE = [
  {
    n: "Ohio Stadium", k: "l", at: [40.0017, -83.0197], y: 1922, arch: "Howard Dwight Smith",
    text: "Designed by alumnus Howard Dwight Smith and dedicated at the 1922 Michigan game (Michigan won, 19–0), it was the first horseshoe-shaped, double-decked stadium in the country. It is on the National Register of Historic Places.",
    src: [["Buckeye Stroll", BS + "n-o-buildings#OhioStadium", READ], ["Wikipedia", WP + "Ohio_Stadium", READ]],
  },
  {
    n: "William Oxley Thompson Memorial Library", k: "b", at: [39.99926, -83.01488], y: 1913,
    text: "The only building on the Oval itself: President James Canfield argued the library belonged at the heart of campus. To open it in 1913, students raced the books over from Orton Hall in whatever vehicles they could find, an ambulance among them.",
    src: [["University Archives", WT + "thompson-library-statue", READ], ["Wikipedia", WP + "William_Oxley_Thompson_Memorial_Library", READ]],
  },
  {
    n: "Orton Hall", k: "b", at: [39.99834, -83.01194], y: 1893, arch: "Yost & Packard",
    text: "Its walls use 40 kinds of Ohio stone, laid from the bottom up in the order they lie in the bedrock, and the creatures carved around the top of the tower are prehistoric animals. The chimes in the tower have played since 1915.",
    src: [["University Archives", WT + "orton-hall", READ], ["Buckeye Stroll", BS + "n-o-buildings#OrtonHall", READ], ["Orton Geological Museum", "https://ortonmuseum.osu.edu/about-museum/orton-hall-landmark-building", READ]],
  },
  {
    n: "University Hall", k: "b", at: [40.00053, -83.01442], y: 0,
    text: "Ohio State's first building opened here in 1873 and was torn down in 1971. Its successor, finished in 1976, echoes it outside and kept the old tower clock and the Oval doorway, still stained by smoke from its kerosene lamps.",
    src: [["University Archives", WT + "university-hall", READ], ["Buckeye Stroll", BS + "t-w-buildings#UniversityHall", READ]],
  },
  {
    n: "Hayes Hall", k: "b", at: [40.00055, -83.01117],
    text: "The oldest building still standing on campus, built for the industrial arts with a foundry inside, and named for Rutherford B. Hayes, the U.S. president who sat on Ohio State's board. In World War I its second floor became a bunk room for trainees.",
    src: [["University Archives", WT + "hayes-hall", READ], ["Buckeye Stroll", BS + "h-buildings#HayesHall", READ]],
  },
  {
    n: "Mirror Lake", k: "a", at: [39.998, -83.01432],
    text: "Once a string of bogs around a spring. In the 1890s a donor offered an observatory beside it on condition the lake be landscaped, which spared it from a road planned through it.",
    src: [["University Archives", WT + "mirror-lake", READ], ["Buckeye Stroll", BS + "m-buildings#MirrorLake", READ]],
  },
  {
    n: "The Oval", k: "a", at: [39.99951, -83.01276],
    text: "Nobody planned it: the campus was meant to be laid out like an English manor, and the walks follow the dirt paths students wore between buildings. Student publications began calling it “the Oval” around 1905.",
    src: [["University Archives", WT + "oval", READ], ["Buckeye Stroll", BS + "n-o-buildings#Oval", READ]],
  },
  {
    n: "Ohio Union", k: "b", at: [39.99768, -83.00865],
    text: "The third Ohio Union, opened in 2010. The first, from 1911, was the first student union at a public university, and six reliefs from the 1951 union now hang on this one's 11th Avenue side.",
    src: [["University Archives", WT + "student-unions", READ], ["Buckeye Stroll", BS + "n-o-buildings#OhioUnion(current)", READ]],
  },
  {
    n: "Pomerene Hall", k: "b", at: [39.99735, -83.01446], y: 1922, arch: "Howard Dwight Smith",
    text: "Opened in 1922 as the Women's Building, a union for women students, who could enter the Ohio Union only on Wednesday afternoons with a male escort. It was renamed for trustee Frank Pomerene in 1927.",
    src: [["University Archives", WT + "student-unions", READ], ["Buckeye Stroll", BS + "p-r-buildings#PomereneHall", READ]],
  },
  {
    n: "Saint John Arena", k: "b", at: [40.00535, -83.01914], y: 1956,
    text: "Named for Lynn W. St. John, athletic director from 1913 to 1947, who helped get Ohio Stadium built. It opened in 1956, and the Buckeyes won its first game, over Butler.",
    src: [["Buckeye Stroll", BS + "s-buildings#StJohnArenaFrenchFieldHouse", READ]],
  },
  {
    n: "Schottenstein Center & Value City Arena", k: "b", at: [40.00761, -83.02513], y: 1998,
    text: "Opened in November 1998 as the home of Ohio State basketball, which moved over from St. John Arena, and of men's ice hockey.",
    src: [["Ohio State Athletics", "https://www.ohiostatebuckeyes.com/sports/2023/6/1/the-jerome-schottenstein-center", READ], ["Wikipedia", WP + "Value_City_Arena", READ]],
  },
  {
    n: "Lincoln Tower", k: "b", at: [39.99847, -83.02197],
    text: "Named for Abraham Lincoln, who signed the 1862 land-grant act that made Ohio State possible; its twin is named for the act's author, Justin Morrill. Built as a dorm; in 1975 its lower floors were turned into offices.",
    src: [["Buckeye Stroll", BS + "l-buildings#LincolnTower", READ], ["University Archives", WT + "university-hall", READ]],
  },
  {
    n: "Morrill Tower", k: "b", at: [40.00004, -83.02188],
    text: "Named for Justin Morrill, the Vermont congressman who wrote the 1862 land-grant act that made Ohio State possible, though he may never have seen the place. Its twin, Lincoln Tower, is named for the president who signed it.",
    src: [["Buckeye Stroll", BS + "m-buildings#MorrillTower", READ], ["University Archives", WT + "university-hall", READ]],
  },
  {
    n: "Wexner Center for the Arts", k: "b", at: [40.00074, -83.00946], y: 1989, arch: "Peter Eisenman",
    text: "Built on the site of the old Armory, torn down after a 1958 fire, and opened in 1989; its brick turrets are a nod to the castle-like drill hall.",
    src: [["University Archives", WT + "armory", READ], ["Buckeye Stroll", BS + "1-a-buildings#Armory", READ], ["Wikipedia", WP + "Wexner_Center_for_the_Arts", READ]],
  },
  {
    n: "Mershon Auditorium", k: "b", at: [40.00055, -83.00895], y: 1957,
    text: "Paid for from the bequest of Col. Ralph D. Mershon, an 1890 electrical engineering graduate whose patents made his fortune. It was completed in 1957.",
    src: [["Buckeye Stroll", BS + "m-buildings#MershonAuditorium", READ]],
  },
  {
    n: "McCracken Power Plant", k: "b", at: [40.00114, -83.0168], y: 1918,
    text: "Running since 1918 and named for William C. McCracken, hired in 1886 as the campus engineer and chief janitor, who looked after its buildings for 52 years and brought electricity to campus.",
    src: [["Buckeye Stroll", BS + "m-buildings#McCrackenPowerPlant", READ]],
  },
  {
    n: "18th Avenue Library", k: "b", at: [40.00164, -83.01334], y: 1993, arch: "Philip Johnson",
    text: "Opened in 1993 as the Science and Engineering Library, bringing seven small science and engineering libraries under one roof; its design is built around the Roman arch. It took its present name in 2013.",
    src: [["Buckeye Stroll", BS + "1-a-buildings#18thAvenueLibrary", READ]],
  },
  {
    n: "Browning Amphitheatre", k: "a", at: [39.99778, -83.01357],
    text: "Founded in 1926 by the Browning Dramatic Society, a women's group devoted to Shakespeare, which opened it with A Midsummer Night's Dream.",
    src: [["Buckeye Stroll", BS + "b-buildings#BrowningAmphitheater", READ], ["University Archives", WT + "mirror-lake", READ]],
  },
  {
    n: "Faculty Club", k: "b", at: [39.99827, -83.0127],
    text: "The faculty's club first had rooms on the third floor of the Administration Building, now Bricker Hall; when those grew cramped, this three-story clubhouse beside Orton Hall was built for it.",
    src: [["Buckeye Stroll", BS + "f-g-buildings#FacultyClub", READ], ["University Archives", WT + "bricker-hall", READ]],
  },
  {
    n: "Sullivant Hall", k: "b", at: [39.99946, -83.00875], y: 1913,
    text: "Built in 1913 as a museum for the Ohio Historical Society, behind Ionic colonnades on three sides. The university took it over in 1970 and named it for Joseph Sullivant, botanist and early trustee.",
    src: [["Buckeye Stroll", BS + "s-buildings#SullivantHall", READ]],
  },
  {
    n: "Page Hall", k: "b", at: [39.99916, -83.00965], y: 1903,
    text: "Built in 1903 for the law school and named for Henry F. Page, who left the university his $250,000 estate with no strings attached. It has kept its Ionic columns and Spanish-tile roof.",
    src: [["Buckeye Stroll", BS + "p-r-buildings#PageHall", READ]],
  },
  {
    n: "Hagerty Hall", k: "b", at: [39.99862, -83.01029], y: 1924,
    text: "Opened in 1924 as the Commerce Building and renamed in 1943 for James E. Hagerty, first dean of Commerce and Journalism and the first to teach a marketing course at an American university. Today it houses many of the language departments.",
    src: [["Buckeye Stroll", BS + "h-buildings#HagertyHall", READ]],
  },
  {
    n: "Bricker Hall", k: "b", at: [40.00063, -83.01339], y: 1924,
    text: "Built in 1922–24 as the Administration Building; the president's office has always been on its second floor, overlooking the Oval. Renamed in 1983 for John W. Bricker, Ohio governor, U.S. senator and longtime trustee.",
    src: [["University Archives", WT + "bricker-hall", READ], ["Buckeye Stroll", BS + "b-buildings#BrickerHall", READ]],
  },
  {
    n: "Townshend Hall", k: "b", at: [39.99979, -83.0158], y: 1898,
    text: "Finished in 1898 for the College of Agriculture and named for Norton S. Townshend, one of the seven founding professors. It stands where it does to block a streetcar line up Neil Avenue, which is why Neil jogs behind Thompson Library.",
    src: [["Buckeye Stroll", BS + "t-w-buildings#TownshendHall", READ]],
  },
  {
    n: "Knowlton Hall", k: "b", at: [40.00361, -83.01679], y: 2004,
    text: "Home of the architecture school, dedicated in 2004. Five marble columns representing the classical orders stood alone on the site for years as a placeholder before they were built into the new hall.",
    src: [["Buckeye Stroll", BS + "i-k-buildings#KnowltonHall", READ]],
  },
];

// The history walk (ui/tour.js): a loop on foot round the Oval and Mirror Lake, in walking order, clockwise from Ohio
// State's first building. Each stop is a LORE entry above, found the same way: by name and by position (within MATCH_M
// of `at`), never by index; `short` is what the tour panel calls it. The order was chosen with the walking router (real
// footpath lengths, legs that never cross); tools/check-lore.mjs fails if a stop no longer matches an entry.
export const TOUR = [
  { n: "University Hall", at: [40.00053, -83.01442] },
  { n: "Bricker Hall", at: [40.00063, -83.01339] },
  { n: "Hayes Hall", at: [40.00055, -83.01117] },
  { n: "Hagerty Hall", at: [39.99862, -83.01029] },
  { n: "Orton Hall", at: [39.99834, -83.01194] },
  { n: "Faculty Club", at: [39.99827, -83.0127] },
  { n: "Browning Amphitheatre", at: [39.99778, -83.01357] },
  { n: "Mirror Lake", at: [39.998, -83.01432] },
  { n: "Pomerene Hall", at: [39.99735, -83.01446] },
  { n: "William Oxley Thompson Memorial Library", at: [39.99926, -83.01488], short: "Thompson Library" },
];
