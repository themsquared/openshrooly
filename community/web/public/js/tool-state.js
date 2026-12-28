/**
 * URL state, 1-tap presets, and copy text for the three older calculators.
 * Pure functions, shared by js/tools.js and unit tests. Query values are allowlisted.
 */
import { isoDay, parseDay } from "./tool-math.js";
import { SUBSTRATES, batchWet, byIdSubstrate, gramsText, waterText } from "./substrate-math.js";

const DAY = 86400000;
const SPECIES_FALLBACK = "pearl-oyster";
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const get = (params, key) => {
  if (params == null) return null;
  if (typeof params.get === "function") return params.get(key);
  const v = params[key];
  return v == null ? null : String(v);
};

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

function num(value, fallback, { min = 0, max = Infinity } = {}) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return n;
}

export function localToday(now = Date.now()) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function addDays(iso, days) {
  const t = parseDay(iso);
  if (Number.isNaN(t)) return iso;
  return isoDay(t + Number(days) * DAY);
}

export const DATE_PRESETS = [
  { id: "today", label: "Today", days: 0 },
  { id: "plus3", label: "+3 days", days: 3 },
  { id: "plus7", label: "+7 days", days: 7 },
];

export function dateForPreset(id, today = localToday()) {
  const preset = DATE_PRESETS.find((p) => p.id === id);
  if (!preset) return today;
  return addDays(today, preset.days);
}

export function matchingDatePreset(start, today = localToday()) {
  return DATE_PRESETS.find((p) => dateForPreset(p.id, today) === start)?.id || "";
}

export const AIR_PRESETS = [
  { id: "shrooly", label: "Shrooly", l: 30, w: 22, h: 28, unit: "cm", flow: 5, flowUnit: "cfm" },
  { id: "lykyn", label: "Lykyn", l: 30, w: 30, h: 35, unit: "cm", flow: 5, flowUnit: "cfm" },
  { id: "monotub", label: "Monotub", l: 23.5, w: 16.25, h: 16.5, unit: "in", flow: 5, flowUnit: "cfm" },
  { id: "martha", label: "Martha tent", l: 70, w: 50, h: 160, unit: "cm", flow: 20, flowUnit: "cfm" },
];

export const SUBSTRATE_PRESETS = [
  { id: "coir", label: "650g coir brick", substrate: "cvg", by: "weight", wetUnit: "kg" },
  { id: "block", label: "5 lb sawdust block", substrate: "masters-mix", by: "weight", wet: 5, wetUnit: "lb" },
  { id: "tub", label: "66qt monotub", substrate: "cvg", by: "container", vol: 66, volUnit: "qt", fill: 25 },
];

export const DEFAULT_TIMELINE = { species: SPECIES_FALLBACK, start: "", from: "spawn" };
export const DEFAULT_AIR = {
  species: SPECIES_FALLBACK,
  stage: "fruiting",
  l: 40,
  w: 30,
  h: 30,
  unit: "cm",
  flow: 5,
  flowUnit: "cfm",
  run: 40,
  every: 10,
};
export const DEFAULT_SUBSTRATE = {
  substrate: "cvg",
  by: "weight",
  wet: Number((batchWet(byIdSubstrate("cvg")) / 1000).toFixed(2)),
  wetUnit: "kg",
  vol: 60,
  volUnit: "l",
  fill: 25,
  spawn: byIdSubstrate("cvg").spawn.default,
};

const TIMELINE_FROM = ["spawn", "kit"];
const AIR_UNITS = ["cm", "in"];
const FLOW_UNITS = ["cfm", "m3h", "lpm"];
const SUB_IDS = SUBSTRATES.map((s) => s.id);
const BY = ["weight", "container"];
const WET_UNITS = ["kg", "lb"];
const VOL_UNITS = ["l", "qt", "gal"];

function knownSpecies(id, speciesIds) {
  if (!id) return SPECIES_FALLBACK;
  if (speciesIds && speciesIds.length) return speciesIds.includes(id) ? id : SPECIES_FALLBACK;
  return id;
}

export function parseTimelineState(params, { today = localToday(), speciesIds } = {}) {
  const startRaw = get(params, "start") || "";
  const start = ISO.test(startRaw) && !Number.isNaN(parseDay(startRaw)) ? startRaw : today;
  return {
    species: knownSpecies(get(params, "species"), speciesIds),
    start,
    from: pick(get(params, "from"), TIMELINE_FROM, "spawn"),
  };
}

export function timelineToQuery(state) {
  const next = parseTimelineState(state);
  const q = new URLSearchParams();
  q.set("species", next.species);
  q.set("start", next.start);
  q.set("from", next.from);
  return q;
}

export function parseAirState(params, { speciesIds } = {}) {
  return {
    species: knownSpecies(get(params, "species"), speciesIds),
    stage: get(params, "stage") || DEFAULT_AIR.stage,
    l: num(get(params, "l"), DEFAULT_AIR.l),
    w: num(get(params, "w"), DEFAULT_AIR.w),
    h: num(get(params, "h"), DEFAULT_AIR.h),
    unit: pick(get(params, "unit"), AIR_UNITS, DEFAULT_AIR.unit),
    flow: num(get(params, "flow"), DEFAULT_AIR.flow),
    flowUnit: pick(get(params, "flowUnit"), FLOW_UNITS, DEFAULT_AIR.flowUnit),
    run: num(get(params, "run"), DEFAULT_AIR.run),
    every: num(get(params, "every"), DEFAULT_AIR.every),
  };
}

export function airToQuery(state) {
  const next = parseAirState(state);
  const q = new URLSearchParams();
  q.set("species", next.species);
  q.set("stage", next.stage);
  q.set("l", String(next.l));
  q.set("w", String(next.w));
  q.set("h", String(next.h));
  q.set("unit", next.unit);
  q.set("flow", String(next.flow));
  q.set("flowUnit", next.flowUnit);
  q.set("run", String(next.run));
  q.set("every", String(next.every));
  return q;
}

export function applyAirPreset(id, current = DEFAULT_AIR) {
  const preset = AIR_PRESETS.find((p) => p.id === id);
  if (!preset) return { ...current };
  return { ...current, l: preset.l, w: preset.w, h: preset.h, unit: preset.unit, flow: preset.flow, flowUnit: preset.flowUnit };
}

export function matchingAirPreset(state) {
  return (
    AIR_PRESETS.find(
      (p) =>
        Number(state.l) === p.l &&
        Number(state.w) === p.w &&
        Number(state.h) === p.h &&
        state.unit === p.unit &&
        Number(state.flow) === p.flow &&
        state.flowUnit === p.flowUnit
    )?.id || ""
  );
}

export function parseSubstrateState(params) {
  const substrate = pick(get(params, "substrate"), SUB_IDS, DEFAULT_SUBSTRATE.substrate);
  const sub = byIdSubstrate(substrate);
  const spawnRaw = get(params, "spawn");
  return {
    substrate,
    by: pick(get(params, "by"), BY, DEFAULT_SUBSTRATE.by),
    wet: num(get(params, "wet"), DEFAULT_SUBSTRATE.wet),
    wetUnit: pick(get(params, "wetUnit"), WET_UNITS, DEFAULT_SUBSTRATE.wetUnit),
    vol: num(get(params, "vol"), DEFAULT_SUBSTRATE.vol),
    volUnit: pick(get(params, "volUnit"), VOL_UNITS, DEFAULT_SUBSTRATE.volUnit),
    fill: num(get(params, "fill"), DEFAULT_SUBSTRATE.fill, { min: 1, max: 100 }),
    spawn: num(spawnRaw, sub.spawn.default, { min: 0, max: 100 }),
  };
}

export function substrateToQuery(state) {
  const next = parseSubstrateState(state);
  const q = new URLSearchParams();
  q.set("substrate", next.substrate);
  q.set("by", next.by);
  q.set("spawn", String(next.spawn));
  if (next.by === "container") {
    q.set("vol", String(next.vol));
    q.set("volUnit", next.volUnit);
    q.set("fill", String(next.fill));
  } else {
    q.set("wet", String(next.wet));
    q.set("wetUnit", next.wetUnit);
  }
  return q;
}

export function applySubstratePreset(id, current = DEFAULT_SUBSTRATE) {
  const preset = SUBSTRATE_PRESETS.find((p) => p.id === id);
  if (!preset) return { ...current };
  const sub = byIdSubstrate(preset.substrate);
  const next = {
    ...current,
    substrate: preset.substrate,
    by: preset.by,
    spawn: sub.spawn.default,
  };
  if (preset.by === "container") {
    next.vol = preset.vol;
    next.volUnit = preset.volUnit;
    next.fill = preset.fill;
  } else {
    next.wetUnit = preset.wetUnit;
    next.wet = preset.wet != null ? preset.wet : Number((batchWet(sub) / 1000).toFixed(2));
  }
  return parseSubstrateState(next);
}

export function matchingSubstratePreset(state) {
  const parsed = parseSubstrateState(state);
  return (
    SUBSTRATE_PRESETS.find((p) => {
      const applied = applySubstratePreset(p.id, parsed);
      if (applied.substrate !== parsed.substrate || applied.by !== parsed.by) return false;
      if (parsed.by === "container") {
        return applied.vol === parsed.vol && applied.volUnit === parsed.volUnit && applied.fill === parsed.fill;
      }
      return Number(applied.wet) === Number(parsed.wet) && applied.wetUnit === parsed.wetUnit;
    })?.id || ""
  );
}

/** Plain-text recipe for the clipboard. No HTML. */
export function recipeText(plan) {
  if (!plan) return "";
  const sub = plan.substrate;
  const lines = [
    `${sub.short}: ${gramsText(plan.wet)} of wet substrate plus ${gramsText(plan.spawn)} of spawn.`,
    "",
    ...plan.dry.map((d) => `${d.name}: ${gramsText(d.g)}${d.liters ? `, about ${d.liters.toFixed(1)} L` : ""}`),
    `Gypsum: ${plan.gypsum > 0 ? gramsText(plan.gypsum) : "None"}`,
    `Water to field capacity: ${waterText(plan.water)}`,
    `Grain spawn: ${gramsText(plan.spawn)} (${plan.spawnPercent}% of the wet substrate)`,
    "",
    sub.prep,
    sub.note,
    "Field capacity means a hard squeeze gives a few drops, not a stream.",
  ];
  return lines.join("\n");
}
