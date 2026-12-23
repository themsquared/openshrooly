/**
 * Rank public culinary species for /tools/species-finder.
 * Pure functions, shared by the build and the browser, so the example a crawler sees
 * matches what a visitor gets after the script runs.
 */

import { cToF } from "./tool-math.js";

export const TEMP_BANDS = {
  cool: { id: "cool", minF: 55, maxF: 64, midF: 60, short: "cool", pill: "Cool (55-64 F)" },
  mild: { id: "mild", minF: 65, maxF: 72, midF: 68, short: "mild", pill: "Mild (65-72 F)" },
  warm: { id: "warm", minF: 73, maxF: 80, midF: 76, short: "warm", pill: "Warm (73-80 F)" },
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
};

export const difficultyLabel = (level) => LEVEL_LABEL[level] || LEVEL_LABEL.intermediate;

export function tempRangeText(minC, maxC) {
  if (minC === maxC) return `${cToF(minC)} F (${minC} C)`;
  return `${cToF(minC)}-${cToF(maxC)} F (${minC}-${maxC} C)`;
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
  let setup = FILTER_VALUES.setup.includes(get("setup")) ? get("setup") : DEFAULT_FILTERS.setup;
  const goal = FILTER_VALUES.goal.includes(get("goal")) ? get("goal") : DEFAULT_FILTERS.goal;
  const rawF = get("f") ?? get("roomF");
  const roomF = clampRoomF(rawF || (temp === "any" ? DEFAULT_FILTERS.roomF : TEMP_BANDS[temp]?.midF) || DEFAULT_FILTERS.roomF);
  if (temp === "any") setup = "chamber";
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
  if (filters.temp === "any") return 50;
  const fruitF = cToF(s.fruitC);
  const minF = cToF(s.fruitMinC);
  const maxF = cToF(s.fruitMaxC);
  const band = TEMP_BANDS[filters.temp] || TEMP_BANDS.mild;
  const room = Number(filters.roomF);
  const tagBonus =
    (filters.temp === "warm" && (s.tags || []).includes("warm")) || (filters.temp === "cool" && (s.tags || []).includes("cool"))
      ? 8
      : 0;

  if (fruitF >= band.minF && fruitF <= band.maxF) return 80 + tagBonus;
  if (room >= minF && room <= maxF) {
    const dist = Math.abs(fruitF - room);
    return Math.max(40, 62 - dist * 2) + tagBonus;
  }
  const distFromRange = room < minF ? minF - room : room - maxF;
  return Math.max(0, 24 - distFromRange * 5);
}

function expScore(s, filters) {
  const d = s.difficulty;
  if (filters.exp === "first") {
    if (d === "beginner") return 48;
    if (d === "intermediate") return 6;
    if (d === "advanced") return 0;
    return 4;
  }
  if (filters.exp === "some") {
    if (d === "intermediate") return 34;
    if (d === "beginner") return 22;
    if (d === "advanced") return 12;
    return 18;
  }
  if (d === "advanced") return 40;
  if (d === "intermediate") return 22;
  if (d === "beginner") return 10;
  return 16;
}

function setupScore(s, filters) {
  if (filters.setup === "kit") {
    if (s.outdoor) return 0;
    if (s.compost) return 4;
    if (s.difficulty === "beginner") return 36;
    if (s.oyster) return 28;
    if (s.difficulty === "advanced") return 6;
    return 12;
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

export function fitBadge(row, filters) {
  const t = row.parts.temp;
  if (filters.temp === "any" || t >= 74) return "Great fit";
  if (t >= 40) return "Close fit";
  return cToF(row.species.fruitC) < filters.roomF ? "Needs cooler spot" : "Needs warmer spot";
}

export function whyFits(s, filters, parts) {
  const bits = [];
  if (s.outdoor && filters.setup !== "tub") bits.push("Usually grown outdoors");
  else if (filters.temp === "any") bits.push("A smart chamber can hold its fruiting temperature");
  else if (parts.temp >= 74) bits.push(`Fits a ${TEMP_BANDS[filters.temp]?.short || "mild"} room`);
  else if (parts.temp >= 40) bits.push("Close to your room temperature");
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

function latinKey(s) {
  return String(s.latin || s.id).trim().toLowerCase();
}

function pickTop(ranked, n = 3) {
  const byLatin = new Map();
  for (const row of ranked) {
    const key = latinKey(row.species);
    if (!byLatin.has(key)) byLatin.set(key, []);
    byLatin.get(key).push(row);
  }
  const seen = new Set();
  const top = [];
  for (const row of ranked) {
    const key = latinKey(row.species);
    if (seen.has(key)) continue;
    seen.add(key);
    const aliases = byLatin.get(key).filter((r) => r.species.id !== row.species.id).map((r) => r.species.name);
    top.push({ ...row, alsoAs: aliases });
    if (top.length >= n) break;
  }
  return top;
}

export function livePreviewText(ranked) {
  const top = ranked.top?.[0];
  if (!top) return "See picks";
  return `Top pick: ${top.species.name} · ${top.species.days} days`;
}

const TOP_COUNT = 3;

/** Rank every public species. Top picks are the first three unique Latin names. */
export function rankSpecies(species, filters) {
  const next = parseFilters(filters);
  const ranked = species
    .map((s) => {
      const parts = scoreSpecies(s, next);
      return { species: s, score: parts.total, parts, why: whyFits(s, next, parts), fit: "" };
    })
    .sort((a, b) => b.score - a.score || a.species.days - b.species.days || a.species.name.localeCompare(b.species.name))
    .map((row) => ({ ...row, fit: fitBadge(row, next) }));
  const top = pickTop(ranked, TOP_COUNT);
  const matches = ranked.filter((r) => r.parts.temp >= 40 || next.temp === "any").length;
  return { filters: next, ranked, top, matches };
}
