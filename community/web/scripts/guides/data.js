/**
 * Profile numbers for guide copy. Guides quote these instead of typing numbers by hand,
 * so a profile change shows up in every guide on the next build.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SUBSTRATES } from "../../public/js/substrate-math.js";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../../data/profiles/culinary");
const SUBSTRATE_IDS = new Set(SUBSTRATES.flatMap((s) => s.species));
const LEVELS = ["beginner", "intermediate", "advanced"];

const PROFILES = Object.fromEntries(
  readdirSync(DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(DIR, f), "utf8")))
    .filter((p) => p.pricing?.kind !== "paid" && p.pack !== "psilocybin" && !p.restricted)
    .map((p) => [p.id, p])
);

export function profile(id) {
  const p = PROFILES[id];
  if (!p) throw new Error(`guide cites unknown profile ${id}`);
  return p;
}

const f = (c) => Math.round((Number(c) * 9) / 5 + 32);
export const temp = (c) => `${c} °C (${f(c)} °F)`;

export function stage(id, stageId) {
  const stages = profile(id).stages;
  return stages.find((s) => s.id === stageId) || stages[stages.length - 1];
}

/** Total days from the start of colonization to the end of the first harvest window. */
export function days(id) {
  return profile(id).stages.reduce((sum, s) => sum + Number(s.duration_days || 0), 0);
}

export function fruit(id) {
  return stage(id, "fruiting");
}

/** Link to a profile guide page with its display name. */
export function link(id, label) {
  return `<a href="/profiles/${id}">${label || profile(id).name}</a>`;
}

export function hasTag(id, tag) {
  return (profile(id).tags || []).includes(tag);
}

export const FREE_IDS = Object.keys(PROFILES).sort();

/** Fan schedule for one stage in plain words, like the profile pages. */
export function air(id, stageId) {
  const fan = stage(id, stageId).fan || {};
  return `a fan run of ${fan.run_duration_s} s every ${fan.period_min} min`;
}

/** Lowest and highest value of one stage field across the free culinary profiles. */
export function range(stageId, field) {
  const values = FREE_IDS.map((id) => profile(id).stages.find((s) => s.id === stageId)).filter(Boolean).map((s) => Number(s[field]));
  return [Math.min(...values), Math.max(...values)];
}

const FRUITING_LIKE = new Set(["pinning", "fruiting", "flush"]);

/** Hours of light for a stage, from the light recipe when there is one. Same rule as lightHours in generate-seo.js. */
export function lightHoursFor(p, s) {
  const phases = p.light_recipe?.phases;
  if (phases) {
    const phase = phases[s.id] || (FRUITING_LIKE.has(s.id) ? phases.fruiting : phases.colonization) || {};
    return Number(phase.photoperiod_hours ?? 0);
  }
  return Number(s.light?.duration_hours ?? 0);
}

function fruitingOf(p) {
  return p.stages.find((s) => s.id === "fruiting") || p.stages[p.stages.length - 1];
}

/** The free culinary species in the compact shape the tools use in the browser. Finder fields come from the same profiles. */
export function toolSpecies() {
  return FREE_IDS.map((id) => {
    const p = profile(id);
    const tags = p.tags || [];
    const fruit = fruitingOf(p);
    const fruitC = Number(fruit.temperature_c);
    const hyst = Number(fruit.temperature_hysteresis || 0);
    const rh = Number(fruit.humidity_percent);
    const rhHyst = Number(fruit.humidity_hysteresis || 0);
    return {
      id,
      name: p.name,
      latin: p.species || "",
      tags,
      summary: p.summary || "",
      days: p.stages.reduce((sum, s) => sum + Number(s.duration_days || 0), 0),
      difficulty: LEVELS.find((t) => tags.includes(t)) || "",
      fruitC,
      fruitMinC: Number(fruit.temperature_warning_min_c ?? fruitC - hyst),
      fruitMaxC: Number(fruit.temperature_warning_max_c ?? fruitC + hyst),
      fruitRh: rh,
      fruitRhMin: rh - rhHyst,
      fruitRhMax: rh + rhHyst,
      outdoor: tags.includes("outdoor"),
      compost: tags.includes("compost"),
      oyster: tags.includes("oyster"),
      medicinal: tags.includes("medicinal"),
      culinary: tags.includes("culinary"),
      woodlover: tags.includes("woodlover"),
      hasSubstrate: SUBSTRATE_IDS.has(id),
      stages: p.stages.map((s) => ({
        id: s.id,
        name: s.name,
        days: Number(s.duration_days || 0),
        c: Number(s.temperature_c),
        rh: Number(s.humidity_percent),
        fan: { run: Number(s.fan?.run_duration_s || 0), every: Number(s.fan?.period_min || 0), speed: Number(s.fan?.speed_percent || 0) },
        light: lightHoursFor(p, s),
      })),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
