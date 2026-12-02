/** Grow Coach Autopilot: server-side guardrails. The model never chooses setpoints. */

import { laterIso, nowIso } from "./crypto.js";
import { isPsilocybin, normalizeStoredProfileLight } from "./profile.js";
import { showPsilocybin } from "./review.js";
import { coachAccess } from "./coach-access.js";
import { chamberKnobs, deviceCapabilities, KNOBS, knobSupported, readingMatchesTargets, supportedSetpoints } from "./device-capabilities.js";
import { deviceAdapter, stageIdForPhase } from "./device-adapters.js";
import { knobTargets, pickAutopilotStage, recipeChanges, recipeKnobs, steerFan } from "./autopilot-knobs.js";
import {
  applyJevDecision,
  askJev,
  buildJevState,
  deciderMode,
  jevCapBlock,
  jevConfigured,
  jevPolicy,
  lightRangeFor,
  recordJevCall,
} from "./jev.js";
import { emailReady, linksFor } from "./alerts/cron.js";
import { CHANNELS } from "./alerts/channels.js";
import { renderEmail } from "./alerts/templates.js";
import { readPrefs } from "./alerts/rules.js";
import { SQL as ALERT_SQL } from "./alerts/store.js";
import { growStage, readRules } from "./alerts/rules.js";
import {
  COACH_ITEM,
  READINGS_STALE_MINUTES,
  READINGS_STALE_MS,
  buildDeviceModel,
  detectAlerts,
  latestReading,
  loadRecentTelemetry,
  parseTelemetry,
  refuseRestrictedPack,
  stageHumidityTargetRange,
  stageTemperatureTargetRange,
  suggestSetpoints,
} from "./coach-learn.js";

export const AUTOPILOT_LIMITS = {
  tempClamp: [10, 32],
  humidityClamp: [60, 98],
  maxStepTemp: 1,
  maxStepRh: 3,
  maxStepFan: 10,
  minIntervalMs: 60 * 60 * 1000,
  dailyCap: 8,
  staleMs: READINGS_STALE_MS,
  physicalTemp: [0, 45],
  physicalRh: [10, 100],
  jumpTemp: 8,
  jumpRh: 25,
  fanClamp: [0, 80],
  // Short enough that a queued Autopilot change cannot apply after a stage pick or a long
  // offline stretch. Coach can issue a fresh command on a later pass if the chamber still needs it.
  // Chambers check in about every 15 minutes, so a command made right after a check-in needs more than one
  // interval to be picked up. 35 minutes covers two check-ins; Coach commands are whole targets, never nudges.
  commandTtlMs: 35 * 60 * 1000,
  // Once the chamber has pulled a command it may apply it and report one check-in (about 15 minutes) later.
  // Wait this long for that report before calling a delivered command expired.
  deliveredGraceMs: 45 * 60 * 1000,
};

export function coachAutopilotFlagOn(env = {}) {
  return String(env.COACH_AUTOPILOT_ENABLED || "") === "1";
}

/** Can this user use Coach and Autopilot right now: kill switch on, plus paid, beta or comp access (src/coach-access.js). */
export async function coachAutopilotAvailable(env, db, user) {
  if (!coachAutopilotFlagOn(env)) return false;
  if (!user) return false;
  return (await coachAccess(env, db, user)).entitled;
}

export const AUTOPILOT_SOURCES = new Set(["grow-coach-autopilot", "grow-coach-autopilot-undo"]);

/** Shown in the UI and returned when a manual target write is refused during Autopilot. */
export const COACH_MANAGES_TARGETS = "Coach is managing targets. Turn Coach off to set them yourself.";

export function inferDelivery(device = {}) {
  return String(device.id || "").startsWith("sldev_") ? "cloud" : "local";
}

export function cloudDeliveryActive({ device, state, command } = {}) {
  const payload = parseJson(command?.payload, {});
  if (payload.delivery === "cloud") return true;
  if (state?.delivery === "cloud") return true;
  if (String(device?.id || "").startsWith("sldev_")) return true;
  return false;
}

export function isAutopilotCommand(command) {
  const payload = parseJson(command?.payload, {});
  return AUTOPILOT_SOURCES.has(String(payload.source || ""));
}

export function insertedId(result) {
  return Number(result?.lastRowId ?? result?.meta?.last_row_id ?? 0) || null;
}

const GROWER_KINDS = new Set(["setpoints", "apply_profile", "schedule", "stage"]);

function payloadExpired(payload = {}, now = Date.now()) {
  const t = Date.parse(payload.expires_at || "");
  return Number.isFinite(t) && t <= now;
}

/** When the chamber pulled this command from its inbox, or null if it never did. */
export function commandDeliveredAt(command) {
  const at = parseJson(command?.payload, {})._delivered_at;
  const t = Date.parse(at || "");
  return Number.isFinite(t) ? t : null;
}

/** Past its delivery window: the chamber must not be handed this command any more. */
export function autopilotCommandPastTtl(command, now = Date.now()) {
  const payload = parseJson(command?.payload, {});
  const issued = Date.parse(command?.issued_at || "");
  // issued_at wins over a longer expires_at left over from the old 2-hour window.
  if (Number.isFinite(issued) && now - issued > AUTOPILOT_LIMITS.commandTtlMs) return true;
  if (payload.expires_at) {
    const t = Date.parse(payload.expires_at);
    if (Number.isFinite(t) && t <= now) return true;
  }
  return false;
}

/**
 * Expired means the chamber never got it in time, or got it and said nothing for the grace period.
 * A command the chamber already pulled is not expired just because its report is one check-in away.
 */
export function autopilotCommandExpired(command, now = Date.now()) {
  if (!autopilotCommandPastTtl(command, now)) return false;
  const delivered = commandDeliveredAt(command);
  if (delivered != null) return now - delivered > AUTOPILOT_LIMITS.deliveredGraceMs;
  return true;
}

export function sameSetpoints(a = {}, b = {}) {
  const ta = num(a.temperature_c);
  const tb = num(b.temperature_c);
  const ha = num(a.humidity_percent);
  const hb = num(b.humidity_percent);
  if (ta != null && tb != null && Math.abs(ta - tb) > 0.15) return false;
  if (ha != null && hb != null && Math.abs(ha - hb) > 0.6) return false;
  if ((ta == null) !== (tb == null)) return false;
  if ((ha == null) !== (hb == null)) return false;
  return ta != null || ha != null;
}

/** Whether a reading shows a command's targets (temperature, RH, and any chamber knobs). */
export function setpointsMatch(reading = {}, target = {}) {
  return readingMatchesTargets(reading, target);
}

function commandTargets(payload = {}) {
  return {
    temperature_c: payload.temperature_c ?? payload.temperature_target,
    humidity_percent: payload.humidity_percent ?? payload.target_humidity,
    fan_speed_percent: payload.fan_speed_percent,
    ...knobTargets(payload),
  };
}

function commandFrom(payload = {}) {
  const from = payload.from || payload.planned_from || {};
  return {
    temperature_c: from.temperature_c ?? from.temperature_target,
    humidity_percent: from.humidity_percent ?? from.target_humidity,
    fan_speed_percent: from.fan_speed_percent,
    ...knobTargets(from),
  };
}

export function latestDoc(samples = []) {
  if (!samples.length) return {};
  const last = samples.slice().sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || ""))).at(-1);
  return parseJson(last.document, {}) || {};
}

/** A reading plus the chamber's knob values, so knob commands can be confirmed from telemetry. */
export function withKnobs(reading, doc) {
  if (!reading) return reading;
  const out = { ...reading };
  for (const [key, value] of Object.entries(chamberKnobs(doc))) if (value != null) out[key] = value;
  return out;
}

function num(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function clip(value, [lo, hi]) {
  return Math.min(hi, Math.max(lo, value));
}

function intersectRange(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  const lo = Math.max(a[0], b[0]);
  const hi = Math.min(a[1], b[1]);
  return lo <= hi ? [lo, hi] : a;
}

export function autopilotTempRange(stage = {}) {
  return intersectRange(AUTOPILOT_LIMITS.tempClamp, stageTemperatureTargetRange(stage)) || AUTOPILOT_LIMITS.tempClamp;
}

export function autopilotHumidityRange(stage = {}) {
  return intersectRange(AUTOPILOT_LIMITS.humidityClamp, stageHumidityTargetRange(stage)) || AUTOPILOT_LIMITS.humidityClamp;
}

export function clampAutopilotSetpoints(proposed = {}, stage = {}, { fanRange = AUTOPILOT_LIMITS.fanClamp } = {}) {
  const tempRange = autopilotTempRange(stage);
  const rhRange = autopilotHumidityRange(stage);
  const out = {};
  if (proposed.temperature_c != null) {
    out.temperature_c = Math.round(clip(Number(proposed.temperature_c), tempRange) * 10) / 10;
  }
  if (proposed.humidity_percent != null) {
    out.humidity_percent = Math.round(clip(Number(proposed.humidity_percent), rhRange) * 10) / 10;
  }
  if (proposed.fan_speed_percent != null) {
    out.fan_speed_percent = clip(Number(proposed.fan_speed_percent), fanRange);
  }
  return out;
}

export function stepToward(current, target, maxStep) {
  if (current == null || !Number.isFinite(Number(current))) return target;
  if (target == null || !Number.isFinite(Number(target))) return Number(current);
  const from = Number(current);
  const to = Number(target);
  const delta = to - from;
  if (Math.abs(delta) <= maxStep) return to;
  return from + Math.sign(delta) * maxStep;
}

/**
 * Coach never moves a target off the profile and never walks toward it in steps: the setpoints,
 * the stage recipe and the fan go to the value asked for, as given (already clamped). The fan is
 * Coach's lever for humidity, and steerFan already keeps it within one step of the stage's own speed.
 */
export function limitAutopilotStep(from = {}, to = {}) {
  const next = { ...to };
  if (to.temperature_c != null) next.temperature_c = Math.round(Number(to.temperature_c) * 10) / 10;
  if (to.humidity_percent != null) next.humidity_percent = Math.round(Number(to.humidity_percent) * 10) / 10;
  if (to.fan_speed_percent != null) next.fan_speed_percent = Math.round(Number(to.fan_speed_percent));
  return next;
}

export function nextEligibleAt(state = {}, now = Date.now()) {
  const last = state.last_change_at ? Date.parse(state.last_change_at) : NaN;
  if (!Number.isFinite(last)) return now;
  return last + AUTOPILOT_LIMITS.minIntervalMs;
}

export function dailyChangeCount(state = {}, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (state.changes_day !== day) return 0;
  return Number(state.changes_count || 0);
}

export function nextChangeEligibleAt(state = {}, now = Date.now()) {
  const intervalAt = nextEligibleAt(state, now);
  if (dailyChangeCount(state, now) < AUTOPILOT_LIMITS.dailyCap) return intervalAt;
  const day = state.changes_day || new Date(now).toISOString().slice(0, 10);
  const dayStart = Date.parse(`${day}T00:00:00Z`);
  const tomorrow = Number.isFinite(dayStart) ? dayStart + 24 * 60 * 60 * 1000 : intervalAt;
  return Math.max(intervalAt, tomorrow);
}

export function setpointsMismatch(reading = {}, last = {}, { now = Date.now(), lastChangeAt = null } = {}) {
  if (!last || (last.temperature_c == null && last.humidity_percent == null)) return false;
  if (lastChangeAt) {
    const applied = Date.parse(lastChangeAt);
    if (Number.isFinite(applied) && now - applied < AUTOPILOT_LIMITS.staleMs) return false;
  }
  const reportedTemp = num(reading.temperature_setpoint);
  const reportedRh = num(reading.humidity_setpoint);
  const lastTemp = num(last.temperature_c);
  const lastRh = num(last.humidity_percent);
  if (reportedTemp != null && lastTemp != null && Math.abs(reportedTemp - lastTemp) > 0.15) return true;
  if (reportedRh != null && lastRh != null && Math.abs(reportedRh - lastRh) > 0.6) return true;
  return false;
}

export function evaluateAutopilotPause({ reading, previous, device, now = Date.now() } = {}) {
  const status = String(device?.status || "");
  const seen = device?.last_seen_at ? Date.parse(device.last_seen_at) : NaN;
  // transient: the chamber is just quiet. Coach waits and stays on; it does not flip itself to Advisor.
  if (status && status !== "claimed" && status !== "active") {
    return { pause: true, reason: "The chamber looks offline." };
  }
  if (Number.isFinite(seen) && now - seen > AUTOPILOT_LIMITS.staleMs) {
    return { pause: true, transient: true, reason: "The chamber looks offline." };
  }
  if (!reading || (reading.temperature == null && reading.humidity == null)) {
    return { pause: true, transient: true, reason: "Readings are missing." };
  }
  if (reading.age_seconds != null && reading.age_seconds * 1000 > AUTOPILOT_LIMITS.staleMs) {
    return { pause: true, transient: true, reason: `Readings are stale (older than ${READINGS_STALE_MINUTES} minutes).` };
  }
  const temp = num(reading.temperature);
  const rh = num(reading.humidity);
  if (temp != null && (temp < AUTOPILOT_LIMITS.physicalTemp[0] || temp > AUTOPILOT_LIMITS.physicalTemp[1])) {
    return { pause: true, reason: "Readings are outside a physical range." };
  }
  if (rh != null && (rh < AUTOPILOT_LIMITS.physicalRh[0] || rh > AUTOPILOT_LIMITS.physicalRh[1])) {
    return { pause: true, reason: "Readings are outside a physical range." };
  }
  if (previous) {
    const prevTemp = num(previous.temperature);
    const prevRh = num(previous.humidity);
    if (temp != null && prevTemp != null && Math.abs(temp - prevTemp) > AUTOPILOT_LIMITS.jumpTemp) {
      return { pause: true, reason: "Readings jumped too far too fast." };
    }
    if (rh != null && prevRh != null && Math.abs(rh - prevRh) > AUTOPILOT_LIMITS.jumpRh) {
      return { pause: true, reason: "Readings jumped too far too fast." };
    }
  }
  return { pause: false };
}

function blockedUntil(reason, waitUntil) {
  const when = waitUntil ? new Date(waitUntil).toISOString() : null;
  return {
    ok: false,
    waitUntil,
    next_eligible_at: when,
    reason: when ? `${reason} Next eligible at ${when}.` : reason,
  };
}

/**
 * `fanRange` is the stage's fan guardrail; `extras` are stage recipe knobs (fresh air, light,
 * phase) that differ from the chamber, already limited to what it can take.
 */
export function planAutopilotChange({ suggestion, currentSetpoints = {}, stage = {}, state = {}, now = Date.now(), fanRange, extras = {} } = {}) {
  const allowed = {
    temperature_c: suggestion?.temperature_c,
    humidity_percent: suggestion?.humidity_percent,
    fan_speed_percent: suggestion?.fan_speed_percent,
  };
  const clamped = clampAutopilotSetpoints(allowed, stage, fanRange ? { fanRange } : {});
  const stepped = limitAutopilotStep(currentSetpoints, clamped);
  // Getting a target or the stage recipe onto the chamber is never throttled: Coach drives to the
  // profile until the chamber is there. Only fan steering (a judgment call) waits between changes.
  const corrective =
    (stepped.temperature_c != null && stepped.temperature_c !== currentSetpoints.temperature_c) ||
    (stepped.humidity_percent != null && stepped.humidity_percent !== currentSetpoints.humidity_percent) ||
    Object.keys(extras || {}).length > 0;
  const fanChange = stepped.fan_speed_percent != null && stepped.fan_speed_percent !== currentSetpoints.fan_speed_percent;
  if (!corrective && !fanChange) return { ok: false, reason: "Already at the profile target.", next_eligible_at: null };
  const intervalAt = nextEligibleAt(state, now);
  if (!corrective && now < intervalAt) {
    return blockedUntil("Waiting for the minimum interval between changes.", intervalAt);
  }
  if (dailyChangeCount(state, now) >= AUTOPILOT_LIMITS.dailyCap) {
    return blockedUntil("Daily Autopilot change cap reached.", nextChangeEligibleAt(state, now));
  }
  return {
    ok: true,
    next: { ...stepped, ...(extras || {}) },
    reason: (suggestion?.reasons || []).join(" ") || "Move setpoints toward the profile stage target.",
  };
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

function emptyMode(deviceId, userId) {
  return {
    device_id: deviceId,
    user_id: userId,
    mode: "advisor",
    paused: 0,
    pause_reason: null,
    pause_until: null,
    profile_id: null,
    last_change_at: null,
    changes_day: null,
    changes_count: 0,
    last_setpoints: null,
    last_manual_at: null,
    pending_command_id: null,
    delivery: null,
    updated_at: nowIso(),
  };
}

export async function getDeviceMode(db, deviceId, userId) {
  const row = await db.one("SELECT * FROM coach_device_mode WHERE device_id=?", [deviceId]);
  return row || emptyMode(deviceId, userId);
}

export async function rememberDeviceProfile(db, deviceId, userId, profileId) {
  const state = await getDeviceMode(db, deviceId, userId);
  state.user_id = userId;
  state.profile_id = profileId || null;
  return writeDeviceMode(db, state);
}

async function writeDeviceMode(db, row) {
  const existing = await db.one("SELECT * FROM coach_device_mode WHERE device_id=?", [row.device_id]);
  const updated = { ...row, updated_at: nowIso() };
  if (existing) {
    await db.run(
      "UPDATE coach_device_mode SET mode=?, paused=?, pause_reason=?, pause_until=?, profile_id=?, last_change_at=?, changes_day=?, changes_count=?, last_setpoints=?, last_manual_at=?, pending_command_id=?, delivery=?, updated_at=? WHERE device_id=?",
      [
        updated.mode,
        updated.paused ? 1 : 0,
        updated.pause_reason,
        updated.pause_until,
        updated.profile_id,
        updated.last_change_at,
        updated.changes_day,
        updated.changes_count,
        typeof updated.last_setpoints === "string" ? updated.last_setpoints : JSON.stringify(updated.last_setpoints),
        updated.last_manual_at,
        updated.pending_command_id ?? null,
        updated.delivery || null,
        updated.updated_at,
        updated.device_id,
      ]
    );
  } else {
    await db.run(
      "INSERT INTO coach_device_mode (device_id, user_id, mode, paused, pause_reason, pause_until, profile_id, last_change_at, changes_day, changes_count, last_setpoints, last_manual_at, pending_command_id, delivery, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [
        updated.device_id,
        updated.user_id,
        updated.mode,
        updated.paused ? 1 : 0,
        updated.pause_reason,
        updated.pause_until,
        updated.profile_id,
        updated.last_change_at,
        updated.changes_day,
        updated.changes_count,
        typeof updated.last_setpoints === "string" ? updated.last_setpoints : JSON.stringify(updated.last_setpoints),
        updated.last_manual_at,
        updated.pending_command_id ?? null,
        updated.delivery || null,
        updated.updated_at,
      ]
    );
  }
  return updated;
}

async function addLog(db, row) {
  const result = await db.run(
    "INSERT INTO coach_autopilot_log (device_id, user_id, action, old_value, new_value, reason, readings, undone_at, command_id, apply_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      row.device_id,
      row.user_id,
      row.action,
      row.old_value == null ? null : JSON.stringify(row.old_value),
      row.new_value == null ? null : JSON.stringify(row.new_value),
      row.reason,
      row.readings == null ? null : JSON.stringify(row.readings),
      null,
      row.command_id ?? null,
      row.apply_status || null,
      nowIso(),
    ]
  );
  return insertedId(result);
}

async function updateLogStatus(db, { id, commandId, applyStatus }) {
  if (id) {
    await db.run("UPDATE coach_autopilot_log SET apply_status=? WHERE id=?", [applyStatus, id]);
    return;
  }
  if (commandId) {
    await db.run("UPDATE coach_autopilot_log SET apply_status=? WHERE command_id=?", [applyStatus, commandId]);
  }
}

const LIST_ACTIONS_SQL = "SELECT * FROM coach_autopilot_log WHERE device_id=? ORDER BY id DESC LIMIT ?";
const LIST_ACTIONS_BEFORE_SQL = "SELECT * FROM coach_autopilot_log WHERE device_id=? AND id<? ORDER BY id DESC LIMIT ?";

/** Fields a decision can change, in the order the page lists them. "fan" reads air_exchange_speed, then fan_speed_percent. */
const CHANGE_FIELDS = [
  { key: "temperature_c", label: "Temperature", unit: "°C" },
  { key: "humidity_percent", label: "Humidity", unit: "%" },
  { key: "fan", label: "Fan", unit: "%" },
  ...KNOBS.filter((k) => k.key !== "air_exchange_speed").map((k) => ({
    key: k.key,
    label: k.label.charAt(0).toUpperCase() + k.label.slice(1),
    unit: k.unit.trim(),
  })),
  { key: "grow_phase", label: "Phase", unit: "" },
];
/** Jev knob name to the change field it moves. */
const JEV_KNOB_FIELD = { temperature: "temperature_c", humidity: "humidity_percent", fan: "fan", light: "white_intensity" };
const NOT_APPLIED = new Set(["failed", "expired", "refused"]);

function changeValue(values, key) {
  if (key === "fan") return values.air_exchange_speed ?? values.fan_speed_percent ?? null;
  return values[key] ?? null;
}

function sameValue(a, b) {
  const x = num(a);
  const y = num(b);
  if (x != null && y != null) return Math.abs(x - y) < 1e-9;
  return String(a) === String(b);
}

/**
 * What a log row changed, knob by knob. Apply and undo rows store from in old_value and to in
 * new_value; failed, expired and refused rows store them the other way round.
 */
export function autopilotChanges(action, oldValue, newValue) {
  if (!oldValue || !newValue || typeof oldValue !== "object" || typeof newValue !== "object") return [];
  const [from, to] = NOT_APPLIED.has(action) ? [newValue, oldValue] : [oldValue, newValue];
  const out = [];
  for (const field of CHANGE_FIELDS) {
    const next = changeValue(to, field.key);
    if (next == null) continue;
    const prev = changeValue(from, field.key);
    if (prev != null && sameValue(prev, next)) continue;
    out.push({ key: field.key, label: field.label, unit: field.unit, from: prev, to: next });
  }
  return out;
}

/** Who made the call. Jev rows carry the decider audit in readings; rule rows carry none or a fallback note. */
export function autopilotDecider(readings) {
  const audit = readings && typeof readings === "object" ? readings.decider : null;
  if (audit?.decider === "jev") {
    const knobs = Object.entries(audit.knobs || {}).map(([knob, entry]) => ({
      knob,
      field: JEV_KNOB_FIELD[knob] || knob,
      choice: entry?.choice ?? null,
      confidence: num(entry?.confidence),
      used: entry?.used === "jev",
    }));
    const used = knobs.filter((k) => k.used && k.confidence != null);
    return {
      who: "jev",
      model: audit.model || null,
      confidence: used.length ? Math.min(...used.map((k) => k.confidence)) : null,
      knobs,
      abnormal: Boolean(audit.abnormal),
    };
  }
  return { who: "rules", fallback: audit?.fallback || null };
}

function autopilotOutcome(row) {
  if (row.undone_at) return "undone";
  const status = String(row.apply_status || "");
  if (status === "applied") return "applied";
  if (status === "queued" || status === "sent") return "waiting";
  if (NOT_APPLIED.has(status)) return "not_applied";
  return null;
}

/** A log row for the page: parsed values plus what changed, who decided, whether it reached the chamber, and Undo. */
export function describeAutopilotAction(row) {
  const oldValue = parseJson(row.old_value);
  const newValue = parseJson(row.new_value);
  const readings = parseJson(row.readings);
  const decider = autopilotDecider(readings);
  const changes = autopilotChanges(row.action, oldValue, newValue);
  if (decider.who === "jev") {
    for (const change of changes) {
      const knob = decider.knobs.find((k) => k.field === change.key && k.used);
      if (knob) change.confidence = knob.confidence;
    }
  }
  return {
    id: Number(row.id),
    device_id: row.device_id,
    action: row.action,
    old_value: oldValue,
    new_value: newValue,
    reason: row.reason,
    readings,
    undone_at: row.undone_at || null,
    command_id: row.command_id == null ? null : Number(row.command_id),
    apply_status: row.apply_status || null,
    created_at: row.created_at,
    changes,
    decider,
    outcome: autopilotOutcome(row),
    undoable:
      row.action === "apply" && !row.undone_at && ["queued", "applied"].includes(String(row.apply_status || "")) && Boolean(oldValue),
  };
}

export async function listAutopilotActions(db, deviceId, limit = 12, { beforeId = null } = {}) {
  const before = num(beforeId);
  const rows =
    before != null
      ? await db.all(LIST_ACTIONS_BEFORE_SQL, [deviceId, before, limit])
      : await db.all(LIST_ACTIONS_SQL, [deviceId, limit]);
  return (rows || []).map(describeAutopilotAction);
}

function publicStatus(state, now = Date.now()) {
  const pauseUntil = state.pause_until ? Date.parse(state.pause_until) : NaN;
  const stillPaused = Boolean(Number(state.paused)) && (!Number.isFinite(pauseUntil) || pauseUntil > now);
  if (state.mode !== "autopilot") {
    return {
      mode: "advisor",
      status: stillPaused ? "paused" : "advisor",
      pause_reason: stillPaused ? state.pause_reason || "Coach stopped adjusting for now." : null,
      pause_until: stillPaused ? state.pause_until : null,
      next_eligible_at: stillPaused && Number.isFinite(pauseUntil) ? new Date(pauseUntil).toISOString() : null,
    };
  }
  if (stillPaused) {
    return {
      mode: "autopilot",
      status: "paused",
      pause_reason: state.pause_reason || "Coach stopped adjusting for now.",
      pause_until: state.pause_until,
      next_eligible_at: Number.isFinite(pauseUntil) ? new Date(pauseUntil).toISOString() : null,
    };
  }
  const eligible = nextChangeEligibleAt(state, now);
  return {
    mode: "autopilot",
    status: "active",
    pause_reason: null,
    pause_until: null,
    next_eligible_at: new Date(Math.max(now, eligible)).toISOString(),
  };
}

export async function getAutopilotStatus(db, env, user, deviceId) {
  if (!coachAutopilotFlagOn(env)) return { error: "not found", status: 404 };
  const available = await coachAutopilotAvailable(env, db, user);
  if (!deviceId) {
    return { available, mode: "advisor", status: "advisor", actions: [] };
  }
  const device = await db.one("SELECT * FROM cloud_devices WHERE id=?", [deviceId]);
  if (!device || Number(device.owner_id) !== Number(user.id)) {
    return { error: "not found", status: 404 };
  }
  const state = await getDeviceMode(db, deviceId, user.id);
  return {
    available,
    ...publicStatus(state),
    profile_id: state.profile_id,
    delivery: state.delivery || inferDelivery(device),
    pending_command_id: state.pending_command_id || null,
    actions: available ? await listAutopilotActions(db, deviceId) : [],
  };
}

/**
 * What Coach would aim for on this chamber right now, using the same stage pick, model, and fan
 * steering as an Autopilot pass. Read only: nothing is queued or logged. Null without a reading.
 */
export async function previewAutopilotSuggestion(db, { device, user, profile, samples, now = Date.now() } = {}) {
  if (!device || !profile) return null;
  const doc = latestDoc(samples);
  const caps = deviceCapabilities(doc, device.device_type || "shrooly_chamber");
  const knobs = chamberKnobs(doc);
  const current = withKnobs(latestReading(samples, now), doc);
  if (!current || (current.temperature == null && current.humidity == null)) return null;
  const chosenStage = await chosenStageFor(db, device.id, profile.id);
  const pick = pickAutopilotStage(profile, knobs, caps, { chosenStage });
  const stage = expandStage(pick.stage);
  const reports = await db.all("SELECT * FROM grow_reports WHERE author_id=?", [user.id]);
  const model = buildDeviceModel(samples, (reports || []).filter((r) => !String(r.profile_id || "").includes("psilocybin")));
  const suggestion = suggestSetpoints(model, stage, { reading: current });
  const fanKnob = knobSupported(caps, "air_exchange_speed");
  const fanSteer = fanKnob ? steerFan(stage, current, caps, { samples, now }) : null;
  if (fanSteer) {
    suggestion.fan_speed_percent = fanSteer.fan;
    if (fanSteer.reason) suggestion.reasons = [...(suggestion.reasons || []), fanSteer.reason];
  }
  return {
    stage_id: pick.stageId,
    stage_name: pick.stage?.name || pick.stageId || null,
    suggestion,
    fan_knob: fanKnob,
    alerts: detectAlerts(model, samples, stage, now),
  };
}

/**
 * The profile Coach may steer. Culinary only, unless `offMenu` is set: Autopilot then steers
 * off-menu varieties too, from their own profile stages, the same way it steers culinary ones.
 * Callers pass `offMenu` only where the grower can already see off-menu varieties
 * (showPsilocybin). Coach chat and photo checks never pass it.
 */
export async function resolveAllowedProfile(db, profileId, { offMenu = false } = {}) {
  if (!profileId) return { error: "Pick a published culinary profile first.", status: 400 };
  if (!offMenu && refuseRestrictedPack({ pack: profileId, tags: [] })) {
    return { error: "Coach can't adjust off-menu varieties.", status: 400 };
  }
  const row = await db.one("SELECT * FROM profiles WHERE id=?", [profileId]);
  if (!row || !Number(row.published)) {
    return { error: "Pick a published culinary profile first.", status: 400 };
  }
  let doc = row.document;
  if (typeof doc === "string") {
    try {
      doc = JSON.parse(doc);
    } catch {
      doc = null;
    }
  }
  if (!doc) return { error: "Pick a published culinary profile first.", status: 400 };
  const profile = normalizeStoredProfileLight({ ...doc, id: doc.id || row.id });
  if (!offMenu && (isPsilocybin(profile) || refuseRestrictedPack(profile))) {
    return { error: "Coach can't adjust off-menu varieties.", status: 400 };
  }
  return { profile };
}

export async function setDeviceAutopilotMode(db, env, user, { deviceId, mode, profileId } = {}) {
  if (!(await coachAutopilotAvailable(env, db, user))) {
    return { error: "not found", status: 404 };
  }
  const device = await db.one("SELECT * FROM cloud_devices WHERE id=?", [deviceId]);
  if (!device || Number(device.owner_id) !== Number(user.id)) {
    return { error: "not your device", status: 403 };
  }
  const nextMode = mode === "autopilot" ? "autopilot" : "advisor";
  const state = await getDeviceMode(db, deviceId, user.id);
  if (nextMode === "autopilot") {
    const resolved = await resolveAllowedProfile(db, profileId || state.profile_id, { offMenu: showPsilocybin(env) });
    if (resolved.error) return resolved;
    state.profile_id = resolved.profile.id;
  } else if (profileId) {
    const resolved = await resolveAllowedProfile(db, profileId, { offMenu: showPsilocybin(env) });
    if (!resolved.error) state.profile_id = resolved.profile.id;
  }
  if (nextMode === "autopilot") {
    // Turning Coach on always clears a pause, including a leftover 12 hour
    // self-pause from before manual edits were refused instead.
    state.paused = 0;
    state.pause_reason = null;
    state.pause_until = null;
    state.delivery = state.delivery || inferDelivery(device);
  }
  state.mode = nextMode;
  await writeDeviceMode(db, state);
  return { ok: true, ...publicStatus(state), profile_id: state.profile_id, delivery: state.delivery || inferDelivery(device) };
}

export function expandStage(stage = {}) {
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

const FAILED_ACKS = new Set(["failed", "refused"]);

function commandAck(payload = {}) {
  const ack = payload._ack || {};
  const status = ack.status ? String(ack.status) : null;
  return { status, reason: ack.reason ? String(ack.reason) : null };
}

/**
 * The grow day by the cloud's own start date for this grow (day 1 is the start date), or null when this
 * chamber has no tracked grow of this profile. The start date is the single source of truth: a chamber
 * that counts its own day can sit on day 1 for weeks.
 */
export async function cloudGrowDay(db, device, profile, now = Date.now()) {
  if (!profile?.id) return null;
  const row = await db.one(ALERT_SQL.rulesGet, [device.id]);
  const rules = readRules(row && Number(row.user_id) === Number(device.owner_id) ? row.document : null);
  if (rules.grow?.profile_id !== profile.id || !rules.grow?.started_on) return null;
  const tracked = growStage(profile, rules.grow.started_on, new Date(now).toISOString().slice(0, 10));
  return tracked && tracked.day >= 0 ? tracked.day + 1 : null;
}

/** The grow day only needs sending when the chamber is more than a day off the cloud's count (clocks differ at midnight). */
export function growDayCorrection(cloudDay, reportedDay, caps) {
  if (cloudDay == null || !knobSupported(caps, "grow_day")) return {};
  const got = Number(reportedDay);
  return Number.isFinite(got) && Math.abs(got - cloudDay) <= 1 ? {} : { grow_day: cloudDay };
}

/**
 * The grower's latest say on which stage this chamber is in, newest first:
 * - a command that named a profile stage (Start this grow, or a profile apply), or
 * - a manual phase change with no stage field (the Stage picker). That still counts as the
 *   grower's choice: map the phase to a profile stage (Colonization / Colonizing is
 *   colonization) so Coach does not keep steering Fruiting while the change is in flight.
 *   Custom has no profile stage, so `stage` stays null and Coach follows the chamber.
 * Autopilot's own commands never count: their stage is only what Coach steered, and
 * counting them made Coach keep steering whatever it had steered before (Fruiting) even
 * after the grower moved the chamber back to Colonization.
 */
export async function latestStagedCommand(db, deviceId, profileId) {
  if (!deviceId || !profileId) return null;
  const rows = await db.all("SELECT * FROM device_commands WHERE device_id=? ORDER BY id DESC LIMIT ?", [deviceId, 50]);
  for (const row of rows || []) {
    if (isAutopilotCommand(row)) continue;
    const payload = parseJson(row.payload, {});
    if (payload?.stage && payload.profile_id === profileId) {
      return { stage: String(payload.stage), payload, ack: commandAck(payload), row };
    }
    if (row.kind === "setpoints" && payload?.grow_phase && !payload.stage) {
      const ack = commandAck(payload);
      if (ack.status && (FAILED_ACKS.has(ack.status) || ack.status === "expired")) continue;
      const stage = stageIdForPhase(payload.grow_phase) || null;
      return { stage, manualPhase: true, payload, ack, row };
    }
  }
  return null;
}

/** The stage the grower last applied to this chamber for this profile (site apply or an Autopilot command). */
export async function chosenStageFor(db, deviceId, profileId) {
  const last = await latestStagedCommand(db, deviceId, profileId);
  return last?.stage || null;
}

/**
 * If the last stage apply failed, do not retry it and do not follow the chamber into a
 * later stage (for example fruiting, because the chamber never left its default). The
 * grower has to pick again. Returns the device's error, or null when Autopilot may proceed.
 */
export function failedStageApplyBlocks(last, pick) {
  if (!last || !last.stage || !FAILED_ACKS.has(last.ack?.status)) return null;
  return last.ack.reason || "The last phase change failed.";
}

export function stageFromProfile(profile, { knobs = {}, caps = {}, chosenStage = null } = {}) {
  if (!profile) return {};
  return expandStage(pickAutopilotStage(profile, knobs, caps, { chosenStage }).stage);
}

/**
 * Firmware payload for a chamber that takes the multi-field command: temperature, RH, fan
 * (air_exchange_speed) and recipe knobs, each clamped and snapped to the chamber's range.
 */
function multiPayload(next = {}, caps, knobs) {
  const ask = { ...next, air_exchange_speed: next.air_exchange_speed ?? next.fan_speed_percent };
  delete ask.fan_speed_percent;
  if (!knobSupported(caps, "air_exchange_speed")) delete ask.air_exchange_speed;
  return supportedSetpoints(ask, caps, ask, { current: knobs }).payload;
}

function setpointCommandBody(payload, device) {
  const next = {
    temperature_c: payload.temperature_c,
    humidity_percent: payload.humidity_percent,
    fan_speed_percent: payload.fan_speed_percent,
  };
  const delivery = payload.delivery || inferDelivery(device);
  return {
    expires_at: payload.expires_at || laterIso(AUTOPILOT_LIMITS.commandTtlMs),
    ...payload,
    ...next,
    temperature_target: next.temperature_c,
    target_humidity: next.humidity_percent,
    delivery,
  };
}

function expiresAtIso(now = Date.now()) {
  return new Date(now + AUTOPILOT_LIMITS.commandTtlMs).toISOString().replace(/\.\d+Z$/, "Z");
}

function isoAt(now = Date.now()) {
  return new Date(now).toISOString().replace(/\.\d+Z$/, "Z");
}

async function applySetpointsCommand(db, deviceId, payload, device = { id: deviceId }, now = Date.now()) {
  const body = setpointCommandBody({ expires_at: payload.expires_at || expiresAtIso(now), ...payload }, device);
  const result = await db.run(
    "INSERT INTO device_commands (device_id, kind, payload, issued_at, consumed_at) VALUES (?, ?, ?, ?, ?)",
    [deviceId, "setpoints", JSON.stringify(body), isoAt(now), null]
  );
  return { id: insertedId(result), payload: body };
}

function isCoachSchemaError(err) {
  const msg = String(err?.message || err || "");
  return /no such column|has no column|pending_command_id|apply_status/i.test(msg);
}

export function autopilotCommandFinalized(command) {
  const payload = parseJson(command?.payload, {});
  return Boolean(payload._ack && payload._ack.status);
}

function bridgeOutcome(payload = {}) {
  const bridge = payload._bridge || {};
  if (bridge.status === "sent" || bridge.sent === true) return "applied";
  if (bridge.status === "failed" || bridge.status === "dry_run") return "failed";
  return null;
}

async function markCommandConsumed(db, command, extra = {}, now = Date.now()) {
  const payload = { ...parseJson(command.payload, {}), ...extra };
  command.payload = JSON.stringify(payload);
  if (!command.consumed_at) command.consumed_at = isoAt(now);
  await db.run("UPDATE device_commands SET consumed_at=?, payload=? WHERE id=? AND device_id=?", [
    command.consumed_at,
    command.payload,
    command.id,
    command.device_id,
  ]);
}

async function finalizeAutopilotCommand(db, { command, state, user, status, reason, now = Date.now(), readings = null } = {}) {
  const finalAck = parseJson(command.payload, {})._ack;
  // The chamber took a command we had already written off as expired and reported on it at its next
  // check-in. The chamber is the truth: record what really happened instead of ignoring the ack.
  const late = Boolean(finalAck?.status === "expired" && status !== "expired");
  if (autopilotCommandFinalized(command) && !late) {
    return { status: finalAck.status, skipped: "already_finalized", last_setpoints: state.last_setpoints };
  }
  if (late) reason = `Reported late: ${reason || `Device reported ${status}.`}`;
  const payload = parseJson(command.payload, {});
  const from = commandFrom(payload);
  const next = commandTargets(payload);
  await markCommandConsumed(db, command, { _ack: { status, reason, at: isoAt(now) } }, now);
  if (Number(state.pending_command_id) === Number(command.id)) state.pending_command_id = null;
  if (status === "applied") {
    // A late report must not roll back a newer pass: only adopt it while nothing newer has been sent.
    if (!late || Number(state.pending_command_id || 0) === 0) state.last_setpoints = next;
  } else if (late) {
    // Already restored when it expired.
  } else if (sameSetpoints(parseJson(state.last_setpoints, {}), next)) {
    state.last_setpoints = from.temperature_c != null || from.humidity_percent != null ? from : state.last_setpoints;
  }
  await writeDeviceMode(db, state);
  await updateLogStatus(db, { commandId: command.id, applyStatus: status });
  if (status !== "applied") {
    await addLog(db, {
      device_id: state.device_id,
      user_id: user?.id || state.user_id,
      action: status,
      old_value: next,
      new_value: from,
      reason: reason || `Command ${status}.`,
      readings,
      command_id: command.id,
      apply_status: status,
    });
  }
  return { status, last_setpoints: state.last_setpoints };
}

/** Close an Autopilot command a newer one replaced, keeping the log and pending state honest. */
export async function expireSupersededAutopilotCommand(db, device, command, now = Date.now(), reason = "Replaced by a newer command.") {
  const state = await getDeviceMode(db, device.id, device.owner_id);
  return finalizeAutopilotCommand(db, {
    command,
    state,
    user: { id: state.user_id || device.owner_id },
    status: "expired",
    reason,
    now,
  });
}

async function loadReconcileCommands(db, device, state) {
  const open = await db.all("SELECT * FROM device_commands WHERE device_id=? AND consumed_at IS NULL ORDER BY id ASC LIMIT ?", [
    device.id,
    20,
  ]);
  const commands = [...(open || [])];
  const pendingId = Number(state.pending_command_id);
  if (pendingId) {
    const seen = commands.some((row) => Number(row.id) === pendingId);
    if (!seen) {
      const row = await db.one("SELECT * FROM device_commands WHERE id=?", [pendingId]);
      if (row && row.device_id === device.id) commands.push(row);
    }
  }
  return commands;
}

export async function reconcileAutopilotCommands(db, { device, user, now = Date.now(), reading = null } = {}) {
  if (!device?.id) return { reconciled: [] };
  try {
    const state = await getDeviceMode(db, device.id, user?.id || device.owner_id);
    const commands = await loadReconcileCommands(db, device, state);
    const results = [];
    for (const command of commands) {
      if (!isAutopilotCommand(command)) continue;
      if (autopilotCommandFinalized(command)) continue;
      const payload = parseJson(command.payload, {});
      const bridgeStatus = bridgeOutcome(payload);
      if (bridgeStatus === "applied") {
        results.push(
          await finalizeAutopilotCommand(db, {
            command,
            state,
            user: user || { id: state.user_id },
            status: "applied",
            reason: payload._bridge?.reason || "Local bridge applied the command.",
            now,
            readings: reading,
          })
        );
        continue;
      }
      if (bridgeStatus === "failed") {
        results.push(
          await finalizeAutopilotCommand(db, {
            command,
            state,
            user: user || { id: state.user_id },
            status: "failed",
            reason: payload._bridge?.reason || "Command failed.",
            now,
            readings: reading,
          })
        );
        continue;
      }
      if (reading && setpointsMatch(reading, commandTargets(payload))) {
        results.push(
          await finalizeAutopilotCommand(db, {
            command,
            state,
            user: user || { id: state.user_id },
            status: "applied",
            reason: "Chamber reported the new setpoints.",
            now,
            readings: reading,
          })
        );
        continue;
      }
      if (autopilotCommandExpired(command, now)) {
        results.push(
          await finalizeAutopilotCommand(db, {
            command,
            state,
            user: user || { id: state.user_id },
            status: "expired",
            reason: "This Autopilot change sat too long, so it was dropped.",
            now,
            readings: reading,
          })
        );
      }
    }
    return { reconciled: results, state: await getDeviceMode(db, device.id, user?.id || device.owner_id) };
  } catch (err) {
    if (isCoachSchemaError(err)) return { reconciled: [], skipped: "schema" };
    throw err;
  }
}

const ACK_STATUSES = new Set(["applied", "failed", "refused", "expired"]);

/** True when a later setpoint command that is not Autopilot's (a manual edit) exists for the same chamber. */
async function supersededByManualEdit(db, command) {
  const later = await db.all("SELECT * FROM device_commands WHERE device_id=? AND id>? AND kind='setpoints' ORDER BY id ASC LIMIT 20", [
    command.device_id,
    command.id,
  ]);
  return (later || []).some((row) => !isAutopilotCommand(row));
}

export async function noteAutopilotCommandAck(db, device, commandId, ackStatus = "applied", extra = {}, now = Date.now()) {
  if (!device?.id || !commandId) return null;
  try {
    const command = await db.one("SELECT * FROM device_commands WHERE id=?", [commandId]);
    if (!command || command.device_id !== device.id) return null;
    if (!isAutopilotCommand(command)) return null;
    const state = await getDeviceMode(db, device.id, device.owner_id);
    const raw = String(ackStatus || "");
    let status = ACK_STATUSES.has(raw) ? raw : "failed";
    let replaced = false;
    // A newer manual edit replaced this change before its ack arrived. The ack is true of the chamber at
    // that moment but not of what the grower wants now: do not adopt it as Coach's baseline.
    if (status === "applied" && (await supersededByManualEdit(db, command))) {
      status = "expired";
      replaced = true;
    }
    return finalizeAutopilotCommand(db, {
      command,
      state,
      user: { id: device.owner_id },
      status,
      reason: replaced
        ? "Replaced by a newer manual change before the chamber reported."
        : extra.ack_reason || extra.reason || (status === "applied" ? "Device acknowledged the command." : `Device reported ${status}.`),
      now,
      readings: extra,
    });
  } catch (err) {
    if (isCoachSchemaError(err)) return { skipped: "schema" };
    throw err;
  }
}

export async function inferAutopilotApplyFromReading(db, device, reading, now = Date.now()) {
  if (!device?.id || !reading) return null;
  return reconcileAutopilotCommands(db, { device, user: { id: device.owner_id }, now, reading });
}

async function pauseAutopilot(db, state, user, reason, readings = null, { until = null, lastManualAt = null } = {}) {
  state.mode = "advisor";
  state.paused = 1;
  state.pause_reason = reason;
  state.pause_until = until;
  if (lastManualAt) state.last_manual_at = lastManualAt;
  await writeDeviceMode(db, state);
  await addLog(db, {
    device_id: state.device_id,
    user_id: user.id,
    action: "pause",
    old_value: null,
    new_value: null,
    reason,
    readings,
  });
}

/**
 * Ask Jev about this pass. Returns { audit, suggestion?, light?, pause? }. Any failure, missing key,
 * spent cap, or a pass that could not change anything anyway falls back to the rules suggestion.
 */
export async function runJevDecider(db, env, ctx) {
  const { device, state, now, samples, stage, pick, profile, knobs, current, suggestion, currentSetpoints, fanRange, recipe, caps } = ctx;
  const policy = jevPolicy(env);
  const audit = { decider: "rules", wanted: "jev", fallback: null };
  if (!jevConfigured(env)) return { audit: { ...audit, fallback: "no_key" } };
  // Only spend a call when a change could actually go out this pass.
  if (now < nextEligibleAt(state, now) || dailyChangeCount(state, now) >= AUTOPILOT_LIMITS.dailyCap) {
    return { audit: { ...audit, fallback: "not_eligible" } };
  }
  const blocked = await jevCapBlock(db, env, device.id, now);
  if (blocked) return { audit: { ...audit, fallback: blocked } };
  const log = await db.all("SELECT * FROM coach_autopilot_log WHERE device_id=? ORDER BY id DESC LIMIT ?", [device.id, 5]);
  const recentCommands = (log || []).map((row) => ({
    action: row.action,
    min_ago: Math.round((now - Date.parse(row.created_at)) / 60000),
    from: parseJson(row.old_value),
    to: parseJson(row.new_value),
    status: row.apply_status || null,
    undone: Boolean(row.undone_at),
  }));
  const lightRange = lightRangeFor(recipe?.white_intensity, caps?.knob_ranges?.white_intensity || [0, 4000]);
  const state0 = buildJevState({
    rows: samples,
    now,
    stageId: pick.stageId,
    phase: pick.phase || null,
    growDay: pick.grow_day ?? current.grow_day ?? null,
    // Off-menu names never go to the model; the stage targets are all it needs.
    profileName: isPsilocybin(profile) || refuseRestrictedPack(profile) ? "off-menu variety" : profile.name || profile.id,
    targets: {
      temperature_c: [stage.temperature_target_min ?? null, stage.temperature_target_max ?? null],
      humidity_percent: [stage.humidity_target_min ?? null, stage.humidity_target_max ?? null],
      fan_speed_percent: stage.fan?.speed_percent ?? stage.fan_speed_percent ?? null,
      ...(recipe || {}),
    },
    guardrails: {
      temperature_c: autopilotTempRange(stage),
      humidity_percent: autopilotHumidityRange(stage),
      fan_speed_percent: fanRange || AUTOPILOT_LIMITS.fanClamp,
      white_intensity: lightRange,
      max_changes_per_day: AUTOPILOT_LIMITS.dailyCap,
    },
    current,
    setpoints: currentSetpoints,
    knobs,
    rules: {
      temperature_c: suggestion.temperature_c ?? null,
      humidity_percent: suggestion.humidity_percent ?? null,
      fan_speed_percent: suggestion.fan_speed_percent ?? null,
    },
    recentCommands,
    timeZone: env.CHAMBER_TIMEZONE || "America/Los_Angeles",
  });
  const res = await askJev(env, state0);
  if (!res.ok) {
    console.log(JSON.stringify({ level: "warn", event: "jev_fallback", device_id: device.id, error: res.error }));
    return { audit: { ...audit, fallback: res.error } };
  }
  await recordJevCall(db, device.id, res.usage, now);
  const decision = applyJevDecision({
    answers: res.answers,
    rules: suggestion,
    setpoints: currentSetpoints,
    knobs,
    lightRange,
    policy,
  });
  return {
    audit: {
      decider: "jev",
      model: res.model,
      min_confidence: policy.minConfidence,
      knobs: decision.audit.knobs,
      abnormal: decision.audit.abnormal,
      usage: res.usage,
      ms: res.ms,
    },
    suggestion: decision.suggestion,
    light: decision.light,
    pause: decision.pause,
  };
}

/** Email the grower when Jev pauses Autopilot over abnormal readings. Never throws. */
async function alertAbnormal(db, env, user, device, reason, now) {
  try {
    if (!emailReady(user)) return "unverified";
    const prefs = readPrefs((await db.one(ALERT_SQL.prefsGet, [user.id]))?.document);
    if (!prefs.email) return "muted";
    const links = await linksFor(env, user.id, now);
    const message = renderEmail([{ title: `Autopilot paused on ${device.name || "your chamber"}`, detail: reason }], links);
    return await CHANNELS.email.deliver(env, { to: user.email, message, alertIds: [], rule: "autopilot", kind: "jev_abnormal" });
  } catch {
    console.log(JSON.stringify({ level: "warn", event: "jev_alert_failed", device_id: device.id }));
    return "failed";
  }
}

export async function runAutopilotForDevice(db, env, { device, user, now = Date.now() } = {}) {
  if (!coachAutopilotFlagOn(env)) return { skipped: "kill_switch" };
  if (!(await coachAutopilotAvailable(env, db, user))) return { skipped: "not_entitled" };
  const samplesEarly = await loadRecentTelemetry(db, device.id, { now });
  const currentEarly = withKnobs(latestReading(samplesEarly, now), latestDoc(samplesEarly));
  await reconcileAutopilotCommands(db, { device, user, now, reading: currentEarly });
  const state = await getDeviceMode(db, device.id, user.id);
  if (state.mode !== "autopilot") return { skipped: "advisor" };
  // Stop grow: no grow to steer. Coach keeps its setting and picks up again at the next start.
  const rulesRow = await db.one(ALERT_SQL.rulesGet, [device.id]);
  if (readRules(rulesRow?.document).idle_since) return { skipped: "idle", reason: "No grow is running." };

  const pauseUntil = state.pause_until ? Date.parse(state.pause_until) : NaN;
  if (Number(state.paused) && Number.isFinite(pauseUntil) && pauseUntil > now) {
    return { skipped: "paused", reason: state.pause_reason };
  }
  if (Number(state.paused) && (!Number.isFinite(pauseUntil) || pauseUntil <= now)) {
    state.paused = 0;
    state.pause_reason = null;
    state.pause_until = null;
    await writeDeviceMode(db, state);
  }

  const samples = await loadRecentTelemetry(db, device.id, { now });
  const parsed = parseTelemetry(samples).slice().sort((a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0));
  const doc = latestDoc(samples);
  const caps = deviceCapabilities(doc, device.device_type || "shrooly_chamber");
  const knobs = chamberKnobs(doc);
  const current = withKnobs(latestReading(samples, now), doc);
  const previous = parsed.length > 1 ? parsed[parsed.length - 2] : null;
  const pause = evaluateAutopilotPause({ reading: current, previous, device, now });
  if (pause.pause && pause.transient) {
    // A quiet chamber is not a reason to turn Coach off. It stays on, keeps locking the targets,
    // and picks up on the first pass with fresh readings.
    return { skipped: "waiting", reason: pause.reason };
  }
  if (pause.pause) {
    await pauseAutopilot(db, state, user, pause.reason, current);
    return { paused: true, reason: pause.reason, flipped_to: "advisor" };
  }

  const pending = await db.all("SELECT * FROM device_commands WHERE device_id=? AND consumed_at IS NULL ORDER BY id ASC LIMIT ?", [
    device.id,
    20,
  ]);
  const pendingAutopilot = (pending || []).filter(isAutopilotCommand);
  const last = parseJson(state.last_setpoints, {});
  // A local setpoint difference no longer pauses Coach. Pending Autopilot
  // commands still wait; otherwise the next eligible pass writes Coach's targets back.
  if (pendingAutopilot.length) {
    return { skipped: "pending", reason: "Waiting for the chamber to apply the last Autopilot command." };
  }

  // A change the grower just made (Grow, a stage pick) is still on its way to the chamber. Do not
  // steer around it: Coach waits until the chamber has taken it, so both always agree on the stage.
  const pendingGrower = (pending || []).filter(
    (row) => !isAutopilotCommand(row) && GROWER_KINDS.has(row.kind) && !payloadExpired(parseJson(row.payload, {}), now)
  );
  if (pendingGrower.length) {
    return { skipped: "pending_grower", reason: "Waiting for the chamber to take the change you just made." };
  }

  const resolved = await resolveAllowedProfile(db, state.profile_id, { offMenu: showPsilocybin(env) });
  if (resolved.error || !resolved.profile) {
    const reason = "The selected profile is missing or not allowed.";
    await pauseAutopilot(db, state, user, reason, current);
    return { paused: true, reason, flipped_to: "advisor" };
  }
  const profile = resolved.profile;
  const lastStaged = await latestStagedCommand(db, device.id, state.profile_id);
  const chosenStage = lastStaged?.stage || null;
  const growDay = await cloudGrowDay(db, device, profile, now);
  const pick = pickAutopilotStage(profile, knobs, caps, { chosenStage, chosenAtMs: Date.parse(lastStaged?.row?.issued_at || "") || null, nowMs: now, growDay });
  const blocked = failedStageApplyBlocks(lastStaged, pick);
  if (blocked) {
    return { applied: false, status: "failed", error: blocked, reason: blocked, skipped: "phase_apply_failed", stage: lastStaged.stage };
  }
  const stage = expandStage(pick.stage);
  const reports = await db.all("SELECT * FROM grow_reports WHERE author_id=?", [user.id]);
  const model = buildDeviceModel(samples, reports.filter((r) => !String(r.profile_id || "").includes("psilocybin")));
  const suggestion = suggestSetpoints(model, stage, { reading: current });
  const fanKnob = knobSupported(caps, "air_exchange_speed");
  const fanSteer = fanKnob ? steerFan(stage, current, caps, { samples, now }) : null;
  if (fanSteer) {
    suggestion.fan_speed_percent = fanSteer.fan;
    if (fanSteer.reason) suggestion.reasons = [...(suggestion.reasons || []), fanSteer.reason];
  }
  const recipe = caps.multi ? recipeKnobs(stage, pick.stageId, caps) : {};
  const extras = caps.multi ? { ...recipeChanges(recipe, knobs, caps), ...growDayCorrection(growDay, knobs.grow_day, caps) } : {};
  const currentSetpoints = {
    temperature_c: current.temperature_setpoint ?? last.temperature_c,
    humidity_percent: current.humidity_setpoint ?? last.humidity_percent,
    fan_speed_percent: (fanKnob ? knobs.air_exchange_speed : null) ?? last.fan_speed_percent ?? suggestion.fan_speed_percent,
  };
  // AUTOPILOT_DECIDER=jev: Jev nudges each knob; code keeps the steps, clamps, and limits below.
  let decider = { decider: "rules" };
  if (deciderMode(env) === "jev") {
    const jev = await runJevDecider(db, env, {
      device,
      state,
      now,
      samples,
      stage,
      pick,
      profile,
      caps,
      knobs,
      current,
      suggestion,
      currentSetpoints,
      fanRange: fanSteer?.range,
      recipe,
    });
    decider = jev.audit;
    if (jev.pause) {
      const reason = "Jev flagged the readings as abnormal or a sensor looks off. Check the chamber, then turn Autopilot back on.";
      await pauseAutopilot(db, state, user, reason, { ...current, decider });
      await alertAbnormal(db, env, user, device, reason, now);
      return { paused: true, reason, flipped_to: "advisor", decider };
    }
    if (jev.suggestion) {
      for (const key of ["temperature_c", "humidity_percent", "fan_speed_percent"]) {
        if (jev.suggestion[key] != null) suggestion[key] = jev.suggestion[key];
      }
      suggestion.reasons = jev.suggestion.reasons;
    }
    if (jev.light != null && caps.multi && knobSupported(caps, "white_intensity")) {
      if (Number(knobs.white_intensity) === jev.light) delete extras.white_intensity;
      else extras.white_intensity = jev.light;
    }
  }
  // What the chamber ran before, for the audit log and Undo.
  const from = { ...currentSetpoints };
  if (caps.multi) {
    if (fanKnob && knobs.air_exchange_speed != null) from.air_exchange_speed = knobs.air_exchange_speed;
    for (const key of Object.keys(extras)) if (knobs[key] != null) from[key] = knobs[key];
  }
  const plan = planAutopilotChange({
    suggestion,
    currentSetpoints,
    stage,
    state,
    now,
    fanRange: fanSteer?.range,
    extras,
  });
  if (!plan.ok) {
    return {
      decider,
      skipped: "no_change",
      stage: pick.stageId,
      reason: plan.reason,
      waitUntil: plan.waitUntil || null,
      next_eligible_at: plan.next_eligible_at || null,
    };
  }

  const sendable = caps.multi ? { ...multiPayload(plan.next, caps, knobs), fan_speed_percent: undefined } : plan.next;
  const reason = [
    pick.transition
      ? pick.source === "chosen"
        ? `Setting the chamber phase to ${pick.phase} to match the ${pick.stageId} stage you applied.`
        : `Grow day ${pick.grow_day ?? "?"}: moving the chamber to ${pick.phase} (${pick.stageId}).`
      : null,
    plan.reason,
    // Said once, in plain words, when the recipe asks for more light than this chamber can make.
    ...(extras.white_intensity != null || extras.color_b != null ? deviceAdapter(caps).light.limits(stage.light).map((l) => l.note) : []),
  ]
    .filter(Boolean)
    .join(" ");
  const queued = await applySetpointsCommand(
    db,
    device.id,
    {
      ...sendable,
      from,
      source: "grow-coach-autopilot",
      approved: true,
      profile_id: profile.id,
      stage: pick.stageId,
      delivery: state.delivery || inferDelivery(device),
    },
    device,
    now
  );
  const day = new Date(now).toISOString().slice(0, 10);
  state.last_change_at = new Date(now).toISOString();
  state.changes_count = dailyChangeCount(state, now) + 1;
  state.changes_day = day;
  state.last_setpoints = from;
  state.pending_command_id = queued.id;
  state.delivery = state.delivery || inferDelivery(device);
  state.paused = 0;
  state.pause_reason = null;
  await writeDeviceMode(db, state);
  await addLog(db, {
    device_id: device.id,
    user_id: user.id,
    action: "apply",
    old_value: from,
    new_value: commandTargets(queued.payload),
    reason,
    readings: decider.decider === "rules" ? current : { ...current, decider },
    command_id: queued.id,
    apply_status: "queued",
  });
  return {
    decider,
    applied: true,
    queued: true,
    next: commandTargets(queued.payload),
    reason,
    stage: pick.stageId,
    transition: pick.transition,
    command_id: queued.id,
    delivery: queued.payload.delivery,
  };
}

export async function runAutopilotPass(env, { now = Date.now(), deviceId = null } = {}) {
  if (!coachAutopilotFlagOn(env)) return { skipped: "kill_switch", ran: 0 };
  const { db } = env;
  const rows = deviceId
    ? [await db.one("SELECT * FROM coach_device_mode WHERE device_id=?", [deviceId])].filter(Boolean)
    : await db.all("SELECT * FROM coach_device_mode WHERE mode=?", ["autopilot"]);
  let ran = 0;
  const results = [];
  for (const row of rows || []) {
    const device = await db.one("SELECT * FROM cloud_devices WHERE id=?", [row.device_id]);
    const user = await db.one("SELECT * FROM users WHERE id=?", [row.user_id]);
    if (!device || !user) continue;
    const result = await runAutopilotForDevice(db, env, { device, user, now });
    results.push({ device_id: row.device_id, ...result });
    if (result.applied) ran += 1;
  }
  return { ran, results };
}

export async function undoAutopilotAction(db, env, user, actionId) {
  if (!(await coachAutopilotAvailable(env, db, user))) {
    return { error: "not found", status: 404 };
  }
  const row = await db.one("SELECT * FROM coach_autopilot_log WHERE id=?", [actionId]);
  if (!row || Number(row.user_id) !== Number(user.id)) return { error: "not found", status: 404 };
  const device = await db.one("SELECT * FROM cloud_devices WHERE id=?", [row.device_id]);
  if (!device || Number(device.owner_id) !== Number(user.id)) return { error: "not found", status: 404 };
  if (row.undone_at) return { error: "Already undone.", status: 400 };
  if (row.action !== "apply") return { error: "Only applied changes can be undone.", status: 400 };
  if (!["queued", "applied"].includes(String(row.apply_status || ""))) {
    return { error: "Only queued or applied changes can be undone.", status: 400 };
  }
  const oldValue = parseJson(row.old_value);
  if (!oldValue) return { error: "Nothing to restore.", status: 400 };
  const state = await getDeviceMode(db, row.device_id, user.id);
  const resolved = await resolveAllowedProfile(db, state.profile_id, { offMenu: showPsilocybin(env) });
  const doc = latestDoc(await loadRecentTelemetry(db, row.device_id));
  const caps = deviceCapabilities(doc, device.device_type || "shrooly_chamber");
  const knobs = chamberKnobs(doc);
  const undoStage = stageFromProfile(resolved.profile, { knobs, caps, chosenStage: await chosenStageFor(db, row.device_id, state.profile_id) });
  let restored = clampAutopilotSetpoints(oldValue, undoStage);
  if (caps.multi) {
    // Put back every knob the change touched, inside the chamber's ranges.
    const back = knobTargets(oldValue);
    delete back.grow_day;
    if (restored.fan_speed_percent != null && back.air_exchange_speed == null) back.air_exchange_speed = restored.fan_speed_percent;
    restored = { ...multiPayload({ ...restored, ...back, fan_speed_percent: undefined }, caps, knobs) };
  }
  const queued = await applySetpointsCommand(
    db,
    row.device_id,
    {
      ...restored,
      from: parseJson(row.new_value),
      source: "grow-coach-autopilot-undo",
      approved: true,
      delivery: state.delivery || inferDelivery(device),
    },
    device
  );
  await db.run("UPDATE coach_autopilot_log SET undone_at=? WHERE id=?", [nowIso(), row.id]);
  await addLog(db, {
    device_id: row.device_id,
    user_id: user.id,
    action: "undo",
    old_value: parseJson(row.new_value),
    new_value: restored,
    reason: "Undo restored the previous setpoints.",
    readings: parseJson(row.readings),
    command_id: queued.id,
    apply_status: "queued",
  });
  state.pending_command_id = queued.id;
  await writeDeviceMode(db, state);
  return { ok: true, restored, command_id: queued.id };
}
