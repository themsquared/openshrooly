/**
 * Rank public culinary species for /tools/species-finder.
 * Pure functions, shared by the build and the browser, so the example a crawler sees
 * matches what a visitor gets after the script runs.
 */

import { cToF, tempText } from "./tool-math.js";

export const TEMP_BANDS = {
  cool: { id: "cool", minF: 55, maxF: 64, midF: 60, short: "cool", label: "Cool, 55 to 64 F (13 to 18 C)" },
  mild: { id: "mild", minF: 65, maxF: 72, midF: 68, short: "mild", label: "Mild, 65 to 72 F (18 to 22 C)" },
  warm: { id: "warm", minF: 73, maxF: 80, midF: 76, short: "warm", label: "Warm, 73 to 80 F (23 to 27 C)" },
};

export const FILTER_VALUES = {
  temp: ["cool", "mild", "warm", "any"],
  exp: ["first", "some", "challenge"],
  setup: ["kit", "tub", "chamber"],
  goal: ["fast", "cook", "functional", "any"],
};

export const DEFAULT_FILTERS = { temp: "mild", exp: "first", setup: "kit", goal: "any", roomF: 68 };

const LEVEL_LABEL = {
  beginner: "First grow",
  intermediate: "Some experience",
  advanced: "Up for a challenge",
  "": "Moderate",
};

export const difficultyLabel = (level) => LEVEL_LABEL[level] || LEVEL_LABEL[""];

export function tempRangeText(minC, maxC) {
  if (minC === maxC) return tempText(minC);
  return `${minC} to ${maxC} °C (${cToF(minC)} to ${cToF(maxC)} °F)`;
}

export function rhRangeText(min, max) {
  if (min === max) return `${min}%`;
  return `${min} to ${max}%`;
}

export function bandForF(roomF) {
  const f = Number(roomF);
  if (f >= TEMP_BANDS.cool.minF && f <= TEMP_BANDS.cool.maxF) return "cool";
  if (f >= TEMP_BANDS.mild.minF && f <= TEMP_BANDS.mild.maxF) return "mild";
  if (f >= TEMP_BANDS.warm.minF && f <= TEMP_BANDS.warm.maxF) return "warm";
  return "mild";
}

function clampRoomF(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_FILTERS.roomF;
  return Math.min(80, Math.max(55, n));
}

export function parseFilters(params) {
  const get = (key) => (params instanceof URLSearchParams ? params.get(key) : params?.[key]);
  const tempRaw = get("temp");
  const temp = FILTER_VALUES.temp.includes(tempRaw) ? tempRaw : DEFAULT_FILTERS.temp;
  const exp = FILTER_VALUES.exp.includes(get("exp")) ? get("exp") : DEFAULT_FILTERS.exp;
  const setup = FILTER_VALUES.setup.includes(get("setup")) ? get("setup") : DEFAULT_FILTERS.setup;
  const goal = FILTER_VALUES.goal.includes(get("goal")) ? get("goal") : DEFAULT_FILTERS.goal;
  const roomF = temp === "any" ? DEFAULT_FILTERS.roomF : clampRoomF(get("f") || TEMP_BANDS[temp]?.midF || DEFAULT_FILTERS.roomF);
  return { temp, exp, setup, goal, roomF };
}

export function filtersToQuery(filters) {
  const next = parseFilters(filters);
  const q = new URLSearchParams();
  q.set("temp", next.temp);
  q.set("exp", next.exp);
  q.set("setup", next.setup);
  q.set("goal", next.goal);
  if (next.temp !== "any") q.set("f", String(next.roomF));
  return q;
}

function tempScore(s, filters) {
  if (filters.temp === "any") return 22;
  const fruitF = cToF(s.fruitC);
  const minF = cToF(s.fruitMinC);
  const maxF = cToF(s.fruitMaxC);
  const band = TEMP_BANDS[filters.temp] || TEMP_BANDS.mild;
  const room = filters.roomF;
  if (fruitF >= band.minF && fruitF <= band.maxF) return 40;
  const dist = fruitF < band.minF ? band.minF - fruitF : fruitF - band.maxF;
  const inWarning = room >= minF && room <= maxF;
  return Math.max(0, 16 - dist) + (inWarning ? 4 : 0);
}

function expScore(s, filters) {
  const d = s.difficulty;
  if (filters.exp === "first") {
    if (d === "beginner") return 40;
    if (d === "intermediate") return 8;
    if (d === "advanced") return 0;
    return s.oyster ? 28 : 12;
  }
  if (filters.exp === "some") {
    if (d === "intermediate") return 34;
    if (d === "beginner") return 22;
    if (d === "advanced") return 12;
    return 20;
  }
  if (d === "advanced") return 40;
  if (d === "intermediate") return 22;
  if (d === "beginner") return 10;
  return 18;
}

function setupScore(s, filters) {
  if (filters.setup === "kit") {
    if (s.outdoor) return 0;
    if (s.compost) return 4;
    if (s.difficulty === "beginner") return 36;
    if (s.oyster) return 30;
    if (s.difficulty === "advanced") return 6;
    return 14;
  }
  if (filters.setup === "tub") {
    if (s.outdoor) return 8;
    if (s.compost) return 30;
    if (s.oyster) return 28;
    if (s.difficulty === "beginner") return 24;
    return 20;
  }
  if (s.outdoor) return 4;
  if (s.compost) return 16;
  return 32 + (s.difficulty === "advanced" ? 8 : 0);
}

function goalScore(s, filters) {
  if (filters.goal === "fast") return Math.max(0, 42 - s.days);
  if (filters.goal === "cook") {
    if (s.medicinal && !s.oyster && s.difficulty === "advanced") return 6;
    if (s.oyster || s.difficulty === "beginner") return 34;
    if (s.culinary) return 26;
    return 10;
  }
  if (filters.goal === "functional") return s.medicinal ? 40 : 6;
  return 12;
}

export function scoreSpecies(s, filters) {
  const temp = tempScore(s, filters);
  const exp = expScore(s, filters);
  const setup = setupScore(s, filters);
  const goal = goalScore(s, filters);
  return { temp, exp, setup, goal, total: temp + exp + setup + goal };
}

export function whyFits(s, filters, parts) {
  const bits = [];
  if (s.outdoor && filters.setup !== "tub") bits.push("Usually grown outdoors");
  else if (filters.temp === "any") bits.push("A smart chamber can hold its fruiting temperature");
  else if (parts.temp >= 30) bits.push(`Fits a ${TEMP_BANDS[filters.temp]?.short || "mild"} room`);
  else if (parts.temp >= 15) bits.push("Close to your room temperature");
  else bits.push(cToF(s.fruitC) < filters.roomF ? "Fruits cooler than your room" : "Fruits warmer than your room");

  if (filters.exp === "first" && s.difficulty === "beginner") bits.push("a good first grow");
  else if (filters.exp === "first" && s.difficulty === "advanced") bits.push("a steep first grow");
  else if (filters.exp === "challenge" && s.difficulty === "advanced") bits.push("a longer project");
  else if (filters.setup === "kit" && (s.difficulty === "beginner" || s.oyster) && !s.outdoor) bits.push("easy as a countertop kit");
  else if (filters.goal === "fast") bits.push(`about ${s.days} days to harvest`);
  else if (filters.goal === "functional" && s.medicinal) bits.push("grown for tea and extracts");
  else if (filters.goal === "cook" && s.culinary && !(s.medicinal && s.difficulty === "advanced")) bits.push("a cooking mushroom");
  else if (filters.setup === "tub" && !s.outdoor) bits.push("fine in a monotub or tent");

  const uniq = [...new Set(bits)].slice(0, 2);
  if (!uniq.length) return `About ${s.days} days in this library.`;
  const line = `${uniq[0][0].toUpperCase()}${uniq[0].slice(1)}${uniq[1] ? `, ${uniq[1]}` : ""}`;
  return line.endsWith(".") ? line : `${line}.`;
}

const TOP_COUNT = 3;

/** Rank every public species. Top picks are the first three; the rest stay available to browse. */
export function rankSpecies(species, filters) {
  const next = parseFilters(filters);
  const ranked = species
    .map((s) => {
      const parts = scoreSpecies(s, next);
      return { species: s, score: parts.total, parts, why: whyFits(s, next, parts) };
    })
    .sort((a, b) => b.score - a.score || a.species.days - b.species.days || a.species.name.localeCompare(b.species.name));
  return { filters: next, ranked, top: ranked.slice(0, TOP_COUNT) };
}
