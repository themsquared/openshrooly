import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  durationLabel,
  freshAirCard,
  loadProfiles,
  renderGlanceStrip,
  renderPlanGrow,
  renderProfilePage,
  renderStageConditions,
  renderTempToggle,
  stageCards,
  tempHtml,
} from "./generate-seo.js";
import { applyTemps } from "../public/js/temp-unit.js";
import { substrateForSpecies } from "../public/js/substrate-math.js";

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ROOT, "..", "public");
const DASH = /[\u2013\u2014\u2190-\u21ff]/;

function pageCopy(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ");
}

const profiles = loadProfiles();
const lions = profiles.find((p) => p.id === "lions-mane");
const pink = profiles.find((p) => p.id === "pink-oyster");
const shiitake = profiles.find((p) => p.id === "shiitake");
const paid = profiles.find((p) => p.pricing?.kind === "paid");
const offMenu = profiles.find((p) => p.pack === "psilocybin");

test("guide profiles render a 2x2 glance strip, temp toggle, stage cards, and plan bar", () => {
  assert.ok(lions && pink);
  for (const profile of [lions, pink]) {
    const html = renderProfilePage(profile, profiles);
    assert.match(html, /class="profile-glance"/);
    assert.match(html, /Days to harvest/);
    assert.match(html, /Fruiting temp/);
    assert.match(html, /Fruiting humidity/);
    assert.match(html, /<dt>Difficulty<\/dt>/);
    assert.match(html, /class="unit-seg profile-temp-toggle"/);
    assert.match(html, /data-temp-unit="F"/);
    assert.match(html, /data-temp-unit="C"/);
    assert.match(html, /class="stage-cards"/);
    assert.match(html, /class="stage-card"/);
    assert.match(html, /<dt>Temp<\/dt>/);
    assert.match(html, /<dt>Humidity<\/dt>/);
    assert.match(html, /<dt>Fresh air<\/dt>/);
    assert.match(html, /<dt>Light<\/dt>/);
    assert.match(html, /<dt>Duration<\/dt>/);
    assert.match(html, /class="table-wrap stage-conditions-table"/);
    assert.match(html, /class="plan-grow"/);
    assert.match(html, /Use this profile on your chamber/);
    assert.match(html, new RegExp(`/tools/grow-timeline\\?species=${profile.id}`));
    assert.match(html, new RegExp(`/tools/fresh-air-planner\\?species=${profile.id}`));
    assert.match(html, /\/tools\/diagnose"/);
    assert.match(html, /Grow timeline/);
    assert.match(html, /Substrate calculator/);
    assert.match(html, /Fresh air planner/);
    assert.match(html, /Symptom diagnoser/);
    assert.doesNotMatch(pageCopy(html), DASH);
    const glanceIdx = html.indexOf('class="profile-glance"');
    const ctaIdx = html.indexOf("Use this profile on your chamber");
    const ledeIdx = html.indexOf('class="lede answer-first"');
    assert.ok(glanceIdx > 0 && ctaIdx > glanceIdx, `${profile.id} CTA follows the glance strip`);
    assert.ok(ledeIdx > ctaIdx, `${profile.id} long answer sits below the CTA`);
  }
});

test("lions-mane and pink-oyster prefill the substrate calculator", () => {
  assert.equal(substrateForSpecies("lions-mane")?.id, "masters-mix");
  assert.equal(substrateForSpecies("pink-oyster")?.id, "cvg");
  const lionsHtml = renderPlanGrow(lions);
  const pinkHtml = renderPlanGrow(pink);
  assert.match(lionsHtml, /\/tools\/substrate-calculator\?species=lions-mane/);
  assert.match(pinkHtml, /\/tools\/substrate-calculator\?species=pink-oyster/);
});

test("tempHtml stamps Celsius for a live rewrite", () => {
  const html = tempHtml(17);
  assert.match(html, /data-temp-c="17"/);
  assert.match(html, /17 °C \(63 °F\)/);
  const node = {
    getAttribute: (k) => (k === "data-temp-c" ? "17" : null),
    textContent: "17 °C (63 °F)",
  };
  applyTemps({ querySelectorAll: (sel) => (sel === "[data-temp-c]" ? [node] : []) }, "F");
  assert.equal(node.textContent, "63 °F");
  applyTemps({ querySelectorAll: (sel) => (sel === "[data-temp-c]" ? [node] : []) }, "C");
  assert.equal(node.textContent, "17 °C");
});

test("every profile page gets the glance strip and plan this grow links", () => {
  assert.ok(profiles.length > 20);
  for (const profile of profiles) {
    const html = renderProfilePage(profile, profiles);
    assert.match(html, /class="profile-glance"/, profile.id);
    assert.match(html, /class="plan-grow"/, profile.id);
    assert.match(html, /\/tools\/grow-timeline/, profile.id);
    assert.match(html, /\/tools\/substrate-calculator/, profile.id);
    assert.match(html, /\/tools\/fresh-air-planner/, profile.id);
    assert.match(html, /\/tools\/diagnose"/, profile.id);
    assert.doesNotMatch(pageCopy(html), DASH, profile.id);
    if (profile.pricing?.kind !== "paid") {
      assert.match(html, /data-temp-c="/, profile.id);
      assert.match(html, /class="stage-cards"/, profile.id);
      assert.match(html, /profile-temp-toggle/, profile.id);
    } else {
      assert.match(html, /After purchase/, profile.id);
      assert.doesNotMatch(html, /profile-temp-toggle/, profile.id);
    }
  }
});

test("paid and Off-menu pages keep their CTAs above the long copy", () => {
  assert.ok(paid && offMenu);
  const paidHtml = renderProfilePage(paid, profiles);
  const offHtml = renderProfilePage(offMenu, profiles);
  assert.ok(paidHtml.indexOf("Buy for") < paidHtml.indexOf('class="lede answer-first"'));
  assert.ok(offHtml.indexOf("Download, rate, or report a grow") < offHtml.indexOf('class="lede answer-first"'));
  assert.match(offHtml, /class="stage-card"/);
  assert.doesNotMatch(paidHtml, /class="stage-card"/);
});

test("stage cards name every condition without a wide table", () => {
  const html = renderStageConditions(lions);
  assert.match(html, /Colonization/);
  assert.match(html, /Pinning/);
  assert.match(html, /Fruiting/);
  assert.match(html, /Little, fan runs 15 s every 60 min/);
  assert.match(html, /Moderate, fan runs 25 s every 20 min/);
  assert.match(html, /Moderate, fan runs 25 s every 18 min/);
  assert.match(html, /16 days/);
  assert.equal((html.match(/class="stage-card"/g) || []).length, lions.stages.length);
});

test("mobile stage cards keep the full per-stage fan schedule", () => {
  assert.equal(freshAirCard(lions.stages.find((s) => s.id === "fruiting")), "Moderate, fan runs 25 s every 18 min");
  assert.equal(freshAirCard({ fan: { speed_percent: 20 } }), "Little");
  for (const profile of profiles.filter((p) => p.pricing?.kind !== "paid")) {
    const html = stageCards(profile);
    assert.match(html, /class="stage-card-air"/, profile.id);
    for (const stage of profile.stages || []) {
      const fan = stage.fan || {};
      if (!fan.run_duration_s || !fan.period_min) continue;
      assert.match(
        html,
        new RegExp(`fan runs ${fan.run_duration_s} s every ${fan.period_min} min`),
        `${profile.id} ${stage.id}`
      );
    }
    assert.doesNotMatch(html, /<dd>(Little|Moderate|Plenty)<\/dd>/, profile.id);
  }
});

test("a 1-day stage says 1 day, not 1 days", () => {
  assert.equal(durationLabel(1), "1 day");
  assert.equal(durationLabel(1.0), "1 day");
  assert.equal(durationLabel(10), "10 days");
  assert.ok(shiitake);
  const shock = shiitake.stages.find((s) => s.id === "cold_shock");
  assert.equal(Number(shock.duration_days), 1);
  const html = stageCards(shiitake);
  assert.match(html, /Cold shock \(off-device\)/);
  assert.match(html, /<dt>Duration<\/dt><dd>1 day<\/dd>/);
  assert.doesNotMatch(html, /<dd>1 days<\/dd>/);
  for (const profile of profiles) {
    const page = renderProfilePage(profile, profiles);
    assert.doesNotMatch(page, /<dd>1 days<\/dd>/, profile.id);
  }
});

test("glance strip lists days, fruiting temp, humidity, and difficulty plus fresh air", () => {
  const html = renderGlanceStrip(lions);
  assert.match(html, />33</);
  assert.match(html, /data-temp-c="17"/);
  assert.match(html, />90%</);
  assert.match(html, /First grow/);
  assert.match(html, /Moderate fresh air/);
  assert.match(renderTempToggle(), /aria-label="Temperature unit"/);
});

test("mobile CSS hides the 544px table and tightens the profile hero", () => {
  const css = readFileSync(join(PUBLIC, "css", "style.css"), "utf8");
  assert.match(css, /@media \(max-width: 719px\) \{[\s\S]*\.stage-conditions-table \{ display: none/);
  assert.match(css, /@media \(min-width: 720px\) \{[\s\S]*\.stage-cards \{ display: none/);
  assert.match(css, /body\[data-page="profiles"\] \.profile-page-art img \{[\s\S]*aspect-ratio: 2\.15 \/ 1/);
  assert.match(css, /body\[data-page="profiles"\] \.profile-page h1 \{[\s\S]*font-size: 1\.85rem/);
  assert.match(css, /\.plan-grow-actions \{[\s\S]*grid-template-columns: 1fr 1fr/);
  assert.match(css, /\.profile-stats \{[\s\S]*grid-template-columns: 1fr 1fr/);
  assert.match(css, /\.profile-stats dd,[\s\S]*\.stage-card-stats dd \{[\s\S]*font-variant-numeric: normal/);
  assert.match(css, /\.stage-card-air \{ grid-column: 1 \/ -1/);
});

test("lite.js binds the live temp toggle; substrate calculator reads species", () => {
  const lite = readFileSync(join(PUBLIC, "js", "lite.js"), "utf8");
  assert.match(lite, /bindTempUnitToggle/);
  assert.match(lite, /profile-temp-toggle/);
  const tools = readFileSync(join(PUBLIC, "js", "tools.js"), "utf8");
  assert.match(tools, /params\.get\("species"\)/);
  assert.match(tools, /s\.species\.includes\(speciesWant\)/);
});
