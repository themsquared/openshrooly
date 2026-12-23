import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { SPECIES, TOOL_PAGES } from "./tools/index.js";
import { timelineResult, substrateResult } from "../public/js/tool-render.js";
import { timeline, buildIcs } from "../public/js/tool-math.js";
import { byIdSubstrate, batchWet, substratePlan } from "../public/js/substrate-math.js";
import {
  AIR_PRESETS,
  DATE_PRESETS,
  SUBSTRATE_PRESETS,
  addDays,
  applyAirPreset,
  applySubstratePreset,
  dateForPreset,
  matchingAirPreset,
  matchingDatePreset,
  matchingSubstratePreset,
  parseAirState,
  parseSubstrateState,
  parseTimelineState,
  recipeText,
  airToQuery,
  substrateToQuery,
  timelineToQuery,
} from "../public/js/tool-state.js";

const PUBLIC = join(import.meta.dirname, "..", "public");
const page = (p) => readFileSync(join(PUBLIC, p), "utf8");
const DASH = /[\u2013\u2014\u2190-\u21ff]|&rarr;|-&gt;/;
const visible = (html) => html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<!--[\s\S]*?-->/g, "");
const ids = SPECIES.map((s) => s.id);

test("every free tool has hub card copy without dashes or arrows", () => {
  assert.equal(TOOL_PAGES.length, 5);
  for (const t of TOOL_PAGES) {
    assert.ok(t.short && t.sub && t.best, t.slug);
    assert.ok(t.best.startsWith("Best for:"), t.slug);
    assert.doesNotMatch(`${t.short} ${t.sub} ${t.best} ${t.lede || ""}`, DASH);
  }
  const paths = TOOL_PAGES.map((t) => t.path);
  for (const want of ["/tools/diagnose", "/tools/species-finder", "/tools/substrate-calculator", "/tools/grow-timeline", "/tools/fresh-air-planner"]) {
    assert.ok(paths.includes(want), want);
  }
});

test("the tools hub is a card grid, not a bulleted list", () => {
  const html = page("tools.html");
  assert.match(html, /tool-hub-grid/);
  assert.equal([...html.matchAll(/class="tool-hub-card"/g)].length, 5);
  assert.match(html, /href="\/tools\/diagnose"/);
  assert.match(html, /href="\/tools\/species-finder"/);
  assert.match(html, /href="\/tools\/substrate-calculator"/);
  assert.match(html, /href="\/tools\/grow-timeline"/);
  assert.match(html, /href="\/tools\/fresh-air-planner"/);
  assert.match(html, /Best for:/);
  assert.doesNotMatch(visible(html), DASH);
});

test("the three older calculators open with a short lede, pills, presets, and copy actions", () => {
  for (const slug of ["grow-timeline", "fresh-air-planner", "substrate-calculator"]) {
    const html = page(`tools/${slug}.html`);
    const lede = html.match(/<p class="lede answer-first">([^<]+)<\/p>/)?.[1] || "";
    assert.ok(lede.split(/\s+/).length <= 28, `${slug} lede is ${lede.split(/\s+/).length} words: ${lede}`);
    assert.match(html, /finder-pill/);
    assert.match(html, /id="tool-copy"/);
    assert.match(html, />Copy link</);
    assert.doesNotMatch(visible(html), DASH);
  }
  const timeline = page("tools/grow-timeline.html");
  assert.match(timeline, /data-date-preset="today"/);
  assert.match(timeline, /data-date-preset="plus3"/);
  assert.match(timeline, /data-date-preset="plus7"/);
  assert.match(timeline, /id="tl-ics"/);
  assert.match(timeline, /Add to calendar \(\.ics\)/);
  const air = page("tools/fresh-air-planner.html");
  assert.match(air, /data-air-preset="shrooly"/);
  assert.match(air, /data-air-preset="lykyn"/);
  assert.match(air, /data-air-preset="monotub"/);
  assert.match(air, /data-air-preset="martha"/);
  const sub = page("tools/substrate-calculator.html");
  assert.match(sub, /data-sub-preset="coir"/);
  assert.match(sub, /data-sub-preset="block"/);
  assert.match(sub, /data-sub-preset="tub"/);
  assert.match(sub, /id="sc-copy-recipe"/);
  assert.match(sub, /tool-stack/);
});

test("timeline and substrate results stack on phones and keep a table for desktop", () => {
  const pearl = SPECIES.find((s) => s.id === "pearl-oyster");
  const plan = timeline(pearl, { start: "2026-11-01" });
  const html = timelineResult(pearl, plan);
  assert.match(html, /class="tool-stack"/);
  assert.match(html, /tool-desktop/);
  assert.match(html, /Expected harvest/);
  const cvg = byIdSubstrate("cvg");
  const subHtml = substrateResult(substratePlan(cvg, batchWet(cvg), 20), SPECIES);
  assert.match(subHtml, /class="tool-stack"/);
  assert.match(subHtml, /tool-desktop/);
  assert.match(subHtml, /Water to field capacity/);
});

test("URL state round-trips and drops junk", () => {
  const tl = parseTimelineState({ species: "lions-mane", start: "2026-12-01", from: "kit" }, { speciesIds: ids });
  assert.deepEqual(tl, { species: "lions-mane", start: "2026-12-01", from: "kit" });
  assert.equal(timelineToQuery(tl).toString(), "species=lions-mane&start=2026-12-01&from=kit");
  const junk = parseTimelineState({ species: "<script>", start: "nope", from: "mars" }, { today: "2026-12-23", speciesIds: ids });
  assert.equal(junk.species, "pearl-oyster");
  assert.equal(junk.start, "2026-12-23");
  assert.equal(junk.from, "spawn");

  const air = parseAirState(new URLSearchParams("species=blue-oyster&stage=pinning&l=70&w=50&h=160&unit=cm&flow=20&flowUnit=cfm&run=40&every=10"), { speciesIds: ids });
  assert.equal(air.l, 70);
  assert.equal(air.flow, 20);
  assert.equal(parseAirState(airToQuery(air), { speciesIds: ids }).h, 160);
  assert.equal(parseAirState({ unit: "yards", flowUnit: "nope" }, { speciesIds: ids }).unit, "cm");

  const sub = parseSubstrateState({ substrate: "cvg", by: "container", vol: "66", volUnit: "qt", fill: "25", spawn: "20" });
  assert.equal(sub.by, "container");
  assert.equal(sub.vol, 66);
  assert.equal(substrateToQuery(sub).get("vol"), "66");
  assert.equal(parseSubstrateState({ substrate: "nope", by: "bag", spawn: "900" }).substrate, "cvg");
});

test("1-tap presets fill known grower defaults", () => {
  assert.equal(DATE_PRESETS.length, 3);
  assert.equal(dateForPreset("today", "2026-12-23"), "2026-12-23");
  assert.equal(dateForPreset("plus3", "2026-12-23"), "2026-12-26");
  assert.equal(dateForPreset("plus7", "2026-12-23"), "2026-12-30");
  assert.equal(matchingDatePreset("2026-12-26", "2026-12-23"), "plus3");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");

  const martha = applyAirPreset("martha");
  assert.equal(martha.l, 70);
  assert.equal(martha.h, 160);
  assert.equal(martha.flow, 20);
  assert.equal(matchingAirPreset(martha), "martha");
  assert.equal(AIR_PRESETS.map((p) => p.id).join(), "shrooly,lykyn,monotub,martha");

  const coir = applySubstratePreset("coir");
  assert.equal(coir.substrate, "cvg");
  assert.equal(coir.by, "weight");
  assert.equal(coir.wet, Number((batchWet(byIdSubstrate("cvg")) / 1000).toFixed(2)));
  const block = applySubstratePreset("block");
  assert.equal(block.substrate, "masters-mix");
  assert.equal(block.wet, 5);
  assert.equal(block.wetUnit, "lb");
  const tub = applySubstratePreset("tub");
  assert.equal(tub.vol, 66);
  assert.equal(tub.volUnit, "qt");
  assert.equal(matchingSubstratePreset(tub), "tub");
  assert.equal(SUBSTRATE_PRESETS.map((p) => p.id).join(), "coir,block,tub");
});

test("copy recipe is plain text with amounts and no markup", () => {
  const plan = substratePlan(byIdSubstrate("cvg"), batchWet(byIdSubstrate("cvg")), 20);
  const text = recipeText(plan);
  assert.match(text, /CVG:/);
  assert.match(text, /Coco coir/);
  assert.match(text, /Grain spawn:/);
  assert.doesNotMatch(text, /<[^>]+>/);
  assert.doesNotMatch(text, DASH);
  assert.equal(recipeText(null), "");
});

test("grow timeline .ics includes colonizing, pinning, fruiting, and harvest", () => {
  const pearl = SPECIES.find((s) => s.id === "pearl-oyster");
  const plan = timeline(pearl, { start: "2026-12-01" });
  const ics = buildIcs(pearl, plan, { now: Date.UTC(2026, 11, 1) });
  assert.match(ics, /SUMMARY:Pearl Oyster: Colonization/);
  assert.match(ics, /SUMMARY:Pearl Oyster: Pinning/);
  assert.match(ics, /SUMMARY:Pearl Oyster: Fruiting/);
  assert.match(ics, /SUMMARY:Pearl Oyster: expected harvest/);
  assert.match(ics, /UID:pearl-oyster-harvest-20261201@shroomlabs.io/);
});

test("tool-state and digit font builder never assign innerHTML", () => {
  const state = readFileSync(join(PUBLIC, "js", "tool-state.js"), "utf8");
  assert.doesNotMatch(state.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""), /\.innerHTML\b/);
  const font = readFileSync(join(import.meta.dirname, "make-digit-fonts.py"), "utf8");
  assert.match(font, /zero\.tf/);
  assert.match(font, /deepcopy/);
});

test("tabular zero glyphs in both digit fonts have ink", () => {
  const py = `
from fontTools.ttLib import TTFont
import sys
ok = True
for name in sys.argv[1:]:
    f = TTFont(name)
    glyf = f["glyf"]
    gsub = f["GSUB"].table
    dest = None
    for rec in gsub.FeatureList.FeatureRecord:
        if rec.FeatureTag != "tnum":
            continue
        for li in rec.Feature.LookupListIndex:
            for st in gsub.LookupList.Lookup[li].SubTable:
                dest = st.mapping.get("zero")
    g = glyf[dest]
    if g.numberOfContours == 0:
        print(name, dest, "empty")
        ok = False
    else:
        print(name, dest, "contours", g.numberOfContours)
raise SystemExit(0 if ok else 1)
`;
  const result = spawnSync(
    "python3",
    ["-c", py, join(PUBLIC, "fonts", "sl-digits-400.woff2"), join(PUBLIC, "fonts", "sl-digits-700.woff2")],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /sl-digits-400\.woff2 \S+ contours [1-9]/);
  assert.match(result.stdout, /sl-digits-700\.woff2 \S+ contours [1-9]/);
});
