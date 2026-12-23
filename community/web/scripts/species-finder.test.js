import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FREE_IDS, toolSpecies } from "./guides/data.js";
import { SPECIES } from "./tools/index.js";
import { DEFAULT_FILTERS, parseFilters, rankSpecies } from "../public/js/species-finder-math.js";
import { finderResult } from "../public/js/tool-render.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const CULINARY = join(ROOT, "data", "profiles", "culinary");
const PSI = join(ROOT, "data", "profiles", "psilocybin");
const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), "..", "public");

function loadDir(dir) {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
}

test("finder dataset matches free public culinary profiles and stays in sync with toolSpecies", () => {
  const culinary = loadDir(CULINARY);
  const publicIds = culinary.filter((p) => p.pricing?.kind !== "paid" && p.pack !== "psilocybin" && !p.restricted).map((p) => p.id).sort();
  const paid = culinary.filter((p) => p.pricing?.kind === "paid").map((p) => p.id);
  const offMenu = loadDir(PSI).map((p) => p.id);
  const fromTools = SPECIES.map((s) => s.id).sort();
  const fromData = toolSpecies().map((s) => s.id).sort();
  assert.deepEqual(fromTools, publicIds);
  assert.deepEqual(fromData, publicIds);
  assert.deepEqual([...FREE_IDS].sort(), publicIds);
  for (const id of paid) assert.ok(!fromTools.includes(id), id);
  for (const id of offMenu) assert.ok(!fromTools.includes(id), id);
  for (const s of SPECIES) {
    assert.equal(s.days, s.stages.reduce((n, st) => n + st.days, 0), s.id);
    assert.ok(s.fruitC > 0 && s.fruitRh > 0, s.id);
    assert.ok(!s.tags.includes("psilocybin"), s.id);
  }
});

test("generated tool-species.js matches the live culinary dataset", () => {
  const generated = readFileSync(join(PUBLIC, "js", "tool-species.js"), "utf8");
  for (const s of SPECIES) assert.ok(generated.includes(`"id":"${s.id}"`) || generated.includes(`"id": "${s.id}"`), s.id);
  for (const file of readdirSync(PSI).filter((f) => f.endsWith(".json"))) {
    const id = file.replace(/\.json$/, "");
    assert.doesNotMatch(generated, new RegExp(`"id":\\s*"${id}"`));
  }
});

test("ranking prefers first-grow kits in a cool room over advanced medicinal species", () => {
  const ranked = rankSpecies(SPECIES, { ...DEFAULT_FILTERS, temp: "cool", roomF: 60, exp: "first", setup: "kit", goal: "any" }).ranked.map((r) => r.species.id);
  const top = ranked.slice(0, 5);
  assert.ok(top.includes("blue-oyster") || top.includes("pearl-oyster") || top.includes("black-oyster"), String(top));
  assert.ok(ranked.indexOf("reishi") > ranked.indexOf("pearl-oyster"));
  assert.ok(ranked.indexOf("morel") > 10);
});

test("a warm room ranks pink or golden oyster above cool-fruiting blue oyster", () => {
  const ranked = rankSpecies(SPECIES, { temp: "warm", roomF: 76, exp: "first", setup: "kit", goal: "fast" }).ranked.map((r) => r.species.id);
  assert.ok(ranked.indexOf("pink-oyster") < ranked.indexOf("blue-oyster"));
  assert.ok(ranked.indexOf("golden-oyster") < ranked.indexOf("enoki"));
});

test("functional goal boosts medicinal species", () => {
  const ranked = rankSpecies(SPECIES, { temp: "any", exp: "challenge", setup: "chamber", goal: "functional" }).ranked.map((r) => r.species.id);
  const medicinal = SPECIES.filter((s) => s.medicinal).map((s) => s.id);
  assert.ok(medicinal.includes("reishi") && medicinal.includes("turkey-tail") && medicinal.includes("lions-mane"));
  assert.ok(ranked.slice(0, 6).some((id) => medicinal.includes(id)));
});

test("URL filters parse and ignore unknown values", () => {
  const parsed = parseFilters(new URLSearchParams("temp=cool&exp=first&setup=kit&goal=fast&f=58"));
  assert.deepEqual(parsed, { temp: "cool", exp: "first", setup: "kit", goal: "fast", roomF: 58 });
  const fallback = parseFilters(new URLSearchParams("temp=hot&exp=pro&setup=mars&goal=fun&f=9"));
  assert.equal(fallback.temp, DEFAULT_FILTERS.temp);
  assert.equal(fallback.exp, DEFAULT_FILTERS.exp);
  assert.equal(fallback.setup, DEFAULT_FILTERS.setup);
  assert.equal(fallback.goal, DEFAULT_FILTERS.goal);
  assert.equal(fallback.roomF, 55);
});

test("SSR result lists every public species and no Off-menu ids", () => {
  const html = finderResult(rankSpecies(SPECIES, DEFAULT_FILTERS));
  assert.match(html, /<table/);
  for (const s of SPECIES) assert.ok(html.includes(`/profiles/${s.id}`), s.id);
  assert.doesNotMatch(html, /golden-teacher|penis-envy|psilocybin|Off-menu/);
  assert.doesNotMatch(html, /[\u2013\u2014\u2192\u2190]/);
});

test("finder client modules do not assign innerHTML", () => {
  for (const file of ["species-finder-dom.js", "species-finder-math.js"]) {
    const src = readFileSync(join(PUBLIC, "js", file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(src, /\.innerHTML\b/);
  }
});
