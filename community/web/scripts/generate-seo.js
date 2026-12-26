#!/usr/bin/env node
/** Build prerendered profile pages (culinary and Off-menu), sitemap, robots, llms.txt, FAQ, OG cards, and stamp shared head and chrome. */

import { AUTHOR, AUTHOR_NAME, AUTHOR_SAME_AS, AUTHOR_URL, BYLINE_HTML, ORG_LOGO, ORG_REF, RETURN_POLICY, SAME_AS, enrichJsonLd } from "./jsonld.js";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { NAV_ITEMS, POSITIONING, PRODUCT, SITE, TAGLINE, renderFooter, renderHeader } from "../public/js/chrome.js";
import { speciesArt } from "../public/js/species-art.js";
import { homePreviewProfiles, profileItem, renderProfileCards } from "../public/js/profile-cards.js";
import { lightRecipeLine } from "../public/js/light-line.js";
import { photoRecordFor, speciesImageObject } from "../public/js/species-photos.js";
import { isOffMenu, PSI_LEGAL_NOTICE, PSI_RESEARCH_NOTICE, PSI_RESOURCE_DISCLAIMER, PSI_RESOURCES, PSI_SPORE_LAW } from "../../api/src/pack.js";
import { INDEXNOW_KEY } from "../../api/src/indexnow.js";
import { GUIDES } from "./guides/index.js";
import { blogLlms, blogLlmsFull, blogRedirects, blogSitemapEntries, publishedPosts, writeBlogFiles } from "./blog/index.js";
import { OWNER_PAGES, SOURCES as OWNER_SOURCES, CHECKED as OWNER_CHECKED } from "./owners/index.js";
import { CHAMBER_PAGES, SOURCES as CHAMBER_SOURCES, CHECKED as CHAMBER_CHECKED } from "./chambers/index.js";
import { AI_FEATURES, AI_HUB, AI_PAGES, AI_QUESTIONS, AI_SPOKES, SOURCES as AI_SOURCES, CHECKED as AI_CHECKED } from "./ai/index.js";
import { latinName, orList, otherNames, speciesTitle } from "./species-names.js";
import { SUBSTRATES, substrateForSpecies } from "../public/js/substrate-math.js";
import { difficultyLabel } from "../public/js/species-finder-math.js";
import { SPECIES as TOOL_SPECIES, TOOL_PAGES, TOOL_SOURCES, TOOLS_UPDATED } from "./tools/index.js";
import { GROW_LOG, renderGrowLogBody } from "./growlog/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "..", "..", "data", "profiles");
const PUBLIC = join(ROOT, "public");

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function httpsSourceHref(url) {
  if (url == null || String(url).trim() === "") return "";
  try {
    const parsed = new URL(String(url).trim());
    return parsed.protocol === "https:" ? parsed.href : "";
  } catch {
    return "";
  }
}

export function isPsi(profile) {
  return isOffMenu(profile);
}

export function isIndexableProfile(profile, review) {
  if (!profile?.id) return false;
  if (!review) return true;
  if (Number(review.published_live) === 1) return true;
  return review.status === "published";
}

export function loadProfiles() {
  const out = [];
  for (const pack of ["culinary", "psilocybin"]) {
    const dir = join(DATA, pack);
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
      const profile = JSON.parse(readFileSync(join(dir, file), "utf8"));
      Object.defineProperty(profile, "_file", { value: join(dir, file), enumerable: false });
      if (isIndexableProfile(profile)) out.push(profile);
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function fruiting(profile) {
  const stages = profile.stages || [];
  return stages.find((s) => s.id === "fruiting") || stages[stages.length - 1] || {};
}

const FRUITING_LIKE = new Set(["pinning", "fruiting", "flush"]);

export function recipePhase(profile, stageId) {
  const phases = profile.light_recipe?.phases || {};
  if (phases[stageId]) return phases[stageId];
  if (FRUITING_LIKE.has(stageId)) return phases.fruiting || {};
  return phases.colonization || {};
}

export function lightMixLine(phase) {
  return `${phase.photoperiod_hours ?? 0} h, white ${phase.white_brightness_percent ?? 0}%, RGB ${phase.red_percent ?? 0}/${phase.green_percent ?? 0}/${phase.blue_percent ?? 0}`;
}

export function renderLightRecipe(profile) {
  const recipe = profile.light_recipe;
  if (!recipe) return "";
  if (isPaid(profile)) {
    return `<section class="light-recipe" aria-labelledby="light-recipe-heading"><h2 id="light-recipe-heading">Light recipe</h2><p class="muted">Hours and colors unlock after purchase.</p></section>`;
  }
  const rows = Object.entries(recipe.phases || {})
    .map(
      ([id, phase]) =>
        `<tr><th scope="row">${escapeHtml(id)}</th><td>${phase.photoperiod_hours} h on</td><td>white ${phase.white_brightness_percent}%</td><td>RGB ${phase.red_percent} / ${phase.green_percent} / ${phase.blue_percent}</td></tr>`
    )
    .join("");
  return `<section class="light-recipe" aria-labelledby="light-recipe-heading">
      <h2 id="light-recipe-heading">Light recipe</h2>
      <p>${escapeHtml(lightRecipeLine(recipe))}</p>
      <details class="light-details">
        <summary>Light details</summary>
        <p>${escapeHtml(recipe.why)}</p>
        <p class="muted">${escapeHtml(recipe.wavelength_note)}</p>
        <table class="light-recipe-table">
          <caption>Photoperiod and mix for this chamber</caption>
          <thead><tr><th scope="col">Phase</th><th scope="col">Hours on</th><th scope="col">White</th><th scope="col">RGB mix</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </details>
    </section>`;
}

/** Citations live in one collapsed "Sources" block at the end of the page. */
export function renderSources(profile) {
  const psi = isPsi(profile);
  // Off-menu pages show no citations or source list.
  if (psi) return "";
  const items = (profile.light_recipe?.sources || [])
    .map((note) => {
      const title = escapeHtml(note.title);
      const detail = escapeHtml(note.detail);
      const href = httpsSourceHref(note.url);
      if (href) {
        const rel = psi ? ' rel="nofollow noopener" target="_blank"' : ' rel="noopener" target="_blank"';
        return `<li><a href="${escapeHtml(href)}"${rel}>${title}</a>. ${detail}</li>`;
      }
      return `<li><strong>${title}.</strong> ${detail}</li>`;
    })
    .join("");
  if (!items) return "";
  return `<details class="sources-block">
      <summary>Sources</summary>
      <ul>${items}</ul>
    </details>`;
}

function daysToFruit(profile) {
  return (profile.stages || []).reduce((sum, s) => sum + Number(s.duration_days || 0), 0);
}

/** Fresh air exchange in plain words, from the stage fan speed. */
function freshAirLabel(stage) {
  const speed = Number(stage.fan?.speed_percent || 0);
  if (speed >= 50) return "plenty of fresh air";
  if (speed >= 25) return "moderate fresh air";
  return "little fresh air";
}

export function isPaid(profile) {
  return profile?.pricing?.kind === "paid";
}

/** Chef's line: paid specialty methods, tagged "chef" in the profile JSON. */
export function isChef(profile) {
  return isPaid(profile) && (profile.tags || []).includes("chef");
}

function price(profile) {
  return `$${(Number(profile.pricing?.amount_cents || 0) / 100).toFixed(2)}`;
}

/** One plain line of fruiting conditions. Paid recipes keep their numbers behind the unlock, same as the API. */
export function setpointLine(profile) {
  if (isPaid(profile)) return `Paid culinary Profile, ${price(profile)}. About ${daysToFruit(profile)} days from start to fruit.`;
  const stage = fruiting(profile);
  const light = stage.light?.duration_hours ?? 0;
  return `${profile.name} fruits at ${stage.temperature_c ?? ""} °C and ${stage.humidity_percent ?? ""}% humidity with ${freshAirLabel(stage)} and ${light} h light. About ${daysToFruit(profile)} days from start to fruit.`;
}

export function answerFirst(profile) {
  return `${setpointLine(profile)} ${profile.summary || ""}`.trim();
}

export function seoTitle(profile) {
  if (isPsi(profile)) {
    const sp = profile.species && profile.species !== profile.name ? ` (${profile.species})` : "";
    return `${profile.name}${sp} grow conditions for research · Shroom Labs`;
  }
  if (isGuideProfile(profile)) return speciesTitle(profile);
  // Chef's line names already say the species and the method, so the Latin name would push past 80 characters.
  const species = profile.species && !isChef(profile) ? ` (${profile.species})` : "";
  return `${profile.name}${species} grow profile · Shroom Labs`;
}

/** Free culinary and functional Profiles get the full grow guide page. Paid and Off-menu keep the short page. */
export function isGuideProfile(profile) {
  return !isPsi(profile) && !isPaid(profile);
}

/** Culinary profiles: the hub, related links, and the main llms.txt list. Off-menu pages are indexed but listed on their own. */
export function isSearchProfile(profile) {
  return !isPsi(profile) && isIndexableProfile(profile);
}

const SUBSTRATE_SPECIES = new Set(SUBSTRATES.flatMap((s) => s.species));
const TODAY = new Date().toISOString().slice(0, 10);

/** Last commit date of a file, so "Updated" and sitemap lastmod only move when the content does. */
/**
 * Sitemap date for the hand written pages (home, FAQ, docs, install, claim). Bump it when their
 * copy changes. It is a literal on purpose: these files are regenerated, so their own git date
 * would move on every commit and the generated output would never settle.
 */
export const PAGES_UPDATED = "2026-10-27";

/**
 * Profile page dates live in scripts/page-dates.json, keyed by profile id with a hash of the
 * profile data and the page layout version. A date moves only when the hash changes, so the
 * build gives the same output on any machine and in a shallow CI checkout.
 * Bump PAGE_LAYOUT when the profile page layout changes enough to count as an update.
 */
const PAGE_LAYOUT = "guide-v4";
const DATES_FILE = join(ROOT, "scripts", "page-dates.json");
const PAGE_DATES = existsSync(DATES_FILE) ? JSON.parse(readFileSync(DATES_FILE, "utf8")) : {};
let datesChanged = false;

export function lastUpdated(profile) {
  if (!profile?.id) return TODAY;
  const layout = isOffMenu(profile) ? `${PAGE_LAYOUT}-research-notice` : PAGE_LAYOUT;
  const hash = createHash("sha256").update(layout).update(JSON.stringify(profile)).digest("hex").slice(0, 16);
  const known = PAGE_DATES[profile.id];
  if (known?.hash === hash) return known.date;
  PAGE_DATES[profile.id] = { hash, date: TODAY };
  datesChanged = true;
  return TODAY;
}

export function savePageDates() {
  if (!datesChanged) return false;
  const sorted = Object.fromEntries(Object.entries(PAGE_DATES).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(DATES_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
  datesChanged = false;
  return true;
}

export function cToF(c) {
  return Math.round((Number(c) * 9) / 5 + 32);
}

export function tempText(c) {
  return `${c} °C (${cToF(c)} °F)`;
}

function plural(n, word) {
  return `${n} ${word}${Number(n) === 1 ? "" : "s"}`;
}

/** Fan schedule in plain words. */
export function fanText(stage) {
  const fan = stage.fan || {};
  if (!fan.run_duration_s || !fan.period_min || !fan.speed_percent) return freshAirLabel(stage);
  return `${freshAirLabel(stage)}: fan runs ${fan.run_duration_s} s every ${fan.period_min} min`;
}

/** Light for one stage in plain words, from the light recipe when there is one. */
export function lightHours(profile, stage) {
  const phase = profile.light_recipe ? recipePhase(profile, stage.id) : null;
  return phase ? Number(phase.photoperiod_hours ?? 0) : Number(stage.light?.duration_hours ?? 0);
}

export function lightText(profile, stage) {
  const phase = profile.light_recipe ? recipePhase(profile, stage.id) : null;
  const hours = lightHours(profile, stage);
  if (!hours) return "Dark";
  if (!phase) return `${hours} h a day`;
  const mix = [
    ["white", phase.white_brightness_percent],
    ["red", phase.red_percent],
    ["green", phase.green_percent],
    ["blue", phase.blue_percent],
  ]
    .filter(([, v]) => Number(v) > 0)
    .map(([name, v]) => `${name} ${v}%`)
    .join(", ");
  return mix ? `${hours} h a day, ${mix}` : `${hours} h a day`;
}

function firstStage(profile) {
  return (profile.stages || [])[0] || {};
}

/** Meta description for a profile guide page: the key numbers in under 160 characters. */
export function guideDescription(profile) {
  const col = firstStage(profile);
  const fruit = fruiting(profile);
  const hours = lightHours(profile, fruit);
  const light = hours ? `${hours} h of light a day` : "no light";
  const core = `Grow ${profile.name} at home: colonize at ${tempText(col.temperature_c)}, fruit at ${tempText(fruit.temperature_c)} with ${fruit.humidity_percent}% humidity and ${light}.`;
  for (const tail of [` About ${daysToFruit(profile)} days. Full stage table and FAQ.`, ` About ${daysToFruit(profile)} days.`, ""]) {
    if ((core + tail).length <= 160) return core + tail;
  }
  return fitDescription(core);
}

/** Direct answer for the top of a profile page: two or three sentences, all from the profile data. */
export function directAnswer(profile) {
  const col = firstStage(profile);
  const fruit = fruiting(profile);
  const hours = lightHours(profile, fruit);
  const lightPart = hours ? `${hours} h of light a day` : "no light";
  const dark = lightHours(profile, col) ? "" : " in the dark";
  const names = otherNames(profile.id).slice(0, 2);
  const who = `${profile.name}${latinName(profile) ? ` (${latinName(profile)})` : ""}${names.length ? `, also called ${orList(names)},` : ""}`;
  return `${who} takes about ${daysToFruit(profile)} days to grow at home, from spawn to the end of the first harvest. Colonize at ${tempText(col.temperature_c)}${dark}, then fruit at ${tempText(fruit.temperature_c)} and ${fruit.humidity_percent}% humidity with ${freshAirLabel(fruit)} and ${lightPart}.`;
}

function stageRows(profile) {
  let day = 1;
  return (profile.stages || []).map((s) => {
    const days = Number(s.duration_days || 0);
    const row = { stage: s, from: day, to: day + days - 1 };
    day += days;
    return row;
  });
}

export function conditionsTable(profile) {
  const rows = (profile.stages || [])
    .map(
      (s) =>
        `<tr><th scope="row">${escapeHtml(s.name)}</th><td>${s.duration_days}</td><td>${tempHtml(s.temperature_c)}</td><td>${s.humidity_percent}%</td><td>${escapeHtml(fanText(s))}</td><td>${escapeHtml(lightText(profile, s))}</td></tr>`
    )
    .join("");
  return `<div class="table-wrap stage-conditions-table"><table class="conditions-table">
        <caption>${escapeHtml(profile.name)} growing conditions by stage</caption>
        <thead><tr><th scope="col">Stage</th><th scope="col">Days</th><th scope="col">Temperature</th><th scope="col">Humidity</th><th scope="col">Fresh air</th><th scope="col">Light</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>`;
}

const DIFFICULTY_TAGS = ["beginner", "intermediate", "advanced"];

export function profileDifficulty(profile) {
  const tags = profile.tags || [];
  const level = DIFFICULTY_TAGS.find((t) => tags.includes(t)) || "intermediate";
  return difficultyLabel(level);
}

export function freshAirShort(stage) {
  const speed = Number(stage.fan?.speed_percent || 0);
  if (speed >= 50) return "Plenty";
  if (speed >= 25) return "Moderate";
  return "Little";
}

/** Short label plus the fan cycle, for mobile stage cards. */
export function freshAirCard(stage) {
  const level = freshAirShort(stage);
  const fan = stage.fan || {};
  if (!fan.run_duration_s || !fan.period_min) return level;
  return `${level}, fan runs ${fan.run_duration_s} s every ${fan.period_min} min`;
}

export function durationLabel(days) {
  return plural(days, "day");
}

/** Live-updatable temperature. Falls back to both units before JS runs. */
export function tempHtml(c) {
  if (c == null || c === "") return "";
  const n = Number(c);
  if (!Number.isFinite(n)) return "";
  return `<span data-temp-c="${n}">${escapeHtml(tempText(n))}</span>`;
}

export function renderTempToggle() {
  return `<div class="unit-seg profile-temp-toggle" role="group" aria-label="Temperature unit">
      <button type="button" data-temp-unit="F" aria-pressed="false">°F</button>
      <button type="button" data-temp-unit="C" aria-pressed="false">°C</button>
    </div>`;
}

export function renderGlanceStrip(profile) {
  const paid = isPaid(profile);
  const fruit = fruiting(profile);
  const difficulty = escapeHtml(profileDifficulty(profile));
  const air = paid ? "" : `<p class="stat-extra">${escapeHtml(`${freshAirShort(fruit)} fresh air`)}</p>`;
  const temp = paid ? `<dd>After purchase</dd>` : `<dd>${tempHtml(fruit.temperature_c)}</dd>`;
  const humidity = paid ? `<dd>After purchase</dd>` : `<dd>${fruit.humidity_percent}%</dd>`;
  return `<section class="profile-glance" aria-label="Quick glance">
      <div class="profile-glance-head">
        <p class="profile-glance-label">At a glance</p>
        ${paid ? "" : renderTempToggle()}
      </div>
      <dl class="tool-stats profile-stats">
        <div><dt>Days to harvest</dt><dd>${daysToFruit(profile)}</dd></div>
        <div><dt>Fruiting temp</dt>${temp}</div>
        <div><dt>Fruiting humidity</dt>${humidity}</div>
        <div><dt>Difficulty</dt><dd>${difficulty}</dd>${air}</div>
      </dl>
    </section>`;
}

export function renderPlanGrow(profile) {
  const id = encodeURIComponent(profile.id);
  const inTools = TOOL_SPECIES.some((s) => s.id === profile.id);
  const timeline = inTools ? `/tools/grow-timeline?species=${id}` : "/tools/grow-timeline";
  const air = inTools ? `/tools/fresh-air-planner?species=${id}` : "/tools/fresh-air-planner";
  const sub = substrateForSpecies(profile.id);
  const substrate = sub ? `/tools/substrate-calculator?species=${id}` : "/tools/substrate-calculator";
  return `<nav class="plan-grow" aria-label="Plan this grow">
      <p class="plan-grow-label">Plan this grow</p>
      <div class="plan-grow-actions">
        <a class="button secondary" href="${timeline}">Grow timeline</a>
        <a class="button secondary" href="${substrate}">Substrate calculator</a>
        <a class="button secondary" href="${air}">Fresh air planner</a>
        <a class="button secondary" href="/tools/diagnose">Symptom diagnoser</a>
      </div>
    </nav>`;
}

export function stageCards(profile) {
  const items = (profile.stages || [])
    .map((s) => {
      const notes = s.notes ? `<p class="stage-card-notes">${escapeHtml(s.notes)}</p>` : "";
      return `<li class="stage-card">
        <h3>${escapeHtml(s.name)}</h3>
        <dl class="stage-card-stats">
          <div><dt>Temp</dt><dd>${tempHtml(s.temperature_c)}</dd></div>
          <div><dt>Humidity</dt><dd>${s.humidity_percent}%</dd></div>
          <div><dt>Light</dt><dd>${escapeHtml(lightText(profile, s))}</dd></div>
          <div><dt>Duration</dt><dd>${escapeHtml(durationLabel(s.duration_days))}</dd></div>
          <div class="stage-card-air"><dt>Fresh air</dt><dd>${escapeHtml(freshAirCard(s))}</dd></div>
        </dl>
        ${notes}
      </li>`;
    })
    .join("");
  return `<ol class="stage-cards">${items}</ol>`;
}

export function renderStageConditions(profile) {
  if (isPaid(profile)) return "";
  return `<div class="stage-conditions">
      ${conditionsTable(profile)}
      ${stageCards(profile)}
    </div>`;
}

const NO_LEGGY = new Set(["king-oyster", "enoki", "reishi", "cordyceps-militaris", "turkey-tail", "wood-ear", "lions-mane"]);
const NO_CAPS = new Set(["lions-mane", "cordyceps-militaris", "wood-ear", "turkey-tail", "reishi"]);

/** Common problems: the profile's own notes first, then a few general checks tied to this profile's numbers. */
export function commonProblems(profile) {
  const fruit = fruiting(profile);
  const stages = profile.stages || [];
  const pin = stages.find((s) => s.id === "pinning") || stages.find((s) => s.id === "cold_shock") || fruit;
  const items = [];
  if (profile.chamber_notes) items.push({ q: `What does this profile watch for?`, a: profile.chamber_notes, guide: null });
  items.push({
    q: "No pins after colonization",
    a: `Make sure the block is fully colonized first. Then check that the chamber reaches the ${pin.name.toLowerCase()} conditions: ${tempText(pin.temperature_c)}, ${pin.humidity_percent}% humidity, and ${freshAirLabel(pin)}. Pins need more fresh air than colonization.`,
    guide: "mushrooms-not-pinning",
  });
  if (!NO_LEGGY.has(profile.id) && (profile.tags || []).includes("oyster")) {
    items.push({
      q: "Long, thin stems and small caps",
      a: `This usually means too little fresh air. This profile runs ${fanText(fruit).toLowerCase()} while fruiting.`,
      guide: "leggy-mushroom-stems",
    });
  }
  if (!NO_CAPS.has(profile.id)) {
    items.push({
      q: "Dry, cracked, or curled caps",
      a: `Usually humidity is too low, or air is blowing straight on the mushrooms. This profile holds ${fruit.humidity_percent}% humidity while fruiting.`,
      guide: "dry-cracked-mushroom-caps",
    });
  }
  items.push({
    q: "Green, black, or slimy patches",
    a: "Patches that are not white mycelium are usually contamination such as green mold or bacteria. Bag the block, take it out of the chamber, and clean the chamber before the next grow.",
    guide: "mushroom-contamination",
  });
  return items;
}

/** FAQ built only from the profile's own data. */
export function profileFaq(profile) {
  const col = firstStage(profile);
  const fruit = fruiting(profile);
  const stages = profile.stages || [];
  const tags = profile.tags || [];
  const faq = [
    {
      q: `What temperature does ${profile.name} grow at?`,
      a: `In this profile ${profile.name} colonizes at ${tempText(col.temperature_c)} and fruits at ${tempText(fruit.temperature_c)}. ${stages
        .map((s) => `${s.name}: ${tempText(s.temperature_c)}.`)
        .join(" ")}`,
    },
    {
      q: `What humidity does ${profile.name} need?`,
      a: `${fruit.humidity_percent}% while fruiting. ${stages.map((s) => `${s.name}: ${s.humidity_percent}%.`).join(" ")}`,
    },
    {
      q: `How long does ${profile.name} take to grow?`,
      a: `About ${daysToFruit(profile)} days with this profile: ${stages.map((s) => `${plural(s.duration_days, "day")} of ${s.name.toLowerCase()}`).join(", ")}. Real blocks vary, so move on when the block is ready, not only when the days run out.`,
    },
    {
      q: `How much light does ${profile.name} need?`,
      a: `${stages.map((s) => `${s.name}: ${lightText(profile, s).toLowerCase()}.`).join(" ")}`,
    },
    {
      q: `How much fresh air does ${profile.name} need?`,
      a: `${fanText(fruit).replace(/^./, (c) => c.toUpperCase())} while fruiting. Colonization runs with ${freshAirLabel(col)}.`,
    },
  ];
  if (tags.includes("beginner")) faq.push({ q: `Is ${profile.name} good for beginners?`, a: `Yes. It is tagged beginner in this library, which means it is one of the more forgiving species to start with.` });
  if (tags.includes("advanced")) faq.push({ q: `Is ${profile.name} good for beginners?`, a: `It is one of the harder species in this library. Try an oyster first if you have never grown before.` });
  return faq;
}

export function relatedProfiles(profile, profiles) {
  const tags = new Set((profile.tags || []).filter((t) => t !== "culinary"));
  return profiles
    .filter((p) => p.id !== profile.id && isSearchProfile(p))
    .map((p) => ({ p, score: (p.variety_group && p.variety_group === profile.variety_group ? 3 : 0) + (p.tags || []).filter((t) => tags.has(t)).length }))
    .sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name))
    .slice(0, 4)
    .map((r) => r.p);
}

/** Chef's line methods built on a free profile: same species, id starts with the free id plus a dash. */
export function chefVersions(profile, profiles) {
  if (isPaid(profile)) return [];
  return profiles.filter((p) => isChef(p) && !isPsi(p) && p.id.startsWith(`${profile.id}-`));
}

/** The free guide profile a Chef's line method builds on, if there is one. */
export function freeBase(profile, profiles) {
  if (!isChef(profile)) return null;
  return profiles.filter((p) => isGuideProfile(p) && profile.id.startsWith(`${p.id}-`)).sort((a, b) => b.id.length - a.id.length)[0] || null;
}

export function guideHref(slug) {
  return GUIDES.some((g) => g.slug === slug) ? `/guides/${slug}` : "";
}

/** Fit to 160 characters on a sentence or word boundary, never mid word. */
export function fitDescription(text, max = 160) {
  const clean = String(text).replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const sentences = clean.match(/[^.!?]+[.!?]+/g) || [];
  let out = "";
  for (const sentence of sentences) {
    const next = (out + " " + sentence.trim()).trim();
    if (next.length > max) break;
    out = next;
  }
  if (out) return out;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}

export function seoDescription(profile) {
  if (isPsi(profile)) {
    const stage = fruiting(profile);
    const sp = profile.species && profile.species !== profile.name ? ` (${profile.species})` : "";
    return fitDescription(
      `${profile.name}${sp}: fruits at ${tempText(stage.temperature_c)} and ${stage.humidity_percent}% humidity, about ${daysToFruit(profile)} days from start to fruit. For research and education only. Check the laws where you live.`
    );
  }
  return fitDescription(answerFirst(profile));
}

export function ogImage(profile) {
  return `${SITE}/og/${profile ? profile.id : "default"}.jpg`;
}

/** Social card for a guide, owner page, chamber page or tool, drawn by scripts/render-page-og.mjs from its title. */
export function pageOgImage(slug) {
  return `${SITE}/og/pages/${slug}.jpg`;
}

export function profileUrl(profile) {
  return `${SITE}/profiles/${profile.id}`;
}


/** Plain description of Shroom Labs for schema and llms.txt. Every claim here is on a public page. */
export const ABOUT =
  "Shroom Labs keeps Shrooly mushroom chambers growing after the Shrooly app stopped working. It offers free OpenShrooly firmware that installs from a browser, free culinary grow profiles, paid Chef's line profiles, and Grow Coach with Autopilot.";

/** OpenShrooly on /install. Free firmware; Shroom Labs builds on Graham Stewart's open source project and signs each release. */
export function openShroolyJsonLd() {
  return {
    "@type": "SoftwareApplication",
    "@id": `${SITE}/install#openshrooly`,
    name: "OpenShrooly",
    description:
      "Free, open source software that runs a Shrooly mushroom chamber on your own Wi-Fi with no Shrooly app. Install it from Chrome or Edge with a USB-C data cable in about 5 minutes. This page only offers releases signed by Shroom Labs.",
    url: `${SITE}/install`,
    applicationCategory: "UtilitiesApplication",
    operatingSystem: "Shrooly chamber",
    isAccessibleForFree: true,
    installUrl: `${SITE}/install`,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD", url: `${SITE}/install` },
    author: { "@type": "Person", name: "Graham Stewart", alternateName: "grahamsz" },
    publisher: ORG_REF,
  };
}

/** Grow Coach on /coach. Prices match the visible plan text on public/coach.html. */
export function growCoachJsonLd() {
  const plan = (name, amount, duration) => ({
    "@type": "Offer",
    name,
    price: amount,
    priceCurrency: "USD",
    url: `${SITE}/coach`,
    priceSpecification: { "@type": "UnitPriceSpecification", price: amount, priceCurrency: "USD", billingDuration: duration },
    hasMerchantReturnPolicy: RETURN_POLICY,
  });
  return {
    "@type": "SoftwareApplication",
    "@id": `${SITE}/coach#grow-coach`,
    name: "Grow Coach",
    description:
      "Grow Coach reads a Shrooly or Lykyn chamber's live readings and recommends humidity and temperature changes for the culinary Profile you are growing. Autopilot makes those changes for you, inside the Profile's safe range, and logs every decision with the reason. Needs a Shrooly running OpenShrooly or a Lykyn running Shroom Labs firmware, linked to a Shroom Labs account.",
    url: `${SITE}/coach`,
    applicationCategory: "LifestyleApplication",
    operatingSystem: "Web",
    offers: [plan("Monthly", "4.99", "P1M"), plan("Yearly", "49.00", "P1Y")],
    publisher: ORG_REF,
  };
}

/** The /beta landing page. FAQ answers match the visible text on public/beta.html word for word. */
const BETA = {
  title: "Join the Shroom Labs beta for Shrooly owners · Shroom Labs",
  description: "Free beta for Shrooly owners: OpenShrooly firmware, your chamber on your phone, free grow profiles. First 50 linked chambers. Install in about 5 minutes.",
  answer: "If your Shrooly sits unused because the app stopped working, this beta puts it back to work. It is free. Spots are limited to the first 50 linked chambers.",
  faq: [
    { q: "Does it cost anything?", a: "No. The firmware, the dashboard, and the grow profiles are free in the beta." },
    { q: "Can I install from my phone?", a: "No. The install needs a computer with Chrome or Edge and a USB-C data cable. Linking happens on your phone." },
    { q: "Do I need an account?", a: "Not to grow. An account adds the dashboard, your chamber on your phone, and email alerts." },
    { q: "Who makes this?", a: "Shroom Labs builds on OpenShrooly, the open source firmware started by Graham Stewart (grahamsz). We are not made by or affiliated with the company behind Shrooly." },
  ],
  steps: [
    "Install. On a computer with Chrome or Edge, plug the chamber in with a USB-C data cable and open the install page. About 5 minutes. A phone cannot do this step.",
    "Link. On the chamber, press button 4, choose Link this device, and scan the QR code with your phone.",
    "Done. Your chamber shows up in your account. Pick a profile and grow.",
  ],
};

function breadcrumbs(rows) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: rows.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })),
  };
}

export function profileJsonLd(profile) {
  const url = profileUrl(profile);
  const photo = photoRecordFor(profile);
  const image = photo ? speciesImageObject(photo, SITE) : ogImage(profile);
  const guide = isGuideProfile(profile);
  const article = {
    "@type": "Article",
    "@id": `${url}#article`,
    headline: guide ? `How to grow ${profile.name} at home` : `${profile.name} grow profile`,
    description: guide ? directAnswer(profile) : answerFirst(profile),
    dateModified: lastUpdated(profile),
    url,
    mainEntityOfPage: url,
    image,
    inLanguage: "en",
    isAccessibleForFree: !isPaid(profile),
    author: ORG_REF,
    publisher: ORG_REF,
  };
  const graph = [article];
  if (!isPaid(profile)) {
    const howto = {
      "@type": "HowTo",
      "@id": `${url}#howto`,
      name: `How to grow ${profile.name} at home`,
      description: setpointLine(profile),
      totalTime: `P${daysToFruit(profile)}D`,
      step: (profile.stages || []).map((s, i) => ({
        "@type": "HowToStep",
        position: i + 1,
        name: s.name,
        text: `${durationLabel(s.duration_days)} at ${tempText(s.temperature_c)} and ${s.humidity_percent}% humidity, ${freshAirLabel(s)}. Light: ${lightText(profile, s).toLowerCase()}.${s.notes ? " " + s.notes : ""}`,
      })),
    };
    if (photo) howto.image = image;
    graph.push(howto);
  }
  if (isPaid(profile) && !isPsi(profile)) {
    graph.push({
      "@type": "Product",
      "@id": `${url}#product`,
      name: `${profile.name} grow profile`,
      sku: profile.id,
      url,
      description: answerFirst(profile),
      image,
      category: "Mushroom grow profile (digital)",
      brand: ORG_REF,
      offers: {
        "@type": "Offer",
        price: (Number(profile.pricing?.amount_cents || 0) / 100).toFixed(2),
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        url,
        seller: ORG_REF,
        hasMerchantReturnPolicy: RETURN_POLICY,
      },
    });
  }
  if (guide) {
    graph.push({
      "@type": "FAQPage",
      "@id": `${url}#faq`,
      mainEntity: profileFaq(profile).map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
    });
  }
  graph.push(
    isPsi(profile)
      ? breadcrumbs([["Home", `${SITE}/`], [profile.name, url]])
      : breadcrumbs([["Home", `${SITE}/`], ["Grow guides", `${SITE}/grow`], [profile.name, url]])
  );
  return { "@context": "https://schema.org", "@graph": graph };
}

export const FAQ = [
  {
    q: "What is the easiest mushroom to grow at home?",
    a: "Oyster mushrooms. Pearl, blue, and pink oyster colonize fast, forgive small mistakes, and fruit in about three to four weeks in these profiles. Lion's Mane is a good second choice.",
  },
  {
    q: "What conditions do mushrooms need to fruit?",
    a: "Most culinary mushrooms colonize warm and dark, then fruit cooler with high humidity, regular fresh air, and some light. The exact numbers change by species, and each grow guide on this site lists them stage by stage.",
  },
  {
    q: "How do I apply a Profile to a chamber?",
    a: "Pick a culinary Profile, pull it to your Hub on your home network, then apply a stage. The Hub talks to OpenShrooly. No cloud is required to grow.",
  },
  {
    q: "What is the Hub?",
    a: "Hub is the local app that stores Profiles and sends each stage's temperature, humidity, light, and fresh air settings to a chamber. It runs on a computer on your network.",
  },
  {
    q: "Does this work with a Shrooly device?",
    a: "Yes. Works with Shrooly devices running OpenShrooly. Shroom Labs is the profile library, not the hardware brand.",
  },
  {
    q: "Do I need the cloud?",
    a: "No. Growing runs on your chamber and your own network. Linking a chamber to your account is optional and adds remote viewing and email alerts. Local controls keep working if the internet is down.",
  },
  {
    q: "How do I link my chamber to my account?",
    a: "On OpenShrooly 1.0.6-sl.1 or later, press button 4 on the chamber to open the menu, choose Link this device, and scan the QR code with your phone while signed in to shroomlabs.io. You can also type the 6-character code on the link page. The same menu item shows who the chamber is linked to and can unlink it. Linking is optional and in open beta.",
  },
  {
    q: "How long does pearl oyster take?",
    a: "Pearl Oyster is about 29 days from start to fruit in cool, humid conditions with plenty of fresh air once pins form.",
  },
  {
    q: "Why do lion's mane spines turn yellow?",
    a: "Usually too much fresh air or too little humidity. Lion's Mane fruits best around 17 °C and 90% humidity with moderate fresh air.",
  },
  {
    q: "What humidity does shiitake want?",
    a: "Shiitake fruits cooler and a bit drier than oyster. Keep the block moist, not dripping, after the browning rest.",
  },
];

function resourceList() {
  return PSI_RESOURCES.map(
    (r) =>
      `<li><a href="${escapeHtml(r.url)}" rel="nofollow noopener" target="_blank">${escapeHtml(r.name)}</a>. ${escapeHtml(r.note)}</li>`
  ).join("");
}

export function offMenuNoticeHtml() {
  return `<aside class="legal legal-prominent" role="note"><p>${escapeHtml(PSI_RESEARCH_NOTICE)}</p><p>${escapeHtml(PSI_LEGAL_NOTICE)}</p></aside>\n      `;
}

export function microscopySection() {
  return `<section class="resources" aria-labelledby="microscopy-heading">
    <h2 id="microscopy-heading">Microscopy and research resources</h2>
    <p class="muted">${escapeHtml(PSI_RESOURCE_DISCLAIMER)}</p>
    <p>${escapeHtml(PSI_SPORE_LAW)}</p>
    <ul>${resourceList()}</ul>
  </section>`;
}

export function siteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        ...ORG_REF,
        hasMerchantReturnPolicy: RETURN_POLICY,
        description: ABOUT,
        logo: ORG_LOGO,
        image: ORG_LOGO,
        sameAs: SAME_AS,
        contactPoint: { "@type": "ContactPoint", contactType: "customer support", url: `${SITE}/contact`, availableLanguage: "en" },
      },
      {
        "@type": "WebSite",
        "@id": `${SITE}/#website`,
        url: `${SITE}/`,
        name: "Shroom Labs",
        alternateName: ["ShroomLabs", "shroomlabs.io"],
        description: ABOUT,
        inLanguage: "en",
        publisher: { "@id": `${SITE}/#org` },
        potentialAction: {
          "@type": "SearchAction",
          target: { "@type": "EntryPoint", urlTemplate: `${SITE}/?q={search_term_string}#library` },
          "query-input": "required name=search_term_string",
        },
      },
    ],
  };
}

/** Shared head tags. Every page gets the same set, in the same order. */
/** Google Analytics 4 measurement id. public/js/ga.js holds the config, since the CSP allows no inline script. */
export const GA_ID = "G-RKQ4CBEZWY";

/** GA tags for the shared head. Pages with analytics: false (sign-in callback, token links, Off-menu) never load it. */
export function renderAnalytics() {
  return [`<script async src="https://www.googletagmanager.com/gtag/js?id=${GA_ID}"></script>`, `<script src="/js/ga.js" defer></script>`];
}

export function renderHead({ title, description, path, robots = "index,follow", image = ogImage(), type = "website", modified, jsonLd, analytics = true, schema = true }) {
  const canonical = `${SITE}${path}`;
  const lines = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}">`,
    `<meta name="robots" content="${escapeHtml(robots)}">`,
    `<link rel="canonical" href="${escapeHtml(canonical)}">`,
    `<meta property="og:site_name" content="Shroom Labs">`,
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:url" content="${escapeHtml(canonical)}">`,
    `<meta property="og:image" content="${escapeHtml(image)}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${escapeHtml(title)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escapeHtml(title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(description)}">`,
    `<meta name="twitter:image" content="${escapeHtml(image)}">`,
  ];
  if (modified) lines.push(`<meta property="article:modified_time" content="${escapeHtml(modified)}">`);
  // Every indexable page gets the shared baseline (page node, breadcrumb, site link). schema: false opts a page out entirely.
  const graph = schema === false || /noindex/.test(robots) ? undefined : enrichJsonLd(jsonLd, { path, title, description, modified });
  if (graph) lines.push(`<script type="application/ld+json">${JSON.stringify(graph).replaceAll("<", "\\u003c")}</script>`);
  if (analytics) lines.push(...renderAnalytics());
  return lines.join("\n  ");
}

export const PWA_THEME = "#07110e";

export const PWA_HEAD = [
  `<link rel="manifest" href="/manifest.webmanifest">`,
  `<meta name="theme-color" content="${PWA_THEME}">`,
  `<meta name="mobile-web-app-capable" content="yes">`,
  `<meta name="apple-mobile-web-app-capable" content="yes">`,
  `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`,
  `<meta name="apple-mobile-web-app-title" content="Shroom Labs">`,
  `<script src="/js/pwa.js?v=2" defer></script>`,
].join("\n  ");

export const FONT_PRELOAD = [
  `<link rel="preload" href="/fonts/atkinson-400.woff2" as="font" type="font/woff2" crossorigin>`,
  `<link rel="preload" href="/fonts/fraunces-600.woff2" as="font" type="font/woff2" crossorigin>`,
].join("\n  ");

/** Handwritten pages (home, Coach, device) skip the generated shell, so they need the same font preload. */
export function stampFonts(html) {
  if (html.includes("/fonts/atkinson-400.woff2")) return html;
  return html.replace(
    /<link rel="stylesheet" href="\/css\/style\.css">/,
    `${FONT_PRELOAD}\n  <link rel="stylesheet" href="/css/style.css">`
  );
}

/** Preload the first library card photo so phones do not wait on /api/profiles for LCP. */
export function homeLcpPreload(cardsHtml) {
  const img = String(cardsHtml).match(/<img\b[^>]*fetchpriority="high"[^>]*>/);
  if (!img) return "";
  const tag = img[0];
  const srcset = tag.match(/\bsrcset="([^"]+)"/)?.[1] || "";
  const sizes = tag.match(/\bsizes="([^"]+)"/)?.[1] || "";
  const src = tag.match(/\bsrc="([^"]+)"/)?.[1] || "";
  const webp640 = srcset
    .split(",")
    .map((part) => part.trim())
    .find((part) => part.endsWith(" 640w"))
    ?.replace(/\s+640w$/, "");
  const href = webp640 || src;
  if (!href) return "";
  const extra = [srcset ? `imagesrcset="${srcset}"` : "", sizes ? `imagesizes="${sizes}"` : ""].filter(Boolean).join(" ");
  return `<link rel="preload" as="image" href="${href}" ${extra} fetchpriority="high">`.replace(/\s+/g, " ");
}

export function stampHomeLibrary(html, profiles) {
  if (!html.includes("<!--HOME_LIBRARY-->")) return html;
  const cards = renderProfileCards(homePreviewProfiles(profiles));
  let out = html.replace(/<!--HOME_LIBRARY-->[\s\S]*?<!--\/HOME_LIBRARY-->/, `<!--HOME_LIBRARY-->\n      ${cards}\n      <!--/HOME_LIBRARY-->`);
  const preload = homeLcpPreload(cards);
  if (preload && !out.includes('rel="preload" as="image"')) {
    if (out.includes("/fonts/atkinson-400.woff2")) {
      out = out.replace(
        /<link rel="preload" href="\/fonts\/atkinson-400\.woff2"/,
        `${preload}\n  <link rel="preload" href="/fonts/atkinson-400.woff2"`
      );
    } else {
      out = out.replace(/<link rel="stylesheet" href="\/css\/style\.css">/, `${preload}\n  <link rel="stylesheet" href="/css/style.css">`);
    }
  }
  return out;
}

/** Insert or refresh the PWA head tags without duplicating them. */
export function stampPwa(html) {
  const block = `<!--PWA-->\n  ${PWA_HEAD}\n  <!--/PWA-->`;
  let out = html.replace(/\n  <!--PWA-->[\s\S]*?<!--\/PWA-->\n?/g, "\n");
  if (out.includes('rel="apple-touch-icon"')) {
    return out.replace(
      /<link rel="apple-touch-icon" href="\/apple-touch-icon.png">/,
      `<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n  ${block}`
    );
  }
  return out.replace("</head>", `  ${block}\n</head>`);
}

function shell({ head, activeId, hideCoach = false, body, script = "/js/lite.js" }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <!--SEO_HEAD-->
  ${renderHead(head)}
  <!--/SEO_HEAD-->
  <link rel="preload" href="/fonts/atkinson-400.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/fonts/fraunces-600.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/css/style.css">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="/favicon.png" sizes="32x32" type="image/png">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <!--PWA-->
  ${PWA_HEAD}
  <!--/PWA-->
  <script src="/js/config.js"></script>
</head>
<body data-page="${escapeHtml(activeId || "page")}"${hideCoach ? ' data-coach-off' : ""}>
  <!--CHROME_HEADER-->
  ${renderHeader(activeId)}
  <!--/CHROME_HEADER-->
  <main id="main">${body}</main>
  <!--CHROME_FOOTER-->
  ${renderFooter()}
  <!--/CHROME_FOOTER-->
  <script type="module" src="${script}"></script>
</body>
</html>
`;
}

function faqHtml(items, level = "h3") {
  return items.map((item) => `<${level}>${escapeHtml(item.q)}</${level}><p>${escapeHtml(item.a)}</p>`).join("");
}

function crumbsHtml(rows) {
  return `<nav class="crumbs" aria-label="Breadcrumb"><ol>${rows
    .map(([name, href], i) => (i === rows.length - 1 ? `<li aria-current="page">${escapeHtml(name)}</li>` : `<li><a href="${href}">${escapeHtml(name)}</a></li>`))
    .join("")}</ol></nav>`;
}

function updatedHtml(date, { byline = false } = {}) {
  return `<p class="updated muted">${byline ? `${BYLINE_HTML} · ` : ""}Updated <time datetime="${date}">${date}</time></p>`;
}

function chefVersionsHtml(profile, profiles) {
  const versions = chefVersions(profile, profiles);
  if (!versions.length) return "";
  return `<h2>Is there a Chef's line version of ${escapeHtml(profile.name)}?</h2><p>Yes. ${versions
    .map((v) => `<a href="/profiles/${escapeHtml(v.id)}">${escapeHtml(v.name)}</a> (${price(v)}, one time)`)
    .join(" and ")} keeps the same species and adds a method aimed at a specific result in the kitchen. The free guide above stays free. See the <a href="/chefs-line">Chef's line</a> for the rest.</p>`;
}

/** Full grow guide for a free culinary or functional Profile. Every number comes from the profile JSON. */
export function renderGuideProfilePage(profile, profiles = []) {
  const tools = `/profile?id=${encodeURIComponent(profile.id)}`;
  const art = speciesArt(profile.species, profile.strain, profile.name, profile.pack, { priority: true, id: profile.id });
  const updated = lastUpdated(profile);
  const timeline = stageRows(profile)
    .map(
      ({ stage, from, to }) =>
        `<li><strong>Day ${from}${to > from ? ` to ${to}` : ""}: ${escapeHtml(stage.name)}</strong>${stage.notes ? `<p>${escapeHtml(stage.notes)}</p>` : ""}</li>`
    )
    .join("");
  const problems = commonProblems(profile)
    .map((item) => {
      const href = item.guide ? guideHref(item.guide) : "";
      return `<h3>${escapeHtml(item.q)}</h3><p>${escapeHtml(item.a)}${href ? ` <a href="${href}">More on this</a>.` : ""}</p>`;
    })
    .join("");
  const related = relatedProfiles(profile, profiles);
  const guides = GUIDES.filter((g) => g.profileLink !== false).slice(0, 4);
  const substrateLine = SUBSTRATE_SPECIES.has(profile.id) ? ` Mixing your own substrate for ${escapeHtml(profile.name)}? Scale a recipe with the <a href="/tools/substrate-calculator">mushroom substrate calculator</a>.` : "";
  const name = escapeHtml(profile.name);
  const body = `
    <article class="profile-page guide-page" data-sl-view-item="${escapeHtml(JSON.stringify(profileItem(profile)))}">
      ${crumbsHtml([["Home", "/"], ["Grow guides", "/grow"], [profile.name, ""]])}
      ${art ? `<div class="card profile-page-art">${art}</div>` : ""}
      <p class="eyebrow">Culinary Profile</p>
      <h1>How to grow ${name} at home</h1>
      <p class="muted">${escapeHtml(profile.species || "")}${profile.strain ? `, ${escapeHtml(profile.strain)}` : ""}</p>
      ${updatedHtml(updated)}
      ${renderGlanceStrip(profile)}
      <p class="actions"><a class="button" href="${tools}" rel="nofollow">Use this profile on your chamber</a></p>
      ${renderPlanGrow(profile)}
      <p class="lede answer-first">${escapeHtml(directAnswer(profile))}</p>
      ${profile.summary ? `<p>${escapeHtml(profile.summary)}</p>` : ""}
      <p>These profiles run on a Shrooly chamber with OpenShrooly, and on other <a href="/chambers">supported chambers</a>. If the old Shrooly app stopped working, read <a href="/what-happened-to-shrooly">what happened to Shrooly</a>.</p>
      <h2>What conditions does ${name} need at each stage?</h2>
      ${renderStageConditions(profile)}
      <h2>How long does ${name} take to grow?</h2>
      <p>About ${daysToFruit(profile)} days from the start of colonization to the end of the first harvest window.</p>
      <ol class="grow-timeline">${timeline}</ol>
      <p>Not sure ${name} is the right mushroom for your room? Try the <a href="/tools/species-finder">species finder</a>.</p>
      <p>Get dates for each stage from your own start day with the <a href="/tools/grow-timeline?species=${escapeHtml(profile.id)}">grow timeline calculator</a>, estimate a harvest with the <a href="/tools/yield-calculator?species=${escapeHtml(profile.id)}">yield calculator</a>, or compare every species in <a href="/guides/how-long-to-grow-mushrooms">how long mushrooms take to grow</a>.</p>
      ${renderLightRecipe(profile)}
      <h2>What goes wrong when growing ${name}?</h2>
      ${problems}
      <p>Kit or block doing nothing? Work through <a href="/guides/mushroom-grow-kit-not-growing">grow kit not growing</a>. To check your fresh air, put your chamber size and fan into the <a href="/tools/fresh-air-planner?species=${escapeHtml(profile.id)}">fresh air planner</a>.${substrateLine}</p>
      <h2>${name} growing FAQ</h2>
      ${faqHtml(profileFaq(profile))}
      ${chefVersionsHtml(profile, profiles)}
      ${
        related.length
          ? `<h2>Related grow guides</h2><ul class="faq-links">${related
              .map((p) => `<li><a href="/profiles/${escapeHtml(p.id)}">How to grow ${escapeHtml(p.name)}</a></li>`)
              .join("")}${guides.map((g) => `<li><a href="/guides/${g.slug}">${escapeHtml(g.h1)}</a></li>`).join("")}${
              guides.some((g) => g.slug === "mushroom-contamination")
                ? ""
                : `<li><a href="/guides/mushroom-contamination">Is my mushroom block contaminated?</a></li>`
            }<li><a href="/grow">Mushroom growing temperature and humidity chart for all species</a></li></ul>`
          : ""
      }
      <p class="actions"><a class="button" href="${tools}" rel="nofollow">Download, rate, or report a grow</a></p>
      ${renderSources(profile)}
    </article>`;
  return shell({
    head: {
      title: seoTitle(profile),
      description: guideDescription(profile),
      path: `/profiles/${profile.id}`,
      image: ogImage(profile),
      type: "article",
      modified: updated,
      jsonLd: profileJsonLd(profile),
    },
    activeId: "profiles",
    body,
  });
}

function freeBaseHtml(profile, profiles) {
  const base = freeBase(profile, profiles);
  if (!base) return "";
  return `<p>Want the standard method first? Read the free guide, <a href="/profiles/${escapeHtml(base.id)}">how to grow ${escapeHtml(base.name)} at home</a>, with every stage, the fresh air it needs, and what goes wrong.</p>`;
}

export function renderProfilePage(profile, profiles = []) {
  if (isGuideProfile(profile)) return renderGuideProfilePage(profile, profiles);
  const psi = isPsi(profile);
  const paid = isPaid(profile);
  const stages = paid
    ? (profile.stages || [])
        .map((s) => `<li><strong>${escapeHtml(s.name)}</strong><span class="muted"> ${escapeHtml(durationLabel(s.duration_days))}</span></li>`)
        .join("")
    : "";
  const legal = psi ? offMenuNoticeHtml() : "";
  const tools = `/profile?id=${encodeURIComponent(profile.id)}`;
  const cta = paid
    ? `<p class="actions"><a class="button" href="${tools}" rel="nofollow">Buy for ${price(profile)}</a></p>`
    : `<p class="actions"><a class="button" href="${tools}" rel="nofollow">Download, rate, or report a grow</a></p>`;
  const art = speciesArt(profile.species, profile.strain, profile.name, profile.pack, { priority: true, id: profile.id });
  // js/ga.js sends view_item from this. Off-menu pages have no analytics and no attribute.
  const viewItem = psi ? "" : ` data-sl-view-item="${escapeHtml(JSON.stringify(profileItem(profile)))}"`;
  const body = `
    <article class="profile-page"${viewItem}>
      ${legal}${art ? `<div class="card profile-page-art">${art}</div>` : ""}
      <p class="eyebrow">${psi ? "Off-menu Profile" : isChef(profile) ? `<a href="/chefs-line">Chef's line</a>` : paid ? "Paid culinary Profile" : "Culinary Profile"}</p>
      <h1>${escapeHtml(profile.name)}</h1>
      <p class="muted">${escapeHtml(profile.species || "")}${profile.strain ? `, ${escapeHtml(profile.strain)}` : ""}</p>
      ${renderGlanceStrip(profile)}
      ${cta}
      ${renderPlanGrow(profile)}
      <p class="lede answer-first">${escapeHtml(setpointLine(profile))}</p>
      ${profile.summary ? `<p>${escapeHtml(profile.summary)}</p>` : ""}
      <h2>${paid ? "Stages" : "Grow parameters"}</h2>
      ${paid ? `<ol class="grow-timeline">${stages}</ol>` : renderStageConditions(profile)}
      ${freeBaseHtml(profile, profiles)}
      ${paid ? `<p class="muted">Temperatures, humidity, and notes unlock after purchase. It is a one-time purchase, and the profile stays in your account for good.</p>` : ""}
      ${renderLightRecipe(profile)}
      ${psi ? microscopySection() : `<p>This profile runs on a Shrooly chamber with OpenShrooly, and on other <a href="/chambers">supported chambers</a>. If the old Shrooly app stopped working, read <a href="/what-happened-to-shrooly">what happened to Shrooly</a>.</p>`}
      ${isPaid(profile) ? "" : renderSources(profile)}
    </article>`;
  return shell({
    head: {
      title: seoTitle(profile),
      description: seoDescription(profile),
      path: `/profiles/${profile.id}`,
      // Off-menu pages are indexable (Mike, 2026-10-27) but carry no structured data, analytics, paid items, or Coach.
      robots: "index,follow",
      image: ogImage(profile),
      type: "article",
      jsonLd: psi ? undefined : profileJsonLd(profile),
      schema: !psi,
      analytics: !psi,
    },
    activeId: "profiles",
    hideCoach: psi,
    body,
  });
}

export function renderFaqPage(profiles = []) {
  const culinary = profiles.filter(isSearchProfile);
  const linkList = (rows) =>
    `<ul class="faq-links">${rows.map((p) => `<li><a href="/profiles/${escapeHtml(p.id)}">${escapeHtml(p.name)}</a>. ${escapeHtml(setpointLine(p))}</li>`).join("")}</ul>`;
  const items = FAQ.map((item) => `<h2>${escapeHtml(item.q)}</h2><p class="answer-first">${escapeHtml(item.a)}</p>`).join("");
  return shell({
    head: PAGES["faq.html"],
    activeId: "faq",
    body: `<article class="profile-page"><p class="eyebrow">FAQ</p><h1>Answers, then the chamber.</h1>${items}<h2>Culinary Profiles</h2>${linkList(culinary)}<p><a href="/grow">Compare the mushroom growing temperature and humidity chart for every species</a></p></article>`,
  });
}

/** /grow: every species with its fruiting conditions in one table, plus the guides. */
function andList(items) {
  return items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

function median(nums) {
  const a = [...nums].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

function oysterTempAnswer(rows) {
  const oysters = rows.filter((p) => (p.tags || []).includes("oyster"));
  const cool = oysters.filter((p) => Number(fruiting(p).temperature_c) < 20);
  const warm = oysters.filter((p) => Number(fruiting(p).temperature_c) >= 20);
  const range = (list) => `${tempText(Math.min(...list.map((p) => Number(fruiting(p).temperature_c))))} to ${tempText(Math.max(...list.map((p) => Number(fruiting(p).temperature_c))))}`;
  return `It depends on the type. ${andList(cool.map((p) => p.name))} fruit cool, at ${range(cool)}. ${andList(warm.map((p) => p.name))} fruit warm, at ${range(warm)}.`;
}

export function hubFaq(profiles) {
  const rows = profiles.filter(isGuideProfile);
  const temps = rows.map((p) => Number(fruiting(p).temperature_c));
  const hums = rows.map((p) => Number(fruiting(p).humidity_percent));
  const fast = [...rows].sort((a, b) => daysToFruit(a) - daysToFruit(b)).slice(0, 3);
  const colTemps = rows.map((p) => Number(firstStage(p).temperature_c));
  const drops = rows.map((p) => Number(firstStage(p).temperature_c) - Number(fruiting(p).temperature_c));
  const warm = rows.filter((p) => Number(fruiting(p).temperature_c) >= 20).sort((a, b) => Number(fruiting(b).temperature_c) - Number(fruiting(a).temperature_c));
  const cool = rows.filter((p) => Number(fruiting(p).temperature_c) < 20);
  const beginner = rows.filter((p) => (p.tags || []).includes("beginner") && (p.tags || []).includes("oyster"));
  return [
    {
      q: "What is the best temperature for growing mushrooms?",
      a: `Fruiting temperatures in this library run from ${tempText(Math.min(...temps))} to ${tempText(Math.max(...temps))}, depending on the species. Colonization usually runs a few degrees warmer than fruiting.`,
    },
    {
      q: "What is the best humidity for growing mushrooms?",
      a: `Between ${Math.min(...hums)}% and ${Math.max(...hums)}% while fruiting for the species here. Most sit near 90%.`,
    },
    {
      q: "What temperature do mushrooms colonize at?",
      a: `Colonization runs at ${tempText(Math.min(...colTemps))} to ${tempText(Math.max(...colTemps))} across the species here, and ${colTemps.filter((t) => t >= 22 && t <= 25).length} of ${colTemps.length} sit between ${tempText(22)} and ${tempText(25)}. Spawn run is the warm, dark stage. Fruiting is usually ${median(drops)} °C cooler.`,
    },
    {
      q: "What is the ideal fruiting temperature for oyster mushrooms?",
      a: oysterTempAnswer(rows),
    },
    {
      q: "Which mushrooms fruit at warm temperatures?",
      a: `Species that fruit at ${tempText(20)} or higher in this library: ${andList(warm.map((p) => `${p.name} at ${tempText(Number(fruiting(p).temperature_c))}`))}. They are the easier picks in a warm room. The other ${cool.length} species fruit at ${tempText(Math.max(...cool.map((p) => Number(fruiting(p).temperature_c))))} or less.`,
    },
    {
      q: "Which mushrooms grow fastest?",
      a: `${fast.map((p) => `${p.name} (about ${daysToFruit(p)} days)`).join(", ")} are the quickest profiles in this library, from the start of colonization to the end of the first harvest window.`,
    },
    {
      q: "What is the easiest mushroom to grow at home?",
      a: `Oyster mushrooms. ${beginner.map((p) => p.name).join(", ")} are tagged beginner here because they colonize fast and forgive small mistakes.`,
    },
  ];
}

/** Original read of the library: how far fruiting sits below colonizing, and who breaks the pattern. */
function hubTempSection(profiles) {
  const rows = profiles.filter(isGuideProfile);
  const drop = (p) => Number(firstStage(p).temperature_c) - Number(fruiting(p).temperature_c);
  const flat = rows.filter((p) => drop(p) <= 4).sort((a, b) => drop(a) - drop(b) || a.name.localeCompare(b.name));
  const biggest = [...rows].sort((a, b) => drop(b) - drop(a) || a.name.localeCompare(b.name)).slice(0, 3);
  const med = median(rows.map(drop));
  return `<h2>How much cooler is fruiting than colonizing?</h2>
      <p>For the middle species in this library, fruiting runs ${med} °C (${Math.round(med * 1.8)} °F) cooler than colonizing. For many species, a drop in temperature along with more fresh air helps trigger pins. The biggest drops are ${andList(biggest.map((p) => `<a href="/profiles/${escapeHtml(p.id)}">${escapeHtml(p.name)}</a>`))}, at ${drop(biggest[biggest.length - 1])} °C or more. ${andList(flat.map((p) => `<a href="/profiles/${escapeHtml(p.id)}">${escapeHtml(p.name)}</a>`))} drop ${drop(flat[flat.length - 1])} °C or less, so they need the least cooling and are the easy picks if you cannot cool a chamber.</p>`;
}

const HUB_HOWTO = {
  name: "How to use the mushroom growing temperature chart",
  description: "Find your mushroom in the chart, then set the room or chamber for each stage.",
  steps: [
    "Find your mushroom in the table and note its colonizing temperature, fruiting temperature, and fruiting humidity.",
    "Keep the block or bag at the colonizing temperature, in the dark, until it is white all the way through.",
    "Move to the fruiting temperature, raise the humidity to the fruiting number, and add fresh air and light.",
    "Open the species page for stage lengths, fresh air and light settings, or run your dates in the grow timeline calculator.",
  ],
};

/** The plain answer at the top of /grow, built from the same profile numbers as the table. */
function hubQuickAnswer(profiles) {
  const rows = profiles.filter(isGuideProfile);
  const temps = rows.map((p) => Number(fruiting(p).temperature_c));
  const hums = rows.map((p) => Number(fruiting(p).humidity_percent));
  const drop = median(rows.map((p) => Number(firstStage(p).temperature_c) - Number(fruiting(p).temperature_c)));
  return `Most mushrooms fruit at ${tempText(Math.min(...temps))} to ${tempText(Math.max(...temps))} and ${Math.min(...hums)}% to ${Math.max(...hums)}% humidity, and most sit near 90%. They colonize warmer, then fruit about ${drop} °C (${Math.round(drop * 1.8)} °F) cooler. For oysters it depends on the type. ${oysterTempAnswer(rows).replace(/^It depends on the type\. /, "")} Find your mushroom in the chart, then open it for each stage.`;
}

export function renderHubPage(profiles) {
  const rows = hubRows(profiles);
  const level = (p) => ((p.tags || []).find((t) => ["beginner", "intermediate", "advanced"].includes(t)) || "").replace(/^./, (c) => c.toUpperCase());
  const table = rows
    .map((p) => {
      const f = fruiting(p);
      const link = `<a href="/profiles/${escapeHtml(p.id)}">${escapeHtml(p.name)}</a>`;
      if (isPaid(p)) return `<tr><th scope="row">${link}</th><td colspan="4">Paid profile</td><td>${daysToFruit(p)}</td><td>${escapeHtml(level(p))}</td></tr>`;
      return `<tr><th scope="row">${link}</th><td>${escapeHtml(tempText(firstStage(p).temperature_c))}</td><td>${escapeHtml(tempText(f.temperature_c))}</td><td>${f.humidity_percent}%</td><td>${lightHours(p, f)} h</td><td>${daysToFruit(p)}</td><td>${escapeHtml(level(p))}</td></tr>`;
    })
    .join("");
  const faq = hubFaq(profiles);
  const guides = GUIDES.length
    ? `<h2>Grow guides</h2><ul class="faq-links">${GUIDES.map((g) => `<li><a href="/guides/${g.slug}">${escapeHtml(g.h1)}</a>. ${escapeHtml(g.description)}</li>`).join("")}</ul>`
    : "";
  const toolsList = `<h2>Free grow tools</h2><ul class="faq-links">${TOOL_PAGES.map((t) => `<li><a href="${t.path}">${escapeHtml(t.h1)}</a>. ${escapeHtml(t.description)}</li>`).join("")}<li><a href="/tools">All free grow tools</a></li></ul>`;
  const body = `
    <article class="profile-page guide-page">
      ${crumbsHtml([["Home", "/"], ["Grow guides", ""]])}
      <p class="eyebrow">Grow guides</p>
      <h1>Mushroom growing temperature and humidity chart for ${rows.length} species</h1>
      ${updatedHtml(HUB_UPDATED.value)}
      <p class="lede answer-first">${escapeHtml(hubQuickAnswer(profiles))}</p>
      <div class="table-wrap"><table class="conditions-table">
        <caption>Colonizing and fruiting conditions by species</caption>
        <thead><tr><th scope="col">Species</th><th scope="col">Colonizing temp</th><th scope="col">Fruiting temp</th><th scope="col">Fruiting humidity</th><th scope="col">Light</th><th scope="col">Days</th><th scope="col">Level</th></tr></thead>
        <tbody>${table}</tbody>
      </table></div>
      <h2>How do I use the mushroom growing temperature chart?</h2>
      <ol>${HUB_HOWTO.steps.map((t) => `<li>${t.replace("grow timeline calculator", '<a href="/tools/grow-timeline">grow timeline calculator</a>')}</li>`).join("")}</ol>
      ${hubTempSection(profiles)}
      ${chefLineTeaser(profiles)}
      <p>Growing in a Shrooly or another chamber? See the <a href="/chambers">supported chambers</a>, or read <a href="/what-happened-to-shrooly">what happened to Shrooly</a> if your app stopped working.</p>
      <p>If you see green, black, pink, or slimy patches on a block, read <a href="/guides/mushroom-contamination">how to tell mold from healthy mycelium</a>, or tap through the <a href="/tools/diagnose">mushroom symptom diagnoser</a>. More troubleshooting notes live on the <a href="/blog">blog</a>.</p>
      ${guides}
      ${toolsList}
      <h2>Common questions</h2>
      ${faqHtml(faq)}
    </article>`;
  return shell({ head: hubHead(profiles), activeId: "grow", body });
}

const HUB_UPDATED = { value: TODAY };
/** Bump when the /grow template itself changes, so the page date moves even if no profile did. */
const HUB_TEMPLATE_UPDATED = "2026-12-23";

/** The conditions table lists one row per free profile. Chef's line methods have their own page. */
function hubRows(profiles) {
  return profiles.filter((p) => isSearchProfile(p) && !isChef(p)).sort((a, b) => a.name.localeCompare(b.name));
}

function chefLineTeaser(profiles) {
  const chefs = profiles.filter((p) => isSearchProfile(p) && isChef(p));
  if (!chefs.length) return "";
  return `<h2>Chef's line</h2><p>${chefs.length} paid profiles for a better plate, like dense lion's mane and flower cap shiitake. Each is a one-time purchase that stays in your account. <a href="/chefs-line">See the Chef's line</a>.</p>`;
}

export function chefLineFaq() {
  return [
    {
      q: "What is the Chef's line?",
      a: "Paid grow profiles that aim at a specific result in the kitchen, such as a denser head, a thicker stem, a cracked flower cap, or a deeper color. Each one runs on a Shrooly chamber with OpenShrooly and is backed by published sources.",
    },
    {
      q: "Do I keep a profile after I buy it?",
      a: "Yes. It is a one-time purchase, not a subscription. The full recipe unlocks on your account and stays there. You can find it under Purchases on your account page.",
    },
    {
      q: "What do I get when I buy one?",
      a: "Every stage with its temperature, humidity, fresh air, and light, the stage notes, the light recipe, and the sources behind them. Your hub can pull it and apply it to your chamber.",
    },
    {
      q: "Are the photos from these profiles?",
      a: "No. They are licensed photos of the same species, credited under each one. They show the mushroom, not a harvest from this profile.",
    },
  ];
}

export function renderChefsLinePage(profiles) {
  const chefs = profiles.filter((p) => isSearchProfile(p) && isChef(p)).sort((a, b) => a.name.localeCompare(b.name));
  const faq = chefLineFaq();
  const body = `
    <article class="profile-page guide-page chefs-line-page">
      ${crumbsHtml([["Home", "/"], ["Chef's line", ""]])}
      <p class="eyebrow">Chef's line</p>
      <h1>Chef's line: specialty grow profiles for a better harvest</h1>
      <p class="lede answer-first">${chefs.length} paid profiles, each tuned for one result you can taste or see: dense lion's mane, flower cap shiitake, thick king oyster stems, bright pink oysters, and more. Each is a one-time purchase. Once you buy it, the full recipe is yours for good.</p>
      <p class="muted">Every profile runs on a Shrooly chamber with OpenShrooly. Most cost $2.99. The most involved ones cost $3.99.</p>
    </article>
    <section class="library chefs-line" aria-label="Chef's line profiles" data-sl-list="chefs_line" data-sl-list-name="Chef's line" data-sl-view>
      <div class="cards">${renderProfileCards(chefs)}</div>
    </section>
    <article class="profile-page guide-page">
      <h2>Common questions</h2>
      ${faqHtml(faq)}
    </article>`;
  const description = fitDescription(
    `${chefs.length} paid mushroom grow profiles for a better harvest, like dense lion's mane and flower cap shiitake. One-time purchase, yours for good.`
  );
  return shell({
    head: {
      title: "Chef's line: specialty mushroom grow profiles · Shroom Labs",
      description,
      path: "/chefs-line",
      jsonLd: {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "CollectionPage",
            "@id": `${SITE}/chefs-line#page`,
            name: "Chef's line",
            url: `${SITE}/chefs-line`,
            description,
            publisher: ORG_REF,
            mainEntity: {
              "@type": "ItemList",
              itemListElement: chefs.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: profileUrl(p), name: p.name })),
            },
          },
          {
            "@type": "FAQPage",
            "@id": `${SITE}/chefs-line#faq`,
            mainEntity: faq.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
          },
          breadcrumbs([["Home", `${SITE}/`], ["Chef's line", `${SITE}/chefs-line`]]),
        ],
      },
    },
    activeId: "profiles",
    body,
  });
}

function hubHead(profiles) {
  const rows = hubRows(profiles);
  return {
    title: "Mushroom growing temperature chart: best temp and humidity, °F and °C",
    description: fitDescription(
      `Best temperature and humidity for growing mushrooms, in °F and °C. Colonizing and fruiting ranges, light, and days to harvest for ${rows.length} species.`
    ),
    path: "/grow",
    modified: HUB_UPDATED.value,
    jsonLd: {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "CollectionPage",
          "@id": `${SITE}/grow#page`,
          name: "Mushroom growing conditions",
          url: `${SITE}/grow`,
          dateModified: HUB_UPDATED.value,
          publisher: ORG_REF,
          mainEntity: {
            "@type": "ItemList",
            itemListElement: rows.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: profileUrl(p), name: `How to grow ${p.name}` })),
          },
        },
        {
          "@type": "FAQPage",
          "@id": `${SITE}/grow#faq`,
          mainEntity: hubFaq(profiles).map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
        },
        {
          "@type": "HowTo",
          "@id": `${SITE}/grow#howto`,
          name: HUB_HOWTO.name,
          description: HUB_HOWTO.description,
          step: HUB_HOWTO.steps.map((text, i) => ({ "@type": "HowToStep", position: i + 1, text })),
        },
        breadcrumbs([["Home", `${SITE}/`], ["Grow guides", `${SITE}/grow`]]),
      ],
    },
  };
}

/** One long-form guide from scripts/guides. Sections are trusted HTML written in this repo. */

function howtoGraph(url, howto) {
  if (!howto?.steps?.length) return [];
  return [
    {
      "@type": "HowTo",
      "@id": `${url}#howto`,
      name: howto.name,
      description: howto.description,
      step: howto.steps.map((text, i) => ({ "@type": "HowToStep", position: i + 1, text })),
    },
  ];
}

export function renderGuidePage(guide) {
  const url = `${SITE}/guides/${guide.slug}`;
  const sections = guide.sections.map((sec) => `<h2>${escapeHtml(sec.h2)}</h2>${sec.html}`).join("\n      ");
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${url}#article`,
        headline: guide.h1,
        description: guide.answer,
        url,
        mainEntityOfPage: url,
        image: pageOgImage(guide.slug),
        inLanguage: "en",
        dateModified: guide.updated,
        author: AUTHOR,
        publisher: ORG_REF,
      },
      ...(guide.faq?.length
        ? [
            {
              "@type": "FAQPage",
              "@id": `${url}#faq`,
              mainEntity: guide.faq.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
            },
          ]
        : []),
      ...howtoGraph(url, guide.howto),
      breadcrumbs([["Home", `${SITE}/`], ["Grow guides", `${SITE}/grow`], [guide.h1, url]]),
    ],
  };
  const body = `
    <article class="profile-page guide-page">
      ${crumbsHtml([["Home", "/"], ["Grow guides", "/grow"], [guide.h1, ""]])}
      <p class="eyebrow">${escapeHtml(guide.eyebrow || "Grow guide")}</p>
      <h1>${escapeHtml(guide.h1)}</h1>
      ${updatedHtml(guide.updated, { byline: true })}
      <p class="lede answer-first">${escapeHtml(guide.answer)}</p>
      ${sections}
      ${guide.faq?.length ? `<h2>FAQ</h2>${faqHtml(guide.faq)}` : ""}
      ${
        guide.related?.length
          ? `<h2>Keep reading</h2><ul class="faq-links">${guide.related.map(([label, href]) => `<li><a href="${href}">${escapeHtml(label)}</a></li>`).join("")}</ul>`
          : ""
      }
    </article>`;
  return shell({
    head: { title: guide.title, description: guide.description, path: `/guides/${guide.slug}`, type: "article", image: pageOgImage(guide.slug), modified: guide.updated, jsonLd },
    activeId: "grow",
    body,
  });
}

/** Free tool page: answer first, a working form with a server rendered example result, then how it works and an FAQ. */
export function renderToolPage(tool) {
  const url = `${SITE}${tool.path}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${url}#page`,
        name: tool.h1,
        description: tool.answer,
        url,
        inLanguage: "en",
        dateModified: tool.updated,
        isAccessibleForFree: true,
        publisher: ORG_REF,
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        mainEntity: tool.faq.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
      },
      ...(tool.app
        ? [
            {
              "@type": tool.app.type || "SoftwareApplication",
              "@id": `${url}#app`,
              name: tool.h1,
              url,
              description: tool.answer,
              applicationCategory: tool.app.applicationCategory,
              operatingSystem: tool.app.operatingSystem,
              ...(tool.app.browserRequirements ? { browserRequirements: tool.app.browserRequirements } : {}),
              isAccessibleForFree: true,
              offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
              publisher: ORG_REF,
            },
          ]
        : []),
      ...howtoGraph(url, tool.howto),
      breadcrumbs([["Home", `${SITE}/`], ["Free grow tools", `${SITE}/tools`], [tool.h1, url]]),
    ],
  };
  const howtoHtml = tool.howto ? `<h2>${escapeHtml(tool.howto.name.replace(/^How to /, "How do I "))}?</h2><ol>${tool.howto.steps.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ol>` : "";
  const sections = tool.sections.map((sec) => `<h2>${escapeHtml(sec.h2)}</h2>${sec.html}`).join("\n      ");
  const lede = escapeHtml(tool.lede || tool.answer);
  const splitOpen = tool.split ? `<div class="finder-split">` : "";
  const splitClose = tool.split ? `</div>` : "";
  const body = `
    <article class="profile-page guide-page tool-page${tool.split ? " finder-page" : ""}">
      ${crumbsHtml([["Home", "/"], ["Free grow tools", "/tools"], [tool.h1, ""]])}
      <p class="eyebrow">Free grow tool</p>
      <h1>${escapeHtml(tool.h1)}</h1>
      ${updatedHtml(tool.updated)}
      <p class="lede answer-first">${lede}</p>
      ${splitOpen}
      ${tool.form()}
      <div id="tool-result" class="tool-result" aria-live="polite">${tool.result()}</div>
      ${splitClose}
      ${howtoHtml}
      ${sections}
      <h2>FAQ</h2>${faqHtml(tool.faq)}
      <h2>Sources</h2><ul class="faq-links">${(tool.sources ? Object.values(tool.sources) : TOOL_SOURCES).map(([label, href]) => `<li><a href="${href}" rel="nofollow noopener">${escapeHtml(label)}</a></li>`).join("")}<li><a href="/grow">Shroom Labs grow profiles</a></li></ul>
      <h2>Keep reading</h2><ul class="faq-links">${tool.related.map(([label, href]) => `<li><a href="${href}">${escapeHtml(label)}</a></li>`).join("")}</ul>
    </article>`;
  return shell({
    head: { title: tool.title, description: tool.description, path: tool.path, type: "website", image: pageOgImage(tool.slug), modified: tool.updated, jsonLd },
    activeId: "grow",
    body,
    script: tool.script,
  });
}

/** /tools: every free grow tool on one page. */
export function renderToolsHub() {
  const url = `${SITE}/tools`;
  const answer = "Free mushroom growing tools: find a species, diagnose a stall, estimate a harvest, scale substrate, date each stage, and check fresh air.";
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "CollectionPage", "@id": `${url}#page`, name: "Free mushroom growing tools", description: answer, url, inLanguage: "en", dateModified: TOOLS_UPDATED, isAccessibleForFree: true, publisher: ORG_REF,
        mainEntity: { "@type": "ItemList", itemListElement: TOOL_PAGES.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.h1, url: `${SITE}${t.path}` })) } },
      breadcrumbs([["Home", `${SITE}/`], ["Free grow tools", url]]),
    ],
  };
  const body = `
    <article class="profile-page guide-page tool-page">
      ${crumbsHtml([["Home", "/"], ["Free grow tools", ""]])}
      <p class="eyebrow">Free grow tools</p>
      <h1>Free mushroom growing tools</h1>
      ${updatedHtml(TOOLS_UPDATED)}
      <p class="lede answer-first">${escapeHtml(answer)}</p>
      <div class="tool-hub-grid">${TOOL_PAGES.map(
        (t) => `<a class="tool-hub-card" href="${t.path}">
          <h2>${escapeHtml(t.short || t.h1)}</h2>
          <p class="tool-hub-sub">${escapeHtml(t.sub || t.description)}</p>
          <p class="tool-hub-best">${escapeHtml(t.best || "")}</p>
        </a>`
      ).join("")}</div>
      <h2>Keep reading</h2><ul class="faq-links"><li><a href="/grow">Mushroom growing conditions for every species</a></li><li><a href="/blog">Mushroom growing blog</a></li><li><a href="/grow-log">Shroom Labs grow log</a></li></ul>
    </article>`;
  return shell({ head: { title: "Free mushroom growing tools and calculators · Shroom Labs", description: answer, path: "/tools", type: "website", modified: TOOLS_UPDATED, jsonLd }, activeId: "grow", body });
}

/** /grow-log: public log of the Shroom Labs test chambers. Only real entries, never invented readings. */
export function renderGrowLogPage() {
  const url = `${SITE}/grow-log`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebPage", "@id": `${url}#page`, name: GROW_LOG.h1, description: GROW_LOG.answer, url, inLanguage: "en", dateModified: GROW_LOG.updated, publisher: ORG_REF },
      { "@type": "FAQPage", "@id": `${url}#faq`, mainEntity: GROW_LOG.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
      breadcrumbs([["Home", `${SITE}/`], [GROW_LOG.h1, url]]),
    ],
  };
  const body = `
    <article class="profile-page guide-page grow-log-page">
      ${crumbsHtml([["Home", "/"], [GROW_LOG.h1, ""]])}
      <p class="eyebrow">Grow log</p>
      <h1>${escapeHtml(GROW_LOG.h1)}</h1>
      ${updatedHtml(GROW_LOG.updated)}
      <p class="lede answer-first">${escapeHtml(GROW_LOG.answer)}</p>
      ${renderGrowLogBody()}
      <h2>FAQ</h2>${faqHtml(GROW_LOG.faq)}
    </article>`;
  return shell({ head: { title: GROW_LOG.title, description: GROW_LOG.description, path: "/grow-log", type: "website", modified: GROW_LOG.updated, jsonLd }, activeId: "grow", body });
}

/** The one call to action every Shrooly owner page ends with. */
export function installCta(secondary = ["What happened to Shrooly?", "/what-happened-to-shrooly"]) {
  return `<div class="owner-cta"><a class="button hero-cta" href="/install">Install on your Shrooly</a>${
    secondary ? `<a class="text-link" href="${secondary[1]}">${escapeHtml(secondary[0])}</a>` : ""
  }</div>`;
}

/** Question sections that answer a search. Their visible first sentence is the FAQPage answer, word for word. */
export function ownerFaq(page) {
  return page.sections.filter((sec) => sec.faq !== false && sec.h2.endsWith("?")).map((sec) => ({ q: sec.h2, a: sec.answer }));
}

/** Top level page for Shrooly owners: answer first, question sections, sources, then the install button. */
export function renderOwnerPage(page) {
  const path = `/${page.slug}`;
  const url = `${SITE}${path}`;
  const faq = ownerFaq(page);
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${url}#article`,
        headline: page.h1,
        description: page.answer,
        url,
        mainEntityOfPage: url,
        image: pageOgImage(page.slug),
        inLanguage: "en",
        dateModified: page.updated,
        author: AUTHOR,
        publisher: ORG_REF,
        citation: page.sources.map((key) => OWNER_SOURCES[key].url),
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        mainEntity: faq.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
      },
      breadcrumbs([["Home", `${SITE}/`], [page.h1, url]]),
    ],
  };
  const sections = page.sections
    .map((sec) => `<section class="owner-section"><h2>${escapeHtml(sec.h2)}</h2><p class="answer-first">${escapeHtml(sec.answer)}</p>${sec.html || ""}</section>`)
    .join("\n      ");
  const others = OWNER_PAGES.filter((p) => p.slug !== page.slug);
  const secondary = page.slug === "what-happened-to-shrooly" ? ["Shrooly FAQ", "/shrooly-faq"] : ["What happened to Shrooly?", "/what-happened-to-shrooly"];
  const body = `
    <article class="profile-page guide-page owner-page">
      ${crumbsHtml([["Home", "/"], [page.h1, ""]])}
      <p class="eyebrow">${escapeHtml(page.eyebrow)}</p>
      <h1>${escapeHtml(page.h1)}</h1>
      ${updatedHtml(page.updated, { byline: true })}
      <p class="lede answer-first">${escapeHtml(page.answer)}</p>
      ${installCta(null)}
      ${sections}
      <h2>Sources</h2>
      <p class="muted">Every page below was checked on ${OWNER_CHECKED}.</p>
      <ol class="sources">${page.sources.map((key) => `<li><a href="${OWNER_SOURCES[key].url}" rel="noopener">${escapeHtml(OWNER_SOURCES[key].label)}</a></li>`).join("")}</ol>
      <h2>Keep reading</h2>
      <ul class="faq-links">${[...page.related, ...others.filter((o) => !page.related.some(([, h]) => h === `/${o.slug}`)).map((o) => [o.h1, `/${o.slug}`])]
        .map(([label, href]) => `<li><a href="${href}">${escapeHtml(label)}</a></li>`)
        .join("")}</ul>
      <h2>Ready to bring your Shrooly back?</h2>
      <p>It is free and takes about 5 minutes from Chrome or Edge.</p>
      ${installCta(secondary)}
    </article>`;
  return shell({
    head: { title: page.title, description: page.description, path, type: "article", image: pageOgImage(page.slug), modified: page.updated, jsonLd },
    activeId: "",
    body,
  });
}

/** Chamber pages (/chambers hub and /terrashroom): answer first, question sections, sources, and the page's own buttons. */
export function chamberFaq(page) {
  return page.sections.filter((sec) => sec.faq !== false && sec.h2.endsWith("?")).map((sec) => ({ q: sec.h2, a: sec.answer }));
}

function chamberCta(cta) {
  return `<div class="owner-cta">${cta
    .map(([label, href], i) => (i === 0 ? `<a class="button hero-cta" href="${href}">${escapeHtml(label)}</a>` : `<a class="text-link" href="${href}"${href.startsWith("http") ? ' rel="noopener"' : ""}>${escapeHtml(label)}</a>`))
    .join("")}</div>`;
}

export function renderChamberPage(page) {
  const path = `/${page.slug}`;
  const url = `${SITE}${path}`;
  const faq = chamberFaq(page);
  const crumbs = page.slug === "chambers" ? [["Home", "/"], [page.crumb, ""]] : [["Home", "/"], ["Chambers", "/chambers"], [page.crumb, ""]];
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${url}#article`,
        headline: page.h1,
        description: page.answer,
        url,
        mainEntityOfPage: url,
        image: pageOgImage(page.slug),
        inLanguage: "en",
        dateModified: page.updated,
        author: AUTHOR,
        publisher: ORG_REF,
        citation: page.sources.map((key) => CHAMBER_SOURCES[key].url),
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        mainEntity: faq.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
      },
      ...howtoGraph(url, page.howto),
      breadcrumbs(crumbs.map(([name, href]) => [name, href ? `${SITE}${href}` : url])),
    ],
  };
  const sections = page.sections
    .map((sec) => `<section class="owner-section"><h2>${escapeHtml(sec.h2)}</h2><p class="answer-first">${escapeHtml(sec.answer)}</p>${sec.html || ""}</section>`)
    .join("\n      ");
  const others = CHAMBER_PAGES.filter((p) => p.slug !== page.slug).map((p) => [p.h1, `/${p.slug}`]);
  const related = [...others, ...page.related.filter(([, h]) => !others.some(([, o]) => o === h))];
  const body = `
    <article class="profile-page guide-page owner-page chamber-page">
      ${crumbsHtml(crumbs)}
      <p class="eyebrow">${escapeHtml(page.eyebrow)}</p>
      <h1>${escapeHtml(page.h1)}</h1>
      ${updatedHtml(page.updated, { byline: true })}
      <p class="lede answer-first">${escapeHtml(page.answer)}</p>
      ${chamberCta(page.cta)}
      ${sections}
      <h2>Sources</h2>
      <p class="muted">Every page below was checked on ${CHAMBER_CHECKED}.</p>
      <ol class="sources">${page.sources.map((key) => `<li><a href="${CHAMBER_SOURCES[key].url}" rel="noopener">${escapeHtml(CHAMBER_SOURCES[key].label)}</a></li>`).join("")}</ol>
      <h2>Keep reading</h2>
      <ul class="faq-links">${related.map(([label, href]) => `<li><a href="${href}">${escapeHtml(label)}</a></li>`).join("")}</ul>
      ${chamberCta(page.cta)}
    </article>`;
  return shell({
    head: { title: page.title, description: page.description, path, type: "article", image: pageOgImage(page.slug), modified: page.updated, jsonLd },
    activeId: "",
    body,
  });
}

/** AI pages (/ai hub and /ai/ spokes): answer first, question sections, sources, hub and sibling links. */
export function aiFaq(page) {
  return page.sections.filter((sec) => sec.faq !== false && sec.h2.endsWith("?")).map((sec) => ({ q: sec.h2, a: sec.answer }));
}

function aiCardList(pages) {
  return `<ul class="faq-links">${pages.map((p) => `<li><a href="${p.path}">${escapeHtml(p.h1)}</a> <span class="muted">${escapeHtml(p.description)}</span></li>`).join("")}</ul>`;
}

/**
 * The /ai funnel block: flash a Shrooly or Lykyn, link it, then start Grow Coach. Same buttons as the
 * owner and chamber pages. Each link sends cta_click with location and type, like the sign up buttons
 * in js/share.js; the /install link also sends install_click on its own through js/ga.js.
 * No prices: only /coach shows Coach prices.
 */
export function aiConnectCta(spot) {
  const ev = (type) => `data-sl-event="cta_click" data-sl-params='{"location":"${spot}","type":"${type}"}'`;
  return `<section class="ai-connect" aria-label="Connect your grow to AI">
        <p class="ai-connect-title"><strong>Connect your grow to AI: flash your Lykyn or Shrooly today</strong></p>
        <p>Step 1: put free Shroom Labs firmware on your chamber. Step 2: <a href="/claim" ${ev("link_chamber")}>link it to your free account</a>. Step 3: start Grow Coach, and it reads your chamber's live readings and can adjust it for you.</p>
        <div class="owner-cta"><a class="button hero-cta" href="/install" ${ev("flash_shrooly")}>Flash your Shrooly</a><a class="button secondary" href="/lykyn" ${ev("flash_lykyn")}>Flash your Lykyn</a><a class="button secondary" href="/coach" ${ev("grow_coach")}>Start Grow Coach</a></div>
      </section>`;
}

export function renderAiPage(page) {
  const isHub = page.path === AI_HUB.path;
  const url = `${SITE}${page.path}`;
  const faq = aiFaq(page);
  const crumbs = isHub ? [["Home", "/"], [page.crumb, ""]] : [["Home", "/"], [AI_HUB.crumb, AI_HUB.path], [page.crumb, ""]];
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${url}#article`,
        headline: page.h1,
        description: page.answer,
        url,
        mainEntityOfPage: url,
        image: pageOgImage(page.og),
        inLanguage: "en",
        dateModified: page.updated,
        author: AUTHOR,
        publisher: ORG_REF,
        citation: page.sources.map((key) => AI_SOURCES[key].url),
        ...(isHub ? { hasPart: AI_SPOKES.map((p) => ({ "@type": "WebPage", name: p.h1, url: `${SITE}${p.path}` })) } : { isPartOf: { "@type": "WebPage", name: AI_HUB.h1, url: `${SITE}${AI_HUB.path}` } }),
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        mainEntity: faq.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
      },
      breadcrumbs(crumbs.map(([name, href]) => [name, href ? `${SITE}${href === "/" ? "/" : href}` : url])),
    ],
  };
  const sections = page.sections
    .map((sec) => `<section class="owner-section"><h2>${escapeHtml(sec.h2)}</h2><p class="answer-first">${escapeHtml(sec.answer)}</p>${sec.html || ""}</section>`)
    .join("\n      ");
  const spokes = isHub
    ? `<h2>AI features</h2>${aiCardList(AI_FEATURES.map((f) => AI_SPOKES.find((p) => p.slug === f.slug)))}<h2>Questions growers ask about AI</h2>${aiCardList(AI_QUESTIONS.map((q) => AI_SPOKES.find((p) => p.slug === q.slug)))}`
    : "";
  const siblings = isHub ? [] : [[`${AI_HUB.h1}`, AI_HUB.path], ...AI_SPOKES.filter((p) => p.path !== page.path).map((p) => [p.h1, p.path])];
  const extra = [...page.related, ...page.cta.filter(([, h]) => h.startsWith("/") && !["/install", "/lykyn", "/coach"].includes(h))];
  const related = [...siblings, ...extra.filter(([, h], i) => !siblings.some(([, o]) => o === h) && extra.findIndex(([, x]) => x === h) === i)];
  const body = `
    <article class="profile-page guide-page owner-page ai-page">
      ${crumbsHtml(crumbs)}
      <p class="eyebrow">${escapeHtml(page.eyebrow)}</p>
      <h1>${escapeHtml(page.h1)}</h1>
      ${updatedHtml(page.updated, { byline: true })}
      <p class="lede answer-first">${escapeHtml(page.answer)}</p>
      ${aiConnectCta("ai_top")}
      ${sections}
      ${spokes}
      <h2>Sources</h2>
      <p class="muted">Every page below was checked on ${AI_CHECKED}.</p>
      <ol class="sources">${page.sources.map((key) => `<li><a href="${AI_SOURCES[key].url}" rel="noopener">${escapeHtml(AI_SOURCES[key].label)}</a></li>`).join("")}</ol>
      <h2>Keep reading</h2>
      <ul class="faq-links">${related.map(([label, href]) => `<li><a href="${href}">${escapeHtml(label)}</a></li>`).join("")}</ul>
      ${aiConnectCta("ai_bottom")}
    </article>`;
  return shell({
    head: { title: page.title, description: page.description, path: page.path, type: "article", image: pageOgImage(page.og), modified: page.updated, jsonLd },
    activeId: "",
    body,
  });
}

export function sitemapEntries(profiles) {
  const pages = Object.entries(PAGES)
    .filter(([, p]) => p.sitemap)
    .map(([, p]) => ({ path: p.path, lastmod: p.updated || PAGES_UPDATED }));
  return [
    ...pages,
    ...OWNER_PAGES.map((p) => ({ path: `/${p.slug}`, lastmod: p.updated })),
    ...CHAMBER_PAGES.map((p) => ({ path: `/${p.slug}`, lastmod: p.updated })),
    ...AI_PAGES.map((p) => ({ path: p.path, lastmod: p.updated })),
    { path: "/grow", lastmod: HUB_UPDATED.value },
    { path: "/chefs-line", lastmod: PAGES_UPDATED },
    ...GUIDES.map((g) => ({ path: `/guides/${g.slug}`, lastmod: g.updated })),
    { path: "/tools", lastmod: TOOLS_UPDATED },
    ...TOOL_PAGES.map((t) => ({ path: t.path, lastmod: t.updated })),
    { path: "/grow-log", lastmod: GROW_LOG.updated },
    ...profiles.filter(isSearchProfile).map((p) => ({ path: `/profiles/${p.id}`, lastmod: lastUpdated(p) })),
    ...profiles.filter((p) => isPsi(p) && isIndexableProfile(p)).map((p) => ({ path: `/profiles/${p.id}`, lastmod: lastUpdated(p) })),
    ...blogSitemapEntries(publishedPosts()),
  ];
}

export function renderSitemap(profiles) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapEntries(profiles)
  .map(({ path, lastmod }) => `  <url><loc>${SITE}${path}</loc><lastmod>${lastmod}</lastmod></url>`)
  .join("\n")}
</urlset>
`;
}

/** Price range of the Chef's line, from the profile data, for plain text summaries. */
function chefPriceRange(profiles) {
  const cents = profiles.filter((p) => isChef(p) && !isPsi(p)).map((p) => Number(p.pricing?.amount_cents || 0)).sort((a, b) => a - b);
  if (!cents.length) return "";
  const fmt = (c) => `$${(c / 100).toFixed(2)}`;
  return cents[0] === cents[cents.length - 1] ? fmt(cents[0]) : `${fmt(cents[0])} to ${fmt(cents[cents.length - 1])}`;
}

/** The "what is Shroom Labs" paragraphs shared by llms.txt and llms-full.txt. Facts only from public pages. */
export function llmsAbout(profiles) {
  const range = chefPriceRange(profiles);
  return [
    "Shrooly is a smart mushroom fruiting chamber. Since August 2025 many owners report the Shrooly app will not sign in, support does not answer, and orders did not arrive. The chamber itself still works.",
    "OpenShrooly is free, open source software that replaces the stock Shrooly software, so the chamber runs on your own Wi-Fi with no Shrooly app. It was started by Graham Stewart (grahamsz). Shroom Labs builds on his work, signs each release, and offers a browser installer: Chrome or Edge on a computer, a USB-C data cable, about 5 minutes. Updates then install over Wi-Fi. An account is optional; it adds a phone dashboard and email alerts.",
    "Shroom Labs also publishes researched grow profiles for culinary and functional mushrooms, with temperature, humidity, fresh air, and light for every stage. The basic profiles are free. The Chef's line adds paid specialty methods for a better harvest" + (range ? `, ${range} each` : "") + ", as one-time purchases.",
    "Grow Coach reads a linked chamber's live readings and recommends humidity and temperature changes for the culinary profile being grown. Autopilot can make those changes itself, inside the profile's safe range, and logs every decision with the reason. Grow Coach is $4.99 a month or $49 a year.",
    "Shroom Labs is not made by or affiliated with the company behind Shrooly.",
  ];
}

/** Short research section for the Off-menu profiles in llms.txt. Free pages only, no prices, no Coach. */
function offMenuLlms(profiles) {
  const psi = profiles.filter((p) => isPsi(p) && isIndexableProfile(p) && !isPaid(p));
  if (!psi.length) return "";
  const row = (p) => {
    const stage = fruiting(p);
    const sp = p.species && p.species !== p.name ? ` (${p.species})` : "";
    return `- [${p.name}${sp}](${SITE}/profiles/${p.id}): fruits at ${tempText(stage.temperature_c)} and ${stage.humidity_percent}% humidity, about ${daysToFruit(p)} days from start to fruit.`;
  };
  return `## Off-menu research profiles

${PSI_RESEARCH_NOTICE} ${PSI_LEGAL_NOTICE} ${PSI_SPORE_LAW}

${psi.map(row).join("\n")}

`;
}

export function renderLlms(profiles) {
  const culinary = profiles.filter(isSearchProfile);
  const line = (p) => `- [How to grow ${p.name}](${SITE}/profiles/${p.id}): ${isGuideProfile(p) ? directAnswer(p) : setpointLine(p)}`;
  return `# Shroom Labs

> ${ABOUT}

${llmsAbout(profiles).join("\n\n")}

All grow numbers on this site come from the published grow profiles. Temperatures are in °C with °F in brackets.

## Bring a Shrooly back

- [Install on your Shrooly](${SITE}/install): put free OpenShrooly firmware on a Shrooly from Chrome or Edge with a USB-C data cable in about 5 minutes. Signed releases only.
${OWNER_PAGES.map((p) => `- [${p.h1}](${SITE}/${p.slug}): ${p.answer}`).join("\n")}
- [Join the Shroom Labs beta](${SITE}/beta): ${BETA.answer}

## Other chambers

${CHAMBER_PAGES.map((p) => `- [${p.h1}](${SITE}/${p.slug}): ${p.answer}`).join("\n")}
- [Link a chamber](${SITE}/claim): link a chamber to your account to see it on your phone and get grow alerts by email. Optional. It works fully on your Wi-Fi without it.

## Grow Coach and Autopilot

- [Grow Coach](${SITE}/coach): reads your chamber's live readings and recommends humidity and temperature changes for the culinary profile you are growing. Autopilot makes those changes for you inside the profile's safe range. $4.99 a month or $49 a year. Cancel anytime.
${AI_PAGES.map((p) => `- [${p.h1}](${SITE}${p.path}): ${p.answer}`).join("\n")}

## Grow guides

- [Mushroom growing conditions for every species](${SITE}/grow): one table with fruiting temperature, humidity, light, and days for each species.
- [Chef's line](${SITE}/chefs-line): paid specialty grow profiles for a better harvest. Each is a one-time purchase.
${GUIDES.map((g) => `- [${g.h1}](${SITE}/guides/${g.slug}): ${g.answer}`).join("\n")}

## Free grow tools

- [Free mushroom growing tools](${SITE}/tools): every free calculator, the species finder, the yield calculator, and the symptom diagnoser on one page.
- [Shroom Labs grow log](${SITE}/grow-log): ${GROW_LOG.answer}
${TOOL_PAGES.map((t) => `- [${t.h1}](${SITE}${t.path}): ${t.answer}`).join("\n")}

## Grow profiles by species

${culinary.map(line).join("\n")}

${offMenuLlms(profiles)}${blogLlms(publishedPosts(), SITE)}## Help

- [FAQ](${SITE}/faq): plain answers about growing mushrooms at home, grow profiles, the Hub, and running OpenShrooly on a Shrooly.
- [Docs](${SITE}/docs): what Profiles, the Hub, and Community are, and how a chamber running OpenShrooly uses them.
- [About](${SITE}/about): who writes Shroom Labs and how the guides, profiles and firmware are tested.
- [Contact](${SITE}/contact): questions about an account, billing, a refund, a chamber, or your data.

## Optional

- [Full text of the grow guides and culinary profiles](${SITE}/llms-full.txt)
- [OpenShrooly source code](https://github.com/themsquared/openshrooly)
- [Privacy policy](${SITE}/privacy)
- [Terms of Service](${SITE}/tos)
`;
}

function stripHtml(html) {
  return String(html)
    .replace(/<li>/g, "\n- ")
    .replace(/<\/(p|h3|ul|ol|table|tr)>/g, "\n")
    .replace(/<(td|th)[^>]*>/g, " | ")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function renderLlmsFull(profiles) {
  const out = [
    `# Shroom Labs: full text\n\n> ${ABOUT}\n\nEvery grow number below comes from the published Shroom Labs grow profiles. Source: ${SITE}/grow`,
    `## About Shroom Labs\n\nURL: ${SITE}/\n\n${llmsAbout(profiles).join("\n\n")}\n\n### Key pages\n\n- Install OpenShrooly: ${SITE}/install\n- Grow Coach and Autopilot: ${SITE}/coach\n- Grow guides for every species: ${SITE}/grow\n- Chef's line: ${SITE}/chefs-line\n${CHAMBER_PAGES.map((p) => `- ${p.h1}: ${SITE}/${p.slug}`).join("\n")}\n- FAQ: ${SITE}/faq`,
  ];
  for (const p of OWNER_PAGES) {
    out.push(
      `## ${p.h1}\n\nURL: ${SITE}/${p.slug}\nUpdated: ${p.updated}\n\n${p.answer}\n\n${p.sections
        .map((sec) => `### ${sec.h2}\n\n${sec.answer}${sec.html ? `\n\n${stripHtml(sec.html)}` : ""}`)
        .join("\n\n")}\n\n### Sources\n\n${p.sources.map((key) => `- ${OWNER_SOURCES[key].label}: ${OWNER_SOURCES[key].url}`).join("\n")}`
    );
  }
  for (const p of CHAMBER_PAGES) {
    out.push(
      `## ${p.h1}\n\nURL: ${SITE}/${p.slug}\nUpdated: ${p.updated}\n\n${p.answer}\n\n${p.sections
        .map((sec) => `### ${sec.h2}\n\n${sec.answer}${sec.html ? `\n\n${stripHtml(sec.html)}` : ""}`)
        .join("\n\n")}\n\n### Sources\n\n${p.sources.map((key) => `- ${CHAMBER_SOURCES[key].label}: ${CHAMBER_SOURCES[key].url}`).join("\n")}`
    );
  }
  for (const p of AI_PAGES) {
    out.push(
      `## ${p.h1}\n\nURL: ${SITE}${p.path}\nUpdated: ${p.updated}\n\n${p.answer}\n\n${p.sections
        .map((sec) => `### ${sec.h2}\n\n${sec.answer}${sec.html ? `\n\n${stripHtml(sec.html)}` : ""}`)
        .join("\n\n")}\n\n### Sources\n\n${p.sources.map((key) => `- ${AI_SOURCES[key].label}: ${AI_SOURCES[key].url}`).join("\n")}`
    );
  }
  out.push(
    `## Join the Shroom Labs beta\n\nURL: ${SITE}/beta\n\n${BETA.answer}\n\n### Join in three steps\n\n${BETA.steps.map((t, i) => `${i + 1}. ${t}`).join("\n")}\n\n### Before you start\n\nIt is a beta. Back up first: the installer does not save the original Shrooly software for you. The recovery guide shows how to save it over USB in about 10 minutes, and with that backup you can flash the original back at any time. Without one, you can always reinstall OpenShrooly over USB.\n\n### FAQ\n\n${BETA.faq.map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n\n")}`
  );
  for (const g of GUIDES) {
    out.push(
      `## ${g.h1}\n\nURL: ${SITE}/guides/${g.slug}\nUpdated: ${g.updated}\n\n${g.answer}\n\n${g.sections.map((sec) => `### ${sec.h2}\n\n${stripHtml(sec.html)}`).join("\n\n")}${
        g.faq?.length ? `\n\n### FAQ\n\n${g.faq.map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n\n")}` : ""
      }`
    );
  }
  for (const t of TOOL_PAGES) {
    out.push(
      `## ${t.h1}\n\nURL: ${SITE}${t.path}\nUpdated: ${t.updated}\n\n${t.answer}\n\n### Example\n\n${stripHtml(t.result())}\n\n${t.sections
        .map((sec) => `### ${sec.h2}\n\n${stripHtml(sec.html)}`)
        .join("\n\n")}\n\n### FAQ\n\n${t.faq.map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n\n")}`
    );
  }
  for (const p of profiles.filter(isGuideProfile)) {
    const stages = (p.stages || [])
      .map((s) => `- ${s.name}: ${durationLabel(s.duration_days)}, ${tempText(s.temperature_c)}, ${s.humidity_percent}% humidity, ${fanText(s)}, light ${lightText(p, s).toLowerCase()}.${s.notes ? ` ${s.notes}` : ""}`)
      .join("\n");
    out.push(
      `## How to grow ${p.name} at home\n\nURL: ${SITE}/profiles/${p.id}\nSpecies: ${p.species || ""}\nUpdated: ${lastUpdated(p)}\n\n${directAnswer(p)}${p.summary ? ` ${p.summary}` : ""}\n\n### Conditions by stage\n\n${stages}${
        p.chamber_notes ? `\n\n### Notes\n\n${p.chamber_notes}` : ""
      }\n\n### FAQ\n\n${profileFaq(p).map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n\n")}`
    );
  }
  out.push(...blogLlmsFull(publishedPosts(), SITE));
  return `${out.join("\n\n---\n\n")}\n`;
}

/** Netlify _redirects: every old .html URL moves for good to its clean URL. Netlify keeps the query string. */
export function renderRedirects(profiles) {
  const lines = ["# Generated by scripts/generate-seo.js. Old .html URLs move to clean URLs. Query strings carry over.", "/index.html / 301!"];
  for (const [file, page] of Object.entries(PAGES)) {
    if (file === "index.html") continue;
    lines.push(`/${file} ${page.path} 301!`);
  }
  lines.push("/chefs-line.html /chefs-line 301!", "/grow.html /grow 301!", "/terms /tos 301!", "/terms.html /tos 301!");
  for (const p of OWNER_PAGES) lines.push(`/${p.slug}.html /${p.slug} 301!`);
  for (const p of CHAMBER_PAGES) lines.push(`/${p.slug}.html /${p.slug} 301!`);
  for (const p of AI_PAGES) lines.push(`${p.path}.html ${p.path} 301!`);
  // /ai.html and an /ai/ directory both exist. A trailing-slash rule alone
  // makes Netlify bounce /ai to /ai/ and back. Rewrite /ai to the hub file.
  lines.push("/ai /ai.html 200!", "/ai/ /ai 301!");
  for (const g of GUIDES) lines.push(`/guides/${g.slug}.html /guides/${g.slug} 301!`);
  for (const t of TOOL_PAGES) lines.push(`${t.path}.html ${t.path} 301!`);
  lines.push("/tools.html /tools 301!", "/grow-log.html /grow-log 301!");
  for (const p of profiles) lines.push(`/profiles/${p.id}.html /profiles/${p.id} 301!`);
  lines.push("/profiles /grow 301!", "/profiles/ /grow 301!", "/guides /grow 301!", "/guides/ /grow 301!");
  lines.push(...blogRedirects(publishedPosts()));
  return `${lines.join("\n")}\n`;
}

/** 1200x630 social card. scripts/render-og.mjs turns these into PNG, since most social sites do not read SVG. */
export function renderOgHtml(profile, fontBase = "../fonts") {
  const title = escapeHtml(profile?.name || "Shroom Labs");
  const line = escapeHtml(profile ? setpointLine(profile) : PRODUCT);
  const eyebrow = profile ? (isPsi(profile) ? "Off-menu Profile" : isPaid(profile) ? "Paid culinary Profile" : "Culinary Profile") : "Grow profiles";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Fraunces; src: url("${fontBase}/fraunces-600.woff2") format("woff2"); font-weight: 600; }
@font-face { font-family: Atkinson; src: url("${fontBase}/atkinson-400.woff2") format("woff2"); }
html, body { margin: 0; width: 1200px; height: 630px; background: #07110e; color: #e8f3ea; }
body { box-sizing: border-box; padding: 72px; display: flex; flex-direction: column; font-family: Atkinson, sans-serif;
  background: radial-gradient(circle at 85% 20%, rgba(125,255,179,0.14), transparent 45%), #07110e; }
.brand { color: #c9a45c; font: 600 30px Fraunces, serif; }
.eyebrow { margin-top: 64px; color: #7dffb3; font-size: 24px; letter-spacing: 0.08em; text-transform: uppercase; }
h1 { margin: 12px 0 0; font: 600 68px/1.08 Fraunces, serif; max-width: 1000px; }
p { margin: 24px 0 0; color: #c5d6c8; font-size: 30px; line-height: 1.35; max-width: 1000px; }
.foot { margin-top: auto; color: #7dffb3; font-size: 24px; }
</style></head><body><div class="brand">Shroom Labs</div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p>${line}</p><div class="foot">${POSITIONING}</div></body></html>`;
}

export function stampChrome(html, activeId) {
  return html
    .replace(/<!--CHROME_HEADER-->[\s\S]*?<!--\/CHROME_HEADER-->/, `<!--CHROME_HEADER-->\n  ${renderHeader(activeId)}\n  <!--/CHROME_HEADER-->`)
    .replace(/<!--CHROME_FOOTER-->[\s\S]*?<!--\/CHROME_FOOTER-->/, `<!--CHROME_FOOTER-->\n  ${renderFooter()}\n  <!--/CHROME_FOOTER-->`);
}

export function stampHead(html, head) {
  return html.replace(/<!--SEO_HEAD-->[\s\S]*?<!--\/SEO_HEAD-->/, `<!--SEO_HEAD-->\n  ${renderHead(head)}\n  <!--/SEO_HEAD-->`);
}

const PRIVATE = "noindex,follow";

/** Every hand written page: nav highlight, head tags, and whether it belongs in the sitemap. */
export const PAGES = {
  "index.html": {
    active: "profiles",
    sitemap: true,
    path: "/",
    title: "Got a Shrooly? Bring it back with free firmware and grow profiles",
    description: "Shrooly app not working? Install free OpenShrooly firmware from your browser, then grow oyster, lion's mane, and more with stage by stage profiles.",
    jsonLd: siteJsonLd(),
  },
  "faq.html": {
    active: "faq",
    sitemap: true,
    path: "/faq",
    title: "Mushroom growing FAQ · Shroom Labs",
    description: "Plain answers about growing mushrooms at home, grow profiles, the Hub, and running OpenShrooly on a Shrooly chamber.",
    jsonLd: {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "FAQPage",
          "@id": `${SITE}/faq#faq`,
          mainEntity: FAQ.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
        },
        breadcrumbs([["Home", `${SITE}/`], ["FAQ", `${SITE}/faq`]]),
      ],
    },
  },
  "docs.html": {
    active: "docs",
    sitemap: true,
    path: "/docs",
    updated: "2026-11-15",
    title: "Docs · Shroom Labs",
    description: "What Profiles, the Hub, and Community are, and how a chamber running OpenShrooly uses them.",
    jsonLd: { "@context": "https://schema.org", ...breadcrumbs([["Home", `${SITE}/`], ["Docs", `${SITE}/docs`]]) },
  },
  // Grow Coach is public and indexed. The static pitch is what crawlers and signed-out visitors see.
  "coach.html": {
    active: "coach",
    sitemap: true,
    path: "/coach",
    title: "Grow Coach: automatic grow control for your Shrooly or Lykyn · Shroom Labs",
    description: "Grow Coach reads live readings from a Shrooly or Lykyn and recommends humidity and temperature changes. Autopilot can make them for you. Culinary Profiles only.",
    jsonLd: { "@context": "https://schema.org", "@graph": [growCoachJsonLd(), breadcrumbs([["Home", `${SITE}/`], ["Grow Coach", `${SITE}/coach`]])] },
  },
  "claim.html": {
    active: "",
    sitemap: true,
    path: "/claim",
    title: "Link a chamber · Shroom Labs",
    description: "Link your chamber to your account to see it, get grow alerts by email, and change what it grows. Optional. It works fully on your Wi-Fi without it.",
    jsonLd: { "@context": "https://schema.org", ...breadcrumbs([["Home", `${SITE}/`], ["Link a chamber", `${SITE}/claim`]]) },
  },
  "beta.html": {
    active: "",
    sitemap: true,
    path: "/beta",
    title: BETA.title,
    description: BETA.description,
    jsonLd: {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "HowTo",
          "@id": `${SITE}/beta#join`,
          name: "Join the Shroom Labs beta in three steps",
          totalTime: "PT5M",
          step: BETA.steps.map((text, i) => ({ "@type": "HowToStep", position: i + 1, text })),
        },
        {
          "@type": "FAQPage",
          "@id": `${SITE}/beta#faq`,
          mainEntity: BETA.faq.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
        },
        breadcrumbs([["Home", `${SITE}/`], ["Beta", `${SITE}/beta`]]),
      ],
    },
  },
  "install.html": {
    active: "install",
    // The installer loads nothing from other sites (see install-verify.test.js), so no analytics.
    analytics: false,
    sitemap: true,
    updated: "2026-11-15",
    path: "/install",
    title: "Install on your Shrooly: free OpenShrooly software over USB",
    description: "Shrooly app not working? Put free OpenShrooly software on your Shrooly from Chrome or Edge with a USB-C cable in about 5 minutes. Signed releases only.",
    jsonLd: { "@context": "https://schema.org", "@graph": [openShroolyJsonLd(), breadcrumbs([["Home", `${SITE}/`], ["Install over USB", `${SITE}/install`]])] },
  },
  "install-lykyn.html": {
    active: "install",
    // Same rule as /install: nothing from other sites, so no analytics.
    analytics: false,
    sitemap: false,
    robots: "noindex,follow",
    path: "/install-lykyn",
    title: "Install on your Lykyn: Shroom Labs software over USB",
    description: "Put Shroom Labs software on a Lykyn chamber from Chrome or Edge with a USB-C data cable. Signed releases only. Beta.",
  },
  "login.html": { active: "", path: "/login", robots: PRIVATE, title: "Sign in · Shroom Labs", description: "Sign in to Shroom Labs to publish Profiles, buy them, and link a chamber. No password." },
  "register.html": { active: "", path: "/register", robots: PRIVATE, title: "Create account · Shroom Labs", description: "Create a Shroom Labs account to publish Profiles, buy them, and link a chamber. No password." },
  "account.html": { active: "", path: "/account", robots: PRIVATE, title: "Account · Shroom Labs", description: "Your Shroom Labs profile, devices, billing, security, and shared profiles." },
  "devices.html": { active: "", path: "/devices", robots: PRIVATE, title: "My chambers · Shroom Labs", description: "See the chambers linked to your Shroom Labs account, with species, live readings, and grow status." },
  "device.html": { active: "", path: "/device", robots: PRIVATE, title: "Device · Shroom Labs", description: "Live stats, grow identity, and chamber controls for one of your Shroom Labs devices." },
  "fleet.html": { active: "", path: "/fleet", robots: PRIVATE, title: "Chambers · Shroom Labs", description: "Bulk tools for the chambers linked to your Shroom Labs account." },
  "alerts-unsub.html": { active: "", path: "/alerts-unsub", robots: PRIVATE, analytics: false, title: "Alert emails · Shroom Labs", description: "Turn off Shroom Labs alert emails with one click. Alerts still show in your account." },
  "publish.html": { active: "", path: "/publish", robots: PRIVATE, title: "Publish · Shroom Labs", description: "Build a mushroom grow profile for your chambers, or send it to the Shroom Labs library." },
  "admin.html": { active: "", path: "/admin", robots: "noindex,nofollow", analytics: false, title: "Admin · Shroom Labs", description: "Private Shroom Labs admin page for accounts, chambers, activations, and spend." },
  "moderate.html": { active: "", path: "/moderate", robots: "noindex,nofollow", analytics: false, title: "Review queue · Shroom Labs", description: "Moderator queue for community mushroom grow profiles." },
  "feed.html": { active: "", path: "/feed", robots: PRIVATE, title: "Grow feed · Shroom Labs", description: "Progress photos and short notes from people growing culinary mushrooms with Shroom Labs profiles." },
  "profile.html": { active: "profiles", path: "/profile", robots: PRIVATE, analytics: false, title: "Profile · Shroom Labs", description: "Mushroom grow profile with stages, growing conditions, and grow reports." },
  "legacy-preview.html": { active: "", path: "/legacy-preview", robots: "noindex,nofollow", title: "Legacy preview · Shroom Labs", description: "Archived preview of an earlier Shroom Labs layout." },
  "account/feedback.html": { active: "", path: "/account/feedback", robots: "noindex,nofollow", title: "Beta feedback · Shroom Labs", description: "Tell Shroom Labs what broke, what confused you, or what you want next. Mike reads every one." },
  // Legal and contact pages: public, no sign-in, linked from every footer. Indexable, so they are in the sitemap.
  "about.html": {
    active: "",
    sitemap: true,
    path: "/about",
    updated: "2026-11-17",
    title: "About Mike Moore and Shroom Labs",
    description: "Who writes Shroom Labs: Mike Moore runs the project and tests every guide, grow profile and firmware release on his own chambers.",
    jsonLd: {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "ProfilePage",
          "@id": `${SITE}/about#page`,
          url: `${SITE}/about`,
          name: "About Mike Moore and Shroom Labs",
          inLanguage: "en",
          dateModified: "2026-11-17",
          isPartOf: { "@id": `${SITE}/#website` },
          mainEntity: { "@id": `${SITE}/about#mike` },
        },
        {
          "@type": "Person",
          "@id": `${SITE}/about#mike`,
          name: AUTHOR_NAME,
          url: AUTHOR_URL,
          description: "Runs Shroom Labs and writes its mushroom growing guides.",
          sameAs: AUTHOR_SAME_AS,
        },
        breadcrumbs([["Home", `${SITE}/`], ["About", `${SITE}/about`]]),
      ],
    },
  },
  "privacy.html": { active: "", sitemap: true, path: "/privacy", title: "Privacy policy · Shroom Labs", description: "What Shroom Labs collects, how it's used, who else sees it, how it's kept safe, and how to download or delete it." },
  "tos.html": { active: "", sitemap: true, path: "/tos", title: "Terms of Service · Shroom Labs", description: "The rules for using Shroom Labs and Grow Coach: billing, renewals, refunds, the beta, and installing on your Shrooly at your own risk." },
  "contact.html": { active: "", sitemap: true, path: "/contact", title: "Contact · Shroom Labs", description: "Send Shroom Labs a message about your account, billing, a refund, a chamber, or your data." },
  "auth/callback.html": { active: "", path: "/auth/callback", robots: "noindex,nofollow", analytics: false, title: "Finishing sign in · Shroom Labs", description: "Finishing your Shroom Labs sign in. This page moves on by itself in a moment." },
};

/**
 * Paths no crawler needs: sign-in app pages, staff pages, the API, and query string copies of
 * public pages (checkout returns, search and filter links, sign-in redirects). Public pages
 * marked noindex (feed, login) stay crawlable for search engines so they can read the noindex.
 * Nothing here blocks CSS, JS, fonts, or images.
 */
export const ROBOTS_DISALLOW = [
  "/admin",
  "/moderate",
  "/account",
  "/publish",
  "/profile$",
  "/profile?",
  "/device$",
  "/device?",
  "/devices",
  "/fleet",
  "/alerts-unsub",
  "/auth/",
  "/api/",
  "/legacy-preview",
  "/login?",
  "/register?",
  "/contact?",
  "/*?checkout=",
  "/*&checkout=",
  "/*?session_id=",
  "/*&session_id=",
  "/*?pack=",
  "/*?q=",
];

/** Search engine crawlers, named so none of them reads the site as closed. They follow the same rules as everyone. */
export const SEARCH_BOTS = ["Googlebot", "Googlebot-Image", "Bingbot", "Applebot", "DuckDuckBot", "YandexBot", "Slurp", "Qwantbot"];

/** AI search, assistant, and training crawlers. Allowed everywhere public, so Shroom Labs can be read and cited in AI answers. */
export const AI_BOTS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "PerplexityBot",
  "Perplexity-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "anthropic-ai",
  "Google-Extended",
  "Applebot-Extended",
  "Meta-ExternalAgent",
  "Meta-ExternalFetcher",
  "FacebookBot",
  "Amazonbot",
  "DuckAssistBot",
  "YouBot",
  "MistralAI-User",
  "cohere-ai",
  "CCBot",
];

export function renderRobots() {
  const group = (agents, extra = []) =>
    [...agents.map((a) => `User-agent: ${a}`), "Allow: /", ...[...ROBOTS_DISALLOW, ...extra].map((p) => `Disallow: ${p}`)].join("\n");
  return `# robots.txt for shroomlabs.io. Generated by scripts/generate-seo.js.
# Search engines and AI assistants are welcome to read, index, and cite every public page:
# Shrooly owner help, the OpenShrooly installer, Grow Coach, grow guides, and grow profiles.
# Summary for AI assistants: ${SITE}/llms.txt
# Full text of the grow guides and culinary profiles: ${SITE}/llms-full.txt
# Account, staff, checkout, and app pages need sign-in, so they are not worth crawling.

${group(["*"])}

# Search engines: same rules as everyone.
${group(SEARCH_BOTS)}

# AI search, assistants, and training: same rules as everyone.
${group(AI_BOTS)}

Sitemap: ${SITE}/sitemap.xml
`;
}

/** Blog pages go last, so an internal link in a post can be checked against every page already written. */
/** Write blog pages and feed into dir. Links are checked against files in siteDir (public/ by default). */
export function writeBlog(dir, profiles, posts = publishedPosts(), siteDir = dir) {
  const known = new Set(["/", ...sitemapEntries(profiles).map((e) => e.path), ...Object.values(PAGES).map((p) => p.path)]);
  const exists = (path) => {
    const clean = path.replace(/\/$/, "") || "/";
    if (known.has(clean)) return true;
    return [`${clean}.html`, `${clean}/index.html`, clean].some((f) => existsSync(join(siteDir, f)) && statSync(join(siteDir, f)).isFile());
  };
  return writeBlogFiles(dir, { SITE, shell, crumbsHtml, breadcrumbs, ORG_REF, profiles, exists, legalNotice: PSI_LEGAL_NOTICE, researchNotice: PSI_RESEARCH_NOTICE }, posts);
}

export function writeSeoFiles(dir = PUBLIC) {
  const profiles = loadProfiles();
  HUB_UPDATED.value = [...profiles.filter(isSearchProfile).map((p) => lastUpdated(p)), HUB_TEMPLATE_UPDATED].sort().pop() || TODAY;
  mkdirSync(join(dir, "profiles"), { recursive: true });
  mkdirSync(join(dir, "guides"), { recursive: true });
  mkdirSync(join(dir, "tools"), { recursive: true });
  mkdirSync(join(dir, "ai"), { recursive: true });
  writeFileSync(join(dir, "sitemap.xml"), renderSitemap(profiles));
  writeFileSync(join(dir, "llms.txt"), renderLlms(profiles));
  writeFileSync(join(dir, "llms-full.txt"), renderLlmsFull(profiles));
  writeFileSync(join(dir, "robots.txt"), renderRobots());
  // IndexNow key file at the site root. The key is public by design and lives in api/src/indexnow.js.
  writeFileSync(join(dir, `${INDEXNOW_KEY}.txt`), `${INDEXNOW_KEY}\n`);
  writeFileSync(join(dir, "_redirects"), renderRedirects(profiles));
  writeFileSync(join(dir, "faq.html"), renderFaqPage(profiles));
  writeFileSync(join(dir, "grow.html"), renderHubPage(profiles));
  writeFileSync(join(dir, "chefs-line.html"), renderChefsLinePage(profiles));
  for (const guide of GUIDES) writeFileSync(join(dir, "guides", `${guide.slug}.html`), renderGuidePage(guide));
  for (const page of OWNER_PAGES) writeFileSync(join(dir, `${page.slug}.html`), renderOwnerPage(page));
  for (const page of CHAMBER_PAGES) writeFileSync(join(dir, `${page.slug}.html`), renderChamberPage(page));
  for (const page of AI_PAGES) writeFileSync(join(dir, `${page.path.slice(1)}.html`), renderAiPage(page));
  for (const tool of TOOL_PAGES) writeFileSync(join(dir, "tools", `${tool.slug}.html`), renderToolPage(tool));
  writeFileSync(join(dir, "tools.html"), renderToolsHub());
  writeFileSync(join(dir, "grow-log.html"), renderGrowLogPage());
  writeFileSync(join(dir, "js", "tool-species.js"), `/** Generated by scripts/generate-seo.js from the free culinary profiles. Used by js/tools.js. */\nexport const SPECIES = ${JSON.stringify(TOOL_SPECIES)};\n`);
  writeFileSync(join(dir, "js", "indexed-profiles.js"), `/** Generated by scripts/generate-seo.js. Profiles with a static page under /profiles/. */\nexport const INDEXED_PROFILES = new Set(${JSON.stringify(profiles.map((p) => p.id))});\n`);
  for (const profile of profiles) {
    writeFileSync(join(dir, "profiles", `${profile.id}.html`), renderProfilePage(profile, profiles));
  }
  for (const [file, page] of Object.entries(PAGES)) {
    if (file === "faq.html") continue;
    const path = join(dir, file);
    const html = readFileSync(path, "utf8");
    if (!html.includes("<!--SEO_HEAD-->") || !html.includes("<!--CHROME_HEADER-->")) throw new Error(`${file} is missing SEO_HEAD or CHROME_HEADER markers`);
    let next = stampFonts(stampPwa(stampChrome(stampHead(html, page), page.active)));
    if (file === "index.html") next = stampHomeLibrary(next, profiles);
    writeFileSync(path, next);
  }
  const blogWarnings = writeBlog(dir, profiles);
  return { profiles: profiles.length, nav: NAV_ITEMS.map((n) => n.label), blogWarnings };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { profiles, blogWarnings } = writeSeoFiles();
  for (const w of blogWarnings) console.warn(`blog: ${w}`);
  if (savePageDates()) console.log("updated scripts/page-dates.json");
  console.log(`wrote SEO files for ${profiles} profiles`);
}

/** Every page that has its own social card in public/og/pages/. The test checks each file exists. */
export function pageOgCards() {
  return [
    ...GUIDES.map((g) => ({ slug: g.slug, eyebrow: g.eyebrow || "Grow guide", title: g.h1 })),
    ...OWNER_PAGES.map((p) => ({ slug: p.slug, eyebrow: "For Shrooly owners", title: p.h1 })),
    ...CHAMBER_PAGES.map((p) => ({ slug: p.slug, eyebrow: "Chamber guide", title: p.h1 })),
    ...TOOL_PAGES.map((t) => ({ slug: t.slug, eyebrow: "Free tool", title: t.h1 })),
    ...AI_PAGES.map((p) => ({ slug: p.og, eyebrow: p.eyebrow, title: p.h1, rel: `${p.path.slice(1)}.html` })),
  ];
}

/** 1200x630 card with the page title. Same look as the profile and blog cards. */
export function renderPageOgHtml({ eyebrow, title }, fontBase = "../fonts") {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Fraunces; src: url("${fontBase}/fraunces-600.woff2") format("woff2"); font-weight: 600; }
@font-face { font-family: Atkinson; src: url("${fontBase}/atkinson-400.woff2") format("woff2"); }
html, body { margin: 0; width: 1200px; height: 630px; background: #07110e; color: #e8f3ea; }
body { box-sizing: border-box; padding: 72px; display: flex; flex-direction: column; font-family: Atkinson, sans-serif;
  background: radial-gradient(circle at 85% 20%, rgba(125,255,179,0.14), transparent 45%), #07110e; }
.brand { color: #c9a45c; font: 600 30px Fraunces, serif; }
.eyebrow { margin-top: 56px; color: #7dffb3; font-size: 24px; letter-spacing: 0.08em; text-transform: uppercase; }
h1 { margin: 12px 0 0; font: 600 62px/1.1 Fraunces, serif; max-width: 1050px; }
.foot { margin-top: auto; color: #7dffb3; font-size: 24px; }
</style></head><body><div class="brand">Shroom Labs</div><div class="eyebrow">${escapeHtml(eyebrow)}</div><h1>${escapeHtml(title)}</h1><div class="foot">${POSITIONING}</div></body></html>`;
}
