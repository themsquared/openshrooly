/**
 * One adapter per chamber type. Everything that differs between chambers lives here:
 * phase names, how white is stored (lux or percent), which phases the select takes, labels,
 * and the limits a type is known to have. Coach, the fleet code and the site ask the adapter
 * and never look at the device type themselves. See docs/device-ui-standard.md.
 *
 * A firmware that reports its own ranges wins over the type's defaults: the adapter only
 * fills in what the chamber has not said.
 *
 * Light: a profile states a physical target (lux of white, optionally blue in umol/m2/s). The adapter
 * turns it into this chamber's percent with the type's calibration (light-calibration.js), clamped at
 * 100, and says so when the chamber cannot reach it. Everything past the adapter is percent.
 */

import { roundPercent } from "./profile-schema.js";
import { bluePercentForUmol, calibrationFor, lightLimits, whiteLuxToPercentFor, whitePercentToLuxFor } from "./light-calibration.js";

/** A percent for people: whole numbers stay whole, otherwise one decimal. */
export function formatPercent(value) {
  const n = Math.round(Number(value) * 10) / 10;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/** The four stages every chamber shares, in the order the pages show them. */
export const CANONICAL_STAGES = ["Colonization", "Pinning", "Fruiting", "Custom"];

export const DEFAULT_DEVICE_TYPE = "shrooly_chamber";

/** What every Shroom Labs cloud firmware so far can run. */
const BASELINE_CAPABILITIES = ["setpoints.temperature", "setpoints.humidity"];

/** Profile stage ids and phase names to a canonical stage. Custom is never a profile stage. */
const STAGE_ALIASES = {
  colonization: "Colonization",
  colonizing: "Colonization",
  browning: "Colonization",
  pinning: "Pinning",
  cold_shock: "Pinning",
  fruiting: "Fruiting",
  flush: "Fruiting",
  custom: "Custom",
};

/** Profile stage id for a canonical stage ("" for Custom and the phases that are not stages). */
const STAGE_ID = { Colonization: "colonization", Pinning: "pinning", Fruiting: "fruiting" };

/** Phases a Shrooly shows that are not one of the four stages. They map to no profile stage. */
const EXTRA_PHASES = { idle: "Idle", harvest: "Harvest", rest: "Harvest" };

const TYPES = {
  shrooly_chamber: {
    label: "Shrooly chamber",
    baseline: BASELINE_CAPABILITIES,
    ranges: { temperature_c: [10, 32], humidity_percent: [60, 98] },
    // The Shrooly select: its own name for colonization, two extra phases, no Custom.
    phases: ["Idle", "Colonizing", "Pinning", "Fruiting", "Harvest"],
    nativeName: { Colonization: "Colonizing" },
    whiteScale: "lux",
    knobRanges: {},
    // Idle on firmware without grow.idle (1.0.6 and older): the heater only heats, so its floor keeps it off. The humidifier
    // still holds the 60% floor (the firmware has no humidifier-off from the cloud yet). Idle is
    // the chamber's own "no grow" phase, shown on its screen.
    idle: { temperature_c: 10, humidity_percent: 60, grow_phase: "Idle" },
  },
  lykyn_chamber: {
    label: "Lykyn Chamber",
    baseline: BASELINE_CAPABILITIES,
    ranges: { temperature_c: [10, 32], humidity_percent: [30, 95] },
    phases: ["Fruiting", "Pinning", "Colonization", "Custom"],
    nativeName: {},
    whiteScale: "percent",
    // Idle on firmware without grow.idle (0.2.0 and older): no heater; RH or temperature above target boosts the exchange fans.
    // Temperature at the ceiling never boosts. Mist target at the floor keeps the mister off.
    idle: { temperature_c: 32, humidity_percent: 30 },
    // White is 0-100%. Fan is 0-100% PWM; any stall floor lives in firmware.
    knobRanges: { air_exchange_speed: [0, 100, 1], white_intensity: [0, 100, 0.1] },
  },
};

/** Known type token, or null when it is missing or unknown. */
export function normalizeDeviceType(value) {
  const id = String(value || "").trim().toLowerCase();
  return id && Object.prototype.hasOwnProperty.call(TYPES, id) ? id : null;
}

/** Type definitions by id, for code that needs the baseline capabilities and limits. */
export const DEVICE_TYPES = TYPES;

export function deviceTypeLabel(type) {
  const id = String(type || DEFAULT_DEVICE_TYPE);
  return TYPES[id]?.label || id.replaceAll("_", " ");
}

function num(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Canonical stage for a profile stage id or any phase name ("Colonizing", "Colonization",
 * "fruiting", "Idle"...). Null when it is not one of the four stages.
 */
export function canonicalStage(name) {
  if (!name) return null;
  const raw = String(name);
  return STAGE_ALIASES[raw.toLowerCase()] || null;
}

/** The one stage name people see for any phase string ("Colonizing" reads as "Colonization"). Unknown names pass through. */
export function phaseLabel(name) {
  if (!name) return "";
  return canonicalStage(name) || String(name);
}

/**
 * A phase name the site accepts for a stage change, in a form every chamber's plan can read:
 * the canonical stage ("Colonization"), or Idle or Harvest. Null when it is none of those.
 * Whether a given chamber has that phase is decided later, by its own adapter.
 */
export function acceptedPhase(name) {
  if (!name) return null;
  return canonicalStage(name) || EXTRA_PHASES[String(name).toLowerCase()] || null;
}

/** Profile stage id for a phase name ("" for Custom, Idle, Harvest and unknown names). */
export function stageIdForPhase(name) {
  return STAGE_ID[canonicalStage(name)] || "";
}

/** True when two phase strings are the same stage ("Colonizing" and "Colonization" are one). */
export function samePhase(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const sa = canonicalStage(a);
  return Boolean(sa && sa === canonicalStage(b));
}

/**
 * The adapter for a chamber. Pass a device type string or the capabilities object
 * (which carries `device_type` and the knob ranges the chamber reported).
 */
export function deviceAdapter(source = {}) {
  const caps = typeof source === "string" ? { device_type: source } : source || {};
  const id = caps.device_type || DEFAULT_DEVICE_TYPE;
  const type = TYPES[id] || TYPES[DEFAULT_DEVICE_TYPE];
  const reportedMax = num(caps.knob_ranges?.white_intensity?.[1]);
  const scale = reportedMax != null ? (reportedMax <= 100 ? "percent" : "lux") : type.whiteScale;
  const percent = scale === "percent";
  const cal = calibrationFor(TYPES[id] ? id : DEFAULT_DEVICE_TYPE);
  // Firmware that reports grow.idle has an Idle phase that turns the climate off, even on a type
  // whose older firmware had none (Lykyn).
  const idlePhase = caps.grow_idle === true || (Array.isArray(caps.list) && caps.list.includes("grow.idle"));

  /** The phase string this chamber takes for a canonical stage, an alias or a native name. */
  function nativePhase(name) {
    if (!name) return null;
    const raw = String(name);
    const stage = canonicalStage(raw);
    if (stage === "Custom") return type.phases.includes("Custom") ? "Custom" : null;
    if (stage) return type.nativeName[stage] || stage;
    const extra = EXTRA_PHASES[raw.toLowerCase()];
    return extra && (type.phases.includes(extra) || (extra === "Idle" && idlePhase)) ? extra : null;
  }

  return {
    type: TYPES[id] ? id : DEFAULT_DEVICE_TYPE,
    label: type.label,
    /** Knob ranges this type has before the chamber reports its own: { key: [min, max, step] }. */
    knobRanges: type.knobRanges,
    /** The select values this chamber accepts, in the order its page lists them. */
    phaseOptions: type.phases.slice(),
    nativePhase,
    /** Canonical stage for any phase name, or null. */
    stage: canonicalStage,
    /** What this type puts out at 100 percent (see light-calibration.js). */
    calibration: cal,
    light: {
      /** Blue percent for a stage's blue target in umol/m2/s, or null when it has none or this chamber has no blue figure. */
      bluePercent: (light) => bluePercentForUmol(light?.blue_umol_m2s, cal),
      /** Targets this chamber cannot reach, each with a plain note: "Wanted 600 lux of white, this chamber tops out at ...". */
      limits: (light) => lightLimits(light, cal),
    },
    white: {
      scale,
      unit: percent ? "%" : " lux",
      /** Knob value for a percent from the site or a profile. */
      fromPercent: (p) => (percent ? p : Math.min(cal.white_lux_at_100, Math.round(whitePercentToLuxFor(p, cal)))),
      /** Knob value for a lux target from a profile: this chamber's percent of its own maximum, capped at 100. */
      fromLux: (lux) => (percent ? whiteLuxToPercentFor(lux, cal) : lux == null ? lux : Math.min(cal.white_lux_at_100, lux)),
      /** Percent of this chamber's maximum for a recipe's lux target. */
      percentFromRecipeLux: (lux) => whiteLuxToPercentFor(lux, cal),
      /** Percent for a knob value the chamber reported. */
      toPercent: (raw) => (percent ? roundPercent(raw) : whiteLuxToPercentFor(raw, cal)),
      /** Lux for a knob value the chamber reported. */
      toLux: (raw) => (percent ? whitePercentToLuxFor(raw, cal) : raw),
      /** Plain words for a knob value. Always percent of that chamber's maximum, to one decimal. */
      describe: (raw) => `white ${formatPercent(percent ? raw : whiteLuxToPercentFor(raw, cal))}%`,
    },
  };
}

/**
 * What Stop grow sends. Firmware that reports grow.idle only needs its Idle phase: the chamber
 * turns mist, heat, fans and lights off itself and keeps its knobs for the next grow. Older
 * firmware gets idleTargets below. A chamber already showing Idle gets both, since the firmware
 * only acts on a phase change and a fresh chamber can sit on Idle with its climate still running.
 */
export function stopGrowTargets(type, caps = {}, reportedPhase = null) {
  const fallback = idleTargets(type);
  if (!(caps.grow_idle && caps.grow_phase && caps.multi)) return { targets: fallback, climateOff: false };
  if (String(reportedPhase || "").toLowerCase() === "idle") return { targets: { ...fallback, grow_phase: "Idle" }, climateOff: true };
  return { targets: { grow_phase: "Idle" }, climateOff: true };
}

/**
 * What a chamber is set to when its grow is stopped on firmware without grow.idle: lights off, fan at its least, heat and mist
 * at the settings that keep them off on that chamber. Values outside a chamber's ranges are
 * clamped later by supportedSetpoints, so 0 means "the least it takes".
 */
export function idleTargets(type) {
  const t = TYPES[normalizeDeviceType(type) || DEFAULT_DEVICE_TYPE] || {};
  const idle = t.idle || { temperature_c: 10, humidity_percent: 0 };
  return {
    temperature_c: idle.temperature_c,
    humidity_percent: idle.humidity_percent,
    air_exchange_speed: 0,
    air_exchange_period_min: 100000,
    air_exchange_run_sec: 0,
    light_hours: 0,
    white_intensity: 0,
    color_r: 0,
    color_g: 0,
    color_b: 0,
    ...(idle.grow_phase ? { grow_phase: idle.grow_phase } : {}),
  };
}
