import test from "node:test";
import assert from "node:assert/strict";
import { niceTicks, segments, clusterEvents, visibleSeries, valueText, waterLevelText, seriesScale, panelLayout, yOnPanel, SERIES, nearestIndex, timeTicks, chartPoints } from "../public/js/reading-chart.js";

const M = 60000;

test("nice ticks cover the range with round steps", () => {
  const { min, max, ticks } = niceTicks(17.2, 22.9, 5);
  assert.ok(min <= 17.2 && max >= 22.9);
  assert.deepEqual(ticks, [16, 18, 20, 22, 24]);
});

test("lines break at gaps and offline spans", () => {
  const pts = [0, 15, 30, 90, 105].map((m) => ({ t: m * M, temperature: 20 }));
  assert.deepEqual(segments(pts, "temperature").map((r) => r.length), [3, 2]);
  const tight = [0, 15, 30, 45].map((m) => ({ t: m * M, temperature: 20 }));
  assert.deepEqual(segments(tight, "temperature", { offline: [{ start: 15 * M, end: 30 * M }] }).map((r) => r.length), [2, 2]);
});

test("markers merge until no two icons overlap", () => {
  const ev = [0, 10, 25, 40, 100].map((x) => ({ t: x }));
  const groups = clusterEvents(ev, (t) => t);
  for (let i = 1; i < groups.length; i++) assert.ok(groups[i].x - groups[i - 1].x >= 20);
  assert.equal(groups.reduce((n, g) => n + g.events.length, 0), 5);
});

test("only reported channels get a panel", () => {
  const keys = visibleSeries([{ temperature: 20, humidity: 90, fan_speed: 25 }]).map((s) => s.key);
  assert.deepEqual(keys, ["temperature", "humidity", "fan_speed"]);
});

test("values carry units in the chosen temperature scale", () => {
  const temp = SERIES.find((s) => s.key === "temperature");
  assert.equal(valueText(temp, 20, "C"), "20.0 °C");
  assert.equal(valueText(temp, 20, "F"), "68.0 °F");
  assert.equal(valueText(SERIES.find((s) => s.key === "humidity"), 91.6), "92%");
});

test("nearest reading and time ticks", () => {
  const pts = chartPoints([{ at: "2026-10-26T01:00:00Z" }, { at: "2026-10-26T00:00:00Z" }]);
  assert.equal(nearestIndex(pts, Date.parse("2026-10-26T00:40:00Z")), 1);
  const t0 = Date.parse("2026-10-25T23:00:00Z");
  const ticks = timeTicks(t0, t0 + 24 * 3600000, 330);
  assert.ok(ticks.length >= 5 && ticks.length <= 9);
});

function thingOneLike(n = 48, { waterLo = 102.7, waterHi = 110 } = {}) {
  const t0 = Date.parse("2026-12-03T17:00:00Z");
  return Array.from({ length: n }, (_, i) => ({
    t: t0 + i * 30 * 60000,
    temperature: 21.1,
    temperature_setpoint: 25,
    humidity: 79.6,
    humidity_setpoint: 92,
    fan_speed: 10,
    water_level: waterLo + ((waterHi - waterLo) * i) / Math.max(1, n - 1),
  }));
}

test("a full tank reads as Full, not 110%", () => {
  const water = SERIES.find((s) => s.key === "water_level");
  assert.equal(waterLevelText(110), "Full");
  assert.equal(waterLevelText(100), "Full");
  assert.equal(valueText(water, 110), "Full");
  assert.equal(valueText(water, 79.6), "80%");
  assert.equal(waterLevelText(0), "0%");
});

test("a full-tank series stays on a 0-100 water panel, even in °F", () => {
  const points = thingOneLike();
  const water = SERIES.find((s) => s.key === "water_level");
  for (const unit of ["C", "F"]) {
    const scale = seriesScale(water, points, { unit });
    assert.equal(scale.min, 0);
    assert.equal(scale.max, 100);
    assert.ok(scale.max > scale.min);
    const series = visibleSeries(points);
    assert.ok(series.some((s) => s.key === "water_level"));
    const { panels } = panelLayout(series, { width: 390 });
    const temp = panels.find((p) => p.s.key === "temperature");
    const tank = panels.find((p) => p.s.key === "water_level");
    assert.ok(temp && tank);
    const ys = points.map((pt) => yOnPanel(pt.water_level, scale, tank));
    const lo = Math.min(...ys);
    const hi = Math.max(...ys);
    assert.ok(lo >= tank.top - 0.01, `water y ${lo} is above its panel top ${tank.top} in ${unit}`);
    assert.ok(hi <= tank.top + tank.h + 0.01, `water y ${hi} is below its panel in ${unit}`);
    assert.ok(hi <= temp.top || lo >= temp.top + temp.h, `water overlaps the temperature panel in ${unit}: y ${lo}-${hi} vs temp ${temp.top}-${temp.top + temp.h}`);
    // A full tank sits at the top of the water panel, not up in temperature.
    assert.ok(Math.abs(lo - tank.top) < 1, `full-tank line should sit at the top of the water panel in ${unit}, got ${lo} vs ${tank.top}`);
  }
});

test("water still has its own panel when some readings are mid-tank", () => {
  const points = thingOneLike(48, { waterLo: 57, waterHi: 110 });
  const water = SERIES.find((s) => s.key === "water_level");
  const scale = seriesScale(water, points, { unit: "F" });
  const { panels } = panelLayout(visibleSeries(points), { width: 390 });
  const tank = panels.find((p) => p.s.key === "water_level");
  const ys = points.map((pt) => yOnPanel(pt.water_level, scale, tank));
  assert.ok(Math.min(...ys) >= tank.top - 0.01);
  assert.ok(Math.max(...ys) <= tank.top + tank.h + 0.01);
});
