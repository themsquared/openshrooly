/**
 * The free tools. Each page is server rendered with a worked example, so it reads fine without
 * JavaScript and crawlers see real numbers. js/tools.js takes over the form in the browser.
 */
import { airChanges, chamberLiters, flowLpm, REFERENCE_ACH, round, timeline } from "../../public/js/tool-math.js";
import { airResult, diagnoseFormHtml, diagnoseOverviewHtml, esc, finderResult, stackCards, substrateResult, table, timelineResult, yieldResult } from "../../public/js/tool-render.js";
import { SUBSTRATES, byIdSubstrate, containerWetGrams, substratePlan, batchWet, gramsText, waterText } from "../../public/js/substrate-math.js";
import { AIR_PRESETS, DATE_PRESETS, SUBSTRATE_PRESETS } from "../../public/js/tool-state.js";
import { DEFAULT_FILTERS, livePreviewText, rankSpecies, TEMP_BANDS } from "../../public/js/species-finder-math.js";
import {
  BE_EXPLAIN,
  DEFAULT_INPUTS as YIELD_DEFAULTS,
  POPULAR_SPECIES,
  SETUPS,
  SIZE_PRESETS,
  calculateYield,
  formatRangeLb,
  livePreviewText as yieldLivePreview,
} from "../../public/js/yield-calculator-math.js";
import { link, toolSpecies } from "../guides/data.js";

export const TOOLS_UPDATED = "2026-12-23";
export const SPECIES = toolSpecies();
const byId = (id) => SPECIES.find((s) => s.id === id);

const UCANR = "https://ucanr.edu/sites/default/files/2012-05/144772.pdf";
const SARE = "https://projects.sare.org/media/pdf/F/u/n/FungiAlly_Oyster_booklet_Final-1.pdf";
export const TOOL_SOURCES = [
  ["UC Agriculture and Natural Resources, Cultivating Mushrooms on Small Family Farms", UCANR],
  ["SARE and FungiAlly, Growing Oyster Mushrooms", SARE],
];


function speciesSelect(id, selected) {
  return `<select id="${id}" name="species">${SPECIES.map((s) => `<option value="${s.id}"${s.id === selected ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select>`;
}

function pills(name, legend, options, selected) {
  return `<fieldset class="finder-pills"><legend>${esc(legend)}</legend>${options
    .map(
      ([value, label]) =>
        `<label class="finder-pill"><input type="radio" name="${name}" value="${esc(value)}"${value === selected ? " checked" : ""}> ${esc(label)}</label>`
    )
    .join("")}</fieldset>`;
}

function presetButtons(presets, attr, legend) {
  return `<fieldset class="finder-pills tool-presets"><legend>${esc(legend)}</legend>${presets
    .map((p) => `<button type="button" class="finder-pill tool-preset" ${attr}="${esc(p.id)}">${esc(p.label)}</button>`)
    .join("")}</fieldset>`;
}

/* ---------- grow timeline ---------- */

const exampleSpecies = byId("pearl-oyster");
const examplePlan = timeline(exampleSpecies);

const allTotals = SPECIES.map((s) => [s, timeline(s).total]).sort((a, b) => a[1] - b[1]);

const growTimeline = {
  slug: "grow-timeline",
  script: "/js/tools.js",
  title: "Mushroom grow timeline calculator: dates for every stage",
  h1: "Mushroom grow timeline calculator",
  short: "Grow timeline",
  sub: "Start date in. Harvest dates on your calendar.",
  best: "Best for: kits and first blocks.",
  description: "Pick a mushroom and a start date to get the date each stage begins, its temperature, humidity, and light, and your harvest window. Add it to your calendar.",
  lede: "Pick a mushroom and a start date. Get every stage on the calendar, plus a file for your phone.",
  answer: `Pick a mushroom and the day you start, and this calculator lists the date each stage begins, the temperature, humidity, fresh air, and light to use, and your first harvest window. Totals run from ${allTotals[0][1]} days for ${allTotals[0][0].name.toLowerCase()} to ${allTotals[allTotals.length - 1][1]} days for ${allTotals[allTotals.length - 1][0].name.toLowerCase()}. You can save every stage to your calendar as an .ics file.`,
  form: () => `<form class="tool-form card" id="tool-form" data-tool="grow-timeline" novalidate>
  <label for="tl-species">Mushroom</label>
  ${speciesSelect("tl-species", exampleSpecies.id)}
  <label for="tl-start">Start date</label>
  <input id="tl-start" name="start" type="date" required>
  ${presetButtons(DATE_PRESETS, "data-date-preset", "Jump to")}
  ${pills("from", "Starting from", [["spawn", "Fresh block"], ["kit", "Colonized kit"]], "spawn")}
  <div class="tool-actions"><button type="submit" class="button">Show my dates</button><button type="button" class="button secondary" id="tl-ics" disabled>Add to calendar (.ics)</button><button type="button" class="button secondary" id="tool-copy">Copy link</button></div>
</form>`,
  result: () => timelineResult(exampleSpecies, examplePlan),
  sections: [
    {
      h2: "How does the grow timeline calculator work?",
      html: `<p>Each free grow profile lists its stages and how many days each one lasts. The calculator adds those days to your start date. Day 1 is the day you start. For most species the stages are colonization, pinning, and fruiting. ${link("shiitake")} adds browning and a cold shock, which is why it takes longer than the rest.</p>
<p>The fruiting stage is your first harvest window. Pick each cluster when it is ready, which is often before the stage ends.</p>`,
    },
    {
      h2: "What if my kit is already colonized?",
      html: `<p>Choose "A fully colonized kit or block". The calculator skips colonization and starts at pinning. Most store bought kits arrive fully colonized, so pins usually show within a week or two of opening them in good conditions. A pre browned ${link("shiitake")} block also skips browning and starts at the cold shock.</p>`,
    },
    {
      h2: "How long does each mushroom take to grow?",
      html: `${table(
        "Days from the start of colonization to the end of the first harvest",
        ["Mushroom", "Total days"],
        allTotals.map(([s, total]) => `<tr><th scope="row">${link(s.id)}</th><td>${total}</td></tr>`)
      )}
<p>See <a href="/guides/how-long-to-grow-mushrooms">how long mushrooms take to grow</a> for each stage, and the time from a kit.</p>`,
    },
    {
      h2: "Can a chamber follow these stages for me?",
      html: `<p>Yes, if you grow in a Shrooly running OpenShrooly. Load the same free profile on the chamber and it steps through each stage on these days.</p>`,
    },
    {
      h2: "Why might my dates be different?",
      html: `<p>Colonization speed depends on temperature, how much spawn went into the block, and the strain. A cool room can add a week or more. Pins need humidity, fresh air, and light at the same time, and they stall without them. If nothing has happened by the end of a stage, read <a href="/guides/mushroom-grow-kit-not-growing">grow kit not growing</a> or <a href="/guides/mushrooms-not-pinning">mushrooms not pinning</a>.</p>
<p>To check the temperature and humidity your mushroom wants at each stage, use the <a href="/grow">mushroom growing temperature and humidity chart</a>. If you mix your own substrate, scale a recipe first with the <a href="/tools/substrate-calculator">mushroom substrate calculator</a>.</p>`,
    },
    {
      h2: "How do I add the dates to my calendar?",
      html: `<p>Press "Add to calendar". Your browser saves an .ics file with one all day event per stage. Open it with Google Calendar, Apple Calendar, or Outlook to import the events. Each event lists that stage's temperature, humidity, fresh air, and light.</p>`,
    },
  ],
  faq: [
    { q: "How long does it take to grow mushrooms at home?", a: `From the start of colonization to the end of the first harvest, the free profiles run from ${allTotals[0][1]} days for ${allTotals[0][0].name.toLowerCase()} to ${allTotals[allTotals.length - 1][1]} days for ${allTotals[allTotals.length - 1][0].name.toLowerCase()}. Most oysters finish in under five weeks.` },
    { q: "Does the calculator work for a grow kit?", a: "Yes. Choose a fully colonized kit or block and the timeline starts at pinning instead of colonization." },
    { q: "Can I save the timeline to my calendar?", a: "Yes. The Add to calendar button downloads an .ics file with one all day event per stage, which Google Calendar, Apple Calendar, and Outlook can import." },
    { q: "Where do the numbers come from?", a: "From the free Shroom Labs grow profiles, the same stage lengths, temperatures, humidity, fan cycles, and light hours shown on each species page." },
  ],
  related: [
    ["How long does it take to grow mushrooms?", "/guides/how-long-to-grow-mushrooms"],
    ["Mushroom growing temperature and humidity chart", "/grow"],
    ["Mushroom substrate calculator", "/tools/substrate-calculator"],
    ["Fresh air and humidity planner", "/tools/fresh-air-planner"],
    ["Mushroom grow kit not growing", "/guides/mushroom-grow-kit-not-growing"],
    ["Mushroom symptom diagnoser", "/tools/diagnose"],
    ["Species finder", "/tools/species-finder"],
    ["Yield calculator", "/tools/yield-calculator"],
    ["All free grow tools", "/tools"],
  ],
};

/* ---------- fresh air planner ---------- */

const EX = { l: 40, w: 30, h: 30, unit: "cm", flow: 5, flowUnit: "cfm" };
const exFruit = exampleSpecies.stages.find((s) => s.id === "fruiting");
const exLiters = chamberLiters(EX.l, EX.w, EX.h, EX.unit);
const exAir = airChanges({ liters: exLiters, lpm: flowLpm(EX.flow, EX.flowUnit), runS: exFruit.fan.run, everyMin: exFruit.fan.every });

const pearlStage = (id) => exampleSpecies.stages.find((s) => s.id === id);
const pearlCol = pearlStage("colonization");
const pearlPin = pearlStage("pinning");
const pearlFruit = exFruit;
const minutesPerHour = (fan) => round((fan.run * 60) / fan.every / 60, 1);
const twoMin = airChanges({ liters: exLiters, lpm: flowLpm(EX.flow, EX.flowUnit), runS: 120, everyMin: 60 });
const fourMin = airChanges({ liters: exLiters, lpm: flowLpm(EX.flow, EX.flowUnit), runS: 240, everyMin: 60 });

const freshAir = {
  slug: "fresh-air-planner",
  script: "/js/tools.js",
  title: "Mushroom fresh air calculator: air changes per hour for your chamber",
  h1: "Mushroom fresh air and humidity planner",
  short: "Fresh air planner",
  sub: "Chamber size plus fan flow, in air changes.",
  best: "Best for: monotubs, tents, and smart chambers.",
  description: "Enter your grow chamber size and fan flow to get air changes per hour, next to the humidity and fan cycle your mushroom needs. Works in cm or inches.",
  lede: "Enter your chamber and fan. See air changes per hour next to the humidity your mushroom wants.",
  answer: `Enter your chamber size and fan flow, and this planner works out how many times an hour your fan replaces the air in the chamber, next to the humidity and fan cycle your mushroom's profile uses. Oyster growing rooms are commonly run at about ${REFERENCE_ACH.low} to ${REFERENCE_ACH.high} fresh air changes an hour while fruiting, so you get a number to compare against.`,
  form: () => `<form class="tool-form card" id="tool-form" data-tool="fresh-air-planner" novalidate>
  ${presetButtons(AIR_PRESETS, "data-air-preset", "Chamber")}
  <div class="tool-grid">
    <div><label for="fa-species">Mushroom</label>${speciesSelect("fa-species", exampleSpecies.id)}</div>
    <div><label for="fa-stage">Stage</label><select id="fa-stage" name="stage">${exampleSpecies.stages
      .map((s) => `<option value="${s.id}"${s.id === "fruiting" ? " selected" : ""}>${esc(s.name)}</option>`)
      .join("")}</select></div>
  </div>
  <fieldset class="tool-dims"><legend>Chamber inside size</legend>
    <div class="tool-grid three">
      <div><label for="fa-l">Length</label><input id="fa-l" name="l" type="number" inputmode="decimal" min="0" step="any" value="${EX.l}"></div>
      <div><label for="fa-w">Width</label><input id="fa-w" name="w" type="number" inputmode="decimal" min="0" step="any" value="${EX.w}"></div>
      <div><label for="fa-h">Height</label><input id="fa-h" name="h" type="number" inputmode="decimal" min="0" step="any" value="${EX.h}"></div>
    </div>
    ${pills("unit", "Size units", [["cm", "cm"], ["in", "inches"]], EX.unit)}
  </fieldset>
  <div class="tool-grid">
    <div><label for="fa-flow">Fan flow</label><input id="fa-flow" name="flow" type="number" inputmode="decimal" min="0" step="any" value="${EX.flow}"></div>
    <div><label for="fa-flow-unit">Flow units</label><select id="fa-flow-unit" name="flowUnit"><option value="cfm" selected>CFM</option><option value="m3h">m³/h</option><option value="lpm">L/min</option></select></div>
  </div>
  <div class="tool-grid">
    <div><label for="fa-run">Fan on (seconds)</label><input id="fa-run" name="run" type="number" inputmode="numeric" min="0" step="1" value="${exFruit.fan.run}"></div>
    <div><label for="fa-every">Every (minutes)</label><input id="fa-every" name="every" type="number" inputmode="numeric" min="0" step="1" value="${exFruit.fan.every}"></div>
  </div>
  <div class="tool-actions"><button type="button" class="button secondary" id="tool-copy">Copy link</button></div>
  <p class="muted tool-note">Fan cycle fills in from the profile. Use the flow on your fan's label.</p>
</form>`,
  result: () => airResult(exampleSpecies, exFruit, exLiters, exAir),
  sections: [
    {
      h2: "How do you work out air changes per hour?",
      html: `<p>One air change moves as much air as the chamber holds. Multiply the fan's flow by the share of each hour it runs, then divide by the chamber volume.</p>
<p class="formula">Air changes per hour = fan flow per hour × (seconds on ÷ seconds in each cycle) ÷ chamber volume</p>
<p>Worked example: a ${EX.l} × ${EX.w} × ${EX.h} cm chamber holds ${round(exLiters, 0)} L. A fan rated at ${EX.flow} CFM moves ${round(flowLpm(EX.flow, EX.flowUnit), 0)} L a minute. Running ${exFruit.fan.run} s every ${exFruit.fan.every} min, the ${link("pearl-oyster")} fruiting cycle, it moves ${round(exAir.perRunLiters, 0)} L per run, about ${round(exAir.perHour, 1)} air changes an hour.</p>
<p>A fan rarely moves its full rated flow once it pushes through a filter or a small vent, and air does not mix perfectly, so treat the result as the most fresh air you could be getting.</p>`,
    },
    {
      h2: "How many air changes an hour do mushrooms need?",
      html: `<p>The University of California grower guide lists ${REFERENCE_ACH.low} fresh air exchanges an hour while oyster pins form and ${REFERENCE_ACH.low} to ${REFERENCE_ACH.high} an hour while they crop, with carbon dioxide under 600 ppm, and none during spawn run (<a href="${UCANR}" rel="nofollow noopener">UC ANR</a>). A SARE funded oyster guide says to keep carbon dioxide under 800 ppm and to replace all the air at least every 10 minutes in a fruiting room, and that above about 1,200 ppm oysters may not fruit at all (<a href="${SARE}" rel="nofollow noopener">SARE and FungiAlly</a>).</p>
<p>Those numbers are for rooms full of blocks. A small chamber with one block makes far less carbon dioxide, so it can do well with fewer changes. Use the reference as a starting point and let the mushrooms tell you the rest: long stems and small caps mean more air, dry or cracked caps mean more humidity.</p>`,
    },
    {
      h2: "Is 2 minutes of fresh air an hour enough for oyster mushrooms?",
      html: `<p>It depends on your fan and chamber, because what counts is how many times an hour the air is replaced, not the minutes. Two minutes an hour is low next to the profiles. As a yardstick, the ${link("pearl-oyster")} profile runs its fan ${minutesPerHour(pearlPin.fan)} minutes an hour while pinning and ${minutesPerHour(pearlFruit.fan)} minutes an hour while fruiting, and about ${round((pearlCol.fan.run * 60) / pearlCol.fan.every, 0)} seconds an hour during spawn run.</p>
<p>In the worked example above, a ${EX.flow} CFM fan in a ${round(exLiters, 0)} L chamber changes the air ${round(twoMin.perHour, 1)} times an hour at 2 minutes an hour, and ${round(fourMin.perHour, 1)} times at 4 minutes an hour. The UC guide's range for cropping oysters is ${REFERENCE_ACH.low} to ${REFERENCE_ACH.high}. A bigger or more powerful fan hits it with fewer minutes. A small fan or a filter on the intake needs more. Check your own numbers above, then watch the mushrooms: long stems and small caps mean add air.</p>`,
    },
    {
      h2: "Does more fresh air lower humidity?",
      html: `<p>Yes. Fresh air from a room is almost always drier than the air in a fruiting chamber, so every air change pulls humidity down for a while. That is why the profiles run the fan in short bursts and give humidity time to recover. If more air leaves caps dry, mist more often or add a humidifier instead of cutting the air. Read <a href="/guides/humidity-and-fresh-air">how much humidity and fresh air mushrooms need</a> for the signs of each.</p>
<p>Sizing a Martha tent? <a href="https://hyphaapp.com/blog/martha-tent-setup">Hypha's Martha tent setup guide</a> covers the humidifier, fan and sensor side.</p>`,
    },
    {
      h2: "What humidity and fan cycle does each mushroom use?",
      html: table(
        "Fruiting humidity and fan cycle from each profile",
        ["Mushroom", "Fruiting humidity", "Fan cycle"],
        SPECIES.map((s) => {
          const f = s.stages.find((x) => x.id === "fruiting");
          return `<tr><th scope="row">${link(s.id)}</th><td>${f.rh}%</td><td>${f.fan.run} s every ${f.fan.every} min</td></tr>`;
        })
      ),
    },
  ],
  faq: [
    { q: "How do you calculate air changes per hour for a grow chamber?", a: "Multiply the fan flow per hour by the share of time the fan runs, then divide by the chamber volume. One air change moves as much air as the chamber holds." },
    { q: "How many fresh air changes do oyster mushrooms need?", a: `A University of California grower guide lists ${REFERENCE_ACH.low} an hour while pins form and ${REFERENCE_ACH.low} to ${REFERENCE_ACH.high} an hour while fruiting, with carbon dioxide under 600 ppm.` },
    { q: "Is 2 minutes of fresh air an hour enough for oyster mushrooms?", a: `It depends on your fan and chamber, not the minutes alone. The pearl oyster profile runs its fan ${minutesPerHour(pearlPin.fan)} minutes an hour while pinning and ${minutesPerHour(pearlFruit.fan)} minutes an hour while fruiting. What matters is air changes per hour, which depends on your fan flow and chamber size. The UC guide lists ${REFERENCE_ACH.low} to ${REFERENCE_ACH.high} an hour for cropping oysters.` },
    { q: "Does fresh air lower humidity in a mushroom chamber?", a: "Yes. Room air is drier than fruiting air, so each air change lowers humidity for a while. Short fan bursts give humidity time to recover." },
    { q: "What are signs of too little fresh air?", a: "Long stems, small caps, and oyster clusters that look like coral or trumpets. More fresh air fixes it." },
  ],
  related: [
    ["How much humidity and fresh air do mushrooms need?", "/guides/humidity-and-fresh-air"],
    ["Leggy mushroom stems", "/guides/leggy-mushroom-stems"],
    ["Grow timeline calculator", "/tools/grow-timeline"],
    ["Mushroom grow kit not growing", "/guides/mushroom-grow-kit-not-growing"],
    ["Mushroom symptom diagnoser", "/tools/diagnose"],
    ["Species finder", "/tools/species-finder"],
    ["Yield calculator", "/tools/yield-calculator"],
  ],
};


/* ---------- substrate calculator ---------- */

export const SUBSTRATE_SOURCES = {
  "cvg-rhizo": ["Rhizo Funga, The best CVG recipe", "https://rhizofunga.com/blogs/mushroom-teks-recipes/best-cvg-recipe"],
  "cvg-ez": ["EZMushroom, Coco coir (CVG) substrate recipe", "https://ezmushroom.com/grow/coco-coir-cvg-substrate-recipe/"],
  freshcap: ["FreshCap Mushrooms, Growing mushrooms on soy hulls (the Master's Mix)", "https://freshcap.com/blogs/growing/growing-mushrooms-on-soy-hulls-the-masters-mix"],
  pennstate: ["Penn State Department of Plant Pathology, Specialty mushroom production technology", "https://plantpath.psu.edu/about/facilities/mushroom/resources/specialty-mushrooms/production-technology"],
  "ucanr-sawdust": ["UC Agriculture and Natural Resources, Sawdust and straw as substrate", "https://ucanr.edu/sites/default/files/2011-06/111961.pdf"],
  ufifas: ["University of Florida IFAS Extension, D.I.Y. FunGuide: Grow your own oyster mushrooms at home (SS662)", "https://doi.org/10.32473/edis-ss662-2018"],
  grocycle: ["GroCycle, Growing mushrooms in coffee grounds", "https://grocycle.com/growing-mushrooms-in-coffee-grounds/"],
};

const exSub = byIdSubstrate("cvg");
const exPlan = substratePlan(exSub, batchWet(exSub), exSub.spawn.default);
const recipeShare = (s) => {
  const total = batchWet(s);
  const dry = s.dry.map((d) => `${Math.round((d.g / total) * 100)}% ${d.name.toLowerCase()}`).join(", ");
  const extra = `${s.gypsum ? `, ${Math.round((s.gypsum / total) * 100)}% gypsum` : ""}${s.water ? `, ${Math.round((s.water / total) * 100)}% water` : ""}`;
  const spawn = s.spawn.low === s.spawn.high ? `${s.spawn.low}%` : `${s.spawn.low} to ${s.spawn.high}%`;
  return { dry: `${dry}${extra}`, spawn };
};
const recipeRows = SUBSTRATES.map((s) => {
  const share = recipeShare(s);
  return `<tr><th scope="row">${esc(s.short)}</th><td>${share.dry}</td><td>${share.spawn}</td><td>${s.species.map((id) => link(id)).join(", ")}</td></tr>`;
});
const recipeCardItems = SUBSTRATES.map((s) => {
  const share = recipeShare(s);
  return { title: esc(s.short), when: share.dry, detail: `Spawn ${share.spawn}`, note: s.species.map((id) => link(id)).join(", ") };
});

const substrateCalc = {
  slug: "substrate-calculator",
  script: "/js/tools.js",
  sources: SUBSTRATE_SOURCES,
  title: "Free mushroom substrate calculator: CVG, Master's Mix, sawdust, straw",
  h1: "Mushroom substrate and spawn calculator",
  short: "Substrate calculator",
  sub: "Scale coir, water, and spawn to your tub.",
  best: "Best for: CVG, Master's Mix, and straw.",
  description: "Free mushroom substrate and CVG calculator. Enter a tub size or wet weight and get ingredients, water to field capacity, gypsum, and spawn for any recipe.",
  lede: "Pick a recipe and a tub size. Get every ingredient, the water, and the spawn to mix in.",
  answer: `This free mushroom substrate calculator, including a CVG calculator, scales a published recipe to your batch. Pick a substrate, enter your container size or the wet weight you want, and set a spawn rate. It lists each dry ingredient, the water to reach field capacity, the gypsum, and the grain spawn to mix in. One standard CVG batch, a 650 g coir brick, makes about ${gramsText(batchWet(exSub))} of wet substrate.`,
  form: () => `<form class="tool-form card" id="tool-form" data-tool="substrate-calculator" novalidate>
  <label for="sc-sub">Substrate</label>
  <select id="sc-sub" name="substrate">${SUBSTRATES.map((s) => `<option value="${s.id}"${s.id === exSub.id ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select>
  ${presetButtons(SUBSTRATE_PRESETS, "data-sub-preset", "Common batches")}
  ${pills("by", "Size by", [["weight", "Wet weight"], ["container", "Tub size"]], "weight")}
  <div class="tool-grid" data-by="weight">
    <div><label for="sc-wet">Wet substrate weight</label><input id="sc-wet" name="wet" type="number" inputmode="decimal" min="0" step="any" value="${(batchWet(exSub) / 1000).toFixed(2)}"></div>
    <div>${pills("wetUnit", "Weight units", [["kg", "kg"], ["lb", "lb"]], "kg")}</div>
  </div>
  <div class="tool-grid three" data-by="container" hidden>
    <div><label for="sc-vol">Container size</label><input id="sc-vol" name="vol" type="number" inputmode="decimal" min="0" step="any" value="60"></div>
    <div><label for="sc-vol-unit">Units</label><select id="sc-vol-unit" name="volUnit"><option value="l" selected>liters</option><option value="qt">quarts</option><option value="gal">gallons</option></select></div>
    <div><label for="sc-fill">Fill to (%)</label><input id="sc-fill" name="fill" type="number" inputmode="numeric" min="1" max="100" step="1" value="25"></div>
  </div>
  <label for="sc-spawn">Spawn rate (% of wet substrate)</label>
  <input id="sc-spawn" name="spawn" type="number" inputmode="decimal" min="0" max="100" step="any" value="${exSub.spawn.default}">
  <div class="tool-actions"><button type="button" class="button" id="sc-copy-recipe">Copy recipe</button><button type="button" class="button secondary" id="tool-copy">Copy link</button></div>
  <p class="muted tool-note">A monotub is usually filled 10 to 13 cm (4 to 5 in) deep, about a quarter of a 60 L tub. Weigh your first batch.</p>
</form>`,
  result: () => substrateResult(exPlan, SPECIES),
  app: { applicationCategory: "LifestyleApplication", operatingSystem: "Any device with a web browser" },
  howto: {
    name: "How to use the mushroom substrate calculator",
    description: "Scale a published substrate recipe to your tub or batch weight.",
    steps: [
      "Pick your substrate: CVG, Master's Mix, hardwood sawdust, straw, or coffee grounds.",
      "Choose how to size the batch: a target wet weight, or the size of your container and how full to fill it.",
      "Set the spawn rate. The default for each substrate follows published guides.",
      "Weigh each ingredient on the list, add the water a little at a time until a hard squeeze gives a few drops, then mix in the spawn.",
    ],
  },
  sections: [
    {
      h2: "How does the substrate calculator work?",
      html: `<p>Each substrate starts from one published batch, listed in the sources. The calculator scales every ingredient by the same factor so the batch weighs what you asked for when wet. Spawn is added on top as a percent of the wet substrate weight.</p>
${stackCards(recipeCardItems)}
${table("Recipes by share of the wet batch weight", ["Substrate", "Recipe", "Spawn rate", "Grow profiles"], recipeRows, { desktop: true })}`,
    },
    {
      h2: "CVG calculator: how much do I need for a 60 L monotub?",
      html: (() => {
        const wet = containerWetGrams(60, "l", 25, exSub);
        const plan = substratePlan(exSub, wet, exSub.spawn.default);
        const coir = plan.dry.find((d) => d.id === "coir");
        const verm = plan.dry.find((d) => d.id === "vermiculite");
        return `<p>A 60 L tub filled a quarter of the way holds about ${gramsText(wet)} of wet CVG. At the ${exSub.spawn.default}% default spawn rate that is ${gramsText(plan.spawn)} of grain spawn. The dry mix is ${gramsText(coir.g)} of coco coir and ${verm.liters.toFixed(1)} L of vermiculite, with ${gramsText(plan.gypsum)} of gypsum and about ${waterText(plan.water)} of water. Choose "Container or tub size" above to try your own tub, then weigh your first batch to check it.</p>`;
      })(),
    },
    {
      h2: "What is field capacity?",
      html: `<p>Field capacity is as much water as the substrate can hold without free water pooling. Squeeze a handful hard: a few drops should come out, not a stream. Too wet is the most common cause of slow colonization and bacterial blotch, so add the last of the water slowly. Supplemented sawdust and Master's Mix sit near 60% moisture and drained straw near 65%.</p>`,
    },
    {
      h2: "Which substrate should I use?",
      html: `<p>For oysters, straw and coffee grounds are cheap and need only pasteurizing. Master's Mix and supplemented sawdust give bigger harvests of wood lovers like ${link("lions-mane")}, ${link("shiitake")}, and ${link("chestnut")}, but they must be pressure sterilized, which needs a pressure cooker and clean work. CVG is easy to pasteurize in a bucket and is the usual monotub bulk substrate.</p>`,
    },
    {
      h2: "How much spawn should I use?",
      html: `<p>Extension guides give 5 to 10% of the wet weight for straw and sawdust. Home growers often use 10 to 20% in CVG and Master's Mix. More spawn colonizes faster and leaves less time for mold, at a higher cost. GroCycle uses 10% of the coffee weight for coffee grounds.</p>`,
    },
  ],
  faq: [
    { q: "What is field capacity for mushroom substrate?", a: "It is as much water as the substrate can hold without free water pooling. Squeeze a handful hard: a few drops should come out, not a stream. Supplemented sawdust and Master's Mix sit near 60% moisture and drained straw near 65%." },
    { q: "How do I use a CVG calculator?", a: "Choose CVG, then enter the wet weight you want or your tub size and how full to fill it. The calculator scales the standard 650 g coir brick recipe and lists the coir, vermiculite, gypsum, water, and spawn." },
    { q: "How much water do I add to CVG?", a: `The common batch is one 650 g coir brick, about 2 quarts (1.9 L) of vermiculite, 1 cup of gypsum, and about 4.25 L of boiling water. Hold some water back and finish with the squeeze test.` },
    { q: "What is the Master's Mix ratio?", a: "Equal dry weights of hardwood sawdust and soybean hulls, hydrated to about 60% moisture. For a 2.3 kg (5 lb) block that is 453 g of each and 1.4 L of water, then 2.5 hours at 15 PSI." },
    { q: "What spawn rate should I use for straw?", a: "University of Florida IFAS Extension gives 5 to 10% of the drained wet straw weight. 10% colonizes faster." },
    { q: "Do I need gypsum?", a: "CVG recipes use about 1 cup per 650 g brick and supplemented sawdust uses about 1%. Straw and coffee grounds do not need it, and Master's Mix works without it." },
    { q: "Can I pasteurize Master's Mix or bran?", a: "No. Soy hulls and bran are rich enough that molds win unless the substrate is pressure sterilized. Pasteurize only straw, CVG, and fresh coffee grounds." },
  ],
  related: [
    ["Grow timeline calculator", "/tools/grow-timeline"],
    ["Fresh air and humidity planner", "/tools/fresh-air-planner"],
    ["Mushroom growing temperature and humidity chart", "/grow"],
    ["Mushroom symptom diagnoser", "/tools/diagnose"],
    ["Species finder", "/tools/species-finder"],
    ["Yield calculator", "/tools/yield-calculator"],
    ["All free grow tools", "/tools"],
  ],
};

/* ---------- species finder ---------- */

const finderByDays = [...SPECIES].sort((a, b) => a.days - b.days || a.name.localeCompare(b.name));
const finderFast = finderByDays[0];
const finderSlow = finderByDays[finderByDays.length - 1];
const finderBeginner = SPECIES.filter((s) => s.difficulty === "beginner");
const finderExample = rankSpecies(SPECIES, DEFAULT_FILTERS);
const radio = (name, value, label, selected) =>
  `<label class="finder-pill"><input type="radio" name="${name}" value="${value}"${value === selected ? " checked" : ""}> ${label}</label>`;

const speciesFinder = {
  slug: "species-finder",
  script: "/js/tools.js",
  split: true,
  title: "What mushroom should I grow? Species finder for your room",
  h1: "What mushroom should I grow?",
  short: "Species finder",
  sub: "Rank a mushroom for your room.",
  best: "Best for: picking a first grow.",
  description: "Pick your room temperature, experience, setup, and goal to rank public culinary mushroom species from Shroom Labs grow profiles.",
  lede: `Tap your room, experience, and setup. We rank ${SPECIES.length} public culinary mushrooms for you.`,
  answer: `Answer four questions and this finder ranks ${SPECIES.length} public culinary grow profiles for your room, experience, setup, and goal. ${finderFast.name} is the fastest here at about ${finderFast.days} days. ${finderSlow.name} is the longest at about ${finderSlow.days} days. ${finderBeginner.length} species are tagged as a first grow.`,
  form: () => `<a class="finder-live" id="sf-live" href="#tool-result">${esc(livePreviewText(finderExample))}</a>
<form class="tool-form card finder-form" id="tool-form" data-tool="species-finder" novalidate>
  <fieldset class="finder-pills">
    <legend>Room temperature</legend>
    ${radio("temp", "cool", TEMP_BANDS.cool.pill, DEFAULT_FILTERS.temp)}
    ${radio("temp", "mild", TEMP_BANDS.mild.pill, DEFAULT_FILTERS.temp)}
    ${radio("temp", "warm", TEMP_BANDS.warm.pill, DEFAULT_FILTERS.temp)}
    ${radio("temp", "any", "Any temp", DEFAULT_FILTERS.temp)}
  </fieldset>
  <div class="finder-slider-row">
    <label for="sf-f">Exact</label>
    <input id="sf-f" name="f" type="range" min="55" max="80" step="1" value="${DEFAULT_FILTERS.roomF}" aria-valuemin="55" aria-valuemax="80" aria-valuenow="${DEFAULT_FILTERS.roomF}">
    <span id="sf-f-out">${DEFAULT_FILTERS.roomF} F (${Math.round(((DEFAULT_FILTERS.roomF - 32) * 5) / 9)} C)</span>
  </div>
  <fieldset class="finder-pills">
    <legend>Experience</legend>
    ${radio("exp", "first", "First grow", DEFAULT_FILTERS.exp)}
    ${radio("exp", "some", "Done a few", DEFAULT_FILTERS.exp)}
    ${radio("exp", "challenge", "A challenge", DEFAULT_FILTERS.exp)}
  </fieldset>
  <fieldset class="finder-pills">
    <legend>Setup</legend>
    ${radio("setup", "kit", "Grow kit", DEFAULT_FILTERS.setup)}
    ${radio("setup", "tub", "Monotub or tent", DEFAULT_FILTERS.setup)}
    ${radio("setup", "chamber", "Smart chamber", DEFAULT_FILTERS.setup)}
  </fieldset>
  <fieldset class="finder-pills">
    <legend>Goal</legend>
    ${radio("goal", "fast", "Fastest harvest", DEFAULT_FILTERS.goal)}
    ${radio("goal", "cook", "Best for cooking", DEFAULT_FILTERS.goal)}
    ${radio("goal", "functional", "Functional", DEFAULT_FILTERS.goal)}
    ${radio("goal", "any", "Any goal", DEFAULT_FILTERS.goal)}
  </fieldset>
  <div class="tool-actions finder-actions"><button type="button" class="button secondary" id="sf-reset">Reset</button><button type="button" class="button secondary" id="sf-copy">Copy link</button></div>
</form>`,
  result: () => finderResult(finderExample),
  app: { type: "WebApplication", applicationCategory: "LifestyleApplication", operatingSystem: "Any device with a web browser" },
  howto: {
    name: "How to use the mushroom species finder",
    description: "Rank public culinary mushroom profiles for your room, experience, setup, and goal.",
    steps: [
      "Choose your room temperature, or pick Any temp if a chamber can hold the setpoints.",
      "Choose your experience: a first grow, a few grows, or a challenge.",
      "Choose your setup: a grow kit, a monotub or tent, or a smart chamber.",
      "Optionally pick a goal: fastest harvest, cooking, or functional and medicinal.",
      "Open a top pick for the full grow profile, or send it to the grow timeline calculator.",
    ],
  },
  sections: [
    {
      h2: "How does the species finder pick a mushroom?",
      html: `<p>It scores every free culinary profile in this library. Room temperature is matched to that profile's fruiting temperature and its safe range. Experience follows the beginner, intermediate, and advanced tags on each profile. Setup prefers first-grow and oyster species for kits, keeps outdoor species down the list for indoor boxes, and treats a smart chamber as able to hold the setpoints. Goal then boosts fast harvests, cooking mushrooms, or medicinal species.</p>
<p>The numbers on each card are the same days, fruiting temperature, and humidity published on the species page. ${link(finderFast.id)} is the fastest here at about ${finderFast.days} days. ${link(finderSlow.id)} is the longest at about ${finderSlow.days} days.</p>`,
    },
    {
      h2: "Which mushroom should a beginner grow first?",
      html: `<p>Start with an oyster or lion's mane kit in a room that matches the fruiting temperature. ${finderBeginner.map((s) => link(s.id)).join(", ")} are tagged beginner in this library. Set Experience to First grow and Setup to Countertop grow kit, then pick the temperature of the room you actually have.</p>
<p>The full comparison is in <a href="/guides/easiest-mushrooms-to-grow">the easiest mushrooms to grow at home</a>.</p>`,
    },
    {
      h2: "Does a warm room change the answer?",
      html: `<p>Yes. Cool-fruiting oysters stall in a hot room, and warm-fruiting pink and golden oysters sulk in a cold one. If you cannot cool or heat the space, pick the species whose fruiting temperature is already close to the room. A smart chamber is the exception: choose Any temp, or set Setup to Smart chamber, and the finder stops treating room temperature as a limit.</p>`,
    },
    {
      h2: "Which species does this finder rank?",
      html: `<p>Only the free public culinary and functional profiles: the same species on <a href="/grow">the growing temperature and humidity chart</a>. Paid Chef's line methods stay out of the results.</p>`,
    },
  ],
  faq: [
    {
      q: "Which mushroom should I grow at home?",
      a: `Match the species to your room, experience, and setup. For a first grow from a kit, start with an oyster or lion's mane. In this library ${finderFast.name} is the fastest at about ${finderFast.days} days, and ${finderBeginner.length} species are tagged as a first grow.`,
    },
    {
      q: "What temperature do mushrooms need to fruit?",
      a: "It depends on the species. Cool-fruiting oysters like a cellar or a cool room. Pink and golden oysters want a warm room. Lion's mane sits in the middle. This finder uses the fruiting temperature and safe range from each free grow profile.",
    },
    {
      q: "Can I grow mushrooms without a fruiting chamber?",
      a: "Yes. A countertop kit on a kitchen counter or a monotub can fruit well if the room is close to the fruiting temperature and you keep humidity up. A smart chamber is for holding those numbers when the room will not.",
    },
    {
      q: "How long until I harvest?",
      a: `From the start of colonization to the end of the first harvest window, the free profiles run from ${finderFast.days} days for ${finderFast.name.toLowerCase()} to ${finderSlow.days} days for ${finderSlow.name.toLowerCase()}. Most oysters finish in under five weeks.`,
    },
    {
      q: "Does this include every mushroom in the library?",
      a: "No. The finder only ranks the free public culinary and functional grow profiles. Paid Chef's line methods are not ranked.",
    },
  ],
  related: [
    ["Easiest mushrooms to grow at home", "/guides/easiest-mushrooms-to-grow"],
    ["Mushroom growing temperature and humidity chart", "/grow"],
    ["Grow timeline calculator", "/tools/grow-timeline"],
    ["Mushroom substrate calculator", "/tools/substrate-calculator"],
    ["Fresh air and humidity planner", "/tools/fresh-air-planner"],
    ["Grow kit vs monotub vs smart chamber", "/guides/grow-kit-vs-monotub-vs-smart-chamber"],
    ["Mushroom symptom diagnoser", "/tools/diagnose"],
    ["Yield calculator", "/tools/yield-calculator"],
    ["All free grow tools", "/tools"],
  ],
};

/* ---------- symptom diagnoser ---------- */

const diagnose = {
  slug: "diagnose",
  script: "/js/tools.js",
  title: "Mushroom grow symptom diagnoser: mold, gnats, stalled kits",
  h1: "Mushroom grow symptom diagnoser",
  short: "Symptom diagnoser",
  sub: "Tap what you see. Get the next step.",
  best: "Best for: mold, stalls, and gnats.",
  description: "Tap your grow stage and what you see. Get a plain-English cause, what to do next, and a link to the full guide. Built for a phone.",
  answer: "Tap your grow stage, then what you see. Two or three taps later you get a likely cause, how urgent it is, and what to do next.",
  form: () => diagnoseFormHtml(),
  result: () => "",
  app: {
    type: "WebApplication",
    applicationCategory: "LifestyleApplication",
    operatingSystem: "Any device with a web browser",
    browserRequirements: "Requires JavaScript for the tap-by-tap flow",
  },
  howto: {
    name: "How to use the mushroom symptom diagnoser",
    description: "Name the stage and the symptom, then follow one check if the tool asks.",
    steps: [
      "Pick the grow stage, or Not sure if you do not know.",
      "Pick the plain-language card that matches what you see or smell.",
      "Answer the one extra check if it appears. It only shows up when it changes the advice.",
      "Follow the next steps on the result card, then open the linked guide if you want the full story.",
    ],
  },
  sections: [
    {
      h2: "What can this diagnoser tell me?",
      html: `<p>It maps a stall, a color, or a smell to the guides we already published. It will not look at a photo or name a mold from a picture. It will tell you whether to wait, change the air or humidity, or bag the block and start over.</p>`,
    },
    {
      h2: "Common grow symptoms at a glance",
      html: `${diagnoseOverviewHtml()}
<p class="muted">Tap through the tool if two causes could fit. One extra check, like a smell or a cotton swab, is what splits them.</p>`,
    },
    {
      h2: "Can a chamber help me watch this?",
      html: `<p>Yes. <a href="/coach">Grow Coach</a> reads a linked chamber and can help you watch humidity, temperature, and a photo while the next flush grows. The diagnoser itself stays free and works without an account.</p>`,
    },
  ],
  faq: [
    {
      q: "Is green on my mushroom block mold?",
      a: "Yes if the patch is green, blue-green, black, pink, or orange, or if the color wipes off on a dry cotton swab. White cottony growth and yellow or amber drops are normal. Bag a moldy block and do not eat from it.",
    },
    {
      q: "Why is there yellow liquid on my mycelium?",
      a: "Clear pale yellow or amber beads on white mycelium with an earthy smell are usually metabolites, not mold. Cloudy slime or a sour smell is bacteria. Trust your nose over your eyes.",
    },
    {
      q: "Why is my mushroom grow kit not pinning?",
      a: "Usually the block is not fully colonized, or it has not had a fruiting trigger: cooler air, fresh air, humidity, and light. Wait until it is white all the way through, then open it and give those four a week.",
    },
    {
      q: "Why do my mushrooms have long stems and tiny caps?",
      a: "Too much carbon dioxide from too little fresh air. Fan more often, open more holes, or check the chamber fan. Pale caps leaning toward a window mean they also need more light.",
    },
    {
      q: "Is white fuzz on mushroom stems mold?",
      a: "Usually not. White fuzz on stems is mycelium reaching for air. Add more fresh air. Green, gray, or powdery growth is mold.",
    },
    {
      q: "Are the tiny flies on my kit a problem?",
      a: "They are almost always fungus gnats. A few adults are an easy cleanup with sticky traps and covered openings. Larvae in the block, or gnats plus green mold, mean the kit is a loss.",
    },
    {
      q: "Does this tool look at a photo of my grow?",
      a: "No. It uses the stage and symptom you tap, plus one extra check when that check changes the advice. For a photo check on a linked chamber, use Grow Coach.",
    },
  ],
  related: [
    ["Is my mushroom block contaminated?", "/guides/mushroom-contamination"],
    ["Mushroom grow kit not growing", "/guides/mushroom-grow-kit-not-growing"],
    ["Why are my mushrooms not pinning?", "/guides/mushrooms-not-pinning"],
    ["Long, leggy mushroom stems", "/guides/leggy-mushroom-stems"],
    ["Dry or cracked mushroom caps", "/guides/dry-cracked-mushroom-caps"],
    ["Humidity and fresh air", "/guides/humidity-and-fresh-air"],
    ["Fresh air planner", "/tools/fresh-air-planner"],
    ["Grow timeline calculator", "/tools/grow-timeline"],
    ["Species finder", "/tools/species-finder"],
    ["Yield calculator", "/tools/yield-calculator"],
    ["All free grow tools", "/tools"],
  ],
};

/* ---------- yield, flush, and drying calculator ---------- */

const yieldPill = (name, value, label, selected) =>
  `<label class="finder-pill"><input type="radio" name="${name}" value="${value}"${value === selected ? " checked" : ""}> ${label}</label>`;

const yieldExample = calculateYield(SPECIES, YIELD_DEFAULTS);
const yieldWet = yieldExample.inputs.wet;

const yieldCalc = {
  slug: "yield-calculator",
  script: "/js/tools.js",
  split: true,
  title: "Mushroom yield calculator: harvest, flushes, and drying",
  h1: "Mushroom yield calculator",
  short: "Yield calculator",
  sub: "Block size in. Harvest estimate out.",
  best: "Best for: kits, blocks, and monotubs.",
  description: "Estimate a fresh and dried harvest from a kit or block. Pick a culinary mushroom, size, and setup for honest BE %, flushes, and a drying tip.",
  lede: `Tap a mushroom and a block size. See a harvest range, flush by flush.`,
  answer: `Pick a culinary mushroom, a kit or block size, and your setup. This calculator estimates a fresh harvest range from published biological efficiency bands, splits it across three flushes, and converts it to dried weight at about 10 to 1. A 5 lb ${yieldExample.species.name.toLowerCase()} kit on the counter is about ${yieldLivePreview(yieldExample).replace(/^Est\. total: /, "").replace(" · 3 flushes", "")} over three flushes.`,
  form: () => `<a class="finder-live" id="yc-live" href="#tool-result">${esc(yieldLivePreview(yieldExample))}</a>
<form class="tool-form card finder-form yield-form" id="tool-form" data-tool="yield-calculator" novalidate>
  <fieldset class="finder-pills yield-popular">
    <legend>Popular mushrooms</legend>
    ${POPULAR_SPECIES.map((id) => {
      const s = byId(id);
      return yieldPill("quick", id, s.name, YIELD_DEFAULTS.species);
    }).join("")}
  </fieldset>
  <label for="yc-species">All ${SPECIES.length} culinary species</label>
  ${speciesSelect("yc-species", YIELD_DEFAULTS.species)}
  <fieldset class="finder-pills yield-size">
    <legend>Block / tub size</legend>
    ${SIZE_PRESETS.map((s) => yieldPill("size", s.id, s.label, YIELD_DEFAULTS.size)).join("")}
  </fieldset>
  <div class="yield-weight-row">
    <div>
      <label for="yc-wet">Custom weight</label>
      <input id="yc-wet" name="wet" type="number" inputmode="decimal" min="0.25" step="any" value="${yieldWet}">
    </div>
    <fieldset class="finder-pills yield-unit">
      <legend>Units</legend>
      ${yieldPill("unit", "lb", "lb", YIELD_DEFAULTS.unit)}
      ${yieldPill("unit", "kg", "kg", YIELD_DEFAULTS.unit)}
    </fieldset>
  </div>
  <fieldset class="finder-pills yield-setup">
    <legend>Setup / experience</legend>
    ${SETUPS.map((s) => yieldPill("setup", s.id, s.label, YIELD_DEFAULTS.setup)).join("")}
  </fieldset>
  <div class="tool-actions finder-actions"><button type="button" class="button secondary" id="yc-copy">Copy link</button></div>
</form>`,
  result: () => yieldResult(yieldExample),
  app: { type: "WebApplication", applicationCategory: "LifestyleApplication", operatingSystem: "Any device with a web browser" },
  howto: {
    name: "How to use the mushroom yield calculator",
    description: "Estimate fresh and dried harvest from a kit, block, or tub.",
    steps: [
      "Pick a culinary mushroom, or choose one from the full list of public profiles.",
      "Tap a block size, or type a custom substrate weight in pounds or kilograms.",
      "Choose your setup: a countertop kit, a tent or monotub, or a dialed-in chamber.",
      "Read the fresh and dried harvest range, biological efficiency, and grocery value estimate.",
      "Open the species profile, grow timeline, or substrate calculator for the next step.",
    ],
  },
  sections: [
    {
      h2: "What is biological efficiency?",
      html: `<p>${esc(BE_EXPLAIN)} Grocery kits are sold by wet weight. These ranges are for home grows, so they sit below the 150 to 200% figures some supplemented sawdust rooms publish.</p>
<p>Setup changes the range. A countertop kit is usually the low side. A tent or monotub is the baseline. A dialed-in chamber helps, but it does not double the block.</p>`,
    },
    {
      h2: "How much does a 5 lb mushroom block yield?",
      html: (() => {
        const kit = calculateYield(SPECIES, { species: "blue-oyster", size: "block5", setup: "kit", unit: "lb" });
        const mane = calculateYield(SPECIES, { species: "lions-mane", size: "block5", setup: "kit", unit: "lb" });
        return `<p>It depends on the mushroom and how you fruit it. A 5 lb ${link("blue-oyster")} kit on the counter is about ${esc(formatRangeLb(kit.fresh.lowLb, kit.fresh.highLb, "lb"))} fresh over three flushes. ${link("lions-mane")} on the same kit is closer to ${esc(formatRangeLb(mane.fresh.lowLb, mane.fresh.highLb, "lb"))}. Later flushes are smaller: about 55 to 65% on flush 1, 25 to 30% on flush 2, and 10 to 15% on flush 3.</p>`;
      })(),
    },
    {
      h2: "How do I dry the harvest?",
      html: `<p>Most culinary mushrooms are about 90% water, so 10 lb fresh dries to about 1 lb. Use a dehydrator. The calculator prints a temperature and a time range for the species you picked. They are done when a piece snaps, not bends. Store in an airtight jar away from light.</p>`,
    },
    {
      h2: "What is the grocery value based on?",
      html: `<p>It multiplies the fresh harvest range by a US specialty-mushroom retail band for that species, the kind of price you see at a grocery or farmers market, not a restaurant invoice. It is an estimate. Button mushrooms cost less than lion's mane. Treat it as a sense of scale, not a receipt.</p>`,
    },
  ],
  faq: [
    {
      q: "How much yield from a 5 lb mushroom block?",
      a: `A 5 lb wet block is about 2 lb of dry substrate. At 50 to 90% biological efficiency, that is about 1 to 1.8 lb of fresh oysters from a countertop kit, less for lion's mane or shiitake. A tent or a chamber can land a bit higher, still usually under 3 lb for that size.`,
    },
    {
      q: "What is biological efficiency for mushrooms?",
      a: BE_EXPLAIN,
    },
    {
      q: "How many flushes can I get from a block?",
      a: "Most home blocks give two or three flushes. The first flush is about 55 to 65% of the total, the second about 25 to 30%, and the third about 10 to 15%. After that the block is usually spent.",
    },
    {
      q: "What is the fresh to dry ratio for mushrooms?",
      a: "About 10 to 1 for most culinary mushrooms. Ten pounds fresh dries to about one pound. Dense stems like king oyster sit closer to 9 to 1. Woody species like reishi keep more of their weight.",
    },
    {
      q: "Does this include every mushroom in the library?",
      a: "No. It only uses the free public culinary and functional grow profiles, the same 24 species as the species finder. Paid Chef's line methods are not included.",
    },
  ],
  related: [
    ["Species finder", "/tools/species-finder"],
    ["Grow timeline calculator", "/tools/grow-timeline"],
    ["Mushroom substrate calculator", "/tools/substrate-calculator"],
    ["Mushroom growing temperature and humidity chart", "/grow"],
    ["Fresh air and humidity planner", "/tools/fresh-air-planner"],
    ["Mushroom symptom diagnoser", "/tools/diagnose"],
    ["Easiest mushrooms to grow at home", "/guides/easiest-mushrooms-to-grow"],
    ["All free grow tools", "/tools"],
  ],
};

export const TOOL_PAGES = [speciesFinder, diagnose, yieldCalc, substrateCalc, growTimeline, freshAir].map((t) => ({ ...t, updated: TOOLS_UPDATED, path: `/tools/${t.slug}` }));
