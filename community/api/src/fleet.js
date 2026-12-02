/** Cloud chamber list, groups, and central apply. Users only see their own devices. */

import { loadChartEvents } from "./chart-events.js";
import { laterIso, nowIso } from "./crypto.js";
import { requireVerified, userFromRequest } from "./auth.js";
import { isPsilocybin, normalizeStoredProfileLight, ValidationError, validateStageLight } from "./profile.js";
import {
  compareReadingToStage,
  latestReading,
  downsampleHistory,
  loadRecentTelemetry,
  READINGS_STALE_MINUTES,
  READINGS_STALE_MS,
  refuseRestrictedPack,
  TELEMETRY_HISTORY_LIMIT,
} from "./coach-learn.js";
import {
  clampAutopilotSetpoints,
  coachAutopilotAvailable,
  coachAutopilotFlagOn,
  COACH_MANAGES_TARGETS,
  getDeviceMode,
  insertedId,
  rememberDeviceProfile,
  setDeviceAutopilotMode,
} from "./coach-autopilot.js";
import { acceptedPhase, CANONICAL_STAGES, DEFAULT_DEVICE_TYPE, deviceAdapter, deviceTypeLabel, stageIdForPhase, stopGrowTargets } from "./device-adapters.js";
import { fleetUiEnabled } from "./providers.js";
import { isoSeconds, SQL as ALERT_SQL } from "./alerts/store.js";
import { growStage, readRules } from "./alerts/rules.js";
import { trackableProfile } from "./alerts/profiles.js";
import { showPsilocybin } from "./review.js";
import { IDLE_CLIMATE_OFF_MESSAGE, IDLE_MESSAGE, knobsWithStart, latestStart, pendingStart, pendingStop, readingWithStart, recentStartProfiles, START_PENDING_MESSAGE, STOP_PENDING_MESSAGE } from "./grow-start.js";
import {
  COMMAND_TTL_MS,
  commandIntent,
  commandState,
  chamberKnobs,
  controlSupport,
  deviceCapabilities,
  KNOB_KEYS,
  lightFromKnobs,
  setpointParts,
  IDEMPOTENCY_WINDOW_MS,
  planForCapabilities,
  supportedSetpoints,
} from "./device-capabilities.js";

export const FLEET_ONLINE_MS = READINGS_STALE_MS;
export const FLEET_COMMAND_TTL_MS = COMMAND_TTL_MS;
export const RECENT_COMMANDS_SQL = "SELECT * FROM device_commands WHERE device_id=? ORDER BY id DESC LIMIT ?";
export { DEFAULT_DEVICE_TYPE };

/** Commands the local chamber UI can do that the cloud channel cannot send yet. */
export const LOCAL_ONLY_CONTROLS = [
  { id: "water_calibration", label: "Water calibration", note: "Empty-tank calibration has to run on the chamber." },
  { id: "humidifier_speed", label: "Humidifier speed", note: "Cloud writes humidity target, not humidifier speed." },
  { id: "humidity_hysteresis", label: "Humidity band", note: "The humidity on/off band is set on the chamber." },
  { id: "air_period", label: "Air exchange period", note: "Air exchange period and run time stay on the chamber." },
  { id: "temperature_enable", label: "Temperature control switch", note: "Turning heater requests on or off stays on the chamber." },
  { id: "temperature_hysteresis", label: "Temperature band", note: "The temperature on/off band is set on the chamber." },
  { id: "temperature_warnings", label: "Temperature warnings", note: "Local warning limits stay on the chamber. Account alerts use their own rules." },
  { id: "display", label: "Display flip", note: "The e-paper flip switch is on the chamber." },
  { id: "timezone", label: "Timezone", note: "Chamber clock timezone is set on the chamber." },
  { id: "firmware", label: "Software update", note: "Updates install from the chamber page or USB." },
  { id: "wifi", label: "Wi-Fi", note: "Network setup stays on the chamber." },
];

export const CLOUD_CONTROLS = [
  { id: "setpoints", label: "Temperature and humidity targets" },
  { id: "fan", label: "Fan speed" },
  { id: "air", label: "Air exchange period and run time" },
  { id: "light", label: "Light schedule and color" },
  { id: "stage", label: "Chamber grow phase and day" },
  { id: "profile", label: "Profile and grow phase" },
  { id: "name", label: "Device name" },
  { id: "grow", label: "Grow start day" },
];

export { deviceTypeLabel };

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function parseJson(value, fallback = null) {
  if (value == null || value === "" || value === "null") return fallback;
  if (typeof value === "object") return value;
  try {
    const parsed = JSON.parse(value);
    return parsed == null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function num(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function commandExpired(payload, now = Date.now()) {
  const exp = payload?.expires_at;
  if (!exp) return false;
  const t = Date.parse(exp);
  return Number.isFinite(t) && t <= now;
}

export function deviceIsOnline(device, now = Date.now()) {
  const seen = device?.last_seen_at ? Date.parse(device.last_seen_at) : NaN;
  return Number.isFinite(seen) && now - seen <= FLEET_ONLINE_MS;
}

function expandStage(stage = {}) {
  const rh = num(stage.humidity_percent);
  const rhHyst = num(stage.humidity_hysteresis);
  const temp = num(stage.temperature_c);
  const tempHyst = num(stage.temperature_hysteresis);
  return {
    ...stage,
    humidity_target_min: num(stage.humidity_target_min) ?? (rh != null && rhHyst != null ? rh - rhHyst : rh),
    humidity_target_max: num(stage.humidity_target_max) ?? (rh != null && rhHyst != null ? rh + rhHyst : rh),
    temperature_target_min: num(stage.temperature_target_min) ?? (temp != null && tempHyst != null ? temp - tempHyst : temp),
    temperature_target_max: num(stage.temperature_target_max) ?? (temp != null && tempHyst != null ? temp + tempHyst : temp),
  };
}

function firstStageId(profile) {
  const stages = Array.isArray(profile?.stages) ? profile.stages : [];
  return stages[0]?.id || null;
}

function stageFromProfile(profile, stageId) {
  if (!profile) return {};
  const stages = profile.stages || [];
  return expandStage(stages.find((s) => s.id === stageId) || stages.find((s) => s.id === "fruiting") || stages[0] || {});
}

/** The named profile stage, or {} if this profile has no such stage (for example Custom). Never falls back to Fruiting. */
function exactProfileStage(profile, stageId) {
  if (!profile || !stageId) return {};
  const found = (profile.stages || []).find((s) => s.id === stageId);
  return found ? expandStage(found) : {};
}

/** The stage light for the site: the recipe's lux as stored, plus white as a percent, which is what every chamber page shows. */
function stageLightForSite(stage = {}, caps = {}) {
  const light = lightFromStage(stage);
  if (!light) return null;
  const adapter = deviceAdapter(caps);
  const limits = adapter.light.limits(stage.light);
  return {
    ...light,
    white_percent: light.white_led_lux == null ? null : adapter.white.percentFromRecipeLux(light.white_led_lux),
    blue_percent: adapter.light.bluePercent(light) ?? light.blue_percent,
    ...(limits.length ? { limits, limit_note: limits.map((l) => l.note).join(" ") } : {}),
  };
}

function lightFromStage(stage = {}) {
  const light = stage.light || {};
  if (!Object.keys(light).length) return null;
  return {
    sunrise_hour: light.sunrise_hour ?? null,
    duration_hours: light.duration_hours ?? null,
    white_led_lux: light.white_led_lux ?? null,
    red_percent: light.red_percent ?? null,
    green_percent: light.green_percent ?? null,
    blue_percent: light.blue_percent ?? null,
    ...(light.blue_umol_m2s != null ? { blue_umol_m2s: light.blue_umol_m2s } : {}),
  };
}

function latestDocFrom(samples = []) {
  if (!samples.length) return {};
  const last = samples.slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).at(-1);
  return parseJson(last.document, {});
}

export async function recentCommands(db, deviceId, limit = 20) {
  return (await db.all(RECENT_COMMANDS_SQL, [deviceId, limit])) || [];
}

/** Latest commands with their true state, newest first. */
export async function commandStates(db, device, caps, { limit = 8, now = Date.now() } = {}) {
  const rows = await recentCommands(db, device.id, limit);
  return rows.map((row) => commandState(row, { device, caps, now }));
}

/** An earlier submit of the same change (same request id, or same intent inside the window). */
function findDuplicate(rows, { kind, payload, requestId, now }) {
  const intent = commandIntent(kind, payload);
  for (const row of rows) {
    const body = parseJson(row.payload, {});
    if (requestId && body._request_id === requestId && row.kind === kind) return row;
    const issued = Date.parse(row.issued_at || "");
    if (!Number.isFinite(issued) || now - issued > IDEMPOTENCY_WINDOW_MS) continue;
    if (row.kind === kind && commandIntent(row.kind, body) === intent) return row;
  }
  return null;
}

async function loadProfile(db, user, profileId) {
  if (!profileId) return null;
  const row = await db.one("SELECT * FROM profiles WHERE id=?", [profileId]);
  if (!row) return null;
  const published = Boolean(Number(row.published));
  const owned = user && row.author_id != null && Number(row.author_id) === Number(user.id);
  if (!published && !owned) return null;
  const doc = typeof row.document === "string" ? JSON.parse(row.document) : row.document;
  return doc ? normalizeStoredProfileLight({ ...doc, id: doc.id || row.id }) : null;
}

async function requireUser(request, db) {
  const { user } = await userFromRequest(request, db);
  if (!user) throw new ValidationError("sign in required", 401);
  return { user };
}

async function requireSignedInUser(request, db) {
  const { user } = await requireUser(request, db);
  requireVerified(user);
  return { user };
}

async function requireFleetTools(request, db, env) {
  if (!fleetUiEnabled(env)) return { error: json({ error: "not found" }, 404) };
  return requireSignedInUser(request, db);
}

async function ownedDevice(db, user, deviceId) {
  const device = await db.one("SELECT * FROM cloud_devices WHERE id=?", [deviceId]);
  if (!device || Number(device.owner_id) !== Number(user.id)) return null;
  return device;
}

async function ownedGroup(db, user, groupId) {
  const group = await db.one("SELECT * FROM device_groups WHERE id=?", [groupId]);
  if (!group || Number(group.owner_id) !== Number(user.id)) return null;
  return group;
}

async function memberDeviceIds(db, groupId) {
  const rows = await db.all("SELECT * FROM device_group_members WHERE group_id=?", [groupId]);
  return (rows || []).map((r) => r.device_id);
}

async function groupIdsForDevice(db, ownerId, deviceId) {
  const [members, groups] = await Promise.all([
    db.all("SELECT * FROM device_group_members WHERE device_id=?", [deviceId]),
    db.all("SELECT * FROM device_groups WHERE owner_id=?", [ownerId]),
  ]);
  const owned = new Set((groups || []).map((g) => Number(g.id)));
  return (members || []).filter((m) => owned.has(Number(m.group_id))).map((m) => Number(m.group_id));
}

function fleetAlerts({ device, reading, stage, now }) {
  const alerts = [];
  if (!device?.last_seen_at) {
    alerts.push({ kind: "waiting", message: "Waiting for first check-in." });
  } else if (!deviceIsOnline(device, now)) {
    alerts.push({ kind: "offline", message: "Chamber looks offline." });
  }
  if (!reading || (reading.temperature == null && reading.humidity == null)) {
    alerts.push({ kind: "missing", message: "Readings are missing." });
  } else if (reading.age_seconds != null && reading.age_seconds * 1000 > FLEET_ONLINE_MS) {
    alerts.push({ kind: "stale", message: `Readings are stale (older than ${READINGS_STALE_MINUTES} minutes).` });
  }
  for (const flag of compareReadingToStage(reading, stage)) {
    alerts.push({ kind: "out_of_range", message: flag.message });
  }
  return alerts;
}

function todayUtc(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

/**
 * Grow day convention, matching the chamber firmware (update_growing_screen.yaml):
 * days count from 1. `grow_day` is the day of the whole grow (day 1 is the day it
 * started); `stage_day` is the day inside the current stage, also from 1.
 */
function growFromProfile(profile, stage, { growDay = null, startedOn = null } = {}) {
  const stages = Array.isArray(profile?.stages) ? profile.stages : [];
  const total = stages.reduce((sum, item) => sum + (Number(item.duration_days) || 0), 0) || null;
  const day = growDay != null && growDay !== "" && Number.isFinite(Number(growDay)) && Number(growDay) >= 1 ? Math.floor(Number(growDay)) : null;
  const index = stage?.id ? stages.findIndex((item) => item.id === stage.id) : -1;
  const stageDays = index >= 0 ? Number(stages[index].duration_days) || null : null;
  // Day inside the stage, when the grow day actually falls in (or past) that stage.
  const stageDay = day != null && index >= 0 ? day - daysBeforeStage(profile, stage.id) : null;
  return {
    grow_day: day,
    stage_day: stageDay != null && stageDay >= 1 ? stageDay : null,
    stage_days: stageDays,
    phase: stage?.name || stage?.id || null,
    started_on: startedOn || null,
    total_days: total,
    stages: stages.map((item) => ({ id: item.id, name: item.name || item.id, duration_days: Number(item.duration_days) || 0 })),
  };
}

async function loadGrowTracking(db, user, device, modeRow, current, now) {
  const rulesRow = await db.one(ALERT_SQL.rulesGet, [device.id]);
  const rules = readRules(rulesRow?.document);
  // Stopped: no grow, no stage, nothing for Coach or the page to follow until the next start.
  if (rules.idle_since) {
    const none = stageFromProfile(null, null);
    return { profile: null, stage: none, grow: growFromProfile(null, none, { growDay: null, startedOn: null }), idle_since: rules.idle_since };
  }
  const trackedId = rules.grow?.profile_id || modeRow.profile_id;
  const profile = await loadProfile(db, user, trackedId);
  const tracked = profile && rules.grow?.started_on ? growStage(profile, rules.grow.started_on, todayUtc(now)) : null;
  const stageId = tracked?.stage?.id || current?.stage || null;
  const stage = stageFromProfile(profile, stageId);
  // growStage counts whole days elapsed (0 on the start date); the chamber already counts from 1.
  const growDay = tracked ? (tracked.day >= 0 ? tracked.day + 1 : null) : current?.grow_day ?? null;
  return {
    profile,
    stage,
    grow: growFromProfile(profile, stage, { growDay, startedOn: rules.grow?.started_on || null }),
  };
}

/**
 * Coach details ride on the device payload only for users who can use Coach
 * (flag on plus beta or entitlement). Everyone else never sees Coach state.
 * Pass `coachAvailable` when enriching many devices to check access once.
 */
export async function enrichDevice(db, env, user, device, { now = Date.now(), coachAvailable } = {}) {
  // Independent reads go out together: this used to be ~10 serial D1 round trips.
  const [samples, modeRow, certs, coachOk, groupIds] = await Promise.all([
    loadRecentTelemetry(db, device.id, { now }),
    getDeviceMode(db, device.id, user.id),
    db.all("SELECT * FROM device_certs WHERE device_id=?", [device.id]),
    coachAvailable ?? coachAutopilotAvailable(env, db, user),
    groupIdsForDevice(db, user.id, device.id),
  ]);
  const current = latestReading(samples, now);
  const latestDoc = latestDocFrom(samples);
  const deviceType = device.device_type || DEFAULT_DEVICE_TYPE;
  const caps = deviceCapabilities(latestDoc, deviceType);
  const controls = controlSupport(caps);
  // A start on its way is what the chamber is about to run. Show it now instead of the previous
  // grow's phase, day and targets from the last report (live temperature and humidity stay real).
  const commandRows = await recentCommands(db, device.id, 30);
  const start = pendingStart(commandRows, { device, caps, now });
  // A stop on its way: the page shows the idle settings now, the same way.
  const stop = start ? null : pendingStop(commandRows, { device, caps, now });
  const overlay = start || (stop ? { payload: stop.payload, grow_day: null, grow_phase: stop.payload.grow_phase || null, stage: null } : null);
  const knobs = knobsWithStart(chamberKnobs(latestDoc), overlay);
  const planned = readingWithStart(current, overlay);
  const commands = commandRows.slice(0, 8).map((row) => commandState(row, { device, caps, now }));
  const tracked = await loadGrowTracking(db, user, device, modeRow, planned, now);
  const profile = tracked.profile;
  const stage = tracked.stage;
  const offMenu = Boolean(profile && (isPsilocybin(profile) || refuseRestrictedPack(profile)));
  const activeCert = (certs || [])
    .filter((c) => c.status === "active")
    .sort((a, b) => String(b.not_after || "").localeCompare(String(a.not_after || "")))[0];
  // Off-menu grows get Coach too, for anyone who can see off-menu varieties at all.
  const showCoach = coachOk && (!offMenu || showPsilocybin(env));
  const coach =
    !showCoach
      ? null
      : {
          mode: modeRow.mode,
          status: Number(modeRow.paused) ? "paused" : modeRow.mode,
          pause_reason: modeRow.pause_reason || null,
        };
  const linked = device.status === "active" || device.status === "claimed";
  const online = deviceIsOnline(device, now);
  return {
    id: device.id,
    name: device.name,
    status: device.status,
    owner_id: device.owner_id,
    last_seen_at: device.last_seen_at,
    device_type: deviceType,
    device_type_label: deviceTypeLabel(deviceType),
    model: device.model || null,
    online,
    linked,
    controllable: linked && device.status === "active",
    reading: current
      ? {
          temperature: current.temperature,
          humidity: current.humidity,
          temperature_setpoint: current.temperature_setpoint,
          humidity_setpoint: current.humidity_setpoint,
          fan_speed: current.fan_speed,
          water_level: current.water_level,
          water_state: current.water_state,
          water_source: current.water_source,
          water_low: current.water_low,
          reading_at: current.reading_at,
          age_seconds: current.age_seconds,
        }
      : null,
    profile: profile
      ? {
          id: profile.id,
          name: profile.name,
          pack: profile.pack || "culinary",
          species: profile.species || "",
          strain: profile.strain || "",
        }
      : null,
    stage: stage.id ? { id: stage.id, name: stage.name || stage.id } : null,
    grow: tracked.grow,
    setpoints: {
      temperature_c: planned?.temperature_setpoint ?? parseJson(modeRow.last_setpoints, {})?.temperature_c ?? null,
      humidity_percent: planned?.humidity_setpoint ?? parseJson(modeRow.last_setpoints, {})?.humidity_percent ?? null,
      fan_speed_percent: (start ? knobs.air_exchange_speed : null) ?? current?.fan_speed ?? knobs.air_exchange_speed ?? parseJson(modeRow.last_setpoints, {})?.fan_speed_percent ?? null,
    },
    // What the chamber reports it is running now (null per knob when it doesn't say).
    chamber: knobs,
    chamber_light: lightFromKnobs(knobs, caps),
    light: stageLightForSite(stage, caps),
    // The recipe band for the current stage, so pages can show readings against it.
    targets: stage.id
      ? {
          temperature_min: num(stage.temperature_target_min),
          temperature_max: num(stage.temperature_target_max),
          humidity_min: num(stage.humidity_target_min),
          humidity_max: num(stage.humidity_target_max),
          fan_speed_percent: num(stage.fan?.speed_percent ?? stage.fan_speed_percent),
        }
      : null,
    coach,
    firmware: caps.firmware,
    capabilities: { source: caps.source, firmware: caps.firmware, list: caps.list, ranges: caps.ranges, knob_ranges: caps.knob_ranges, steps: caps.steps },
    controls,
    commands,
    // A new grow the chamber has not taken yet. Pages show it as what is running and keep
    // stage and day locked until it lands.
    pending_start: start
      ? {
          status: start.status,
          issued_at: start.issued_at,
          expires_at: start.expires_at,
          profile_id: start.profile_id,
          profile_name: profile && profile.id === start.profile_id ? profile.name : null,
          stage: start.stage,
          phase: start.phase,
          grow_day: start.grow_day,
          message: START_PENDING_MESSAGE,
        }
      : null,
    recent_profiles: recentStartProfiles(commandRows),
    // No grow running (Stop grow). `status` is "stopping" until the chamber has taken the idle settings.
    // climate_off: the chamber reports grow.idle and shows Idle, so its own firmware has everything off.
    idle: tracked.idle_since
      ? (() => {
          const climateOff = Boolean(caps.grow_idle && String(latestDoc?.grow_phase || "").toLowerCase() === "idle");
          return {
            since: tracked.idle_since,
            status: stop ? "stopping" : "idle",
            climate_off: climateOff,
            message: stop ? STOP_PENDING_MESSAGE : climateOff ? IDLE_CLIMATE_OFF_MESSAGE : IDLE_MESSAGE,
          };
        })()
      : null,
    last_start: latestStart(commandRows, { device, caps, now }),
    cert_expires_at: activeCert?.not_after || null,
    // When the chamber picked up its link (its first certificate). Until its first check-in the page counts from here.
    linked_at: (certs || []).map((c) => c.created_at).filter(Boolean).sort()[0] || device.created_at || null,
    created_at: device.created_at || null,
    alerts: fleetAlerts({ device, reading: current, stage, now }),
    group_ids: groupIds,
    off_menu: offMenu,
    cloud_controls: cloudControls(caps),
    local_only: LOCAL_ONLY_CONTROLS.filter((c) => !(c.id === "air_period" && controls.air.supported)),
  };
}

/** The device page payload: the enriched device plus its downsampled reading history. */
export async function deviceDetail(db, env, user, device, { hours = 24, now = Date.now(), coachAvailable } = {}) {
  const since = new Date(now - hours * 3600 * 1000).toISOString();
  const [samples, enriched] = await Promise.all([
    loadRecentTelemetry(db, device.id, { now, windowMs: hours * 3600 * 1000, limit: TELEMETRY_HISTORY_LIMIT }),
    enrichDevice(db, env, user, device, { now, coachAvailable }),
  ]);
  const inRange = samples.filter((s) => !s.created_at || s.created_at >= since);
  const history = downsampleHistory(inRange, { hours });
  const events = await loadChartEvents(db, device, { samples: inRange, since, now });
  return { device: enriched, history, events, range: { hours, since, until: new Date(now).toISOString() } };
}

/** Cloud controls with whether this chamber's firmware can take each one. */
export function cloudControls(caps) {
  const support = controlSupport(caps);
  const key = { setpoints: "temperature", fan: "fan", air: "air", light: "light", stage: "stage", profile: "profile", name: "name", grow: "grow" };
  return CLOUD_CONTROLS.map((c) => ({ ...c, supported: support[key[c.id]]?.supported ?? true, note: support[key[c.id]]?.note || null }));
}

export function validateFleetChange({ action, payload = {}, profile, stage, currentSetpoints = {}, offMenuCoach = false } = {}) {
  if (action === "setpoints") {
    const proposed = {
      temperature_c: payload.temperature_c,
      humidity_percent: payload.humidity_percent,
      fan_speed_percent: payload.fan_speed_percent ?? payload.air_exchange_speed,
    };
    // Air and light knobs pass through; the chamber's own ranges clamp them when the command is built.
    const knobs = {};
    for (const key of KNOB_KEYS) {
      if (key === "air_exchange_speed") continue;
      const n = Number(payload[key]);
      if (payload[key] != null && payload[key] !== "" && Number.isFinite(n)) knobs[key] = n;
    }
    if (payload.light && typeof payload.light === "object") knobs.light = payload.light;
    if (proposed.temperature_c == null && proposed.humidity_percent == null && proposed.fan_speed_percent == null && !Object.keys(knobs).length) {
      return { ok: false, error: "Pick a temperature, humidity, fan, air, or light change." };
    }
    // A grower's own number is held to the global safe limits and the chamber's range, never to the profile's
    // stage band. (Passing the stage here silently pulled a 20 C request up to the stage's 23 C floor.)
    const next = { ...clampAutopilotSetpoints({ ...currentSetpoints, ...proposed }, {}), ...knobs };
    return {
      ok: true,
      kind: "setpoints",
      payload: next,
      preview: { from: currentSetpoints, to: next },
    };
  }
  if (action === "profile") {
    if (!profile) return { ok: false, error: "Profile not found." };
    const stageId = payload.stage || stage?.id || "fruiting";
    return {
      ok: true,
      kind: "apply_profile",
      payload: { profile_id: profile.id, stage: stageId },
      preview: { profile_id: profile.id, stage: stageId },
    };
  }
  if (action === "light") {
    const fromStage = lightFromStage(stage) || {};
    const incoming = payload.light && typeof payload.light === "object" ? payload.light : {};
    const light = { ...fromStage, ...incoming };
    if (!Object.keys(light).length) return { ok: false, error: "No light recipe on this profile stage." };
    try {
      const checked = validateStageLight(light);
      return { ok: true, kind: "schedule", payload: { light: checked }, preview: { light: checked } };
    } catch (err) {
      return { ok: false, error: err.message || "Light recipe is not valid." };
    }
  }
  if (action === "stage") {
    const out = {};
    if (payload.grow_phase != null && payload.grow_phase !== "") {
      const phase = acceptedPhase(String(payload.grow_phase));
      if (!phase) return { ok: false, error: `Stage must be one of ${CANONICAL_STAGES.join(", ")}.` };
      out.grow_phase = phase;
    }
    if (payload.grow_day != null && payload.grow_day !== "") {
      const day = Number(payload.grow_day);
      if (!Number.isInteger(day) || day < 0 || day > 90) return { ok: false, error: "Grow day must be a whole number from 0 to 90." };
      out.grow_day = day;
    }
    if (!Object.keys(out).length) return { ok: false, error: "Pick a phase or a grow day." };
    return { ok: true, kind: "stage", payload: out, preview: { to: out } };
  }
  if (action === "coach_mode") {
    if (profile && !offMenuCoach && refuseRestrictedPack(profile)) {
      return { ok: false, error: "Coach is not available for off-menu varieties." };
    }
    const mode = payload.mode === "autopilot" ? "autopilot" : "advisor";
    return { ok: true, kind: "coach_mode", payload: { mode, profile_id: profile?.id || payload.profile_id }, preview: { mode } };
  }
  return { ok: false, error: "Unknown change." };
}

async function resolveTargets(db, user, { device_ids, group_id } = {}) {
  if (group_id) {
    const group = await ownedGroup(db, user, group_id);
    if (!group) throw new ValidationError("Group not found.", 404);
    const ids = await memberDeviceIds(db, group.id);
    const devices = [];
    for (const id of ids) {
      const device = await ownedDevice(db, user, id);
      if (device) devices.push(device);
    }
    return { devices, scope: "group", target: String(group.id) };
  }
  const ids = Array.isArray(device_ids) ? device_ids : [];
  const devices = [];
  for (const id of ids) {
    const device = await ownedDevice(db, user, id);
    if (!device) throw new ValidationError("not your device", 403);
    devices.push(device);
  }
  return { devices, scope: devices.length === 1 ? "device" : "selection", target: ids.join(",") };
}

async function insertCommand(db, device, kind, payload, { requestId = null, source = "fleet" } = {}) {
  const body = { ...payload, source, expires_at: laterIso(FLEET_COMMAND_TTL_MS) };
  if (requestId) body._request_id = requestId;
  const issuedAt = nowIso();
  const result = await db.run(
    "INSERT INTO device_commands (device_id, kind, payload, issued_at, consumed_at) VALUES (?, ?, ?, ?, ?)",
    [device.id, kind, JSON.stringify(body), issuedAt, null]
  );
  return { id: insertedId(result), device_id: device.id, kind, payload: JSON.stringify(body), issued_at: issuedAt, consumed_at: null };
}

function requestIdFrom(payload = {}) {
  const raw = payload.request_id;
  return raw ? String(raw).slice(0, 64) : null;
}

/** Whole days of the profile before `stageId` starts (0 for the first stage). */
function daysBeforeStage(profile, stageId) {
  const stages = Array.isArray(profile?.stages) ? profile.stages : [];
  const index = stages.findIndex((s) => s.id === stageId);
  return Math.floor(stages.slice(0, Math.max(0, index)).reduce((sum, s) => sum + (Number(s.duration_days) || 0), 0));
}

/** The chamber's grow day (counted from 1) on the first day of `stageId`. */
function firstGrowDayOfStage(profile, stageId) {
  return daysBeforeStage(profile, stageId) + 1;
}

/** Day the grow would have started for `stageId` to be today's phase. */
function startForStage(profile, stageId, now, reportedDay = null) {
  // The chamber's own grow day wins: use it when it puts the grow in the chosen stage,
  // and leave the start unset (the page shows the chamber's day) when it does not.
  // The chamber counts from 1, so grow day 1 means it started today. 0 means it is not counting.
  const day = reportedDay == null || reportedDay === "" ? NaN : Number(reportedDay);
  if (Number.isFinite(day) && day >= 1) {
    const start = isoSeconds(now - (Math.floor(day) - 1) * 86400000).slice(0, 10);
    return growStage(profile, start, todayUtc(now))?.stage?.id === stageId ? start : null;
  }
  return isoSeconds(now - daysBeforeStage(profile, stageId) * 86400000).slice(0, 10);
}

/** Make the applied profile the chamber's tracked grow so the Devices card and device page show it. */
async function setActiveGrow(db, user, device, profile, stageId, now, current = null, { fresh = false } = {}) {
  await rememberDeviceProfile(db, device.id, user.id, profile.id);
  const row = await db.one(ALERT_SQL.rulesGet, [device.id]);
  const rules = readRules(row && Number(row.user_id) === Number(device.owner_id) ? row.document : null);
  let grow = { profile_id: null, started_on: null };
  if (trackableProfile(profile.id)) {
    const keep =
      !fresh &&
      rules.grow?.profile_id === profile.id &&
      rules.grow?.started_on &&
      growStage(profile, rules.grow.started_on, todayUtc(now))?.stage?.id === stageId;
    grow = { profile_id: profile.id, started_on: keep ? rules.grow.started_on : startForStage(profile, stageId, now, current?.grow_day) };
  }
  if (!rules.idle_since && grow.profile_id === rules.grow?.profile_id && grow.started_on === rules.grow?.started_on) return;
  // Starting a grow ends the idle state.
  await db.run(ALERT_SQL.rulesPut, [device.id, user.id, JSON.stringify({ ...rules, grow, idle_since: null }), isoSeconds(now)]);
}

function autopilotSteering(env, modeRow) {
  return coachAutopilotFlagOn(env) && modeRow.mode === "autopilot" && !Number(modeRow.paused);
}

// Targets Coach steers. Starting a grow (apply_profile) is the grower choosing what is growing,
// not a target edit, so it stays open: it sets the grow and stage and Coach steers that recipe.
const COACH_LOCKED_KINDS = new Set(["setpoints", "schedule", "stage"]);

function coachBlocksChange(env, modeRow, plan) {
  return Boolean(plan?.ok && COACH_LOCKED_KINDS.has(plan.kind) && autopilotSteering(env, modeRow));
}

function profileLabel(profile, stage) {
  return `${profile?.name || profile?.id || "Profile"}${stage?.name ? ` ${stage.name}` : ""}`;
}

function translationMessage(plan, translated, profile, stage, caps = {}) {
  if (!translated?.ok) return null;
  const notes = [...new Set((translated.skipped || []).map((s) => s.note).filter(Boolean))];
  if (plan.kind === "apply_profile" && translated.translated) {
    const sent = translated.commands.find((c) => c.kind === "setpoints")?.payload || {};
    const parts = setpointParts(sent, caps);
    const what = translated.full ? `sending the whole phase in one change: ${parts.join(", ")}` : `sending ${parts.join(" and ")}`;
    return [`${profileLabel(profile, stage)}: ${what}.`, ...notes].join(" ");
  }
  return notes.length ? notes.join(" ") : null;
}

/** Everything needed to preview or apply one change on one chamber. */
async function planChange(db, user, device, { action, payload = {} }, now, env = {}) {
  const modeRow = await getDeviceMode(db, device.id, user.id);
  const profileId = payload.profile_id || modeRow.profile_id;
  const profile = await loadProfile(db, user, profileId);
  const samples = await loadRecentTelemetry(db, device.id, { now });
  const current = latestReading(samples, now);
  const latestDoc = latestDocFrom(samples);
  const caps = deviceCapabilities(latestDoc, device.device_type || DEFAULT_DEVICE_TYPE);
  const knobs = chamberKnobs(latestDoc);
  // A new grow starts at day 1 of the first stage. Only reuse the chamber's stage when the
  // same profile is already running there; never carry another profile's stage over.
  // "Start new grow" (new_grow) always starts the first stage at day 1, even for the variety that
  // was already running: nothing about the previous grow carries over.
  const idleRules = action === "profile" ? readRules((await db.one(ALERT_SQL.rulesGet, [device.id]))?.document) : null;
  const fresh = action === "profile" && (payload.new_grow === true || Boolean(idleRules?.idle_since));
  const sameProfile = !fresh && Boolean(profile && modeRow.profile_id && modeRow.profile_id === profile.id);
  const defaultStage = sameProfile ? current?.stage : firstStageId(profile);
  // Trust the chamber's own grow day for the same profile, or when the user picked the stage
  // the chamber says it is already in.
  const trustReported = !fresh && (sameProfile || Boolean(payload.stage && current?.stage === payload.stage));
  // A Stage picker send uses grow_phase, not payload.stage. Look up that phase's profile
  // recipe. Do not fall back to Fruiting when the phase has no recipe (Custom).
  const requestedStageId = fresh
    ? firstStageId(profile)
    : payload.stage || (payload.grow_phase ? stageIdForPhase(payload.grow_phase) : "") || defaultStage;
  const stage =
    action === "stage"
      ? exactProfileStage(profile, requestedStageId)
      : stageFromProfile(profile, requestedStageId);
  const currentSetpoints = {
    temperature_c: current?.temperature_setpoint,
    humidity_percent: current?.humidity_setpoint,
  };
  const plan = validateFleetChange({
    action,
    payload: fresh ? { ...payload, stage: stage?.id || requestedStageId } : payload,
    profile,
    stage,
    currentSetpoints,
    offMenuCoach: showPsilocybin(env),
  });
  if (plan.ok && plan.kind === "stage" && profile?.id && stage?.id) {
    plan.payload = { ...plan.payload, profile_id: profile.id, stage: stage.id };
  }
  const cloudKind = plan.ok && ["setpoints", "apply_profile", "schedule", "stage"].includes(plan.kind);
  // The chamber's grow day only carries over for the same grow. Otherwise send the grow day the
  // stage starts on, counted from 1 like the chamber does (its grow_day setter ignores 0).
  // The cloud's start date is the single source of truth for the grow day: when this grow is already
  // tracked here and its stage by the calendar is the stage being applied, the day is counted from that
  // start date, never from what the chamber says (a chamber can sit on day 1 for weeks).
  const reportedDay = Number(knobs.grow_day);
  const rulesRow = plan.kind === "apply_profile" && profile ? await db.one(ALERT_SQL.rulesGet, [device.id]) : null;
  const rules = readRules(rulesRow && Number(rulesRow.user_id) === Number(device.owner_id) ? rulesRow.document : null);
  const tracked = rules.grow?.profile_id === profile?.id && rules.grow?.started_on ? growStage(profile, rules.grow.started_on, todayUtc(now)) : null;
  const trackedDay = !fresh && tracked && tracked.day >= 0 && tracked.stage?.id === plan.payload.stage ? tracked.day + 1 : null;
  const growDay =
    plan.kind === "apply_profile" && caps.grow_day
      ? trackedDay != null
        ? trackedDay
        : trustReported && Number.isFinite(reportedDay) && reportedDay >= 1
          ? reportedDay
          : firstGrowDayOfStage(profile, plan.payload.stage)
      : null;
  const translated = cloudKind ? planForCapabilities(plan, caps, { stage, requested: payload, current: knobs, growDay }) : null;
  return { modeRow, profile, stage, current, caps, plan, translated, trustReported, fresh };
}

function previewResult(device, { plan, translated, profile, stage, modeRow, caps }, env) {
  if (!plan.ok) return { device_id: device.id, name: device.name, status: "failed", error: plan.error, preview: null };
  if (coachBlocksChange(env, modeRow, plan)) {
    return { device_id: device.id, name: device.name, status: "failed", error: COACH_MANAGES_TARGETS, preview: plan.preview };
  }
  if (translated && !translated.ok) {
    return { device_id: device.id, name: device.name, status: "failed", error: translated.error, preview: plan.preview };
  }
  return {
    device_id: device.id,
    name: device.name,
    status: "ok",
    error: null,
    preview: translated ? { ...plan.preview, sends: translated.commands, skipped: translated.skipped } : plan.preview,
    message: translationMessage(plan, translated, profile, stage, caps),
  };
}

/** One change on one owned chamber, capability-checked (also used by POST /api/devices/:id/commands). */
export async function applyDeviceChange(db, env, user, device, change, now = Date.now()) {
  return applyOne(db, env, user, device, change, now);
}

async function applyOne(db, env, user, device, { action, payload }, now) {
  if (device.status === "revoked") return { device_id: device.id, status: "failed", error: "This chamber is unlinked." };
  if (device.status !== "active" && device.status !== "claimed") {
    return { device_id: device.id, status: "failed", error: "Chamber is not linked." };
  }
  if (action === "stop_grow") return stopGrow(db, user, device, payload, now);
  const planned = await planChange(db, user, device, { action, payload }, now, env);
  const { modeRow, profile, stage, current, caps, plan, translated, trustReported } = planned;
  const base = { device_id: device.id, name: device.name };
  if (plan.ok && IDLE_LOCKED_KINDS.has(plan.kind) && !(plan.kind === "coach_mode" && plan.payload.mode !== "autopilot")) {
    // Stopped: a page or tab that still shows the old grow must not bring its targets back.
    const rules = readRules((await db.one(ALERT_SQL.rulesGet, [device.id]))?.document);
    if (rules.idle_since) return { ...base, status: "failed", blocked: "idle", error: IDLE_MESSAGE, preview: plan.preview };
  }
  if (!plan.ok) return { ...base, status: "failed", error: plan.error, preview: null };
  if (plan.kind === "coach_mode") {
    if (!coachAutopilotFlagOn(env)) {
      return { ...base, status: "failed", error: "Coach is not set to adjust this chamber.", preview: plan.preview };
    }
    const result = await setDeviceAutopilotMode(db, env, user, {
      deviceId: device.id,
      mode: plan.payload.mode,
      profileId: plan.payload.profile_id,
    });
    if (result.error) return { ...base, status: "failed", error: result.error, preview: plan.preview };
    return { ...base, status: "applied", preview: plan.preview };
  }
  if (device.status !== "active") {
    return { ...base, status: "failed", error: "Chamber is not linked.", preview: plan.preview };
  }
  if (!translated.ok) {
    return { ...base, status: "failed", error: translated.error, skipped: translated.skipped || [], preview: plan.preview };
  }
  if (coachBlocksChange(env, modeRow, plan)) {
    return { ...base, status: "failed", error: COACH_MANAGES_TARGETS, preview: plan.preview };
  }
  if (plan.kind === "stage") {
    // A page that still shows the previous grow must never replace a new grow on its way:
    // that stage save would put the old recipe back on the chamber.
    const start = pendingStart(await recentCommands(db, device.id, 30), { device, caps, now });
    if (start) return { ...base, status: "failed", blocked: "start_pending", error: START_PENDING_MESSAGE, preview: plan.preview };
  }
  if (plan.kind === "apply_profile") {
    // The chamber's reported grow day belongs to whatever it ran before, so only trust it
    // for the same profile. A different profile starts its own clock, and so does a new grow.
    await setActiveGrow(db, user, device, profile, plan.payload.stage, now, trustReported ? current : null, { fresh: planned.fresh });
  }
  const requestId = requestIdFrom(payload);
  const recent = await recentCommands(db, device.id, 20);
  const states = [];
  let deduped = false;
  for (const command of translated.commands) {
    const dup = findDuplicate(recent, { kind: command.kind, payload: command.payload, requestId, now });
    const row = dup || (await insertCommand(db, device, command.kind, command.payload, { requestId }));
    if (dup) deduped = true;
    states.push(commandState(row, { device, caps, now }));
  }
  const status = states.some((c) => c.status === "failed")
    ? "failed"
    : states.every((c) => c.status === "applied")
      ? "applied"
      : states.some((c) => c.status === "delivered")
        ? "delivered"
        : "queued";
  return {
    ...base,
    status,
    command_id: states[0]?.id ?? null,
    command_ids: states.map((c) => c.id),
    commands: states,
    deduped,
    translated: Boolean(translated.translated),
    skipped: translated.skipped || [],
    message: translationMessage(plan, translated, profile, stage, caps),
    preview: { ...plan.preview, sends: translated.commands },
  };
}

// While no grow is running only Start new grow (and turning Coach off) goes through.
const IDLE_LOCKED_KINDS = new Set(["setpoints", "schedule", "stage", "coach_mode"]);

/**
 * Stop grow: archive the tracked grow, mark the chamber idle (Coach and alerts go quiet), and queue
 * the chamber's idle settings as one change that replaces anything older on its way.
 */
async function stopGrow(db, user, device, payload = {}, now = Date.now()) {
  const base = { device_id: device.id, name: device.name };
  if (device.status !== "active") return { ...base, status: "failed", error: "Chamber is not linked." };
  const samples = await loadRecentTelemetry(db, device.id, { now });
  const latestDoc = latestDocFrom(samples);
  const caps = deviceCapabilities(latestDoc, device.device_type || DEFAULT_DEVICE_TYPE);
  const { targets: idle, climateOff } = stopGrowTargets(device.device_type || DEFAULT_DEVICE_TYPE, caps, latestDoc?.grow_phase);
  const { payload: sendable, skipped } = supportedSetpoints(idle, caps, idle, { current: chamberKnobs(latestDoc) });
  if (!Object.keys(sendable).length) return { ...base, status: "failed", error: "This chamber can't be set to idle from here yet." };

  const row = await db.one(ALERT_SQL.rulesGet, [device.id]);
  const rules = readRules(row && Number(row.user_id) === Number(device.owner_id) ? row.document : null);
  const modeRow = await getDeviceMode(db, device.id, user.id);
  const endedId = rules.grow?.profile_id || modeRow.profile_id || null;
  const past = rules.idle_since
    ? rules.past_grows
    : [{ profile_id: endedId, started_on: rules.grow?.started_on || null, ended_on: todayUtc(now) }, ...rules.past_grows].slice(0, 10);
  const next = { ...rules, grow: { profile_id: null, started_on: null }, idle_since: rules.idle_since || isoSeconds(now), past_grows: past };
  await db.run(ALERT_SQL.rulesPut, [device.id, user.id, JSON.stringify(next), isoSeconds(now)]);

  const requestId = requestIdFrom(payload);
  const body = { ...sendable, translated_from: "stop_grow" };
  const dup = findDuplicate(await recentCommands(db, device.id, 20), { kind: "setpoints", payload: body, requestId, now });
  const cmd = dup || (await insertCommand(db, device, "setpoints", body, { requestId }));
  const state = commandState(cmd, { device, caps, now });
  return {
    ...base,
    status: state.status === "failed" ? "failed" : state.status,
    command_id: state.id ?? null,
    command_ids: [state.id],
    commands: [state],
    deduped: Boolean(dup),
    skipped,
    climate_off: climateOff,
    message: STOP_PENDING_MESSAGE,
    preview: { action: "stop_grow", sends: [{ kind: "setpoints", payload: body }] },
  };
}

async function writeAudit(db, user, { action, scope, target, preview, results }) {
  await db.run(
    "INSERT INTO fleet_audit (owner_id, actor_id, action, scope, target, preview, results, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [
      user.id,
      user.id,
      action,
      scope,
      target,
      JSON.stringify(preview || null),
      JSON.stringify(results || null),
      nowIso(),
    ]
  );
}

function publicGroup(row, deviceIds = []) {
  return { id: Number(row.id), owner_id: Number(row.owner_id), name: row.name, device_ids: deviceIds, updated_at: row.updated_at };
}

export { ownedDevice };

export async function handleFleet(method, path, url, request, env) {
  if (!path.startsWith("/api/fleet")) return null;
  const { db } = env;

  if (method === "GET" && path === "/api/fleet") {
    const { user } = await userFromRequest(request, db);
    return json({ available: fleetUiEnabled(env), signed_in: Boolean(user) });
  }

  const reader = await requireUser(request, db);
  const user = reader.user;
  const write = () => requireVerified(user);

  if (method === "GET" && path === "/api/fleet/devices") {
    const rows = await db.all("SELECT * FROM cloud_devices WHERE owner_id=?", [user.id]);
    const devices = [];
    const coachAvailable = await coachAutopilotAvailable(env, db, user);
    for (const row of rows || []) devices.push(await enrichDevice(db, env, user, row, { coachAvailable }));
    return json({ devices });
  }

  const detail = path.match(/^\/api\/fleet\/devices\/([^/]+)$/);
  if (detail && method === "GET") {
    const device = await ownedDevice(db, user, decodeURIComponent(detail[1]));
    if (!device) return json({ error: "not your device" }, 403);
    const hours = Math.min(168, Math.max(1, Number(url.searchParams.get("hours")) || 24));
    return json(await deviceDetail(db, env, user, device, { hours }));
  }

  const commandsMatch = path.match(/^\/api\/fleet\/devices\/([^/]+)\/commands$/);
  if (commandsMatch && method === "GET") {
    const device = await ownedDevice(db, user, decodeURIComponent(commandsMatch[1]));
    if (!device) return json({ error: "not your device" }, 403);
    const now = Date.now();
    const caps = deviceCapabilities(latestDocFrom(await loadRecentTelemetry(db, device.id, { now })), device.device_type || DEFAULT_DEVICE_TYPE);
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit")) || 10));
    return json({ device_id: device.id, commands: await commandStates(db, device, caps, { limit, now }) });
  }

  if (detail && method === "PATCH") {
    write();
    const device = await ownedDevice(db, user, decodeURIComponent(detail[1]));
    if (!device) return json({ error: "not your device" }, 403);
    const body = await request.json().catch(() => ({}));
    const name = String(body.name || "").trim().slice(0, 80);
    if (!name) throw new ValidationError("Name is required.", 400);
    await db.run("UPDATE cloud_devices SET name=? WHERE id=?", [name, device.id]);
    await writeAudit(db, user, { action: "rename", scope: "device", target: device.id, preview: { name }, results: [{ device_id: device.id, status: "applied" }] });
    return json({ ok: true, id: device.id, name });
  }

  const unlink = path.match(/^\/api\/fleet\/devices\/([^/]+)\/unlink$/);
  if (unlink && method === "POST") {
    write();
    const device = await ownedDevice(db, user, decodeURIComponent(unlink[1]));
    if (!device) return json({ error: "not your device" }, 403);
    const body = await request.json().catch(() => ({}));
    if (!body.confirm) throw new ValidationError("Confirm Unlink to continue.", 400);
    const res = await fetchLikeRevoke(env, request, device.id);
    await writeAudit(db, user, {
      action: "unlink",
      scope: "device",
      target: device.id,
      preview: { confirm: true },
      results: [{ device_id: device.id, status: res.ok ? "applied" : "failed", error: res.error || null }],
    });
    if (!res.ok) return json({ error: res.error || "Could not unlink." }, res.status || 400);
    return json({ ok: true, device_id: device.id, status: "revoked" });
  }

  const deviceAction = path.match(/^\/api\/fleet\/devices\/([^/]+)\/(preview|apply)$/);
  if (deviceAction && method === "POST") {
    write();
    const device = await ownedDevice(db, user, decodeURIComponent(deviceAction[1]));
    if (!device) return json({ error: "not your device" }, 403);
    const body = await request.json().catch(() => ({}));
    const now = Date.now();
    if (deviceAction[2] === "preview") {
      const planned = await planChange(db, user, device, { action: body.action, payload: body.payload || {} }, now, env);
      return json({ scope: "device", results: [previewResult(device, planned, env)] });
    }
    const result = await applyOne(db, env, user, device, { action: body.action, payload: body.payload || {} }, now);
    await writeAudit(db, user, {
      action: body.action,
      scope: "device",
      target: device.id,
      preview: body.payload || {},
      results: [result],
    });
    return json({ scope: "device", results: [result] });
  }

  const tools = await requireFleetTools(request, db, env);
  if (tools.error) return tools.error;

  if (method === "GET" && path === "/api/fleet/groups") {
    const groups = await db.all("SELECT * FROM device_groups WHERE owner_id=?", [user.id]);
    const out = [];
    for (const group of groups || []) {
      out.push(publicGroup(group, await memberDeviceIds(db, group.id)));
    }
    return json({ groups: out });
  }

  if (method === "POST" && path === "/api/fleet/groups") {
    const body = await request.json().catch(() => ({}));
    const name = String(body.name || "").trim().slice(0, 80);
    if (!name) throw new ValidationError("Name is required.", 400);
    await db.run("INSERT INTO device_groups (owner_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)", [
      user.id,
      name,
      nowIso(),
      nowIso(),
    ]);
    const groups = await db.all("SELECT * FROM device_groups WHERE owner_id=?", [user.id]);
    const created = (groups || []).slice().sort((a, b) => Number(b.id) - Number(a.id))[0];
    await writeAudit(db, user, { action: "group_create", scope: "group", target: String(created?.id || ""), preview: { name }, results: [] });
    return json({ group: publicGroup(created, []) });
  }

  const groupMatch = path.match(/^\/api\/fleet\/groups\/([^/]+)$/);
  if (groupMatch && method === "PATCH") {
    const group = await ownedGroup(db, user, groupMatch[1]);
    if (!group) return json({ error: "Group not found." }, 404);
    const body = await request.json().catch(() => ({}));
    const name = String(body.name || "").trim().slice(0, 80);
    if (!name) throw new ValidationError("Name is required.", 400);
    await db.run("UPDATE device_groups SET name=?, updated_at=? WHERE id=?", [name, nowIso(), group.id]);
    await writeAudit(db, user, { action: "group_rename", scope: "group", target: String(group.id), preview: { name }, results: [] });
    return json({ group: publicGroup({ ...group, name }, await memberDeviceIds(db, group.id)) });
  }

  if (groupMatch && method === "DELETE") {
    const group = await ownedGroup(db, user, groupMatch[1]);
    if (!group) return json({ error: "Group not found." }, 404);
    await db.run("DELETE FROM device_group_members WHERE group_id=?", [group.id]);
    await db.run("DELETE FROM device_groups WHERE id=?", [group.id]);
    await writeAudit(db, user, {
      action: "group_delete",
      scope: "group",
      target: String(group.id),
      preview: { name: group.name },
      results: [],
    });
    return json({ ok: true });
  }

  const membersMatch = path.match(/^\/api\/fleet\/groups\/([^/]+)\/members$/);
  if (membersMatch && method === "POST") {
    const group = await ownedGroup(db, user, membersMatch[1]);
    if (!group) return json({ error: "Group not found." }, 404);
    const body = await request.json().catch(() => ({}));
    const ids = Array.isArray(body.device_ids) ? body.device_ids.map(String) : [];
    for (const id of ids) {
      if (!(await ownedDevice(db, user, id))) throw new ValidationError("not your device", 403);
    }
    await db.run("DELETE FROM device_group_members WHERE group_id=?", [group.id]);
    for (const id of ids) {
      await db.run("INSERT INTO device_group_members (group_id, device_id, added_at) VALUES (?, ?, ?)", [group.id, id, nowIso()]);
    }
    await writeAudit(db, user, {
      action: "group_assign",
      scope: "group",
      target: String(group.id),
      preview: { device_ids: ids },
      results: ids.map((id) => ({ device_id: id, status: "applied" })),
    });
    return json({ group: publicGroup(group, ids) });
  }

  if (method === "POST" && (path === "/api/fleet/preview" || path === "/api/fleet/apply")) {
    const body = await request.json().catch(() => ({}));
    const { devices, scope, target } = await resolveTargets(db, user, body);
    if (!devices.length) throw new ValidationError("Pick at least one chamber.", 400);
    const now = Date.now();
    const results = [];
    for (const device of devices) {
      if (path.endsWith("/preview")) {
        const planned = await planChange(db, user, device, { action: body.action, payload: body.payload || {} }, now, env);
        results.push(previewResult(device, planned, env));
      } else {
        results.push(await applyOne(db, env, user, device, { action: body.action, payload: body.payload || {} }, now));
      }
    }
    if (path.endsWith("/apply")) {
      await writeAudit(db, user, { action: body.action, scope, target, preview: body.payload || {}, results });
    }
    return json({ scope, results });
  }

  if (method === "GET" && path === "/api/fleet/audit") {
    const rows = await db.all("SELECT * FROM fleet_audit WHERE owner_id=? ORDER BY id DESC LIMIT ?", [user.id, 40]);
    const entries = (rows || []).map((row) => ({
        id: row.id,
        action: row.action,
        scope: row.scope,
        target: row.target,
        preview: parseJson(row.preview),
        results: parseJson(row.results),
        created_at: row.created_at,
      }));
    return json({ entries });
  }

  return null;
}

async function fetchLikeRevoke(env, request, deviceId) {
  const { handleDevices } = await import("./devices.js");
  const url = new URL(request.url);
  const res = await handleDevices("POST", `/api/devices/${deviceId}/revoke`, url, request, env);
  if (!res) return { ok: false, error: "Revoke is unavailable.", status: 500 };
  const data = await res.json().catch(() => ({}));
  if (res.status >= 400) return { ok: false, error: data.error || "Could not unlink.", status: res.status };
  return { ok: true };
}
