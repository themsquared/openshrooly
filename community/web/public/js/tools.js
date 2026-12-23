/** Free tool pages: species finder, yield calculator, substrate calculator, grow timeline, fresh air planner, and symptom diagnoser. Runs on /tools/* only. */
import "./lite.js";
import { SPECIES } from "./tool-species.js";
import { airChanges, buildIcs, chamberLiters, flowLpm, isoDay, timeline } from "./tool-math.js";
import { airResult, substrateResult, timelineResult } from "./tool-render.js";
import { SUBSTRATES, byIdSubstrate, containerWetGrams, substratePlan } from "./substrate-math.js";
import {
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
  localToday as todayIso,
} from "./tool-state.js";
import {
  URGENCY,
  diagnoseStep,
  parseDiagnoseState,
  serializeDiagnoseState,
  resolveDiagnosis,
  symptomById,
  symptomsForStage,
} from "./diagnose.js";
import { bandForF, DEFAULT_FILTERS, filtersToQuery, parseFilters, rankSpecies, TEMP_BANDS } from "./species-finder-math.js";
import { mountFinderResult, updateLivePreview } from "./species-finder-dom.js";
import {
  DEFAULT_INPUTS as YIELD_DEFAULTS,
  POPULAR_SPECIES,
  SIZE_PRESETS,
  calculateYield,
  inputsToQuery,
  lbToUnit,
  parseInputs,
  sizeById,
  wetToLb,
} from "./yield-calculator-math.js";
import { mountYieldResult, updateLivePreview as updateYieldPreview } from "./yield-calculator-dom.js";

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

function setRadio(name, value) {
  const node = form.querySelector(`input[name="${name}"][value="${value}"]`);
  if (node) node.checked = true;
}

function markPreset(attr, id) {
  for (const btn of form.querySelectorAll(`[${attr}]`)) {
    btn.classList.toggle("is-on", btn.getAttribute(attr) === id);
  }
}

function writeQuery(q) {
  const url = `${location.pathname}?${q.toString()}`;
  if (`${location.pathname}${location.search}` !== url) history.replaceState(null, "", url);
}

function fallbackCopy(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;left:-9999px;top:0";
  document.body.append(ta);
  ta.select();
  try {
    document.execCommand("copy");
  } finally {
    ta.remove();
  }
}

function copyText(button, text, done = "Link copied") {
  if (!button) return;
  const prior = button.textContent;
  const mark = () => {
    button.textContent = done;
    button.classList.add("is-copied");
    globalThis.setTimeout(() => {
      button.textContent = prior;
      button.classList.remove("is-copied");
    }, 1600);
  };
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    navigator.clipboard.writeText(text).then(mark).catch(() => {
      fallbackCopy(text);
      mark();
    });
  } else {
    fallbackCopy(text);
    mark();
  }
}

function bindCopyLink(serialize) {
  document.getElementById("tool-copy")?.addEventListener("click", () => {
    serialize();
    copyText(document.getElementById("tool-copy"), `${location.origin}${location.pathname}${location.search}`);
  });
}

function growTimeline() {
  const species = form.elements.species;
  const start = form.elements.start;
  const icsButton = document.getElementById("tl-ics");
  const ids = SPECIES.map((s) => s.id);
  const fromUrl = parseTimelineState(params, { today: todayIso(), speciesIds: ids });
  species.value = fromUrl.species;
  start.value = fromUrl.start;
  setRadio("from", fromUrl.from);
  let current = null;

  function state() {
    return parseTimelineState(
      { species: species.value, start: start.value, from: form.querySelector('input[name="from"]:checked')?.value },
      { today: todayIso(), speciesIds: ids }
    );
  }

  function render(interacted) {
    const next = state();
    markPreset("data-date-preset", matchingDatePreset(next.start, todayIso()));
    const s = byId(next.species);
    const fromKit = next.from === "kit";
    const plan = timeline(s, { start: next.start, fromKit });
    current = { s, plan };
    out.innerHTML = timelineResult(s, plan, { fromKit });
    icsButton.disabled = plan.rows[0]?.start === undefined;
    if (interacted) {
      writeQuery(timelineToQuery(next));
      track("tool_use", s.id);
    }
  }

  form.addEventListener("change", () => render(true));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    render(true);
    out.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  form.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-date-preset]");
    if (!btn) return;
    start.value = dateForPreset(btn.getAttribute("data-date-preset"), todayIso());
    markPreset("data-date-preset", btn.getAttribute("data-date-preset"));
    render(true);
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
  bindCopyLink(() => writeQuery(timelineToQuery(state())));
  render(false);
}

function freshAirPlanner() {
  const el = form.elements;
  const ids = SPECIES.map((s) => s.id);
  const fromUrl = parseAirState(params, { speciesIds: ids });

  function fillStages(keep) {
    const s = byId(el.species.value);
    const prev = keep || el.stage.value;
    el.stage.replaceChildren();
    for (const st of s.stages) {
      const opt = document.createElement("option");
      opt.value = st.id;
      opt.textContent = st.name;
      el.stage.append(opt);
    }
    el.stage.value = s.stages.some((st) => st.id === prev) ? prev : "fruiting";
    if (!el.stage.value) el.stage.value = s.stages[s.stages.length - 1].id;
  }
  function fillFan() {
    const st = byId(el.species.value).stages.find((x) => x.id === el.stage.value);
    if (!st) return;
    el.run.value = st.fan.run;
    el.every.value = st.fan.every;
  }
  function applyState(next) {
    el.species.value = next.species;
    fillStages(next.stage);
    el.l.value = next.l;
    el.w.value = next.w;
    el.h.value = next.h;
    setRadio("unit", next.unit);
    el.flow.value = next.flow;
    el.flowUnit.value = next.flowUnit;
    el.run.value = next.run;
    el.every.value = next.every;
  }
  function currentState() {
    return parseAirState(
      {
        species: el.species.value,
        stage: el.stage.value,
        l: el.l.value,
        w: el.w.value,
        h: el.h.value,
        unit: form.querySelector('input[name="unit"]:checked')?.value || el.unit?.value,
        flow: el.flow.value,
        flowUnit: el.flowUnit.value,
        run: el.run.value,
        every: el.every.value,
      },
      { speciesIds: ids }
    );
  }
  function render(interacted) {
    const next = currentState();
    markPreset("data-air-preset", matchingAirPreset(next));
    const s = byId(next.species);
    const st = s.stages.find((x) => x.id === next.stage) || s.stages[s.stages.length - 1];
    const liters = chamberLiters(next.l, next.w, next.h, next.unit);
    const air = airChanges({ liters, lpm: flowLpm(next.flow, next.flowUnit), runS: next.run, everyMin: next.every });
    out.innerHTML = airResult(s, st, liters, air);
    if (interacted) {
      writeQuery(airToQuery(next));
      track("tool_use", s.id);
    }
  }

  applyState(fromUrl);
  if (!params.get("run") && !params.get("every")) fillFan();
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("input", (e) => {
    if (e.target === el.species) {
      fillStages();
      fillFan();
    } else if (e.target === el.stage) fillFan();
    render(true);
  });
  form.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-air-preset]");
    if (!btn) return;
    const next = applyAirPreset(btn.getAttribute("data-air-preset"), currentState());
    applyState(next);
    render(true);
  });
  bindCopyLink(() => writeQuery(airToQuery(currentState())));
  render(false);
}

function substrateCalculator() {
  const el = form.elements;
  let planNow = null;

  function applyState(next) {
    el.substrate.value = next.substrate;
    setRadio("by", next.by);
    el.wet.value = next.wet;
    setRadio("wetUnit", next.wetUnit);
    el.vol.value = next.vol;
    el.volUnit.value = next.volUnit;
    el.fill.value = next.fill;
    el.spawn.value = next.spawn;
  }

  function currentState() {
    return parseSubstrateState({
      substrate: el.substrate.value,
      by: form.querySelector('input[name="by"]:checked')?.value,
      wet: el.wet.value,
      wetUnit: form.querySelector('input[name="wetUnit"]:checked')?.value || el.wetUnit?.value,
      vol: el.vol.value,
      volUnit: el.volUnit.value,
      fill: el.fill.value,
      spawn: el.spawn.value,
    });
  }

  function render(interacted) {
    const next = currentState();
    form.querySelectorAll("[data-by]").forEach((g) => (g.hidden = g.dataset.by !== next.by));
    markPreset("data-sub-preset", matchingSubstratePreset(next));
    const sub = byIdSubstrate(next.substrate);
    const wetGrams =
      next.by === "container"
        ? containerWetGrams(next.vol, next.volUnit, next.fill, sub)
        : next.wet * (next.wetUnit === "lb" ? 453.59237 : 1000);
    planNow = substratePlan(sub, wetGrams, next.spawn);
    out.innerHTML = planNow ? substrateResult(planNow, SPECIES) : "<p>Enter a size above zero and a spawn rate from 0 to 100%.</p>";
    if (interacted) {
      writeQuery(substrateToQuery(next));
      track("tool_use", sub.id);
    }
  }

  // Profile pages link here as ?species=<id> (#321). Pick that species' first recipe unless ?substrate= is set.
  const initial = parseSubstrateState(params);
  const want = params.get("substrate");
  if (!(want && SUBSTRATES.some((s) => s.id === want))) {
    const speciesWant = params.get("species");
    const match = SUBSTRATES.find((s) => s.species.includes(speciesWant));
    if (match) {
      initial.substrate = match.id;
      if (params.get("spawn") == null) initial.spawn = byIdSubstrate(match.id).spawn.default;
    }
  }
  applyState(initial);
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("input", (e) => {
    if (e.target === el.substrate) el.spawn.value = byIdSubstrate(el.substrate.value).spawn.default;
    render(true);
  });
  form.addEventListener("change", () => render(true));
  form.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-sub-preset]");
    if (!btn) return;
    applyState(applySubstratePreset(btn.getAttribute("data-sub-preset"), currentState()));
    render(true);
  });
  bindCopyLink(() => writeQuery(substrateToQuery(currentState())));
  document.getElementById("sc-copy-recipe")?.addEventListener("click", () => {
    const text = recipeText(planNow);
    if (text) copyText(document.getElementById("sc-copy-recipe"), text, "Recipe copied");
  });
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
  const actions = document.getElementById("dx-actions");
  const copy = document.getElementById("dx-copy");
  const back = document.getElementById("dx-back");
  const reset = document.getElementById("dx-reset");
  const seeBox = document.getElementById("dx-see");
  const checkBox = document.getElementById("dx-check");
  const checkLegend = document.getElementById("dx-check-legend");
  const checkHint = document.getElementById("dx-check-hint");
  let lastSee = "";
  let dxStack = 0;
  let applying = false;
  let copyTimer = 0;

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

  function putActions(parent) {
    if (actions.parentElement !== parent) parent.append(actions);
  }

  function mountResult(outcome) {
    const urgency = URGENCY[outcome.urgency];
    const links = outcome.links.map((l) => el("li", {}, el("a", { href: l.href }, l.label)));
    const card = el(
      "article",
      { className: "dx-result", "data-urgency": urgency.id, tabindex: "-1" },
      el("p", { className: "dx-badge" }, urgency.label),
      el("p", { className: "tool-summary" }, el("strong", {}, outcome.cause)),
      el("h3", {}, "How to be sure"),
      el("p", {}, outcome.sure),
      el("h3", {}, "Do this next"),
      el("ol", {}, ...outcome.steps.map((s) => el("li", {}, s))),
      el("h3", {}, "Read more"),
      el("ul", { className: "faq-links" }, ...links)
    );
    out.replaceChildren(card);
    putActions(out);
  }

  function urlFor(state) {
    return `${location.pathname}${serializeDiagnoseState(state, location.search)}${location.hash}`;
  }

  function syncUrl(state, mode) {
    const next = urlFor(state);
    const current = `${location.pathname}${location.search}${location.hash}`;
    if (next === current) return;
    if (mode === "push") {
      history.pushState({ dx: true }, "", next);
      dxStack += 1;
    } else {
      history.replaceState(history.state, "", next);
    }
  }

  function reveal(node) {
    if (!node) return;
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  }

  function apply({ fromUrl = false, interacted = false, historyMode = "replace", scroll = false } = {}) {
    if (applying) return;
    applying = true;
    try {
      let state = fromUrl ? parseDiagnoseState(location.search) : readState();
      if (fromUrl) setRadio("stage", state.stage);
      filterSee(state.stage);
      if (fromUrl) setRadio("see", state.see);
      const symptomPreview = symptomById(radios("see").find((i) => i.checked)?.value || "");
      if (symptomPreview?.id !== lastSee) {
        fillCheck(symptomPreview);
        lastSee = symptomPreview?.id || "";
      }
      if (fromUrl) setRadio("check", parseDiagnoseState(location.search).check);
      state = readState();
      const step = diagnoseStep(state);
      for (const field of form.querySelectorAll("[data-dx-step]")) {
        field.hidden = step === "result" || field.dataset.dxStep !== step;
      }
      const outcome = step === "result" ? resolveDiagnosis(state) : null;
      const onResult = Boolean(outcome);
      form.hidden = onResult;
      out.hidden = !onResult;
      if (onResult) {
        mountResult(outcome);
        copy.hidden = false;
        back.hidden = false;
        reset.hidden = false;
        actions.hidden = false;
      } else {
        putActions(form);
        out.replaceChildren();
        copy.hidden = true;
        copy.textContent = "Copy result link";
        copy.classList.remove("is-copied");
        back.hidden = step === "stage";
        reset.hidden = step === "stage";
        actions.hidden = step === "stage";
      }
      const hasCheck = Boolean(symptomById(state.see)?.check);
      const total = !state.see || hasCheck ? 3 : 2;
      const n = step === "stage" ? 1 : step === "see" ? 2 : 3;
      progress.hidden = onResult;
      progress.textContent = `Step ${n} of ${total}`;
      if (!fromUrl) syncUrl(state, historyMode);
      if (interacted) track("tool_use", state.see || state.stage || "diagnose");
      if (onResult && (scroll || fromUrl || interacted)) {
        const card = out.querySelector(".dx-result");
        card?.focus({ preventScroll: true });
        reveal(card);
      } else if (scroll || interacted) {
        const field = form.querySelector("[data-dx-step]:not([hidden])") || form;
        reveal(field);
      }
    } finally {
      applying = false;
    }
  }

  function stepBack() {
    const state = readState();
    const step = diagnoseStep(state);
    if (step === "result" && symptomById(state.see)?.check) setRadio("check", "");
    else if (step === "result" || step === "check") setRadio("see", "");
    else if (step === "see") setRadio("stage", "");
    apply({ interacted: true, historyMode: "replace", scroll: true });
  }

  function fallbackCopy(text) {
    const ta = el("textarea", { readonly: true });
    ta.value = text;
    ta.style.cssText = "position:fixed;left:-9999px;top:0";
    document.body.append(ta);
    ta.select();
    try {
      document.execCommand("copy");
    } finally {
      ta.remove();
    }
  }

  function markCopied() {
    copy.textContent = "Link copied";
    copy.classList.add("is-copied");
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copy.textContent = "Copy result link";
      copy.classList.remove("is-copied");
    }, 2000);
  }

  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("change", () => apply({ interacted: true, historyMode: "push", scroll: true }));
  back.addEventListener("click", () => {
    if (dxStack > 0) history.back();
    else stepBack();
  });
  reset.addEventListener("click", () => {
    for (const name of ["stage", "see", "check"]) setRadio(name, "");
    lastSee = "";
    fillCheck(null);
    apply({ interacted: true, historyMode: "push", scroll: true });
  });
  copy.addEventListener("click", () => {
    const text = location.href;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(text).then(markCopied).catch(() => {
        fallbackCopy(text);
        markCopied();
      });
    } else {
      fallbackCopy(text);
      markCopied();
    }
  });
  addEventListener("popstate", () => {
    dxStack = Math.max(0, dxStack - 1);
    apply({ fromUrl: true, scroll: true });
  });
  apply({ fromUrl: true, scroll: diagnoseStep(parseDiagnoseState(location.search)) === "result" });
}

function readQuery() {
  const search = new URLSearchParams(location.search);
  if ([...search.keys()].length) return search;
  if (location.hash.length > 1) return new URLSearchParams(location.hash.slice(1));
  return new URLSearchParams();
}

function speciesFinder() {
  const el = form.elements;
  const readout = document.getElementById("sf-f-out");
  const sliderRow = form.querySelector(".finder-slider-row");
  const copyBtn = document.getElementById("sf-copy");
  const fromUrl = parseFilters(readQuery());

  function setRadio(name, value) {
    const node = form.querySelector(`input[name="${name}"][value="${value}"]`);
    if (node) node.checked = true;
  }

  function applyFilters(next) {
    setRadio("temp", next.temp);
    setRadio("exp", next.exp);
    setRadio("setup", next.setup);
    setRadio("goal", next.goal);
    el.f.value = String(next.roomF);
  }

  function currentFilters() {
    return parseFilters({
      temp: form.querySelector('input[name="temp"]:checked')?.value,
      exp: form.querySelector('input[name="exp"]:checked')?.value,
      setup: form.querySelector('input[name="setup"]:checked')?.value,
      goal: form.querySelector('input[name="goal"]:checked')?.value,
      f: el.f.value,
      roomF: el.f.value,
    });
  }

  function writeUrl(filters) {
    const q = filtersToQuery(filters);
    const url = `${location.pathname}?${q.toString()}`;
    if (`${location.pathname}${location.search}` !== url) history.replaceState(null, "", url);
  }

  function syncSlider(filters) {
    const any = filters.temp === "any";
    el.f.disabled = any;
    if (sliderRow) sliderRow.hidden = any;
    const c = Math.round(((filters.roomF - 32) * 5) / 9);
    if (readout) readout.textContent = any ? "Any temp" : `${filters.roomF} F (${c} C)`;
    el.f.setAttribute("aria-valuenow", String(filters.roomF));
  }

  function render(interacted) {
    const filters = currentFilters();
    syncSlider(filters);
    if (interacted) writeUrl(filters);
    const ranked = rankSpecies(SPECIES, filters);
    mountFinderResult(out, ranked);
    updateLivePreview(ranked);
    if (interacted) track("tool_use", ranked.top[0]?.species.id);
  }

  applyFilters(fromUrl);
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("input", (e) => {
    if (e.target === el.f) setRadio("temp", bandForF(el.f.value));
    render(true);
  });
  form.addEventListener("change", (e) => {
    if (e.target.name === "temp") {
      if (e.target.value === "any") setRadio("setup", "chamber");
      else {
        const band = TEMP_BANDS[e.target.value];
        if (band) el.f.value = String(band.midF);
      }
    }
    if (e.target.name === "setup" && e.target.value !== "chamber") {
      const tempNow = form.querySelector('input[name="temp"]:checked')?.value;
      if (tempNow === "any") setRadio("temp", bandForF(el.f.value));
    }
    render(true);
  });
  document.getElementById("sf-reset")?.addEventListener("click", () => {
    applyFilters(DEFAULT_FILTERS);
    history.replaceState(null, "", location.pathname);
    render(false);
  });
  copyBtn?.addEventListener("click", async () => {
    const filters = currentFilters();
    writeUrl(filters);
    const url = `${location.origin}${location.pathname}${location.search}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = url;
      ta.setAttribute("readonly", "");
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    const prior = copyBtn.textContent;
    copyBtn.textContent = "Link copied";
    globalThis.setTimeout(() => {
      copyBtn.textContent = prior;
    }, 1600);
  });
  render(false);
}

function yieldCalculator() {
  const el = form.elements;
  const copyBtn = document.getElementById("yc-copy");
  const fromUrl = parseInputs(readQuery(), SPECIES);
  const popular = new Set(POPULAR_SPECIES);

  function setRadio(name, value) {
    const node = form.querySelector(`input[name="${name}"][value="${value}"]`);
    if (node) node.checked = true;
    else {
      for (const input of form.querySelectorAll(`input[name="${name}"]`)) input.checked = false;
    }
  }

  function applyInputs(next) {
    el.species.value = next.species;
    setRadio("quick", popular.has(next.species) ? next.species : "");
    setRadio("size", next.size === "custom" ? "" : next.size);
    setRadio("unit", next.unit);
    setRadio("setup", next.setup);
    el.wet.value = String(next.wet);
  }

  function currentInputs() {
    return parseInputs(
      {
        species: el.species.value,
        size: form.querySelector('input[name="size"]:checked')?.value || "custom",
        unit: form.querySelector('input[name="unit"]:checked')?.value || "lb",
        wet: el.wet.value,
        setup: form.querySelector('input[name="setup"]:checked')?.value || YIELD_DEFAULTS.setup,
      },
      SPECIES
    );
  }

  function writeUrl(inputs) {
    const q = inputsToQuery(inputs, SPECIES);
    const url = `${location.pathname}?${q.toString()}`;
    if (`${location.pathname}${location.search}` !== url) history.replaceState(null, "", url);
  }

  function fillWetFromSize(sizeId, unit) {
    const preset = sizeById(sizeId);
    if (!preset) return;
    el.wet.value = String(Number(lbToUnit(preset.wetLb, unit).toFixed(unit === "kg" ? 2 : 2)));
  }

  function render(interacted) {
    const inputs = currentInputs();
    if (interacted) writeUrl(inputs);
    const result = calculateYield(SPECIES, inputs);
    mountYieldResult(out, result);
    updateYieldPreview(result);
    if (interacted) track("tool_use", result.species.id);
  }

  applyInputs(fromUrl);
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("change", (e) => {
    if (e.target.name === "quick") {
      el.species.value = e.target.value;
    }
    if (e.target === el.species) {
      setRadio("quick", popular.has(el.species.value) ? el.species.value : "");
    }
    if (e.target.name === "size") {
      const unit = form.querySelector('input[name="unit"]:checked')?.value || "lb";
      fillWetFromSize(e.target.value, unit);
    }
    if (e.target.name === "unit") {
      const prevUnit = e.target.value === "kg" ? "lb" : "kg";
      const asLb = wetToLb(el.wet.value, prevUnit);
      if (Number.isFinite(asLb)) el.wet.value = String(Number(lbToUnit(asLb, e.target.value).toFixed(2)));
    }
    render(true);
  });
  form.addEventListener("input", (e) => {
    if (e.target !== el.wet) return;
    const unit = form.querySelector('input[name="unit"]:checked')?.value || "lb";
    const asLb = wetToLb(el.wet.value, unit);
    const match = SIZE_PRESETS.find((s) => Math.abs(s.wetLb - asLb) < 0.08);
    setRadio("size", match ? match.id : "");
    render(true);
  });
  // When the weight box loses focus, show the weight the result actually used
  // (blank or 0 falls back to the 5 lb default, and anything over 80 lb is capped at 80).
  el.wet.addEventListener("change", () => {
    const inputs = currentInputs();
    el.wet.value = String(inputs.wet);
    setRadio("size", inputs.size === "custom" ? "" : inputs.size);
    render(true);
  });
  copyBtn?.addEventListener("click", async () => {
    const inputs = currentInputs();
    writeUrl(inputs);
    const url = `${location.origin}${location.pathname}${location.search}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = url;
      ta.setAttribute("readonly", "");
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    const prior = copyBtn.textContent;
    copyBtn.textContent = "Link copied";
    globalThis.setTimeout(() => {
      copyBtn.textContent = prior;
    }, 1600);
  });
  render(false);
}

if (form && out) {
  if (form.dataset.tool === "substrate-calculator") substrateCalculator();
  if (form.dataset.tool === "grow-timeline") growTimeline();
  if (form.dataset.tool === "fresh-air-planner") freshAirPlanner();
  if (form.dataset.tool === "diagnose") diagnoser();
  if (form.dataset.tool === "species-finder") speciesFinder();
  if (form.dataset.tool === "yield-calculator") yieldCalculator();
}
