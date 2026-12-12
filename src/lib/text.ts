const WORDS: Record<string, string> = {
  northwest: "nw", northeast: "ne", southwest: "sw", southeast: "se",
  north: "n", south: "s", east: "e", west: "w",
  street: "st", avenue: "ave", av: "ave", road: "rd", boulevard: "blvd", drive: "dr",
  court: "ct", place: "pl", terrace: "ter", lane: "ln", parkway: "pkwy",
  highway: "hwy", expressway: "expy", causeway: "cswy", trail: "trl", circle: "cir",
};

/**
 * Normalize a road name so different spellings of the same road compare equal:
 * `NW 36th St` == `northwest 36 street`, `SR-821` -> `florida turnpike` (via aliases).
 */
export function normalizeRoad(name: string | null | undefined, aliases: Record<string, string> = {}): string | null {
  if (!name) return null;
  let s = name.toLowerCase()
    .replace(/[’']s\b/g, "")
    .replace(/u\.s\./g, "us")
    .replace(/\b([ns])\.\s?([ew])\./g, "$1$2") // N.W. -> nw
    .replace(/\b(state road|state route|state rd)\b/g, "sr")
    .replace(/\binterstate\b/g, "i")
    .replace(/\b(sr|us|i|cr)-(\d+)/g, "$1 $2")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  s = s.split(" ")
    .filter((w) => w !== "the")
    .map((w) => w.replace(/^(\d+)(st|nd|rd|th)$/, "$1"))
    .map((w) => WORDS[w] ?? w)
    .join(" ");
  if (!s) return null;
  // Alias keys are normalized too, so config can be written in plain English.
  for (const [k, v] of Object.entries(aliases)) {
    if (normalizeRoadBasic(k) === s) return normalizeRoadBasic(v);
  }
  return s;
}

function normalizeRoadBasic(name: string): string {
  return normalizeRoad(name, {}) ?? "";
}

/** Lowercased, punctuation-free text for place-name keys. */
export function normalizePlace(name: string | null | undefined): string | null {
  if (!name) return null;
  const s = name.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  return s || null;
}

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

export function sha1(s: string): string {
  return new Bun.CryptoHasher("sha1").update(s).digest("hex");
}

const ORDINAL_WORDS: Record<string, string> = {
  first: "1st", second: "2nd", third: "3rd", fourth: "4th", fifth: "5th", sixth: "6th",
  seventh: "7th", eighth: "8th", ninth: "9th", tenth: "10th", eleventh: "11th", twelfth: "12th",
};

/**
 * Tidy LLM location text before geocoding: `Dolphin Expressway (SR 836)` -> `Dolphin Expressway`,
 * `Southern Blvd/President Trump Hwy` -> `Southern Blvd`, `Southeast second Street` -> `Southeast 2nd Street`.
 */
export function cleanLocationText(s: string | null | undefined): string | null {
  if (!s) return null;
  const out = s
    .replace(/\([^)]*\)/g, " ")
    .split(/\s*\/\s*/)[0]!
    .replace(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)\b/gi,
      (w) => ORDINAL_WORDS[w.toLowerCase()]!)
    .replace(/\s+/g, " ")
    .trim();
  return out || null;
}

const QUADRANT = /^(nw|ne|sw|se) (\d+ [a-z]+)$/;

/**
 * Miami-Dade numbered streets repeat in every quadrant, so a bare `94th Avenue` crossing
 * `NW 41st Street` is ambiguous to a geocoder: borrow the main road's quadrant.
 */
export function inheritQuadrant(cross: string, road: string): string {
  const quad = normalizeRoad(road)?.match(QUADRANT)?.[1];
  const bare = normalizeRoad(cross);
  return quad && bare && /^\d+ [a-z]+$/.test(bare) ? `${quad.toUpperCase()} ${cross}` : cross;
}

/**
 * True when a geocoder's intersection name ("SW 41st St & SW 94th Ave, Olympia Heights, FL")
 * names one of the queried numbered streets in a different quadrant: same number, wrong place.
 */
export function quadrantConflict(queried: string[], resultName: string): boolean {
  const want = new Map<string, string>();
  for (const q of queried) {
    const m = normalizeRoad(q)?.match(QUADRANT);
    if (m) want.set(m[2]!, m[1]!);
  }
  const head = resultName.split(",")[0] ?? "";
  return head.split("&").some((part) => {
    const m = normalizeRoad(part)?.match(QUADRANT);
    return Boolean(m && want.has(m[2]!) && want.get(m[2]!) !== m[1]);
  });
}
