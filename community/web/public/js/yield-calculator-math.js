/**
 * Yield, flush, and drying math for /tools/yield-calculator.
 * Pure functions, shared by the build and the browser, so the example a crawler sees
 * matches what a visitor gets after the script runs.
 *
 * Biological efficiency (BE %) is fresh mushroom weight as a percent of *dry* substrate
 * weight, the usual mycology definition. Grocery kits are sold by wet weight, so a 5 lb
 * block at about 60% moisture is about 2 lb of dry substrate. Home ranges sit below the
 * 150 to 200% figures some supplemented sawdust rooms publish.
 */

export const G_PER_LB = 453.59237;
export const LB_PER_KG = 2.2046226218;
export const G_PER_OZ = 28.349523125;
export const OZ_PER_LB = 16;

/** Typical fruiting-block moisture: 60% water, so 40% dry matter. */
export const DRY_FRACTION = 0.4;

export const POPULAR_SPECIES = ["blue-oyster", "lions-mane", "pink-oyster", "shiitake", "king-oyster"];

export const SIZE_PRESETS = [
  { id: "kit2", label: "2 lb kit", wetLb: 2 },
  { id: "block5", label: "5 lb block", wetLb: 5 },
  { id: "block10", label: "10 lb block", wetLb: 10 },
  { id: "tub66", label: "66qt monotub", wetLb: 18 },
];

export const SETUPS = [
  {
    id: "kit",
    label: "Countertop kit",
    multiplier: 0.75,
    hint: "Open-air kits usually land on the low side of a species' BE range.",
  },
  {
    id: "tub",
    label: "Tent or monotub",
    multiplier: 1,
    hint: "A tent or monotub is the baseline these BE ranges were written for.",
  },
  {
    id: "chamber",
    label: "Dialed-in chamber",
    multiplier: 1.15,
    hint: "Steady humidity and fresh air help, but they do not double a block.",
  },
];

export const FLUSH_SHARES = [
  { n: 1, name: "Flush 1", mid: 0.6, low: 0.55, high: 0.65 },
  { n: 2, name: "Flush 2", mid: 0.275, low: 0.25, high: 0.3 },
  { n: 3, name: "Flush 3", mid: 0.125, low: 0.1, high: 0.15 },
];

export const INPUT_VALUES = {
  size: [...SIZE_PRESETS.map((s) => s.id), "custom"],
  unit: ["lb", "kg"],
  setup: SETUPS.map((s) => s.id),
};

export const DEFAULT_INPUTS = {
  species: "blue-oyster",
  size: "block5",
  unit: "lb",
  wet: 5,
  setup: "kit",
};

export const BE_EXPLAIN =
  "Biological efficiency is fresh mushroom weight as a percent of the dry substrate. A 5 lb wet block is about 2 lb dry, so 100% BE is about 2 lb of fresh mushrooms.";

const DRY = {
  oyster: { tempF: 110, hours: "4 to 8" },
  fleshy: { tempF: 115, hours: "6 to 10" },
  dense: { tempF: 120, hours: "8 to 12" },
  delicate: { tempF: 100, hours: "8 to 12" },
  woody: { tempF: 120, hours: "12 to 24" },
  jelly: { tempF: 115, hours: "6 to 10" },
};

/**
 * Home-scale BE % on dry substrate at the tent/monotub baseline, plus a fresh-to-dry
 * ratio near 10 to 1, US specialty grocery $ / lb, and a drying tip.
 * Ranges follow published extension and grower-guide bands, not vendor hype.
 */
export const YIELD_BY_ID = {
  "beech-shimeji": { beLow: 40, beHigh: 70, dryRatio: 10, retailLow: 8, retailHigh: 14, dry: DRY.dense, note: "Clustered fruits, modest BE. Cool and humid fruiting keeps stems short." },
  "black-oyster": { beLow: 70, beHigh: 120, dryRatio: 10, retailLow: 8, retailHigh: 14, dry: DRY.oyster },
  "blue-oyster": { beLow: 70, beHigh: 120, dryRatio: 10, retailLow: 8, retailHigh: 14, dry: DRY.oyster },
  "button-cremini": { beLow: 60, beHigh: 100, dryRatio: 10, retailLow: 4, retailHigh: 7, dry: DRY.fleshy, note: "Compost and casing species. Grocery price is lower than specialty oysters." },
  chestnut: { beLow: 40, beHigh: 80, dryRatio: 10, retailLow: 12, retailHigh: 18, dry: DRY.dense },
  "cordyceps-militaris": { beLow: 15, beHigh: 35, dryRatio: 8, retailLow: 40, retailHigh: 80, dry: DRY.delicate, note: "Grown on grain or rice, not a sawdust block. Treat the weight you enter as the grain jar, not a wood block." },
  "elm-oyster": { beLow: 60, beHigh: 100, dryRatio: 10, retailLow: 8, retailHigh: 14, dry: DRY.oyster, note: "Not a true Pleurotus. Meaty single fruits, a bit less yield than cluster oysters." },
  enoki: { beLow: 50, beHigh: 90, dryRatio: 11, retailLow: 6, retailHigh: 10, dry: DRY.delicate },
  "golden-enoki": { beLow: 50, beHigh: 90, dryRatio: 11, retailLow: 6, retailHigh: 10, dry: DRY.delicate },
  "golden-oyster": { beLow: 80, beHigh: 130, dryRatio: 10, retailLow: 10, retailHigh: 16, dry: DRY.oyster },
  "king-oyster": { beLow: 50, beHigh: 90, dryRatio: 9, retailLow: 10, retailHigh: 16, dry: DRY.dense, note: "Thick stems, denser than cluster oysters, so BE sits lower and they dry a little heavier." },
  "lions-mane": { beLow: 40, beHigh: 80, dryRatio: 10, retailLow: 12, retailHigh: 20, dry: DRY.delicate, note: "A 5 lb kit often gives about 0.6 to 1.2 lb fresh on a counter. Too much heat yellows the spines." },
  maitake: { beLow: 20, beHigh: 50, dryRatio: 9, retailLow: 12, retailHigh: 20, dry: DRY.dense, note: "Slow woodlover. One good flush is a win; later flushes are small." },
  morel: { beLow: 10, beHigh: 25, dryRatio: 10, retailLow: 30, retailHigh: 50, dry: DRY.fleshy, note: "Indoor morel yields are a guess. Most growers fruit these outdoors in beds." },
  nameko: { beLow: 50, beHigh: 90, dryRatio: 10, retailLow: 10, retailHigh: 16, dry: DRY.fleshy },
  "pearl-oyster": { beLow: 70, beHigh: 120, dryRatio: 10, retailLow: 8, retailHigh: 14, dry: DRY.oyster },
  "pink-oyster": { beLow: 90, beHigh: 140, dryRatio: 10, retailLow: 10, retailHigh: 16, dry: DRY.oyster, note: "Fast and heavy on a warm block. Color fades in the fridge, so cook or dry soon." },
  pioppino: { beLow: 40, beHigh: 75, dryRatio: 10, retailLow: 12, retailHigh: 18, dry: DRY.dense },
  reishi: { beLow: 15, beHigh: 40, dryRatio: 7, retailLow: 15, retailHigh: 25, dry: DRY.woody, note: "Woody conks. Fresh grocery value is a rough stand-in; most people dry them for tea." },
  shiitake: { beLow: 40, beHigh: 80, dryRatio: 9, retailLow: 10, retailHigh: 16, dry: DRY.dense, note: "Needs a browning rest and a cold shock. Two solid flushes are typical; a third is smaller." },
  "turkey-tail": { beLow: 10, beHigh: 30, dryRatio: 7, retailLow: 12, retailHigh: 20, dry: DRY.woody, note: "Thin brackets, grown for tea, not a thick-fleshed edible. BE is low on purpose." },
  "wine-cap": { beLow: 30, beHigh: 60, dryRatio: 10, retailLow: 10, retailHigh: 16, dry: DRY.fleshy, note: "Best as an outdoor bed mushroom. An indoor block estimate is a climate approximation only." },
  "wood-ear": { beLow: 40, beHigh: 80, dryRatio: 12, retailLow: 8, retailHigh: 14, dry: DRY.jelly },
  "yellow-oyster": { beLow: 80, beHigh: 130, dryRatio: 10, retailLow: 10, retailHigh: 16, dry: DRY.oyster },
};

export function sizeById(id) {
  return SIZE_PRESETS.find((s) => s.id === id) || null;
}

export function setupById(id) {
  return SETUPS.find((s) => s.id === id) || SETUPS[0];
}

export function yieldForSpecies(id) {
  return YIELD_BY_ID[id] || YIELD_BY_ID["pearl-oyster"];
}

export function fToC(f) {
  return Math.round(((Number(f) - 32) * 5) / 9);
}

export function roundTo(n, digits = 1) {
  const f = 10 ** digits;
  return Math.round(Number(n) * f) / f;
}

function clampWetLb(n) {
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_INPUTS.wet;
  return Math.min(80, Math.max(0.25, n));
}

export function wetToLb(value, unit) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return NaN;
  return unit === "kg" ? n * LB_PER_KG : n;
}

export function lbToUnit(lb, unit) {
  return unit === "kg" ? lb / LB_PER_KG : lb;
}

export function dryingTip(spec) {
  const dry = spec.dry || DRY.fleshy;
  const c = fToC(dry.tempF);
  return `Dry at ${dry.tempF} F (${c} C) for ${dry.hours} hours, until cracker dry.`;
}

function presetForWetLb(wetLb) {
  const match = SIZE_PRESETS.find((s) => Math.abs(s.wetLb - wetLb) < 0.05);
  return match ? match.id : "custom";
}

export function parseInputs(params, speciesList = []) {
  const get = (key) => (params instanceof URLSearchParams ? params.get(key) : params?.[key]);
  const ids = new Set((speciesList.length ? speciesList : Object.keys(YIELD_BY_ID)).map((s) => (typeof s === "string" ? s : s.id)));
  const speciesRaw = get("species");
  const species = ids.has(speciesRaw) ? speciesRaw : DEFAULT_INPUTS.species;
  const unit = INPUT_VALUES.unit.includes(get("unit")) ? get("unit") : DEFAULT_INPUTS.unit;
  const setup = INPUT_VALUES.setup.includes(get("setup")) ? get("setup") : DEFAULT_INPUTS.setup;
  const sizeRaw = get("size");
  const preset = sizeById(sizeRaw);
  const wetRaw = get("wet") ?? get("weight");
  const wetNum = wetRaw == null || wetRaw === "" ? NaN : Number(wetRaw);
  let size = INPUT_VALUES.size.includes(sizeRaw) ? sizeRaw : DEFAULT_INPUTS.size;
  let wet;
  if (Number.isFinite(wetNum) && wetNum > 0) {
    const asLb = clampWetLb(wetToLb(wetNum, unit));
    if (preset && Math.abs(preset.wetLb - asLb) < 0.08) {
      size = preset.id;
      wet = roundTo(lbToUnit(preset.wetLb, unit), unit === "kg" ? 2 : 2);
    } else {
      size = "custom";
      wet = roundTo(lbToUnit(asLb, unit), unit === "kg" ? 2 : 2);
    }
  } else if (preset) {
    size = preset.id;
    wet = roundTo(lbToUnit(preset.wetLb, unit), unit === "kg" ? 2 : 2);
  } else {
    const fallback = sizeById(DEFAULT_INPUTS.size);
    size = fallback.id;
    wet = roundTo(lbToUnit(fallback.wetLb, unit), unit === "kg" ? 2 : 2);
  }
  return { species, size, unit, wet, setup };
}

export function inputsToQuery(inputs, speciesList = []) {
  const next = parseInputs(inputs, speciesList);
  const q = new URLSearchParams();
  q.set("species", next.species);
  q.set("size", next.size);
  q.set("setup", next.setup);
  q.set("unit", next.unit);
  q.set("wet", String(next.wet));
  return q;
}

function band(low, high) {
  return { low, high, mid: (low + high) / 2 };
}

export function formatMassLb(lb, unit = "lb") {
  if (unit === "kg") {
    const kg = lb / LB_PER_KG;
    const digits = kg >= 10 ? 1 : 2;
    return `${roundTo(kg, digits)} kg`;
  }
  const digits = lb >= 10 ? 1 : lb >= 1 ? 1 : 2;
  return `${roundTo(lb, digits)} lb`;
}

export function formatRangeLb(low, high, unit = "lb") {
  if (Math.abs(high - low) < 1e-6) return formatMassLb(low, unit);
  const a = formatMassLb(low, unit).replace(/ (lb|kg)$/, "");
  const b = formatMassLb(high, unit);
  return `${a} to ${b}`;
}

/** Secondary weight next to the lb or kg figure. Always grams, so kg mode never reads "0.84 kg (835 g to 1.67 kg)". */
export function formatGrams(g) {
  return `${Math.round(g)} g`;
}

export function formatOz(oz) {
  const digits = oz >= 10 ? 1 : oz >= 1 ? 1 : 2;
  return `${roundTo(oz, digits)} oz`;
}

export function formatMoney(n) {
  return `$${Math.round(n)}`;
}

export function livePreviewText(result) {
  if (!result) return "Est. total";
  const unit = result.inputs.unit;
  const range = formatRangeLb(result.fresh.lowLb, result.fresh.highLb, unit);
  return `Est. total: ${range} fresh · ${result.flushes.length} flushes`;
}

export function calculateYield(speciesList, rawInputs) {
  const list = speciesList || [];
  const inputs = parseInputs(rawInputs, list);
  const row = list.find((s) => s.id === inputs.species) || { id: inputs.species, name: inputs.species, latin: "", hasSubstrate: false };
  const spec = yieldForSpecies(inputs.species);
  const setup = setupById(inputs.setup);
  const wetLb = clampWetLb(wetToLb(inputs.wet, inputs.unit));
  const dryLb = wetLb * DRY_FRACTION;
  const beLow = spec.beLow * setup.multiplier;
  const beHigh = spec.beHigh * setup.multiplier;
  const freshLowLb = dryLb * (beLow / 100);
  const freshHighLb = dryLb * (beHigh / 100);
  const driedLowLb = freshLowLb / spec.dryRatio;
  const driedHighLb = freshHighLb / spec.dryRatio;
  const valueLow = freshLowLb * spec.retailLow;
  const valueHigh = freshHighLb * spec.retailHigh;
  const size = sizeById(inputs.size) || { id: "custom", label: "Custom weight", wetLb };
  const flushes = FLUSH_SHARES.map((f) => {
    const lowLb = freshLowLb * f.mid;
    const highLb = freshHighLb * f.mid;
    return {
      n: f.n,
      name: f.name,
      shareLabel: `${Math.round(f.low * 100)} to ${Math.round(f.high * 100)}%`,
      shareMid: f.mid,
      barPct: Math.round(f.mid * 100),
      freshLowLb: lowLb,
      freshHighLb: highLb,
      freshLowG: lowLb * G_PER_LB,
      freshHighG: highLb * G_PER_LB,
      driedLowOz: (lowLb / spec.dryRatio) * OZ_PER_LB,
      driedHighOz: (highLb / spec.dryRatio) * OZ_PER_LB,
      driedLowG: (lowLb / spec.dryRatio) * G_PER_LB,
      driedHighG: (highLb / spec.dryRatio) * G_PER_LB,
    };
  });
  return {
    inputs: { ...inputs, wetLb },
    species: { id: row.id, name: row.name, latin: row.latin, hasSubstrate: Boolean(row.hasSubstrate) },
    spec,
    setup,
    size,
    dryLb,
    be: band(beLow, beHigh),
    baseBe: band(spec.beLow, spec.beHigh),
    fresh: {
      lowLb: freshLowLb,
      highLb: freshHighLb,
      lowG: freshLowLb * G_PER_LB,
      highG: freshHighLb * G_PER_LB,
    },
    dried: {
      lowLb: driedLowLb,
      highLb: driedHighLb,
      lowOz: driedLowLb * OZ_PER_LB,
      highOz: driedHighLb * OZ_PER_LB,
      lowG: driedLowLb * G_PER_LB,
      highG: driedHighLb * G_PER_LB,
      ratio: spec.dryRatio,
    },
    value: {
      low: valueLow,
      high: valueHigh,
      retailLow: spec.retailLow,
      retailHigh: spec.retailHigh,
    },
    flushes,
    dryingTip: dryingTip(spec),
    note: spec.note || "",
    beExplain: BE_EXPLAIN,
  };
}

export function yieldCopyStrings() {
  const out = [BE_EXPLAIN];
  for (const s of Object.values(YIELD_BY_ID)) {
    if (s.note) out.push(s.note);
    out.push(dryingTip(s));
  }
  for (const s of SETUPS) {
    out.push(s.label, s.hint);
  }
  for (const s of SIZE_PRESETS) out.push(s.label);
  out.push("Est. total", "fresh", "flushes", "Link copied", "Copy link");
  return out;
}
