import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HOME_PREVIEW_COUNT, homePreviewProfiles, renderProfileCards, sortLibraryProfiles } from "../public/js/profile-cards.js";
import { isOffMenu } from "../public/js/pack.js";
import { speciesArt } from "../public/js/species-art.js";
import { homeLcpPreload, loadProfiles, stampFonts, stampHomeLibrary } from "./generate-seo.js";

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), "..", "public");

test("only the priority card image is eager with fetchpriority=high", () => {
  const first = speciesArt("Pleurotus ostreatus", "", "Blue Oyster", "culinary", { priority: true });
  assert.match(first, /loading="eager"/);
  assert.match(first, /fetchpriority="high"/);
  assert.doesNotMatch(first, /loading="lazy"/);
  const rest = speciesArt("Pleurotus ostreatus", "", "Blue Oyster", "culinary");
  assert.match(rest, /loading="lazy"/);
  assert.doesNotMatch(rest, /fetchpriority/);
});

test("card photos offer small WebP sizes so phones skip the full JPEG", () => {
  const rest = speciesArt("Pleurotus ostreatus", "", "Blue Oyster", "culinary");
  assert.match(rest, /srcset="\/img\/species\/species-blue-oyster-640\.webp 640w, \/img\/species\/species-blue-oyster-960\.webp 960w"/);
  assert.match(rest, /sizes="\(max-width: 767px\) 100vw, 360px"/);
  assert.match(rest, /src="\/img\/species\/species-blue-oyster\.jpg"/);
  // Every culinary JPEG has both WebP sizes next to it.
  const dir = join(PUBLIC, "img", "species");
  for (const f of readdirSync(dir).filter((n) => /^species-.*\.jpg$/.test(n))) {
    for (const w of [640, 960]) assert.ok(existsSync(join(dir, f.replace(/\.jpg$/, `-${w}.webp`))), `${f} ${w}`);
  }
});

test("home grid marks only the first card as the LCP image", () => {
  const cards = readFileSync(join(PUBLIC, "js", "profile-cards.js"), "utf8");
  assert.match(cards, /speciesArt\([^)]*\{ priority: index === 0, id: p.id, linked: false \}\)/);
});

test("pack toggle buttons are 44px tap targets on phones", () => {
  const css = readFileSync(join(PUBLIC, "css", "style.css"), "utf8");
  assert.match(css, /@media \(max-width: 640px\) \{[\s\S]*\.pack-toggle button[\s\S]*min-height: 44px/);
  assert.match(css, /@media \(max-width: 640px\) \{[\s\S]*\.pack-toggle \{[\s\S]*flex-wrap: wrap/);
  assert.match(css, /@media \(max-width: 640px\) \{[\s\S]*\.pack-toggle button[\s\S]*flex: 1 1 auto/);
});

test("home HTML already contains the culinary preview cards and preloads the LCP photo", () => {
  const home = readFileSync(join(PUBLIC, "index.html"), "utf8");
  assert.match(home, /<!--HOME_LIBRARY-->/);
  assert.match(home, /class="profile-card"/);
  assert.match(home, /fetchpriority="high"/);
  assert.match(home, /rel="preload" as="image"/);
  assert.match(home, /\/fonts\/atkinson-400\.woff2/);
  assert.match(home, /\/fonts\/fraunces-600\.woff2/);
  assert.equal((home.match(/fetchpriority="high"/g) || []).length, 2, "one img plus one preload");
  const preview = homePreviewProfiles(loadProfiles());
  assert.equal(preview.length, HOME_PREVIEW_COUNT);
  assert.match(home, new RegExp(`href="/profiles/${preview[0].id}"`));
  assert.equal(preview.some((p) => (p.tags || []).includes("chef") || p.pack === "psilocybin"), false);
});

test("stampHomeLibrary is idempotent and does not put Off-menu on the home grid", () => {
  const profiles = loadProfiles();
  const cards = renderProfileCards(homePreviewProfiles(profiles));
  const preload = homeLcpPreload(cards);
  assert.match(preload, /rel="preload" as="image"/);
  assert.match(preload, /640\.webp/);
  const once = stampHomeLibrary(
    stampFonts(`<link rel="stylesheet" href="/css/style.css">\n<div id="cards"><!--HOME_LIBRARY-->\n      <!--/HOME_LIBRARY--></div>`),
    profiles
  );
  const twice = stampHomeLibrary(once, profiles);
  assert.equal(once, twice);
  assert.doesNotMatch(once, /psilocybin|Off-menu Profile/i);
  assert.match(once, /class="profile-card"/);
});

test("card art reserves a 16:9 box so the library does not jump", () => {
  const css = readFileSync(join(PUBLIC, "css", "style.css"), "utf8");
  assert.match(css, /\.profile-art \{[^}]*aspect-ratio: 16 \/ 9/);
  assert.match(css, /\.cards:empty \{ min-height: 22rem/);
  assert.match(css, /overflow-x: clip/);
});

test("sortLibraryProfiles keeps Off-menu rows only when pack is psilocybin", () => {
  const oyster = { id: "pearl-oyster", name: "Pearl Oyster", pack: "culinary", tags: [] };
  const chef = { id: "lions-mane-dense", name: "Dense Lion's Mane", pack: "culinary", tags: ["chef"] };
  const gt = { id: "golden-teacher", name: "Golden Teacher", pack: "psilocybin", tags: ["psilocybin"] };
  const pe = { id: "penis-envy", name: "Penis Envy", pack: "psilocybin", tags: ["psilocybin"] };
  const mixed = [pe, oyster, chef, gt];
  assert.deepEqual(
    sortLibraryProfiles(mixed).map((p) => p.id),
    ["pearl-oyster", "lions-mane-dense"]
  );
  assert.deepEqual(
    sortLibraryProfiles(mixed, { chefOnly: true }).map((p) => p.id),
    ["lions-mane-dense"]
  );
  assert.deepEqual(
    sortLibraryProfiles(mixed, { offMenu: true }).map((p) => p.id),
    ["golden-teacher", "penis-envy"]
  );
  assert.equal(sortLibraryProfiles(mixed, { offMenu: true }).some(isOffMenu), true);
  assert.equal(sortLibraryProfiles([{ id: "x", name: "X", pack: "psilocybin" }]).length, 0);
});

test("home renderHome uses offMenu sort for pack=psilocybin and clears culinary cards on Off-menu fetch failure", () => {
  const app = readFileSync(join(PUBLIC, "js", "app.js"), "utf8");
  assert.match(app, /sortLibraryProfiles\(all, \{ offMenu: true \}\)/);
  const homeBind = app.slice(app.indexOf('if (page === "home")'), app.indexOf('if (page === "profile")'));
  assert.match(homeBind, /params\(\)\.get\("pack"\)[\s\S]*=== "psilocybin"/);
  assert.match(homeBind, /off \|\| !cards\.querySelector\("\.profile-card"\)/);
  assert.match(homeBind, /The library is waking up/);
});

test("grow conditions table drops extra columns on phones so it does not clip", () => {
  const css = readFileSync(join(PUBLIC, "css", "style.css"), "utf8");
  assert.match(css, /@media \(max-width: 640px\) \{[\s\S]*body\[data-page="grow"\] \.conditions-table \{ min-width: 0/);
  assert.match(css, /body\[data-page="grow"\] \.conditions-table tr > :nth-child\(n\+5\) \{ display: none/);
  assert.match(css, /body\[data-page="grow"\] \.conditions-table td \{ white-space: nowrap/);
  assert.match(css, /\.table-wrap \{[^}]*-webkit-overflow-scrolling: touch/);
});

test("blog pills are a single-row scroll rail on phones", () => {
  const css = readFileSync(join(PUBLIC, "css", "style.css"), "utf8");
  assert.match(css, /@media \(max-width: 640px\) \{[\s\S]*\.blog-filters \{[\s\S]*flex-wrap: nowrap/);
  assert.match(css, /@media \(max-width: 640px\) \{[\s\S]*\.blog-filters \{[\s\S]*overflow-x: auto/);
  assert.doesNotMatch(css, /\.blog-cat-input:focus-visible \+ \.blog-toolbar \.filter-chip/);
});

test("home keeps the static culinary preview only while it is still showing culinary cards", () => {
  const app = readFileSync(join(PUBLIC, "js", "app.js"), "utf8");
  assert.match(app, /cardsEl.dataset.libraryView === "culinary" && !q && !chef && !off/);
  assert.ok(app.includes('cardsEl.dataset.libraryView = off ? "offmenu" : chef ? "chef" : q ? "search" : "culinary"'));
});
