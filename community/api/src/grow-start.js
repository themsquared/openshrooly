/**
 * Starting a grow. A start is the profile apply that puts a chamber on a stage, usually the first
 * stage at day 1. Until the chamber has taken it, the cloud's own picture of the chamber is the
 * start, not the chamber's last report, which still shows the previous grow. And a stage or day
 * save from a page that still shows the old grow must never replace a start on its way.
 */
import { commandState, KNOB_KEYS } from "./device-capabilities.js";
import { canonicalStage } from "./device-adapters.js";

export const STOP_PENDING_MESSAGE =
  "This grow is stopping. The chamber goes idle at its next check-in, usually within 15 minutes.";
export const IDLE_MESSAGE = "No grow is running. Tap Start new grow to start one.";
/** Idle on firmware with grow.idle: the chamber itself has mist, heat, fans and lights off. */
export const IDLE_CLIMATE_OFF_MESSAGE = "No grow is running. Mist, heat, fans and lights are off. Tap Start new grow to start one.";

export const START_PENDING_MESSAGE =
  "Your new grow is still on its way to the chamber. Stage and day unlock once the chamber picks it up, usually within 15 minutes.";

function parse(payload) {
  if (payload && typeof payload === "object") return payload;
  try {
    return JSON.parse(payload || "{}") || {};
  } catch {
    return {};
  }
}

/** True for the command a profile apply queued (whole profile, or translated to one setpoints change). */
export function isStartCommand(row) {
  if (!row) return false;
  const p = parse(row.payload);
  return row.kind === "apply_profile" || p.translated_from === "apply_profile";
}

/** True for the command Stop grow queued (the chamber's idle settings). */
export function isStopCommand(row) {
  if (!row) return false;
  return parse(row.payload).translated_from === "stop_grow";
}

/** The newest start or stop, whichever came last. */
function newestGrowCommand(rows = []) {
  return (rows || []).filter((r) => isStartCommand(r) || isStopCommand(r)).sort((a, b) => Number(b.id) - Number(a.id))[0] || null;
}

/** The newest stop, when it is the last grow command and the chamber has not taken it yet. */
export function pendingStop(rows = [], { device = {}, caps, now = Date.now() } = {}) {
  const newest = newestGrowCommand(rows);
  if (!newest || !isStopCommand(newest) || newest.consumed_at) return null;
  const state = commandState(newest, { device, caps, now });
  if (state.status !== "queued" && state.status !== "delivered") return null;
  return { command_id: Number(newest.id), status: state.status, issued_at: newest.issued_at, expires_at: state.expires_at, payload: parse(newest.payload) };
}

/**
 * The newest start that the chamber has not taken yet, or null. "Not taken" means no result from
 * the chamber, not consumed, and not expired. A newer start replaces an older one, so only the
 * newest start counts: once it is applied (or failed, or expired) nothing is pending.
 */
export function pendingStart(rows = [], { device = {}, caps, now = Date.now() } = {}) {
  const newest = newestGrowCommand(rows);
  if (!newest || !isStartCommand(newest) || newest.consumed_at) return null;
  const state = commandState(newest, { device, caps, now });
  if (state.status !== "queued" && state.status !== "delivered") return null;
  const p = parse(newest.payload);
  return {
    command_id: Number(newest.id),
    status: state.status,
    issued_at: newest.issued_at,
    expires_at: state.expires_at,
    profile_id: p.profile_id || null,
    stage: p.stage || null,
    phase: canonicalStage(p.stage || p.grow_phase) || p.grow_phase || null,
    grow_phase: p.grow_phase || null,
    grow_day: p.grow_day != null && p.grow_day !== "" ? Number(p.grow_day) : null,
    payload: p,
  };
}

/** The chamber knobs as they will be once the start lands: the start's values over the last report. */
export function knobsWithStart(knobs = {}, start) {
  if (!start) return knobs;
  const out = { ...knobs };
  for (const key of KNOB_KEYS) if (start.payload[key] != null) out[key] = Number(start.payload[key]);
  if (start.grow_day != null) out.grow_day = start.grow_day;
  if (start.grow_phase) out.grow_phase = start.grow_phase;
  return out;
}

/** The latest reading with the start's stage and targets in place of the old grow's. Live sensor values stay. */
export function readingWithStart(current, start) {
  if (!start) return current;
  const p = start.payload;
  return {
    ...(current || {}),
    stage: start.stage || current?.stage || null,
    grow_day: start.grow_day ?? current?.grow_day ?? null,
    temperature_setpoint: p.temperature_c ?? current?.temperature_setpoint ?? null,
    humidity_setpoint: p.humidity_percent ?? current?.humidity_setpoint ?? null,
    fan_speed: p.air_exchange_speed ?? current?.fan_speed ?? null,
  };
}

/** Profiles this chamber was started on, newest first, without repeats. */
export function recentStartProfiles(rows = [], limit = 5) {
  const out = [];
  for (const row of (rows || []).slice().sort((a, b) => Number(b.id) - Number(a.id))) {
    if (!isStartCommand(row)) continue;
    const id = parse(row.payload).profile_id;
    if (id && !out.includes(id)) out.push(id);
    if (out.length >= limit) break;
  }
  return out;
}

/** The newest start in the last six hours and how it went (queued, delivered, applied, failed, expired), or null. */
export function latestStart(rows = [], { device = {}, caps, now = Date.now() } = {}) {
  const newest = newestGrowCommand(rows);
  if (!newest || !isStartCommand(newest)) return null;
  const issued = Date.parse(newest.issued_at || "");
  if (!Number.isFinite(issued) || now - issued > 6 * 60 * 60 * 1000) return null;
  const state = commandState(newest, { device, caps, now });
  const p = parse(newest.payload);
  return { status: state.status, reason: state.reason, at: state.at, issued_at: newest.issued_at, profile_id: p.profile_id || null };
}
