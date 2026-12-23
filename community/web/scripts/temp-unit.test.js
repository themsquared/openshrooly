import test from "node:test";
import assert from "node:assert/strict";
import { applyTemps, bindTempUnitToggle, cToF, defaultTempUnit, formatTemp, formatTempValue, fromDisplayTemp, fToC, setTempUnit, tempDisplayField, tempUnit, toDisplayTemp, UNIT_KEY } from "../public/js/temp-unit.js";

test("default is F for a US locale, C otherwise", () => {
  assert.equal(defaultTempUnit("en-US"), "F");
  assert.equal(defaultTempUnit("en-us"), "F");
  assert.equal(defaultTempUnit("en_US"), "F");
  assert.equal(defaultTempUnit("en-GB"), "C");
  assert.equal(defaultTempUnit("de-DE"), "C");
  assert.equal(defaultTempUnit(""), "C");
});

test("C to F and back lands on the same whole Fahrenheit degree", () => {
  for (let f = 32; f <= 104; f += 1) {
    const c = fToC(f);
    assert.equal(Math.round(cToF(c)), f, `${f} F`);
    assert.equal(Number(formatTempValue(c, "F")), f);
    assert.equal(Math.round(cToF(fromDisplayTemp(f, "F"))), f);
  }
});

test("a Celsius slider step comes back as the same tenth", () => {
  for (const c of [0, 16, 16.5, 21.2, 24, 40]) {
    assert.equal(fromDisplayTemp(c, "C"), c);
    assert.equal(toDisplayTemp(fromDisplayTemp(formatTempValue(c, "C"), "C"), "C"), c);
  }
});

test("24 C is 75 F on the slider, and writing 75 F stores 23.9 C", () => {
  assert.equal(Math.round(cToF(24)), 75);
  assert.equal(fromDisplayTemp(75, "F"), 23.9);
  assert.equal(formatTemp(21.19, "F"), "70.1 °F");
  assert.equal(formatTemp(21.19, "C"), "21.2 °C");
  assert.equal(formatTemp(24, "F", { style: "target" }), "75 °F");
});

test("the F slider is whole degrees from 32 to 104", () => {
  assert.deepEqual(tempDisplayField("F"), { min: 32, max: 104, step: 1, unit: "°F" });
  assert.deepEqual(tempDisplayField("C"), { min: 0, max: 40, step: 0.1, unit: "°C" });
});

test("setTempUnit persists F and C on the shared key", () => {
  const store = {};
  globalThis.localStorage = {
    getItem: (k) => (Object.hasOwn(store, k) ? store[k] : null),
    setItem: (k, v) => {
      store[k] = String(v);
    },
  };
  setTempUnit("F");
  assert.equal(tempUnit(), "F");
  assert.equal(store["sl-temp-unit"], "F");
  setTempUnit("C");
  assert.equal(tempUnit(), "C");
  delete globalThis.localStorage;
});

function fakeTempRoot(celsius, startText) {
  const temp = {
    getAttribute: (k) => (k === "data-temp-c" ? String(celsius) : k === "data-temp-style" ? null : null),
    textContent: startText,
  };
  const pressed = {};
  const button = (unit) => ({
    getAttribute: (k) => (k === "data-temp-unit" ? unit : null),
    setAttribute: (k, v) => {
      pressed[unit] = { [k]: v };
    },
    pressed,
  });
  const fBtn = button("F");
  const cBtn = button("C");
  return {
    root: {
      querySelectorAll(sel) {
        if (sel === "[data-temp-c]") return [temp];
        if (sel === "[data-temp-unit]") return [fBtn, cBtn];
        return [];
      },
    },
    temp,
    pressed,
  };
}

test("applyTemps rewrites every data-temp-c node for F and C with no reload", () => {
  const { root, temp, pressed } = fakeTempRoot(17, "17 °C (63 °F)");
  applyTemps(root, "F");
  assert.equal(temp.textContent, "63 °F");
  assert.equal(pressed.F["aria-pressed"], "true");
  assert.equal(pressed.C["aria-pressed"], "false");
  applyTemps(root, "C");
  assert.equal(temp.textContent, "17 °C");
  assert.equal(pressed.F["aria-pressed"], "false");
  assert.equal(pressed.C["aria-pressed"], "true");
});

test("bindTempUnitToggle paints from localStorage and updates on click", () => {
  const store = { [UNIT_KEY]: "C" };
  globalThis.localStorage = {
    getItem: (k) => (Object.hasOwn(store, k) ? store[k] : null),
    setItem: (k, v) => {
      store[k] = String(v);
    },
  };
  const { root, temp, pressed } = fakeTempRoot(24, "24 °C (75 °F)");
  const listeners = [];
  root.addEventListener = (type, fn) => listeners.push([type, fn]);
  root.contains = () => true;
  const winListeners = [];
  const prev = globalThis.addEventListener;
  globalThis.addEventListener = (type, fn) => winListeners.push([type, fn]);
  try {
    bindTempUnitToggle(root);
    assert.equal(temp.textContent, "24 °C");
    assert.equal(pressed.C["aria-pressed"], "true");
    const click = listeners.find(([type]) => type === "click")[1];
    click({ target: { closest: () => ({ getAttribute: (k) => (k === "data-temp-unit" ? "F" : null) }) } });
    assert.equal(store[UNIT_KEY], "F");
    const paint = winListeners.find(([type]) => type === "sl-temp-unit")[1];
    paint();
    assert.equal(temp.textContent, "75 °F");
    assert.equal(pressed.F["aria-pressed"], "true");
  } finally {
    globalThis.addEventListener = prev;
    delete globalThis.localStorage;
  }
});
