/** Free tool pages: substrate calculator, grow timeline, fresh air planner, and symptom diagnoser. Runs on /tools/* only. */
import "./lite.js";
import { SPECIES } from "./tool-species.js";
import { airChanges, buildIcs, chamberLiters, flowLpm, isoDay, timeline } from "./tool-math.js";
import { airResult, substrateResult, timelineResult } from "./tool-render.js";
import { SUBSTRATES, byIdSubstrate, containerWetGrams, substratePlan } from "./substrate-math.js";
import {
  OUTCOMES,
  SYMPTOMS,
  URGENCY,
  diagnoseStep,
  parseDiagnoseState,
  serializeDiagnoseState,
  resolveDiagnosis,
  symptomById,
  symptomsForStage,
} from "./diagnose.js";

const form = document.getElementById("tool-form");
const out = document.getElementById("tool-result");
const byId = (id) => SPECIES.find((s) => s.id === id) || SPECIES[0];
const params = new URLSearchParams(location.search);

/** One tool_use hit per page view, on the first real interaction. */
let used = false;
function track(name, itemId) {
  if (typeof globalThis.slTrack !== "function") return;
  if (name === "tool_use") {
    if (used) return;
    used = true;
  }
  globalThis.slTrack(name, { type: form.dataset.tool.replace(/-/g, "_"), item_id: itemId });
}

function presetSpecies(select) {
  const want = params.get("species");
  if (want && SPECIES.some((s) => s.id === want)) select.value = want;
}

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function growTimeline() {
  const species = form.elements.species;
  const start = form.elements.start;
  const icsButton = document.getElementById("tl-ics");
  presetSpecies(species);
  start.value = params.get("start") && /^\d{4}-\d{2}-\d{2}$/.test(params.get("start")) ? params.get("start") : localToday();
  if (params.get("from") === "kit") form.querySelector('input[name="from"][value="kit"]').checked = true;
  let current = null;

  function render(interacted) {
    const s = byId(species.value);
    const fromKit = form.querySelector('input[name="from"]:checked')?.value === "kit";
    const plan = timeline(s, { start: start.value, fromKit });
    current = { s, plan };
    out.innerHTML = timelineResult(s, plan, { fromKit });
    icsButton.disabled = plan.rows[0]?.start === undefined;
    if (interacted) track("tool_use", s.id);
  }

  form.addEventListener("change", () => render(true));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    render(true);
    out.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  icsButton.addEventListener("click", () => {
    if (!current || current.plan.rows[0]?.start === undefined) return;
    const blob = new Blob([buildIcs(current.s, current.plan, { site: location.origin })], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${current.s.id}-grow-${isoDay(current.plan.rows[0].start)}.ics`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    track("tool_use", current.s.id);
    track("ics_download", current.s.id);
  });
  render(false);
}

function freshAirPlanner() {
  const el = form.elements;
  presetSpecies(el.species);

  function fillStages(keep) {
    const s = byId(el.species.value);
    const prev = keep || el.stage.value;
    el.stage.innerHTML = s.stages.map((st) => `<option value="${st.id}">${st.name}</option>`).join("");
    el.stage.value = s.stages.some((st) => st.id === prev) ? prev : "fruiting";
    if (!el.stage.value) el.stage.value = s.stages[s.stages.length - 1].id;
  }
  function fillFan() {
    const st = byId(el.species.value).stages.find((x) => x.id === el.stage.value);
    el.run.value = st.fan.run;
    el.every.value = st.fan.every;
  }
  function render(interacted) {
    const s = byId(el.species.value);
    const st = s.stages.find((x) => x.id === el.stage.value) || s.stages[s.stages.length - 1];
    const liters = chamberLiters(el.l.value, el.w.value, el.h.value, el.unit.value);
    const air = airChanges({ liters, lpm: flowLpm(el.flow.value, el.flowUnit.value), runS: Number(el.run.value), everyMin: Number(el.every.value) });
    out.innerHTML = airResult(s, st, liters, air);
    if (interacted) track("tool_use", s.id);
  }

  fillStages("fruiting");
  fillFan();
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("input", (e) => {
    if (e.target === el.species) {
      fillStages();
      fillFan();
    } else if (e.target === el.stage) fillFan();
    render(true);
  });
  render(false);
}

function substrateCalculator() {
  const el = form.elements;
  const want = params.get("substrate");
  if (want && SUBSTRATES.some((s) => s.id === want)) el.substrate.value = want;
  el.spawn.value = byIdSubstrate(el.substrate.value).spawn.default;
  function render(interacted) {
    const sub = byIdSubstrate(el.substrate.value);
    const by = form.querySelector('input[name="by"]:checked')?.value || "weight";
    form.querySelectorAll("[data-by]").forEach((g) => (g.hidden = g.dataset.by !== by));
    const wetGrams = by === "container"
      ? containerWetGrams(Number(el.vol.value), el.volUnit.value, Number(el.fill.value), sub)
      : Number(el.wet.value) * (el.wetUnit.value === "lb" ? 453.59237 : 1000);
    const plan = substratePlan(sub, wetGrams, el.spawn.value);
    out.innerHTML = plan ? substrateResult(plan, SPECIES) : "<p>Enter a size above zero and a spawn rate from 0 to 100%.</p>";
    if (interacted) track("tool_use", sub.id);
  }
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("input", (e) => {
    if (e.target === el.substrate) el.spawn.value = byIdSubstrate(el.substrate.value).spawn.default;
    render(true);
  });
  form.addEventListener("change", () => render(true));
  render(false);
}

/** Create an element with text nodes only. Never assigns innerHTML. */
function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "className") node.className = value;
    else if (key === "hidden") node.hidden = Boolean(value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    node.append(typeof kid === "string" ? document.createTextNode(kid) : kid);
  }
  return node;
}

function diagnoser() {
  const progress = document.getElementById("dx-progress");
  const back = document.getElementById("dx-back");
  const reset = document.getElementById("dx-reset");
  const seeBox = document.getElementById("dx-see");
  const checkBox = document.getElementById("dx-check");
  const checkLegend = document.getElementById("dx-check-legend");
  const checkHint = document.getElementById("dx-check-hint");
  let lastSee = "";

  function radios(name) {
    return [...form.querySelectorAll(`input[name="${name}"]`)];
  }

  function readState() {
    return parseDiagnoseState({
      stage: radios("stage").find((i) => i.checked)?.value || "",
      see: radios("see").find((i) => i.checked)?.value || "",
      check: radios("check").find((i) => i.checked)?.value || "",
    });
  }

  function setRadio(name, value) {
    for (const input of radios(name)) input.checked = input.value === value;
  }

  function filterSee(stageId) {
    const allowed = new Set(symptomsForStage(stageId).map((s) => s.id));
    for (const label of seeBox.querySelectorAll(".dx-choice")) {
      const input = label.querySelector("input");
      const on = allowed.has(input.value);
      label.hidden = !on;
      if (!on) input.checked = false;
    }
  }

  function fillCheck(symptom) {
    checkBox.replaceChildren();
    if (!symptom?.check) {
      checkLegend.textContent = "One more check";
      checkHint.textContent = "";
      return;
    }
    checkLegend.textContent = symptom.check.question;
    checkHint.textContent = symptom.check.hint;
    for (const opt of symptom.check.options) {
      const input = el("input", { type: "radio", name: "check", value: opt.id });
      checkBox.append(el("label", { className: "dx-choice" }, input, el("span", { className: "dx-choice-body" }, el("strong", {}, opt.label))));
    }
  }

  function mountOverview() {
    const rows = SYMPTOMS.map((s) => {
      const outcome = OUTCOMES[s.defaultOutcome];
      return el(
        "tr",
        {},
        el("th", { scope: "row" }, s.label),
        el("td", {}, URGENCY[outcome.urgency].label),
        el("td", {}, outcome.cause)
      );
    });
    const wrap = el(
      "div",
      { className: "table-wrap" },
      el(
        "table",
        { className: "dx-table tool-table" },
        el("caption", {}, "Common grow symptoms at a glance"),
        el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "What you see"), el("th", { scope: "col" }, "Urgency"), el("th", { scope: "col" }, "Likely cause"))),
        el("tbody", {}, ...rows)
      )
    );
    out.replaceChildren(
      el("p", { className: "tool-summary" }, el("strong", {}, "Pick a stage, then what you see."), " The usual first stop is a colored patch, yellow beads, gnats, a kit that will not pin, skinny stems, cracked caps, white fuzz, a lion's mane that changed color, or slime."),
      wrap,
      el("p", { className: "muted" }, "This table is the starting point. The taps above narrow it with one extra check when that check actually changes what you should do.")
    );
  }

  function mountResult(outcome) {
    const urgency = URGENCY[outcome.urgency];
    const links = outcome.links.map((l) => el("li", {}, el("a", { href: l.href }, l.label)));
    out.replaceChildren(
      el(
        "article",
        { className: "dx-result", "data-urgency": urgency.id },
        el("p", { className: "dx-badge" }, urgency.label),
        el("p", { className: "tool-summary" }, el("strong", {}, outcome.cause)),
        el("h3", {}, "How to be sure"),
        el("p", {}, outcome.sure),
        el("h3", {}, "Do this next"),
        el("ol", {}, ...outcome.steps.map((s) => el("li", {}, s))),
        el("h3", {}, "Read more"),
        el("ul", { className: "faq-links" }, ...links)
      )
    );
  }

  function syncUrl(state) {
    const next = `${location.pathname}${serializeDiagnoseState(state, location.search)}${location.hash}`;
    const current = `${location.pathname}${location.search}${location.hash}`;
    if (next !== current) history.replaceState(null, "", next);
  }

  function apply({ fromUrl = false, interacted = false } = {}) {
    let state = fromUrl ? parseDiagnoseState(location.search) : readState();
    if (fromUrl) {
      setRadio("stage", state.stage);
    }
    filterSee(state.stage);
    if (fromUrl) setRadio("see", state.see);
    state = parseDiagnoseState({
      stage: radios("stage").find((i) => i.checked)?.value || "",
      see: radios("see").find((i) => i.checked)?.value || "",
      check: "",
    });
    const symptom = symptomById(state.see);
    if (symptom?.id !== lastSee) {
      fillCheck(symptom);
      lastSee = symptom?.id || "";
    }
    if (fromUrl) setRadio("check", parseDiagnoseState(location.search).check);
    state = readState();
    const step = diagnoseStep(state);
    for (const field of form.querySelectorAll("[data-dx-step]")) {
      field.hidden = step === "result" || field.dataset.dxStep !== step;
    }
    const outcome = step === "result" ? resolveDiagnosis(state) : null;
    if (outcome) mountResult(outcome);
    else mountOverview();
    const hasCheck = Boolean(symptom?.check);
    const total = !state.see || hasCheck ? 3 : 2;
    const n = step === "stage" ? 1 : step === "see" ? 2 : 3;
    progress.hidden = false;
    progress.textContent = step === "result" ? "Your result" : `Step ${n} of ${total}`;
    back.hidden = step === "stage";
    reset.hidden = step === "stage";
    syncUrl(state);
    if (interacted) track("tool_use", state.see || state.stage || "diagnose");
  }

  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("change", () => apply({ interacted: true }));
  back.addEventListener("click", () => {
    const state = readState();
    const step = diagnoseStep(state);
    if (step === "result" && symptomById(state.see)?.check) setRadio("check", "");
    else if (step === "result" || step === "check") setRadio("see", "");
    else if (step === "see") setRadio("stage", "");
    apply({ interacted: true });
  });
  reset.addEventListener("click", () => {
    for (const name of ["stage", "see", "check"]) setRadio(name, "");
    lastSee = "";
    fillCheck(null);
    apply({ interacted: true });
  });
  apply({ fromUrl: true });
}

if (form && out) {
  if (form.dataset.tool === "substrate-calculator") substrateCalculator();
  if (form.dataset.tool === "grow-timeline") growTimeline();
  if (form.dataset.tool === "fresh-air-planner") freshAirPlanner();
  if (form.dataset.tool === "diagnose") diagnoser();
}
