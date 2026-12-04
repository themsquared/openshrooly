// Phone-size chart: a full tank (102-110%, the Thing One case) must stay in the Water panel
// in C and F, across 6h, 24h and 7d. Water is never drawn in the Temperature panel.
// Run: node scripts/water-chart-render.e2e.mjs [--shots dir]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(here, "../public");
const CHROME = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => fs.existsSync(p));
if (!CHROME) {
  console.log("water chart render: skipped (no Chrome)");
  process.exit(0);
}
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const { default: puppeteer } = await import("puppeteer-core");

function history(hours, { waterLo = 102.7, waterHi = 110 } = {}) {
  const step = hours > 24 ? 60 : 15;
  const n = Math.round((hours * 60) / step);
  const t1 = Date.parse("2026-12-04T17:00:00Z");
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = t1 - (n - 1 - i) * step * 60000;
    const k = n === 1 ? 1 : i / (n - 1);
    pts.push({
      at: new Date(t).toISOString(),
      temperature: 21.1,
      temperature_setpoint: 25,
      humidity: 79.6,
      humidity_setpoint: 92,
      fan_speed: 10,
      water_level: waterLo + (waterHi - waterLo) * k,
    });
  }
  return pts;
}

const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/css/style.css">
</head><body style="margin:0;background:#07110e;padding:12px">
<div id="reading-chart"></div>
<script type="module">
import { mountReadingChart } from "/js/reading-chart.js";
import { setTempUnit } from "/js/temp-unit.js";
window.mountReadingChart = mountReadingChart;
window.setTempUnit = setTempUnit;
window.__ready = true;
</script>
</body></html>`;

const mime = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const server = http.createServer((req, res) => {
  if (req.url === "/" || req.url === "/chart") {
    res.writeHead(200, { "content-type": "text/html" });
    return res.end(html);
  }
  const file = path.join(WEB, req.url.split("?")[0]);
  if (!file.startsWith(WEB) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404);
    return res.end("no");
  }
  res.writeHead(200, { "content-type": mime[path.extname(file)] || "application/octet-stream" });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const browser = await puppeteer.launch({
  executablePath: CHROME,
  args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars"],
  headless: "new",
});

async function measure(page) {
  return page.evaluate(() => {
    const svg = document.querySelector(".rc-svg");
    const legend = document.querySelector(".rc-legend")?.innerText || "";
    const titles = [...document.querySelectorAll(".rc-pt")].map((t) => t.textContent);
    const tempTitle = [...document.querySelectorAll(".rc-pt")].find((t) => t.textContent.startsWith("Temperature"));
    const waterTitle = [...document.querySelectorAll(".rc-pt")].find((t) => t.textContent.startsWith("Water"));
    const frames = [...document.querySelectorAll(".rc-frame")];
    const frameBox = (el) => {
      if (!el) return null;
      const b = el.getBBox();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    };
    // Title is just above its frame; match by vertical order with frames.
    const waterFrame = waterTitle ? waterTitle.parentNode.querySelector(".rc-frame") : null;
    const tempFrame = tempTitle ? tempTitle.parentNode.querySelector(".rc-frame") : null;
    const waterLine = waterTitle
      ? waterTitle.parentNode.querySelector(".rc-line")
      : null;
    const waterBox = waterLine ? frameBox(waterLine) : null;
    const overflowX = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
    return {
      legend,
      titles,
      tempFrame: frameBox(tempFrame),
      waterFrame: frameBox(waterFrame),
      waterBox,
      overflowX,
      svgH: svg ? Number(svg.getAttribute("height")) : 0,
    };
  });
}

let failed = 0;
async function scene(name, { unit, hours, waterLo, waterHi }) {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 1400, deviceScaleFactor: 2, isMobile: true });
  await page.goto(`http://127.0.0.1:${port}/chart`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => window.__ready);
  const pts = history(hours, { waterLo, waterHi });
  await page.evaluate(
    ({ pts, unit, hours }) => {
      window.setTempUnit(unit);
      const root = document.getElementById("reading-chart");
      root.replaceChildren();
      const chart = window.mountReadingChart(root, { title: "Readings", hours });
      chart.update({
        history: pts,
        events: [{ type: "autopilot", at: pts[Math.floor(pts.length / 2)].at, title: "Autopilot nudged humidity" }],
        range: { hours, until: pts[pts.length - 1].at },
        device: { targets: { temperature_min: 24, temperature_max: 26, humidity_min: 90, humidity_max: 95 } },
      });
    },
    { pts, unit, hours }
  );
  await new Promise((r) => setTimeout(r, 80));
  const info = await measure(page);
  const label = `${name} (${unit}, ${hours}h)`;
  try {
    assert.equal(info.overflowX, false, `${label}: no sideways scroll`);
    assert.ok(info.titles.some((t) => t.startsWith("Temperature")), `${label}: temp panel title`);
    assert.ok(info.titles.some((t) => t.startsWith("Water")), `${label}: water has its own panel`);
    assert.match(info.legend, /Water[\s\S]*Full/, `${label}: legend says Full, got ${JSON.stringify(info.legend)}`);
    assert.doesNotMatch(info.legend, /110%/, `${label}: legend must not say 110%`);
    assert.ok(info.waterFrame && info.tempFrame, `${label}: both frames present`);
    assert.ok(info.waterBox, `${label}: water line is drawn`);
    const wf = info.waterFrame;
    const tf = info.tempFrame;
    const wb = info.waterBox;
    const waterTop = wb.y;
    const waterBot = wb.y + wb.h;
    assert.ok(waterTop >= wf.y - 1.5, `${label}: water line top ${waterTop} is above water frame ${wf.y}`);
    assert.ok(waterBot <= wf.y + wf.h + 1.5, `${label}: water line bottom ${waterBot} leaves the water frame`);
    const overlapsTemp = waterTop < tf.y + tf.h - 1 && waterBot > tf.y + 1;
    assert.equal(overlapsTemp, false, `${label}: water line overlaps temperature frame (water y ${waterTop}-${waterBot}, temp ${tf.y}-${tf.y + tf.h})`);
    if (shots) {
      const file = path.join(shots, `${name.replace(/\\s+/g, "-")}-${unit}-${hours}h.png`);
      await page.screenshot({ path: file, fullPage: true });
    }
    console.log("ok -", label);
  } catch (err) {
    failed += 1;
    if (shots) {
      const file = path.join(shots, `FAIL-${name.replace(/\\s+/g, "-")}-${unit}-${hours}h.png`);
      await page.screenshot({ path: file, fullPage: true }).catch(() => {});
    }
    console.error("FAIL -", label, err.message);
  }
  await page.close();
}

for (const unit of ["C", "F"]) {
  for (const hours of [6, 24, 168]) {
    await scene("full tank stays in the water panel", { unit, hours, waterLo: 102.7, waterHi: 110 });
  }
}
await scene("mid-tank water stays in its panel", { unit: "F", hours: 24, waterLo: 57, waterHi: 110 });

await browser.close();
server.close();
if (failed) {
  console.error(`water chart render: ${failed} failing`);
  process.exit(1);
}
console.log("water chart render: all passing");
