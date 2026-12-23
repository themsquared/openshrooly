/**
 * Result blocks for the two free tools. Shared by the build (scripts/tools/index.js renders the example)
 * and the browser (js/tools.js renders what the visitor enters), so both read the same.
 */
import { compareAch, fanLine, lightLine, REFERENCE_ACH, round, shortDay, tempText } from "./tool-math.js";
import { gramsText, waterText } from "./substrate-math.js";
import { OUTCOMES, STAGES, SYMPTOMS, URGENCY, symptomsForStage } from "./diagnose.js";
import { difficultyLabel, rhRangeText, tempRangeText } from "./species-finder-math.js";

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const table = (caption, heads, rows, { desktop = false } = {}) =>
  `<div class="table-wrap${desktop ? " tool-desktop" : ""}"><table class="conditions-table tool-table"><caption>${caption}</caption><thead><tr>${heads
    .map((h) => `<th scope="col">${h}</th>`)
    .join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;

export function stackCards(items) {
  return `<div class="tool-stack">${items
    .map(
      (item) =>
        `<article class="tool-stack-card${item.kicker ? " tool-stack-harvest" : ""}">${
          item.kicker ? `<p class="tool-stack-kicker">${item.kicker}</p>` : ""
        }<h3>${item.title}</h3><p class="tool-stack-when">${item.when}</p>${
          item.detail ? `<p>${item.detail}</p>` : ""
        }${item.note ? `<p class="muted">${item.note}</p>` : ""}</article>`
    )
    .join("")}</div>`;
}

/** Result block for the timeline. Without a start date it shows day numbers. Shared with the browser. */
export function timelineResult(species, plan, { fromKit = false } = {}) {
  const dates = plan.rows[0]?.start !== undefined;
  const span = (r) => `${shortDay(r.start)} to ${shortDay(r.end)}`;
  const fmt = (r) => (dates ? span(r) : `Day ${r.from} to ${r.to}`);
  const rows = plan.rows.map(
    (r) =>
      `<tr><th scope="row">${esc(r.name)}</th><td>${fmt(r)}</td><td>${r.days}</td><td>${tempText(r.c)}</td><td>${r.rh}%</td><td>${fanLine(r)}</td><td>${lightLine(r)}</td></tr>`
  );
  const h = plan.harvest;
  const when = dates ? span(h) : `day ${h.from} to day ${h.to}`;
  const cards = [
    ...plan.rows.map((r) => ({
      title: esc(r.name),
      when: fmt(r),
      detail: `${r.days} ${Number(r.days) === 1 ? "day" : "days"} · ${tempText(r.c)} · ${r.rh}%`,
      note: `${fanLine(r)} · ${lightLine(r)}`,
    })),
    {
      kicker: "Harvest",
      title: "Expected harvest",
      when,
      note: "Pick each cluster when it is ready.",
    },
  ];
  return `<p class="tool-summary"><strong>${esc(species.name)}: about ${plan.total} days${fromKit ? " from a colonized kit" : ""}.</strong> First harvest window: ${when}.</p>
${stackCards(cards)}
${table(`${esc(species.name)} grow timeline`, ["Stage", dates ? "Dates" : "Days", "Length (days)", "Temperature", "Humidity", "Fresh air", "Light"], rows, { desktop: true })}
<p class="muted">Numbers from the free <a href="/profiles/${species.id}">${esc(species.name)} grow profile</a>. Mushrooms run on their own clock, so move to the next stage when you see the signs, not only when the date comes.</p>`;
}

const SAYS = {
  below: `below the ${REFERENCE_ACH.low} to ${REFERENCE_ACH.high} air changes an hour that oyster growing rooms are run at`,
  within: `within the ${REFERENCE_ACH.low} to ${REFERENCE_ACH.high} air changes an hour that oyster growing rooms are run at`,
  above: `above the ${REFERENCE_ACH.low} to ${REFERENCE_ACH.high} air changes an hour that oyster growing rooms are run at`,
};

/** Result block for the planner. Shared with the browser. */
export function airResult(species, stage, liters, air) {
  if (!air) return `<p class="tool-summary">Enter your chamber size and fan flow to see your air changes.</p>`;
  const growing = stage.id === "pinning" || stage.id === "fruiting";
  const verdict = compareAch(air.perHour);
  const advice = !growing
    ? `<p>During ${esc(stage.name.toLowerCase())} the block needs little fresh air, so a low number is fine here.</p>`
    : verdict === "below"
      ? `<p>To reach ${REFERENCE_ACH.low} an hour with this fan and cycle, run it about ${air.runFor(REFERENCE_ACH.low)} s each time, or run it more often. Watch for long stems and small caps.</p>`
      : verdict === "above"
        ? `<p>More air than that dries the surface faster. Watch for dry or cracked caps, and raise misting or humidity before cutting the air.</p>`
        : `<p>That is a good starting point. Let the mushrooms tell you the rest: long stems mean more air, dry caps mean more humidity.</p>`;
  return `<dl class="tool-stats">
<div><dt>Chamber volume</dt><dd>${round(liters, 1)} L</dd></div>
<div><dt>Air changes per hour</dt><dd>${round(air.perHour, 1)}</dd></div>
<div><dt>Air changes per fan run</dt><dd>${round(air.perRun, 2)}</dd></div>
<div><dt>Fan on</dt><dd>${round(air.dutyPercent, 1)}% of the time</dd></div>
<div><dt>Humidity target</dt><dd>${stage.rh}%</dd></div>
<div><dt>Profile fan cycle</dt><dd>${stage.fan.run} s every ${stage.fan.every} min</dd></div>
</dl>
<p class="tool-summary"><strong>${round(air.perHour, 1)} air changes an hour</strong>${growing ? `, ${SAYS[compareAch(air.perHour)]}` : ""}. ${esc(species.name)} ${esc(stage.name.toLowerCase())} runs at ${stage.rh}% humidity and ${tempText(stage.c)} in its <a href="/profiles/${species.id}">profile</a>.</p>
${advice}`;
}


/** Result block for the substrate calculator. `species` is the tool species list, for profile links. Shared with the browser. */
export function substrateResult(plan, species = []) {
  if (!plan) return `<p class="tool-summary">Enter a container size or a target weight to see your amounts.</p>`;
  const sub = plan.substrate;
  const g = (n) => gramsText(n);
  const rows = plan.dry.map(
    (d) => `<tr><th scope="row">${esc(d.name)}</th><td>${g(d.g)}${d.liters ? `, about ${d.liters.toFixed(1)} L` : ""}</td><td>${d.wet ? "Wet, as collected" : "Dry, as bought"}</td></tr>`
  );
  const notes = [
    ...plan.dry.map((d) => ({ title: esc(d.name), when: `${g(d.g)}${d.liters ? `, about ${d.liters.toFixed(1)} L` : ""}`, note: d.wet ? "Wet, as collected" : "Dry, as bought" })),
    { title: "Gypsum", when: plan.gypsum > 0 ? g(plan.gypsum) : "None", note: plan.gypsum > 0 ? "Dry" : "Not used in this recipe" },
    { title: "Water to field capacity", when: waterText(plan.water), note: plan.water > 0 ? "Hold back about a tenth, then squeeze test" : "Add none" },
    { title: "Grain spawn", when: g(plan.spawn), note: `${plan.spawnPercent}% of the wet substrate` },
  ];
  rows.push(`<tr><th scope="row">Gypsum</th><td>${plan.gypsum > 0 ? g(plan.gypsum) : "None"}</td><td>${plan.gypsum > 0 ? "Dry" : "Not used in this recipe"}</td></tr>`);
  rows.push(`<tr><th scope="row">Water to field capacity</th><td>${waterText(plan.water)}</td><td>${plan.water > 0 ? "Hold back about a tenth, then squeeze test" : "Add none"}</td></tr>`);
  rows.push(`<tr><th scope="row">Grain spawn</th><td>${g(plan.spawn)}</td><td>${plan.spawnPercent}% of the wet substrate</td></tr>`);
  const names = new Map(species.map((s) => [s.id, s.name]));
  const links = sub.species.filter((id) => names.has(id)).map((id) => `<a href="/profiles/${id}">${esc(names.get(id))}</a>`);
  const range = sub.spawn.low === sub.spawn.high ? `${sub.spawn.low}%` : `${sub.spawn.low} to ${sub.spawn.high}%`;
  return `<p class="tool-summary"><strong>${esc(sub.short)}: ${g(plan.wet)} of wet substrate plus ${g(plan.spawn)} of spawn, ${g(plan.total)} in all.</strong></p>
${stackCards(notes)}
${table(`${esc(sub.short)} amounts`, ["Ingredient", "Amount", "Notes"], rows, { desktop: true })}
<p>${esc(sub.prep)} ${esc(sub.note)} Common spawn rate for this substrate: ${range}.</p>
${links.length ? `<p>Grow profiles that use it: ${links.join(", ")}.</p>` : ""}
<p class="muted">Field capacity means a hard squeeze gives a few drops, not a stream. Weights are scaled from the published recipes in the sources below.</p>`;
}

function choice(name, item) {
  const hint = item.hint ? `<span class="muted">${esc(item.hint)}</span>` : "";
  return `<label class="dx-choice"><input type="radio" name="${esc(name)}" value="${esc(item.id)}"><span class="dx-choice-body"><strong>${esc(item.label)}</strong>${hint}</span></label>`;
}

/** Step 1 of the diagnoser, server rendered so the page works without script. JS reveals later steps. */
export function diagnoseFormHtml() {
  return `<form class="tool-form card dx-form" id="tool-form" data-tool="diagnose" novalidate>
  <p class="dx-progress muted" id="dx-progress">Step 1 of 3</p>
  <fieldset data-dx-step="stage">
    <legend>What stage is your grow in?</legend>
    <div class="dx-choices">${STAGES.map((s) => choice("stage", s)).join("")}</div>
  </fieldset>
  <fieldset data-dx-step="see" hidden>
    <legend>What do you see or smell?</legend>
    <div class="dx-choices" id="dx-see">${SYMPTOMS.map((s) => choice("see", s)).join("")}</div>
  </fieldset>
  <fieldset data-dx-step="check" hidden>
    <legend id="dx-check-legend">One more check</legend>
    <p class="muted dx-check-hint" id="dx-check-hint"></p>
    <div class="dx-choices" id="dx-check"></div>
  </fieldset>
  <div class="tool-actions dx-actions" id="dx-actions" hidden>
    <button type="button" class="button" id="dx-copy" hidden>Copy result link</button>
    <button type="button" class="button secondary" id="dx-back" hidden>Back</button>
    <button type="button" class="button secondary" id="dx-reset" hidden>Start over</button>
  </div>
</form>`;
}

export function diagnoseOverviewHtml() {
  const items = SYMPTOMS.map((s) => {
    const outcome = OUTCOMES[s.defaultOutcome];
    const urgency = URGENCY[outcome.urgency];
    return `<article class="dx-glance-item" data-urgency="${esc(urgency.id)}">
<p class="dx-badge">${esc(urgency.label)}</p>
<h3>${esc(s.label)}</h3>
<p>${esc(outcome.cause)}</p>
</article>`;
  });
  return `<div class="dx-glance">${items.join("")}</div>`;
}

export function diagnoseActionsHtml() {
  return `<div class="tool-actions dx-actions">
<button type="button" class="button" id="dx-copy">Copy result link</button>
<button type="button" class="button secondary" id="dx-back">Back</button>
<button type="button" class="button secondary" id="dx-reset">Start over</button>
</div>`;
}

export function diagnoseResultHtml(outcome) {
  if (!outcome) return diagnoseOverviewHtml();
  const urgency = URGENCY[outcome.urgency];
  const steps = outcome.steps.map((s) => `<li>${esc(s)}</li>`).join("");
  const links = outcome.links.map((l) => `<li><a href="${esc(l.href)}">${esc(l.label)}</a></li>`).join("");
  return `<article class="dx-result" data-urgency="${esc(urgency.id)}" tabindex="-1">
<p class="dx-badge">${esc(urgency.label)}</p>
<p class="tool-summary"><strong>${esc(outcome.cause)}</strong></p>
<h3>How to be sure</h3>
<p>${esc(outcome.sure)}</p>
<h3>Do this next</h3>
<ol>${steps}</ol>
<h3>Read more</h3>
<ul class="faq-links">${links}</ul>
</article>
${diagnoseActionsHtml()}`;
}

/** Symptom radios for a stage. Used by the browser when the visitor picks a stage. */
export function diagnoseSeeChoicesHtml(stageId) {
  return symptomsForStage(stageId)
    .map((s) => choice("see", s))
    .join("");
}

export function diagnoseCheckChoicesHtml(symptom) {
  if (!symptom?.check) return "";
  return symptom.check.options.map((o) => choice("check", { id: o.id, label: o.label, hint: "" })).join("");
}


function finderLinks(s) {
  const profile = `<a class="button" href="/profiles/${esc(s.id)}">${esc(s.name)} profile</a>`;
  const timeline = `<a class="button secondary" href="/tools/grow-timeline?species=${esc(s.id)}">Grow timeline</a>`;
  const substrate = s.hasSubstrate
    ? `<a class="button secondary" href="/tools/substrate-calculator">Substrate calculator</a>`
    : "";
  return `<p class="finder-links">${profile}${timeline}${substrate}</p>`;
}

function finderCard(row, index) {
  const s = row.species;
  const kicker = index === 0 ? `<p class="finder-kicker">#1 Best match</p>` : "";
  const also = row.alsoAs?.length ? `<p class="muted finder-alias">Also sold as ${esc(row.alsoAs.join(", "))}.</p>` : "";
  const vibe = s.summary ? `<p class="finder-vibe">${esc(s.summary)}</p>` : "";
  return `<article class="finder-card card">
<div class="finder-card-top">${kicker}<p class="finder-fit">${esc(row.fit)}</p></div>
<h3>${esc(s.name)}</h3>
<p class="muted">${esc(s.latin)}</p>
${also}
<p class="finder-why">${esc(row.why)}</p>
${vibe}
<dl class="tool-stats finder-stats">
<div><dt>Days to harvest</dt><dd>${s.days}</dd></div>
<div><dt>Fruiting temp</dt><dd>${esc(tempRangeText(s.fruitMinC, s.fruitMaxC))}</dd></div>
<div><dt>Humidity</dt><dd>${esc(rhRangeText(s.fruitRhMin, s.fruitRhMax))}</dd></div>
<div><dt>Difficulty</dt><dd>${esc(difficultyLabel(s.difficulty))}</dd></div>
</dl>
${finderLinks(s)}
</article>`;
}

/** Ranked picks plus a compact table of every public species. Shared with the browser HTML fallback. */
export function finderResult(ranked) {
  const top = ranked.top || ranked.ranked.slice(0, 3);
  const rest = ranked.ranked;
  const matchN = ranked.matches ?? rest.length;
  const rows = rest.map(
    (row) =>
      `<tr><th scope="row"><a href="/profiles/${esc(row.species.id)}">${esc(row.species.name)}</a></th><td>${row.species.days}</td><td>${esc(row.fit)}</td><td>${esc(row.why)}</td></tr>`
  );
  const rankTable = `<div class="table-wrap"><table class="finder-rank-table"><caption>All public culinary species, ranked for these choices</caption><thead><tr><th scope="col">Mushroom</th><th scope="col">Days</th><th scope="col">Fit</th><th scope="col">Why it fits</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
  return `<p class="tool-summary"><strong>${top.length} top picks</strong> · ${matchN} of ${rest.length} fit this room.</p>
<div class="finder-cards">${top.map((row, i) => finderCard(row, i)).join("")}</div>
<details class="finder-all">
<summary>Browse all ${rest.length} ranked species</summary>
${rankTable}
</details>`;
}
