import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SPECIES } from "./tools/index.js";
import { yieldResult } from "../public/js/tool-render.js";
import {
  BE_EXPLAIN,
  DEFAULT_INPUTS,
  DRY_FRACTION,
  FLUSH_SHARES,
  G_PER_LB,
  POPULAR_SPECIES,
  SETUPS,
  SIZE_PRESETS,
  YIELD_BY_ID,
  calculateYield,
  dryingTip,
  inputsToQuery,
  livePreviewText,
  parseInputs,
  yieldCopyStrings,
  yieldForSpecies,
} from "../public/js/yield-calculator-math.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PSI = join(ROOT, "data", "profiles", "psilocybin");
const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const DASH = /[\u2013\u2014\u2192\u2190]/;

test("every public culinary species has yield data, and Off-menu ids are absent", () => {
  const fromTools = SPECIES.map((s) => s.id).sort();
  const fromYield = Object.keys(YIELD_BY_ID).sort();
  assert.deepEqual(fromYield, fromTools);
  assert.equal(fromTools.length, 24);
  for (const file of readdirSync(PSI).filter((f) => f.endsWith(".json"))) {
    const id = file.replace(/\.json$/, "");
    assert.equal(YIELD_BY_ID[id], undefined, id);
  }
  for (const id of POPULAR_SPECIES) {
    assert.ok(YIELD_BY_ID[id], id);
    assert.ok(SPECIES.some((s) => s.id === id), id);
  }
});

test("BE ranges stay in real home-grow bands, not inflated hype", () => {
  for (const [id, spec] of Object.entries(YIELD_BY_ID)) {
    assert.ok(spec.beLow >= 10 && spec.beHigh <= 140, `${id} BE ${spec.beLow}-${spec.beHigh}`);
    assert.ok(spec.beLow < spec.beHigh, id);
    assert.ok(spec.dryRatio >= 7 && spec.dryRatio <= 12, `${id} dry ratio`);
    assert.ok(spec.retailLow >= 3 && spec.retailHigh <= 80, id);
    assert.ok(spec.retailLow <= spec.retailHigh, id);
  }
  const kit = calculateYield(SPECIES, { species: "blue-oyster", size: "block5", setup: "kit", unit: "lb", wet: 5 });
  assert.ok(kit.fresh.highLb < 2.5, `kit high ${kit.fresh.highLb}`);
  assert.ok(kit.fresh.lowLb > 0.7 && kit.fresh.lowLb < 1.4, `kit low ${kit.fresh.lowLb}`);
  assert.ok(kit.be.high <= 95, `kit BE ${kit.be.high}`);
  const chamber = calculateYield(SPECIES, { species: "blue-oyster", size: "block5", setup: "chamber", unit: "lb" });
  assert.ok(chamber.fresh.highLb > kit.fresh.highLb);
  assert.ok(chamber.fresh.highLb < 3.3, `chamber high ${chamber.fresh.highLb}`);
  const lions = calculateYield(SPECIES, { species: "lions-mane", size: "block5", setup: "kit", unit: "lb" });
  assert.ok(lions.fresh.highLb <= 1.4, `lion kit ${lions.fresh.highLb}`);
});

test("fresh harvest is dry substrate times effective BE, and dried uses the species ratio", () => {
  const result = calculateYield(SPECIES, DEFAULT_INPUTS);
  const spec = yieldForSpecies("blue-oyster");
  const setup = SETUPS.find((s) => s.id === "kit");
  const dryLb = 5 * DRY_FRACTION;
  assert.equal(result.dryLb, dryLb);
  assert.equal(result.fresh.lowLb, dryLb * ((spec.beLow * setup.multiplier) / 100));
  assert.equal(result.fresh.highLb, dryLb * ((spec.beHigh * setup.multiplier) / 100));
  assert.equal(result.fresh.lowG, result.fresh.lowLb * G_PER_LB);
  assert.equal(roundish(result.dried.lowLb), roundish(result.fresh.lowLb / spec.dryRatio));
  assert.equal(spec.dryRatio, 10);
});

function roundish(n) {
  return Math.round(n * 1e8) / 1e8;
}

test("flush shares cover the crop and each flush scales the total", () => {
  const sum = FLUSH_SHARES.reduce((n, f) => n + f.mid, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, String(sum));
  const result = calculateYield(SPECIES, DEFAULT_INPUTS);
  assert.equal(result.flushes.length, 3);
  const freshSum = result.flushes.reduce((n, f) => n + f.freshLowLb, 0);
  assert.ok(Math.abs(freshSum - result.fresh.lowLb) < 1e-9);
  assert.equal(result.flushes[0].name, "Flush 1");
  assert.match(result.flushes[0].shareLabel, /55 to 65%/);
});

test("size presets and custom kg weights round-trip through the query string", () => {
  const fromPreset = parseInputs({ species: "shiitake", size: "tub66", setup: "tub", unit: "lb" }, SPECIES);
  assert.equal(fromPreset.size, "tub66");
  assert.equal(fromPreset.wet, 18);
  const kg = parseInputs({ species: "pink-oyster", size: "custom", unit: "kg", wet: "2.5", setup: "chamber" }, SPECIES);
  assert.equal(kg.unit, "kg");
  assert.equal(kg.size, "custom");
  const q = inputsToQuery(kg, SPECIES);
  assert.equal(q.get("species"), "pink-oyster");
  assert.equal(q.get("setup"), "chamber");
  const again = parseInputs(q, SPECIES);
  assert.equal(again.unit, "kg");
  assert.equal(again.size, "custom");
  const result = calculateYield(SPECIES, q);
  assert.ok(Math.abs(result.inputs.wetLb - 2.5 * 2.2046226218) < 0.02);
});

test("unknown query values fall back to defaults", () => {
  const parsed = parseInputs(new URLSearchParams("species=golden-teacher&size=mars&setup=pro&unit=stone&wet=nope"), SPECIES);
  assert.equal(parsed.species, DEFAULT_INPUTS.species);
  assert.equal(parsed.size, DEFAULT_INPUTS.size);
  assert.equal(parsed.setup, DEFAULT_INPUTS.setup);
  assert.equal(parsed.unit, DEFAULT_INPUTS.unit);
  assert.equal(parsed.wet, SIZE_PRESETS.find((s) => s.id === "block5").wetLb);
});

test("live preview names the fresh range and three flushes", () => {
  const result = calculateYield(SPECIES, DEFAULT_INPUTS);
  const text = livePreviewText(result);
  assert.match(text, /^Est\. total: .+\bfresh · 3 flushes$/);
  assert.doesNotMatch(text, DASH);
});

test("SSR result lists every public species link target, a table, and no Off-menu ids", () => {
  const html = yieldResult(calculateYield(SPECIES, DEFAULT_INPUTS));
  assert.match(html, /<table/);
  assert.match(html, /<dl class="tool-stats/);
  assert.match(html, /href="\/profiles\/blue-oyster"/);
  assert.match(html, /href="\/tools\/grow-timeline\?species=blue-oyster"/);
  assert.match(html, /href="\/tools\/substrate-calculator"/);
  assert.match(html, /Flush 1/);
  assert.match(html, /Grocery value saved/);
  assert.ok(html.includes(BE_EXPLAIN));
  assert.doesNotMatch(html, /golden-teacher|penis-envy|psilocybin|Off-menu|GrowPod/);
  assert.doesNotMatch(html, DASH);
});

test("copy, drying tips, and client modules stay dash-free and never assign innerHTML", () => {
  for (const s of yieldCopyStrings()) assert.doesNotMatch(s, DASH, s.slice(0, 80));
  for (const spec of Object.values(YIELD_BY_ID)) assert.doesNotMatch(dryingTip(spec), DASH);
  for (const file of ["yield-calculator-dom.js", "yield-calculator-math.js"]) {
    const src = readFileSync(join(PUBLIC, "js", file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(src, /\.innerHTML\b/);
    assert.doesNotMatch(src, DASH);
  }
  const tools = readFileSync(join(PUBLIC, "js", "tools.js"), "utf8");
  const start = tools.indexOf("function yieldCalculator");
  assert.ok(start >= 0, "yieldCalculator is wired");
  const chunk = tools.slice(start, tools.indexOf("if (form && out)"));
  assert.doesNotMatch(chunk, /\.innerHTML\s*=/);
});

test("grocery value is labeled as an estimate and uses the fresh harvest range", () => {
  const result = calculateYield(SPECIES, DEFAULT_INPUTS);
  const spec = yieldForSpecies("blue-oyster");
  assert.equal(result.value.low, result.fresh.lowLb * spec.retailLow);
  assert.equal(result.value.high, result.fresh.highLb * spec.retailHigh);
  const html = yieldResult(result);
  assert.match(html, /Estimate, US specialty/);
});

test("a 66 qt monotub preset is about 18 lb wet, and kit is below tub is below chamber", () => {
  assert.equal(SIZE_PRESETS.find((s) => s.id === "tub66").wetLb, 18);
  const kit = calculateYield(SPECIES, { species: "pearl-oyster", size: "block5", setup: "kit" });
  const tub = calculateYield(SPECIES, { species: "pearl-oyster", size: "block5", setup: "tub" });
  const chamber = calculateYield(SPECIES, { species: "pearl-oyster", size: "block5", setup: "chamber" });
  assert.ok(kit.fresh.lowLb < tub.fresh.lowLb && tub.fresh.lowLb < chamber.fresh.lowLb);
  assert.equal(kit.setup.multiplier, 0.75);
  assert.equal(tub.setup.multiplier, 1);
  assert.equal(chamber.setup.multiplier, 1.15);
});
