import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  OUTCOMES,
  STAGES,
  SYMPTOMS,
  URGENCY,
  diagnoseCopyStrings,
  diagnoseHrefs,
  diagnoseStep,
  parseDiagnoseState,
  resolveDiagnosis,
  serializeDiagnoseState,
  symptomsForStage,
} from "../public/js/diagnose.js";
import { diagnoseActionsHtml, diagnoseFormHtml, diagnoseOverviewHtml, diagnoseResultHtml } from "../public/js/tool-render.js";

const PUBLIC = join(import.meta.dirname, "..", "public");
const DASH = /[\u2013\u2014\u2190-\u21ff]/;

function publicFile(href) {
  if (href === "/coach") return "coach.html";
  if (href === "/grow") return "grow.html";
  if (href === "/tools") return "tools.html";
  return `${href.replace(/^\//, "")}.html`;
}

test("every stage, symptom, check, and outcome has the fields the UI needs", () => {
  assert.equal(STAGES.length, 5);
  assert.ok(STAGES.some((s) => s.id === "unsure"));
  assert.equal(SYMPTOMS.length, 9);
  for (const s of SYMPTOMS) {
    assert.ok(s.label && s.hint && s.defaultOutcome && OUTCOMES[s.defaultOutcome], s.id);
    assert.ok(s.stages.includes("unsure"), s.id);
    assert.ok(s.check?.options.length >= 2, s.id);
    for (const o of s.check.options) assert.ok(OUTCOMES[o.outcome], `${s.id} ${o.id}`);
  }
  for (const o of Object.values(OUTCOMES)) {
    assert.ok(URGENCY[o.urgency], o.id);
    assert.ok(o.cause && o.sure, o.id);
    assert.ok(o.steps.length >= 3 && o.steps.length <= 5, o.id);
    assert.ok(o.links.length >= 3, o.id);
    assert.ok(o.links.some((l) => l.href === "/coach"), o.id);
  }
});

test("parseDiagnoseState keeps only known ids and drops junk", () => {
  assert.deepEqual(parseDiagnoseState("?stage=nope&see=<script>&check=../../etc"), { stage: "", see: "", check: "" });
  assert.deepEqual(parseDiagnoseState({ stage: "fruiting", see: "spots", check: "wipes" }), {
    stage: "fruiting",
    see: "spots",
    check: "wipes",
  });
  assert.equal(parseDiagnoseState({ stage: "colonizing", see: "leggy" }).see, "");
  assert.ok(symptomsForStage("colonizing").every((s) => s.id !== "leggy"));
  assert.equal(serializeDiagnoseState({ stage: "fruiting", see: "spots" }), "?stage=fruiting&see=spots");
});

test("resolveDiagnosis waits for the check, then splits on it", () => {
  assert.equal(diagnoseStep({ stage: "fruiting" }), "see");
  assert.equal(diagnoseStep({ stage: "fruiting", see: "spots" }), "check");
  assert.equal(resolveDiagnosis({ stage: "fruiting", see: "spots" }), null);
  assert.equal(resolveDiagnosis({ stage: "fruiting", see: "spots", check: "wipes" }).id, "spots-mold");
  assert.equal(resolveDiagnosis({ stage: "fruiting", see: "spots", check: "stays" }).urgency, "normal");
  assert.equal(resolveDiagnosis({ stage: "colonizing", see: "yellow-liquid", check: "earthy" }).urgency, "normal");
  assert.equal(resolveDiagnosis({ stage: "colonizing", see: "yellow-liquid", check: "sour" }).urgency, "toss");
  assert.equal(resolveDiagnosis({ stage: "pinning", see: "stalled", check: "not-white" }).id, "stalled-colonizing");
  assert.equal(resolveDiagnosis({ stage: "pinning", see: "stalled", check: "white" }).id, "stalled-trigger");
  assert.equal(resolveDiagnosis({ stage: "fruiting", see: "leggy", check: "air" }).id, "leggy-air");
  assert.equal(resolveDiagnosis({ stage: "fruiting", see: "leggy", check: "light" }).id, "leggy-light");
  assert.equal(resolveDiagnosis({ stage: "fruiting", see: "fuzzy-feet", check: "color" }).id, "spots-mold");
  assert.equal(resolveDiagnosis({ stage: "harvest", see: "lions-mane-color", check: "slimy" }).urgency, "toss");
  assert.equal(resolveDiagnosis({ stage: "unsure", see: "slimy", check: "wet" }).id, "slimy-blotch");
});

test("every diagnoser link exists on disk, and copy has no dashes or arrows", () => {
  for (const href of diagnoseHrefs()) {
    const file = join(PUBLIC, publicFile(href));
    assert.ok(existsSync(file), href);
  }
  for (const s of diagnoseCopyStrings()) assert.doesNotMatch(s, DASH, s.slice(0, 80));
  assert.doesNotMatch(diagnoseFormHtml() + diagnoseOverviewHtml() + diagnoseActionsHtml(), DASH);
  const html = diagnoseResultHtml(resolveDiagnosis({ stage: "fruiting", see: "spots", check: "wipes" }));
  assert.match(html, /dx-badge/);
  assert.match(html, /Toss it safely/);
  assert.doesNotMatch(html, /<script/);
});

test("step 1 ships with Back, Start over, and Copy hidden on the actions bar", () => {
  const form = diagnoseFormHtml();
  assert.match(form, /id="dx-actions"[^>]*\bhidden\b/);
  assert.match(form, /id="dx-back"[^>]*\bhidden\b/);
  assert.match(form, /id="dx-reset"[^>]*\bhidden\b/);
  assert.match(form, /id="dx-copy"[^>]*\bhidden\b/);
  assert.doesNotMatch(form, /You can copy the result link/);
  const css = readFileSync(join(PUBLIC, "css/style.css"), "utf8");
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important/);
});

test("the result card comes first, then Copy link, Back, and Start over", () => {
  const html = diagnoseResultHtml(resolveDiagnosis({ stage: "fruiting", see: "spots", check: "wipes" }));
  const resultAt = html.indexOf('class="dx-result"');
  const actionsAt = html.indexOf("Copy result link");
  const backAt = html.indexOf(">Back<");
  assert.ok(resultAt >= 0 && actionsAt > resultAt);
  assert.ok(backAt > actionsAt);
  assert.ok(html.indexOf("Start over") > backAt);
  assert.match(html, /id="dx-copy"/);
});

test("the glance section is stacked cards, not a squeezed table", () => {
  const html = diagnoseOverviewHtml();
  assert.match(html, /class="dx-glance"/);
  assert.match(html, /class="dx-glance-item"/);
  assert.match(html, /class="dx-badge"/);
  assert.doesNotMatch(html, /<table/);
  assert.equal((html.match(/dx-glance-item/g) || []).length, SYMPTOMS.length);
});

test("the browser script never assigns innerHTML in the diagnoser", () => {
  const src = readFileSync(join(PUBLIC, "js/tools.js"), "utf8");
  const from = src.indexOf("function diagnoser()");
  assert.ok(from > 0);
  const chunk = src.slice(from);
  assert.doesNotMatch(chunk, /\.innerHTML\s*=/);
  assert.match(chunk, /replaceChildren/);
  assert.match(chunk, /textContent/);
  assert.match(chunk, /history\.pushState/);
  assert.match(chunk, /popstate/);
  assert.match(chunk, /clipboard\.writeText/);
  assert.match(chunk, /Link copied/);
  assert.match(chunk, /putActions\(out\)/);
});
