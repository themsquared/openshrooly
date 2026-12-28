import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  demoDevices,
  deviceTypeLabel,
  growLine,
  renderControls,
  COACH_MANAGES_NOTE,
  coachManagingTargets,
  renderDeviceCard,
  renderDeviceCards,
  renderIdentity,
  speciesLine,
  renderCommandList,
  resultMessage,
  commandStatusLabel,
  commandPending,
  newRequestId,
  SENT_MESSAGE,
  startBannerHtml,
  growPickerGroups,
  growPickerListHtml,
  readFavorites,
  toggleFavorite,
  idleBannerHtml,
  STOP_CONFIRM,
} from "../public/js/device-ui.js";
import { CANONICAL_STAGES, canonicalStage, deviceAdapter, profileStageId } from "../public/js/device-adapters.js";
import { setTempUnit } from "../public/js/temp-unit.js";

const DASH = /[\u2013\u2014]/;
const pearl = demoDevices()[0];

test("device type label keeps Shrooly as the hardware name only", () => {
  assert.equal(deviceTypeLabel("shrooly_chamber"), "Shrooly chamber");
  assert.equal(deviceTypeLabel(""), "Shrooly chamber");
  assert.equal(deviceTypeLabel("lykyn_chamber"), "Lykyn Chamber");
});

test("device cards make species and grow identity obvious", () => {
  const html = renderDeviceCards(demoDevices());
  assert.match(html, /Pleurotus ostreatus/);
  assert.match(html, /Pearl Oyster/);
  assert.match(html, /Fruiting/);
  assert.match(html, /Fruiting, day 6 of 15/);
  assert.match(html, /Grow day 20 of 29/);
  assert.match(html, /Shrooly chamber/);
  assert.match(html, /Kitchen chamber/);
  assert.match(html, /device\?id=demo-kitchen/);
  assert.match(html, /species-oyster|pearl-oyster|Pleurotus/);
  assert.doesNotMatch(html, DASH);
  assert.doesNotMatch(html, /setpoint/i);
});

test("empty device list is plain copy", () => {
  assert.match(renderDeviceCards([]), /No devices linked yet/);
});

test("device page identity and controls use chamber names, not product Shrooly", () => {
  const identity = renderIdentity(pearl);
  assert.match(identity, /What is growing/);
  assert.match(identity, /Pleurotus ostreatus/);
  assert.match(identity, /Pearl Oyster/);
  const controls = renderControls(pearl, { profiles: [pearl.profile], canWrite: true, showCoach: true });
  assert.match(controls, /Temperature/);
  assert.match(controls, /Humidity/);
  assert.match(controls, />Fan</);
  assert.match(controls, /Light/);
  assert.match(controls, /Coach/);
  assert.match(controls, /name="coach_on"/);
  assert.match(controls, />Start new grow</);
  assert.doesNotMatch(controls, /setpoint/i);
  assert.doesNotMatch(identity + controls, DASH);
  const offMenu = renderControls({ ...pearl, off_menu: true, coach: null }, { canWrite: true, showCoach: true });
  assert.doesNotMatch(offMenu, /name="coach_on"/, "no coach block from the server: no switch");
  const offMenuCoach = renderControls({ ...pearl, off_menu: true, coach: { mode: "advisor", status: "advisor" } }, { canWrite: true, showCoach: true });
  assert.match(offMenuCoach, /name="coach_on"/, "off-menu grows get the Coach switch when the server allows it");
});

test("Coach Autopilot locks every target field and leaves mode and name editable", () => {
  const auto = {
    ...pearl,
    coach: { mode: "autopilot", status: "autopilot" },
  };
  const html = renderControls(auto, { profiles: [pearl.profile], canWrite: true, showCoach: true });
  assert.equal(coachManagingTargets(auto), true);
  assert.match(html, /name="coach_on"[^>]*checked/);
  for (const name of [
    "temperature_c",
    "humidity_percent",
    "fan_speed_percent",
    "sunrise_hour",
    "duration_hours",
    "white_percent",
  ]) {
    assert.match(html, new RegExp(`name="${name}"[^>]*disabled`), name);
  }
  // The Stage picker and Grow stay open under Coach.
  assert.doesNotMatch(html, /name="grow_phase"[^>]*disabled/);
  assert.doesNotMatch(html, /name="profile_id"[^>]*disabled/);
  assert.doesNotMatch(html, /name="stage"[^>]*disabled/);
  assert.doesNotMatch(html, /data-start-grow[^>]*disabled/);
  assert.doesNotMatch(html, /name="coach_on"[^>]*disabled/);
  assert.doesNotMatch(html, /name="device_name"[^>]*disabled/);
  const off = renderControls({ ...auto, coach: { mode: "advisor", status: "advisor" } }, { profiles: [pearl.profile], canWrite: true, showCoach: true });
  assert.doesNotMatch(off, /name="coach_on"[^>]*checked/);
  assert.doesNotMatch(off, /name="temperature_c"[^>]*disabled/);
});

test("offline devices keep controls read only", () => {
  const html = renderControls({ ...pearl, online: false, controllable: true }, { canWrite: false });
  assert.match(html, /disabled/);
  assert.match(html, /offline/);
});

test("grow line falls back when no profile is set", () => {
  assert.equal(speciesLine({}), "");
  assert.equal(growLine({}), "No grow selected");
});

test("account page is a short menu of collapsed sections that keeps the old hooks", () => {
  const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../public/account.html"), "utf8");
  for (const id of ["devices", "display", "alerts", "billing", "security", "community", "your-data", "first-chamber", "who", "verified", "device-cards", "alert-prefs", "sessions", "signout", "signout-all", "mint", "my-profiles", "ents", "coach-billing", "billing-portal"]) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  // Menu order: Chambers, Email alerts, Billing first, then the rest, each collapsed.
  const titles = [...html.matchAll(/<details class="account-section card" id="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(titles.slice(0, 3), ["devices", "display", "alerts"]);
  assert.doesNotMatch(html, /<details class="account-section card"[^>]* open/);
  assert.match(html, /Link your first chamber/);
  assert.match(html, />Sign out</);
  assert.doesNotMatch(html.replace(/<script\b[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " "), DASH);
});

test("account page lets people download their data and delete their account", () => {
  const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../public/account.html"), "utf8");
  for (const id of ["your-data", "export-data", "delete-account", "delete-username"]) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /<details class="account-section card" id="your-data">/);
  // The delete button stays off until the username is typed.
  assert.match(html, /<button type="submit" class="danger" disabled>Delete my account<\/button>/);
  assert.match(html, /can't be undone/);
});

test("public device pages stay dash-free", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "../public");
  for (const name of ["devices.html", "device.html"]) {
    const html = readFileSync(join(root, name), "utf8")
      .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ");
    const text = html.replace(/<[^>]+>/g, " ");
    assert.doesNotMatch(text, DASH, name);
    assert.doesNotMatch(text, /setpoint/i, name);
  }
});

// What the API sends for a 1.0.4-sl.2 chamber: setpoints only, no firmware version reported.
const SL2_CONTROLS = {
  temperature: { supported: true, note: null },
  humidity: { supported: true, note: null },
  fan: { supported: false, note: "This chamber's firmware can't change fan speed from the cloud yet. Set it on the chamber." },
  light: { supported: false, note: "This chamber's firmware can't take light settings from the cloud yet. Set them on the chamber." },
  profile: {
    supported: true,
    mode: "translated",
    note: "This chamber's firmware can't load a whole profile, so Start this grow sends the phase's temperature and humidity targets.",
  },
};
const sl2 = { ...pearl, firmware: null, capabilities: { source: "inferred", list: ["setpoints.temperature", "setpoints.humidity"] }, controls: SL2_CONTROLS };

function tagFor(html, name) {
  return html.match(new RegExp(`<input name="${name}"[^>]*>`))[0];
}

test("every chamber uses the same climate ranges", () => {
  const lykyn = {
    ...pearl,
    device_type: "lykyn_chamber",
    capabilities: { ...(pearl.capabilities || {}), ranges: { temperature_c: [10, 32], humidity_percent: [30, 95] }, steps: { humidity_percent: 0.5, temperature_c: 0.5 }, knob_ranges: { air_exchange_speed: [33, 100, 1] } },
  };
  const want = {
    temperature_c: { min: "0", max: "40", step: "0.1" },
    humidity_percent: { min: "0", max: "100", step: "0.1" },
    fan_speed_percent: { min: "0", max: "100", step: "1" },
    white_percent: { min: "0", max: "100", step: "0.1" },
    red_percent: { min: "0", max: "100", step: "0.1" },
  };
  for (const device of [pearl, lykyn]) {
    const html = renderControls(device, { profiles: [pearl.profile], canWrite: true });
    for (const [name, attrs] of Object.entries(want)) {
      const tag = tagFor(html, name);
      for (const [k, v] of Object.entries(attrs)) assert.match(tag, new RegExp(`${k}="${v}"`), `${device.device_type || "shrooly"} ${name} ${k}`);
    }
    // 33 is a valid fan value (the bug: step 5 with min 15 rejected it).
    const fan = tagFor(html, "fan_speed_percent");
    const min = Number(/min="([^"]+)"/.exec(fan)[1]);
    const step = Number(/step="([^"]+)"/.exec(fan)[1]);
    assert.equal((33 - min) % step, 0, "33 must be on the fan step");
  }
  const card = renderDeviceCard({ id: "lyk", name: "Chamber", device_type: "lykyn_chamber", online: true, reading: null });
  assert.match(card, /Lykyn Chamber/);
  assert.doesNotMatch(card, /Shrooly chamber/i);
});

test("every chamber shows the same sliders, including older firmware", () => {
  const html = renderControls(sl2, { profiles: [pearl.profile], canWrite: true });
  assert.match(html, /name="fan_speed_percent"/);
  assert.match(html, /name="white_percent"/);
  assert.doesNotMatch(html, /name="white_led_lux"/);
  assert.doesNotMatch(tagFor(html, "temperature_c"), /disabled/);
  assert.doesNotMatch(tagFor(html, "humidity_percent"), /disabled/);
  assert.match(html, /data-start-grow[^>]*>Start new grow</);
  assert.doesNotMatch(html, /not reported|Chamber software/);
  assert.doesNotMatch(html, DASH);
});

test("climate sliders save on their own; Grow is the only primary button", () => {
  const html = renderControls(pearl, { profiles: [pearl.profile], canWrite: true });
  assert.doesNotMatch(html, /data-action="climate"|data-action="setpoints"|Save temp|Save climate|Save humidity|Save light|Save fresh air|Set stage/);
  assert.equal(html.split("data-start-grow").length - 1, 1);
  assert.match(html, /data-autosave="temperature"/);
  assert.match(html, /data-autosave="humidity"/);
  assert.match(html, /data-autosave="air"/);
  assert.match(html, /data-autosave="light"/);
  assert.ok(html.indexOf('id="grow"') < html.indexOf('data-card="temperature_c"'));
  assert.match(html, /<button type="button" class="grow-btn start-grow-btn" data-start-grow>Start new grow</);
});

const cardOrder = (html) => ["temperature_c", "humidity_percent", "fan_speed_percent", "light"].filter((id) => html.includes(`data-card="${id}"`));

test("every chamber gets the same sliders in the same order", () => {
  const lykyn = { ...pearl, device_type: "lykyn_chamber", capabilities: { knob_ranges: { white_intensity: [0, 100, 1], air_exchange_speed: [33, 100, 1] } } };
  const want = ["temperature_c", "humidity_percent", "fan_speed_percent", "light"];
  const stageValues = (html) => [...html.match(/<select name="grow_phase"[^>]*>([\s\S]*?)<\/select>/)[1].matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
  for (const device of [pearl, lykyn, sl2, { ...sl2, device_type: "lykyn_chamber" }, { ...pearl, online: false }]) {
    const html = renderControls(device, { profiles: [pearl.profile], canWrite: true });
    assert.deepEqual(cardOrder(html), want, device.device_type || "shrooly");
    assert.ok(html.indexOf('id="grow"') < html.indexOf('data-card="temperature_c"'));
    assert.deepEqual(stageValues(html).filter((v) => CANONICAL_STAGES.includes(v)), CANONICAL_STAGES);
    assert.match(html, /<details class="sheet-advanced">/);
  }
  const shrooly = renderControls(pearl, { canWrite: true });
  assert.match(shrooly, /<option value="Custom" disabled>Custom<\/option>/);
  assert.match(renderControls(lykyn, { canWrite: true }), /<option value="Custom">Custom<\/option>/);
});

test("older firmware still gets the same four sliders", () => {
  const html = renderControls(sl2, { profiles: [pearl.profile], canWrite: true });
  assert.deepEqual(cardOrder(html), ["temperature_c", "humidity_percent", "fan_speed_percent", "light"]);
  assert.match(html, /name="fan_speed_percent"/);
  assert.match(html, /name="white_percent"/);
});

test("the fan field is 0 to 100 on every chamber, and adapters still differ under the hood", () => {
  const lykyn = { ...pearl, device_type: "lykyn_chamber", capabilities: {} };
  const html = renderControls(lykyn, { canWrite: true });
  assert.match(tagFor(html, "fan_speed_percent"), /min="0"/);
  assert.match(tagFor(html, "fan_speed_percent"), /step="1"/);
  assert.doesNotMatch(html, /White added to each color|Lykyn runs the fan/);
  assert.match(tagFor(renderControls(pearl, { canWrite: true }), "fan_speed_percent"), /min="0"/);
  assert.equal(deviceAdapter(lykyn).white.percent, true);
  assert.equal(deviceAdapter({}).white.percent, false);
  assert.equal(deviceAdapter({ device_type: "mystery" }).label, "Shrooly chamber");
  assert.equal(canonicalStage("Colonizing"), "Colonization");
  assert.equal(profileStageId("Colonization"), "colonization");
  assert.equal(profileStageId("Custom"), "");
});

test("an empty chamber gets a small icon and one next step, on the card and the page", async () => {
  const { PICK_GROW_LABEL } = await import("../public/js/device-ui.js");
  const bare = { id: "dev-new", name: "New chamber", online: true, device_type: "shrooly_chamber", reading: null };
  const card = renderDeviceCard(bare);
  assert.match(card, /mushroom-icon/);
  assert.match(card, new RegExp(PICK_GROW_LABEL.replace("'", "(&#39;|')")));
  assert.match(card, /device\?id=dev-new#grow/);
  assert.doesNotMatch(card, /No species selected|No grow selected/);
  const identity = renderIdentity(bare);
  assert.match(identity, /href="#grow"/);
  assert.match(identity, /Nothing picked yet/);
  assert.doesNotMatch(identity, /<img/);
});

test("the chart waits for two readings, and chamber-only settings fold to one line", async () => {
  const { chartReady, renderReadonlyNotes } = await import("../public/js/device-ui.js");
  assert.equal(chartReady([]), false);
  assert.equal(chartReady([{ temperature: 20 }]), false);
  assert.equal(chartReady([{ temperature: 20 }, { humidity: 90 }]), true);
  const notes = renderReadonlyNotes({ local_only: [{ label: "Wi-Fi", note: "Set on the chamber." }, { label: "Fan period", note: "Set on the chamber." }] });
  assert.match(notes, /<details/);
  assert.match(notes, /2 settings stay on the chamber itself/);
  assert.equal(renderReadonlyNotes({ local_only: [] }), "");
});

test("a chamber that reports light support keeps the light controls on", () => {
  const html = renderControls(
    { ...sl2, firmware: "2.0.0", capabilities: { source: "reported" }, controls: { ...SL2_CONTROLS, light: { supported: true, note: null } } },
    { canWrite: true }
  );
  assert.doesNotMatch(tagFor(html, "white_percent"), /disabled/);
  assert.match(html, /Chamber software 2\.0\.0/);
});

const SL5_CONTROLS = {
  ...SL2_CONTROLS,
  fan: { supported: true, note: null },
  air: { supported: true, note: null },
  light: { supported: true, schedule: true, color: true, note: null },
  stage: { supported: true, phase: true, day: true, note: null },
  profile: { supported: true, mode: "full", note: null },
};

test("a 1.0.5 chamber gets fan, fresh air, light in %, and its phase", async () => {
  const device = {
    ...sl2,
    firmware: "1.0.5-sl.1",
    controls: SL5_CONTROLS,
    chamber: { air_exchange_period_min: 20, air_exchange_run_sec: 60, grow_phase: "Pinning", grow_day: 9 },
    chamber_light: { sunrise_hour: 7, duration_hours: 12, white_led_lux: 2000, white_percent: 50, red_percent: 0, green_percent: 0, blue_percent: 80 },
  };
  const html = renderControls(device, { canWrite: true });
  assert.match(tagFor(html, "air_exchange_period_min"), /value="20"/);
  assert.match(tagFor(html, "air_exchange_run_sec"), /value="60"/);
  assert.match(tagFor(html, "white_percent"), /value="50"/);
  assert.doesNotMatch(html, /lux/i);
  assert.match(html, /<option value="Pinning" selected>/);
  assert.match(tagFor(html, "grow_day"), /value="9"/);
  for (const action of ["air", "light", "stage"]) assert.match(html, new RegExp(`data-autosave="${action}"`));
  assert.doesNotMatch(html, /Fan period and run time stay on the chamber/);
  assert.doesNotMatch(html, /on the chamber itself for now/);
  assert.match(deviceAdapter({}).white.note, /100% is the brightest white this chamber makes/);
  assert.match(deviceAdapter({ device_type: "lykyn_chamber" }).white.note, /100% is the full ring/);
  assert.equal(deviceAdapter({}).white.fromLux(92), 2.3);
  assert.equal(deviceAdapter({}).white.fromLux(4000), 100, "no cap below 100%");
  assert.equal(deviceAdapter({}).white.describe(92), "2.3%");
  assert.doesNotMatch(html, DASH);
  assert.match(html, /<option value="Colonization">/);
  assert.doesNotMatch(html, /Colonizing/);
});

test("the stage picker says Colonization on both chambers and selects what the chamber reports", () => {
  const base = { ...sl2, firmware: "0.2.0", controls: SL5_CONTROLS };
  const lykyn = renderControls({ ...base, device_type: "lykyn_chamber", chamber: { grow_phase: "Colonization" } }, { canWrite: true });
  const shrooly = renderControls({ ...base, device_type: "shrooly_chamber", chamber: { grow_phase: "Colonizing" } }, { canWrite: true });
  for (const html of [lykyn, shrooly]) {
    assert.match(html, /<option value="Colonization" selected>/);
    assert.doesNotMatch(html, /<option value="Colonizing"/);
  }
  // Idle and Harvest are real phases on a Shrooly: shown first so the box never lies.
  const idle = renderControls({ ...base, chamber: { grow_phase: "Idle" } }, { canWrite: true });
  assert.match(idle, /<option value="Idle" selected>/);
});

test("grow day stays hidden until the chamber reports it", () => {
  const html = renderControls(sl2, { canWrite: true });
  assert.match(html, /name="air_exchange_period_min"/);
  assert.doesNotMatch(html, /name="grow_day"/);
  const offline = renderControls({ ...sl2, controls: SL5_CONTROLS, chamber: {} }, { canWrite: false });
  assert.match(tagFor(offline, "air_exchange_run_sec"), /disabled/);
});

test("command states read plainly and queued is never called applied", () => {
  assert.equal(commandStatusLabel("queued"), "Queued, waiting for the chamber");
  assert.equal(commandStatusLabel("delivered"), "Delivered, not confirmed yet");
  assert.equal(commandStatusLabel("applied"), "Applied, confirmed by the chamber");
  assert.equal(commandStatusLabel("expired"), "Expired");
  assert.ok(commandPending({ status: "queued" }));
  assert.ok(commandPending({ status: "delivered" }));
  assert.ok(!commandPending({ status: "applied" }));
  const html = renderCommandList([
    { id: 2, kind: "apply_profile", status: "delivered", summary: "Profile lions-mane, fruiting", reason: "This chamber's firmware can't run profile commands, so it will not be applied.", issued_at: "2026-10-25T19:14:08Z" },
    { id: 1, kind: "setpoints", status: "applied", summary: "17 °C, 90% RH", issued_at: "2026-10-25T19:05:00Z" },
  ]);
  assert.match(html, /Delivered, not confirmed yet/);
  assert.match(html, /can't run profile commands/);
  assert.doesNotMatch(html, /Applied, confirmed by the chamber/);
  assert.equal(renderCommandList([]), "");
  assert.equal(renderCommandList([{ status: "applied", summary: "17 °C" }]), "");
  const queued = resultMessage({ status: "queued", command_id: 5 });
  assert.equal(queued, SENT_MESSAGE);
  assert.match(queued, /about every 15 minutes/);
  assert.match(queued, /within 15 minutes/);
  assert.doesNotMatch(queued, DASH);
  assert.doesNotMatch(queued.replace(/shows as applied only after/, ""), /applied/i);
  assert.match(resultMessage({ status: "queued", deduped: true }), /already sent/);
  assert.match(resultMessage({ status: "failed", error: "No light from the cloud." }), /No light/);
});

test("each submit gets its own request id", () => {
  const a = newRequestId();
  const b = newRequestId();
  assert.ok(a && b && a !== b);
});

test("each grow fact shows once on the identity card and the device card", async () => {
  const { growingLabels, deviceMetaLine } = await import("../public/js/device-ui.js");
  const lion = {
    id: "dev-lion",
    name: "Mike's chamber",
    device_type: "shrooly_chamber",
    online: true,
    last_seen_at: new Date().toISOString(),
    profile: { id: "lions-mane", name: "Lion's Mane", species: "Hericium erinaceus", strain: "Standard" },
    stage: { name: "Fruiting" },
    grow: { phase: "Fruiting" },
    reading: { temperature: 21.97, humidity: 88.93, reading_at: new Date().toISOString() },
    setpoints: { temperature_c: 18, humidity_percent: 90 },
  };
  const labels = growingLabels(lion);
  assert.equal(labels.title, "Lion's Mane");
  assert.equal(labels.latin, "Hericium erinaceus (Standard)");
  assert.equal(labels.phase, "Fruiting");
  // Visible text only; image alt text is for screen readers and may name both.
  const count = (html, text) => html.replace(/<[^>]*>/g, " ").split(text).length - 1;
  const identity = renderIdentity(lion);
  assert.equal(count(identity, "Lion&#39;s Mane") + count(identity, "Lion's Mane"), 1);
  assert.equal(count(identity, "Hericium erinaceus"), 1);
  assert.equal(count(identity, "Fruiting"), 1);
  const card = renderDeviceCard(lion);
  assert.equal(count(card, "Hericium erinaceus"), 1);
  assert.equal(count(card, "Fruiting"), 1);
  // The page header says what the hardware is doing, not what is growing again.
  const meta = deviceMetaLine(lion);
  assert.doesNotMatch(meta, /Hericium|Lion|Fruiting/);
  assert.match(meta, /Shrooly chamber/);
  assert.doesNotMatch(meta, /Online|Offline/);
});

test("a just linked chamber reads as waiting for its first check-in, never offline", async () => {
  const { chamberStatus, renderChamberStatus, renderDeviceCard, renderGauges, renderControls, deviceMetaLine } = await import("../public/js/device-ui.js");
  const now = Date.parse("2026-10-26T18:00:00Z");
  const fresh = { id: "d2", name: "Chamber", device_type: "shrooly_chamber", online: false, controllable: true, last_seen_at: null, linked_at: "2026-10-26T17:56:12Z", reading: null, setpoints: {} };
  const st = chamberStatus(fresh, now);
  assert.equal(st.kind, "waiting");
  assert.equal(st.label, "Waiting for first check-in");
  assert.match(st.detail, /about 15 minutes/);
  assert.match(st.detail, /plugged in and connected to Wi-Fi/);
  const late = chamberStatus(fresh, now + 60 * 60 * 1000);
  assert.equal(late.kind, "waiting");
  assert.match(late.detail, /not checked in yet/);
  const all = [renderChamberStatus(fresh, now), renderDeviceCard(fresh), renderGauges(fresh), renderControls(fresh, {}), deviceMetaLine(fresh)].join(" ");
  assert.doesNotMatch(all, /[Oo]ffline|Never seen/);
  assert.doesNotMatch(all, /[\u2013\u2014]/);
  assert.match(renderGauges(fresh), /after the first check-in/);
  assert.equal(chamberStatus({ online: true, last_seen_at: "2026-10-26T17:59:00Z" }, now).label, "Online");
  assert.equal(chamberStatus({ online: false, last_seen_at: "2026-10-26T12:00:00Z" }, now).label, "Offline");
});

test("the page connection badge never shows a status dot or says Live", () => {
  const app = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../public/js/app.js"), "utf8");
  assert.doesNotMatch(app, /live: "Live"/);
  const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../public/css/style.css"), "utf8");
  assert.doesNotMatch(css, /\.live-badge\[data-state="live"\]::before/);
  const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../public/device.html"), "utf8");
  assert.ok(html.indexOf('id="device-state"') < html.indexOf('id="device-live"'));
});

test("water chip: nothing when water is fine or unreported, plain words when it needs attention", async () => {
  const { renderGauges, waterNotice } = await import("../public/js/device-ui.js");
  const at = new Date().toISOString();
  const dev = (reading) => ({ reading: { temperature: 21, humidity: 88, reading_at: at, age_seconds: 60, ...reading }, setpoints: {} });
  assert.equal(waterNotice(dev({})), null, "no water fields, no chip");
  assert.equal(waterNotice(dev({ water_level: 60, water_state: "ok", water_low: false })), null);
  assert.equal(waterNotice({}), null);
  const low = waterNotice(dev({ water_level: 25, water_state: "low", water_low: true }));
  assert.equal(low.level, "low");
  assert.match(low.text, /getting low/);
  const empty = waterNotice(dev({ water_level: 5, water_state: "empty", water_low: true }));
  assert.equal(empty.level, "empty");
  assert.match(empty.text, /Add water/);
  const suspect = waterNotice(dev({ water_state: "suspect", water_source: "inferred", water_low: true }));
  assert.equal(suspect.level, "empty");
  assert.match(suspect.text, /Check the tank/);
  assert.doesNotMatch(suspect.text, /is empty/, "never claims empty without a tank sensor");
  assert.equal(waterNotice(dev({ water_state: "empty", age_seconds: 4 * 3600 })), null, "an old reading does not raise it");
  const html = renderGauges(dev({ water_level: 5, water_state: "empty", water_low: true }));
  assert.match(html, /class="water-chip is-empty" role="status"/);
  assert.doesNotMatch(renderGauges(dev({ water_level: 60, water_state: "ok" })), /water-chip/);
  assert.doesNotMatch(html + JSON.stringify(low) + JSON.stringify(suspect), /[\u2010-\u2015]/, "no dashes");
});

test("a chamber that does not report water gets no Water tile and never n/a", async () => {
  const { renderGauges, readingLine } = await import("../public/js/device-ui.js");
  const dry = { reading: { temperature: 21.9, humidity: 88.9, reading_at: new Date().toISOString() }, setpoints: { temperature_c: 18, humidity_percent: 90 } };
  const html = renderGauges(dry);
  assert.doesNotMatch(html, /Water</);
  assert.doesNotMatch(html, /n\/a/);
  assert.match(html, /does not report its water level/);
  assert.match(html, /Measured at/);
  const wet = renderGauges({ ...dry, reading: { ...dry.reading, water_level: 64 } });
  assert.match(wet, /Water</);
  assert.match(wet, /64%/);
  const partial = renderGauges({ reading: { humidity: 80 }, setpoints: {} });
  assert.match(partial, /Not reported/);
  assert.doesNotMatch(readingLine({ reading: { humidity: 80 } }), /n\/a/);
  for (const page of ["device.html", "fleet.html", "devices.html"]) {
    assert.doesNotMatch(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../public", page), "utf8"), /n\/a/);
  }
  const app = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../public/js/app.js"), "utf8");
  assert.doesNotMatch(app.slice(app.indexOf("async function renderDevices"), app.indexOf("function bulkBody")), /n\/a/);
});

test("device pages show a skeleton at once and preload their modules", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "../public");
  const device = readFileSync(join(root, "device.html"), "utf8");
  assert.match(device, /id="device-skeleton"/);
  assert.match(device, /id="device-live"/);
  for (const page of ["device.html", "devices.html", "fleet.html"]) {
    const html = readFileSync(join(root, page), "utf8");
    assert.match(html, /rel="modulepreload" href="\/js\/app\.js"/);
    assert.match(html, /rel="modulepreload" href="\/js\/live\.js"/);
  }
});

test("live cache only hands a snapshot back to the same sign-in", async () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    key: (i) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  // Object.keys(localStorage) is how the cache finds its entries; mirror it.
  const keysOf = () => Object.fromEntries(store);
  const realKeys = Object.keys;
  Object.keys = (o) => (o === globalThis.localStorage ? realKeys(keysOf()) : realKeys(o));
  globalThis.window = { SHROOM_LABS: { apiBase: "https://api.shroomlabs.io" } };
  try {
    const { liveCache, liveSocketUrl, ageText } = await import("../public/js/live.js");
    const { setToken } = await import("../public/js/api.js");
    setToken("token-for-alice-aaaaaaaaaaaa");
    liveCache.set("device:x", { device: { id: "x" } });
    assert.equal(liveCache.get("device:x").data.device.id, "x");
    store.set("openshrooly_token", "token-for-bob-bbbbbbbbbbbbbbb");
    assert.equal(liveCache.get("device:x"), null);
    store.set("openshrooly_token", "token-for-alice-aaaaaaaaaaaa");
    setToken("");
    assert.equal(liveCache.get("device:x"), null);
    assert.equal([...store.keys()].some((k) => k.startsWith("sl.live.")), false);
    assert.equal(liveSocketUrl("/api/live/socket", "https://api.shroomlabs.io"), "wss://api.shroomlabs.io/api/live/socket");
    assert.equal(liveSocketUrl("/api/live/socket", "http://127.0.0.1:8787"), "ws://127.0.0.1:8787/api/live/socket");
    assert.equal(ageText(new Date(Date.now() - 5 * 60000).toISOString()), "5 min ago");
  } finally {
    Object.keys = realKeys;
    delete globalThis.localStorage;
    delete globalThis.window;
  }
});

test("site CSP lets the device pages open the live socket", () => {
  const toml = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../netlify.toml"), "utf8");
  const main = toml.match(/for = "\/\*"[\s\S]*?Content-Security-Policy = "([^"]+)"/)[1];
  assert.match(main, /connect-src[^;]*wss:\/\/api\.shroomlabs\.io/);
});

test("live pages wait for app.js to finish loading before the cached paint", () => {
  const app = readFileSync(new URL("../public/js/app.js", import.meta.url), "utf8");
  for (const fn of ["renderDevice", "renderDevices", "renderFleet"]) {
    const re = new RegExp(`async function ${fn}\\(\\) \\{\\n(?:\\s*//[^\\n]*\\n)*\\s*await Promise\\.resolve\\(\\);`);
    assert.match(app, re, fn);
  }
});

test("a new grow's phase list defaults to the first stage", async () => {
  const { stageOptionsHtml, phaseLine } = await import("../public/js/device-ui.js");
  const stages = [{ id: "colonization", name: "Colonization" }, { id: "pinning", name: "Pinning" }, { id: "fruiting", name: "Fruiting" }];
  const fresh = stageOptionsHtml(stages, { selectedId: "fruiting", sameProfile: false });
  assert.match(fresh, /value="colonization" selected/);
  assert.match(fresh, /start here/);
  const same = stageOptionsHtml(stages, { selectedId: "fruiting", sameProfile: true });
  assert.match(same, /value="fruiting" selected/);
});

test("grow days count from 1 like the chamber, with stage day and grow day labeled apart", async () => {
  const { phaseLine, growDayLine, growDaysLine } = await import("../public/js/device-ui.js");
  // Thing One style: lion's mane, fruiting starts on grow day 22 of 33.
  const fruiting = { grow: { phase: "Fruiting", grow_day: 23, stage_day: 2, stage_days: 12, total_days: 33 } };
  assert.equal(phaseLine(fruiting), "Fruiting, day 2 of 12");
  assert.equal(growDayLine(fruiting), "Grow day 23 of 33");
  assert.equal(growDaysLine(fruiting), "Fruiting, day 2 of 12. Grow day 23 of 33");
  // The first day is day 1, never day 0, and the chamber's day is not bumped by one.
  assert.equal(phaseLine({ grow: { phase: "Colonization", grow_day: 1, stage_day: 1, stage_days: 16, total_days: 33 } }), "Colonization, day 1 of 16");
  assert.equal(growDayLine({ grow: { grow_day: 2, total_days: 33 } }), "Grow day 2 of 33");
  // A chamber that is not counting (day 0) shows no day at all.
  assert.equal(phaseLine({ grow: { phase: "Fruiting", grow_day: 0, stage_day: null } }), "Fruiting");
  assert.equal(growDayLine({ grow: { phase: "Fruiting", grow_day: 0 } }), "");
  // Past the end of the stage or grow, the count stops at the end.
  assert.equal(phaseLine({ grow: { phase: "Fruiting", stage_day: 15, stage_days: 12 } }), "Fruiting, day 12 of 12");
  assert.doesNotMatch(growDaysLine(fruiting), /[\u2013\u2014\u00b7]/);
});

test("devices empty state gives one clear next step", async () => {
  const { devicesEmptyHtml } = await import("../public/js/device-ui.js");
  const html = devicesEmptyHtml();
  assert.match(html, /href="\/claim">Link your chamber</);
  assert.match(html, /href="\/install"/);
  assert.doesNotMatch(html, /filter/i);
});

test("grow this adapts to sign in and chamber count", async () => {
  const { growThisHtml } = await import("../public/js/device-ui.js");
  assert.match(growThisHtml({ signedIn: false, next: "/profile?id=x" }), /Sign in to grow this/);
  assert.match(growThisHtml({ signedIn: true, devices: [] }), /Link a chamber to grow this/);
  assert.match(growThisHtml({ signedIn: true, devices: [{ id: "a", status: "revoked" }] }), /Link a chamber/);
  const one = growThisHtml({ signedIn: true, devices: [{ id: "a", name: "Kitchen", status: "active" }] });
  assert.match(one, /Grow this in Kitchen/);
  assert.doesNotMatch(one, /<select/);
  const two = growThisHtml({ signedIn: true, devices: [{ id: "a", name: "Kitchen" }, { id: "b", name: "<b>Shed</b>" }] });
  assert.match(two, /<select id="grow-this-device">/);
  assert.match(two, /&lt;b&gt;Shed/);
  assert.match(two, /Start from day 1/);
});

test("Autopilot log line names every knob it moved", async () => {
  const { autopilotSummary } = await import("../public/js/device-ui.js");
  assert.equal(autopilotSummary({ temperature_c: 23, humidity_percent: 93 }), "Set 23 °C and 93% RH");
  assert.equal(
    autopilotSummary({
      temperature_c: 23,
      humidity_percent: 93,
      air_exchange_speed: 30,
      air_exchange_period_min: 15,
      air_exchange_run_sec: 35,
      light_hours: 12,
      white_intensity: 90,
      grow_phase: "Pinning",
    }),
    "Set 23 °C, 93% RH, fan 30%, fresh air 35 s every 15 min, light 12 h at 2.3% and phase Pinning"
  );
  assert.match(autopilotSummary({ light_hours: 12, white_intensity: 20 }, { device_type: "lykyn_chamber" }), /light 12 h at 20%/);
});


test("Lykyn light controls are a color mix in percent with no lux readout", () => {
  const lykyn = {
    ...pearl,
    device_type: "lykyn_chamber",
    capabilities: { knob_ranges: { white_intensity: [0, 100, 1] } },
    controls: { light: { supported: true, schedule: true, color: true }, stage: { supported: true, phase: true } },
    chamber_light: { sunrise_hour: 8, duration_hours: 12, white_percent: 20, red_percent: 0, green_percent: 0, blue_percent: 80 },
    coach: { mode: "advisor", status: "advisor" },
  };
  assert.equal(deviceAdapter(lykyn).white.percent, true);
  const html = renderControls(lykyn, { profiles: [pearl.profile], canWrite: true, showCoach: true });
  assert.match(html, /name="white_percent"[^>]*value="20"/);
  assert.match(html, /name="red_percent"/);
  assert.match(html, /name="green_percent"/);
  assert.match(html, /name="blue_percent"/);
  assert.doesNotMatch(html, /lux/i);
  assert.doesNotMatch(html, /White added to each color/);
  assert.doesNotMatch(deviceAdapter(lykyn).white.note, DASH);
});

test("Shrooly light controls show white in percent, with no lux anywhere", () => {
  const shrooly = {
    ...pearl,
    capabilities: { knob_ranges: { white_intensity: [0, 4000, 5] } },
    controls: { light: { supported: true, schedule: true, color: true } },
    chamber_light: { sunrise_hour: 8, duration_hours: 12, white_percent: 2.3, white_led_lux: 92, red_percent: 0, green_percent: 0, blue_percent: 80 },
    coach: { mode: "advisor", status: "advisor" },
  };
  assert.equal(deviceAdapter(shrooly).white.percent, false);
  assert.equal(deviceAdapter({}).white.percent, false);
  const html = renderControls(shrooly, { profiles: [pearl.profile], canWrite: true, showCoach: true });
  assert.doesNotMatch(html, /White brightness \(%\)/);
  assert.doesNotMatch(html, /100% is the brightest white this chamber makes/);
  assert.doesNotMatch(html, /lux/i);
  assert.match(html, /name="white_percent"[^>]*value="2.3"/);
  assert.match(html, /name="white_percent"[^>]*step="0.1"/);
});

test("the same recipe lux is a different percent on each chamber, and a capped target is explained", () => {
  const lykyn = deviceAdapter({ device_type: "lykyn_chamber" });
  const shrooly = deviceAdapter({ device_type: "shrooly_chamber" });
  assert.equal(shrooly.white.percentFromRecipeLux(92), 2.3);
  assert.equal(lykyn.white.percentFromRecipeLux(92), 23);
  assert.equal(lykyn.white.percentFromRecipeLux(600), 100);
  assert.equal(lykyn.light.limits({ white_led_lux: 600 })[0].note, "Wanted 600 lux of white, this chamber tops out at about 400 lux (estimated).");
  assert.deepEqual(shrooly.light.limits({ white_led_lux: 600 }), []);
  const device = {
    ...pearl,
    device_type: "lykyn_chamber",
    capabilities: { knob_ranges: { white_intensity: [0, 100, 0.1] } },
    controls: { light: { supported: true, schedule: true, color: true }, stage: { supported: true, phase: true } },
    chamber_light: { sunrise_hour: 8, duration_hours: 12, white_percent: 100, red_percent: 0, green_percent: 0, blue_percent: 80 },
    light: { duration_hours: 12, white_led_lux: 600, white_percent: 100, limit_note: "Wanted 600 lux of white, this chamber tops out at about 400 lux (estimated)." },
    coach: { mode: "advisor", status: "advisor" },
  };
  const html = renderControls(device, { profiles: [pearl.profile], canWrite: true, showCoach: true });
  assert.doesNotMatch(html, /data-light-limit|Wanted 600 lux/);
  const plain = renderControls({ ...device, light: { duration_hours: 12, white_percent: 23 } }, { profiles: [pearl.profile], canWrite: true, showCoach: true });
  assert.doesNotMatch(plain, /data-light-limit/);
});

test("Set stage sends the stage action, never apply_profile, so the start date stays put", () => {
  const app = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../public/js/app.js"), "utf8");
  const start = app.indexOf('if (action === "stage") {');
  const block = app.slice(start, app.indexOf('if (action === "grow_day") {', start));
  assert.match(block, /payload\.grow_phase = form\.grow_phase\.value/);
  assert.doesNotMatch(block, /sendAs = "profile"|profile_id|payload\.stage/);
  const html = renderControls({ ...demoDevices()[0], profile: { id: "black-oyster" } }, { profiles: [pearl.profile], canWrite: true, showCoach: false });
  assert.match(html, /name="grow_phase"[^>]*data-autosave="stage"/);
  assert.doesNotMatch(html, /data-profile-stages|data-profile-id/);
});

test("online status is just the dot and the word, and the chart slot always has words while there is no line", async () => {
  const { chamberStatus, renderChamberStatus, chartEmptyText, chartReady } = await import("../public/js/device-ui.js");
  const online = { online: true, last_seen_at: new Date().toISOString() };
  assert.equal(chamberStatus(online).detail, "");
  assert.doesNotMatch(renderChamberStatus(online), /Checked in|about every 15 minutes/);
  assert.match(chartEmptyText(null), /Loading/);
  assert.match(chartEmptyText([]), /after the chamber has checked in twice/);
  assert.equal(chartReady([{ temperature: 20 }, { temperature: 21 }]), true);
});


test("the temperature slider and reading show Fahrenheit when that unit is on, and switch back", () => {
  const store = {};
  globalThis.localStorage = {
    getItem: (k) => (Object.hasOwn(store, k) ? store[k] : null),
    setItem: (k, v) => {
      store[k] = String(v);
    },
  };
  try {
    setTempUnit("F");
    const html = renderControls(pearl, { canWrite: true });
    assert.match(html, /°F/);
    assert.match(html, /min="32" max="104" step="1"/);
    assert.match(html, /data-display-unit="F"/);
    assert.doesNotMatch(html, /min="0" max="40" step="0.1"/);
    setTempUnit("C");
    const back = renderControls(pearl, { canWrite: true });
    assert.match(back, /°C/);
    assert.match(back, /min="0" max="40" step="0.1"/);
    assert.match(back, /data-display-unit="C"/);
  } finally {
    delete globalThis.localStorage;
  }
});

// ---- Start new grow -------------------------------------------------------------------------

const pendingStart = { status: "queued", profile_id: "golden-teacher", profile_name: "Golden Teacher", stage: "colonization", phase: "Colonization", grow_day: 1 };

test("Start new grow is the one primary button and opens the picker", () => {
  const html = renderControls(pearl, { profiles: [pearl.profile], canWrite: true });
  assert.match(html, /data-start-grow/);
  assert.match(html, /<dialog id="grow-picker"/);
  assert.match(html, /data-picker-search/);
  const readOnly = renderControls(pearl, { profiles: [pearl.profile], canWrite: false });
  assert.match(readOnly, /data-start-grow disabled/);
  assert.doesNotMatch(readOnly, /<dialog id="grow-picker"/);
});

test("a pending start shows a plain banner and locks stage and day", () => {
  const device = { ...sl2, firmware: "1.0.5-sl.1", controls: SL5_CONTROLS, pending_start: pendingStart, chamber: { grow_phase: "Colonizing", grow_day: 1 } };
  const html = renderControls(device, { profiles: [pearl.profile], canWrite: true });
  assert.match(html, /data-start-state="pending"/);
  assert.match(html, /Starting Golden Teacher<\/strong> · Colonization, day 1/);
  assert.match(html, /usually within 15 minutes/);
  assert.match(html, /<select name="grow_phase"[^>]*disabled/);
  assert.match(html, /name="grow_day"[^>]*disabled/);
  assert.match(html, /data-stage-locked/);
  // A Shrooly chamber reporting "Colonizing" shows the same Colonization as everywhere else.
  assert.match(html, /<option value="Colonization" selected>Colonization<\/option>/);
  assert.doesNotMatch(html, />Colonizing</);
  const free = renderControls({ ...device, pending_start: null }, { profiles: [pearl.profile], canWrite: true });
  assert.doesNotMatch(free, /<select name="grow_phase"[^>]*disabled/);
  assert.doesNotMatch(free, /data-stage-locked/);
  assert.doesNotMatch(free, /name="grow_day"[^>]*disabled/);
});

test("start banner: applied, failed, and nothing to say", () => {
  assert.match(startBannerHtml({ last_start: { status: "applied", profile_id: "x" } }, { nameFor: () => "Treasure Coast" }), /Treasure Coast is running/);
  assert.match(startBannerHtml({ last_start: { status: "expired" } }), /did not reach the chamber/);
  assert.match(startBannerHtml({ last_start: { status: "failed" } }), /tap Start new grow again/);
  assert.equal(startBannerHtml({}), "");
  assert.match(startBannerHtml({ pending_start: { ...pendingStart, status: "delivered" } }), /The chamber has it/);
  assert.match(startBannerHtml({ pending_start: { ...pendingStart, profile_name: "<b>x</b>" } }), /&lt;b&gt;x&lt;\/b&gt;/);
});

const catalog = [
  { id: "pearl-oyster", name: "Pearl Oyster", species: "Pleurotus ostreatus" },
  { id: "lions-mane", name: "Lion's Mane", species: "Hericium erinaceus" },
  { id: "black-oyster", name: "Black Oyster" },
  { id: "golden-teacher", name: "Golden Teacher", pack: "psilocybin", restricted: true },
];

test("picker: recent first, then favorites, then everything A to Z with off-menu last", () => {
  const groups = growPickerGroups(catalog, { recentIds: ["golden-teacher", "gone"], favoriteIds: ["lions-mane"] });
  assert.deepEqual(groups.map((g) => g.title), ["Recent", "Favorites", "All varieties", "Off-menu"]);
  assert.deepEqual(groups[0].items.map((p) => p.id), ["golden-teacher"]);
  assert.deepEqual(groups[1].items.map((p) => p.id), ["lions-mane"]);
  assert.deepEqual(groups[2].items.map((p) => p.id), ["black-oyster", "lions-mane", "pearl-oyster"]);
  assert.deepEqual(groups[3].items.map((p) => p.id), ["golden-teacher"]);
  const culinaryOnly = growPickerGroups(catalog.slice(0, 3));
  assert.deepEqual(culinaryOnly.map((g) => g.title), ["All varieties"]);
});

test("picker search matches name or species, and says so when nothing matches", () => {
  assert.deepEqual(growPickerGroups(catalog, { query: "oyster" })[0].items.map((p) => p.id), ["black-oyster", "pearl-oyster"]);
  assert.deepEqual(growPickerGroups(catalog, { query: "hericium" })[0].items.map((p) => p.id), ["lions-mane"]);
  assert.match(growPickerListHtml(catalog, { query: "zzz" }), /No variety matches/);
  const html = growPickerListHtml(catalog, { favoriteIds: ["pearl-oyster"] });
  assert.match(html, /data-start-profile="pearl-oyster"/);
  assert.match(html, /data-fav="pearl-oyster" aria-pressed="true"/);
});

test("favorites stick in storage and toggle off again", () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.deepEqual(readFavorites(storage), []);
  toggleFavorite("pearl-oyster", storage);
  toggleFavorite("lions-mane", storage);
  assert.deepEqual(readFavorites(storage), ["lions-mane", "pearl-oyster"]);
  toggleFavorite("pearl-oyster", storage);
  assert.deepEqual(readFavorites(storage), ["lions-mane"]);
  assert.deepEqual(readFavorites({ getItem: () => "not json" }), []);
});

// ---- Stop grow ------------------------------------------------------------------------------

test("a running grow shows Stop grow next to Start new grow; read-only and idle chambers do not", () => {
  const html = renderControls(pearl, { profiles: [pearl.profile], canWrite: true });
  assert.match(html, /data-start-grow[\s\S]*data-stop-grow[^>]*>Stop grow</);
  assert.doesNotMatch(renderControls(pearl, { profiles: [pearl.profile], canWrite: false }), /data-stop-grow/);
  const idle = { ...pearl, profile: null, idle: { status: "idle", since: "2026-12-01T00:00:00Z" } };
  assert.doesNotMatch(renderControls(idle, { canWrite: true }), /data-stop-grow/);
  assert.match(STOP_CONFIRM, /Stop this grow\?/);
});

test("idle: No grow running, Start new grow, Coach hidden, and every target and stage locked", () => {
  const device = {
    ...sl2,
    firmware: "1.0.5-sl.1",
    controls: SL5_CONTROLS,
    profile: null,
    coach: { mode: "autopilot", status: "autopilot" },
    idle: { status: "idle", since: "2026-12-01T00:00:00Z" },
    chamber: { grow_phase: "Idle", grow_day: 1 },
  };
  const html = renderControls(device, { canWrite: true, showCoach: true });
  assert.match(html, /data-idle-state="idle"/);
  assert.doesNotMatch(html, /data-climate-off/);
  assert.match(html, /No grow running/);
  assert.match(html, /Coach and alerts are paused/);
  assert.doesNotMatch(html, /Lights are off/);
  assert.match(html, /data-start-grow>Start new grow</);
  assert.doesNotMatch(html, /name="coach_on"/);
  assert.match(html, /<select name="grow_phase"[^>]*disabled/);
  assert.match(tagFor(html, "temperature_c"), /disabled/);
  assert.match(tagFor(html, "humidity_percent"), /disabled/);
  const stopping = renderControls({ ...device, idle: { status: "stopping" } }, { canWrite: true });
  assert.match(stopping, /data-idle-state="stopping"/);
  assert.match(stopping, /next check-in/);
  assert.equal(idleBannerHtml(null), "");
  const climateOff = idleBannerHtml({ status: "idle", climate_off: true });
  assert.match(climateOff, /data-climate-off="true"/);
  assert.match(climateOff, /Mist, heat, fans and lights are off/);
  assert.doesNotMatch(climateOff, /<script|javascript:/i);
});

test("starting or stopping a grow cancels queued autosaves so a stale slider cannot land", () => {
  const app = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../public/js/app.js"), "utf8");
  assert.match(app, /const cancelSaves = \(\) => \{/);
  const stop = app.slice(app.indexOf("data-stop-grow"), app.indexOf('sendAction("stop_grow")'));
  assert.match(stop, /cancelSaves\(\)/);
  const start = app.slice(app.indexOf("data-start-profile"), app.indexOf('sendAction("profile"'));
  assert.match(start, /cancelSaves\(\)/);
});

test("a full tank gauge reads as Full, not 110%", async () => {
  const { renderGauges } = await import("../public/js/device-ui.js");
  const at = new Date().toISOString();
  const dev = (reading) => ({ reading: { temperature: 21, humidity: 88, reading_at: at, age_seconds: 60, ...reading }, setpoints: {} });
  const html = renderGauges(dev({ water_level: 110, water_state: "ok" }));
  assert.match(html, />Full</);
  assert.doesNotMatch(html, /110%/);
  const mid = renderGauges(dev({ water_level: 64, water_state: "ok" }));
  assert.match(mid, /64%/);
});
