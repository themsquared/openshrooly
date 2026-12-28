import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { inflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = join(root, "public");
const CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome-stable";
const PORT = 8893;

function pngRgba(buf) {
  let o = 8;
  let w = 0;
  let h = 0;
  let colorType = 0;
  const idats = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o);
    o += 4;
    const type = buf.toString("latin1", o, o + 4);
    o += 4;
    const data = buf.subarray(o, o + len);
    o += len + 4;
    if (type === "IHDR") {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === "IDAT") idats.push(data);
    else if (type === "IEND") break;
  }
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const stride = w * bpp;
  const raw = inflateSync(Buffer.concat(idats));
  const out = Buffer.alloc(h * stride);
  let src = 0;
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[src++];
    const row = raw.subarray(src, src + stride);
    src += stride;
    const dest = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? dest[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      const v = row[x];
      let p = v;
      if (filter === 1) p = v + a;
      else if (filter === 2) p = v + b;
      else if (filter === 3) p = v + ((a + b) >> 1);
      else if (filter === 4) {
        const p0 = a + b - c;
        const pa = Math.abs(p0 - a);
        const pb = Math.abs(p0 - b);
        const pc = Math.abs(p0 - c);
        p = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      dest[x] = p & 255;
    }
    prev = Buffer.from(dest);
  }
  return { w, h, bpp, data: out };
}

function inkCount(buf) {
  const png = pngRgba(buf);
  let ink = 0;
  for (let i = 0; i < png.data.length; i += png.bpp) {
    if (png.data[i] > 80) ink += 1;
  }
  return { ...png, ink };
}

async function withServer(fn) {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--directory", publicDir], {
    stdio: "ignore",
  });
  try {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await fn();
  } finally {
    server.kill();
  }
}

test("Shroom Labs Digits renders 0-9 at 400 and 700 with tabular-nums", async () => {
  const require = createRequire(import.meta.url);
  let puppeteer;
  try {
    puppeteer = require("puppeteer-core");
  } catch {
    assert.fail("puppeteer-core is required for the digit font check");
  }
  await withServer(async () => {
    const browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: "new",
      args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars"],
    });
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 640, height: 240, deviceScaleFactor: 2 });
      await page.setContent(
        `<!doctype html>
<style>
@font-face { font-family: "Shroom Labs Digits"; src: url("http://127.0.0.1:${PORT}/fonts/sl-digits-400.woff2") format("woff2"); font-weight: 400; unicode-range: U+0030-0039; }
@font-face { font-family: "Shroom Labs Digits"; src: url("http://127.0.0.1:${PORT}/fonts/sl-digits-700.woff2") format("woff2"); font-weight: 700; unicode-range: U+0030-0039; }
html, body { margin: 0; background: #000; color: #fff; }
.row { font-family: "Shroom Labs Digits", sans-serif; font-variant-numeric: tabular-nums; font-size: 72px; line-height: 1; padding: 8px; }
.w400 { font-weight: 400; }
.w700 { font-weight: 700; }
.d { display: inline-block; width: 52px; text-align: center; }
</style>
<div class="row w400" id="r400">${"0123456789"
          .split("")
          .map((d) => `<span class="d" data-d="${d}">${d}</span>`)
          .join("")}</div>
<div class="row w700" id="r700">${"0123456789"
          .split("")
          .map((d) => `<span class="d" data-d="${d}">${d}</span>`)
          .join("")}</div>`,
        { waitUntil: "networkidle0" }
      );
      await page.evaluate(() => document.fonts.ready);
      await new Promise((resolve) => setTimeout(resolve, 250));
      const misses = [];
      for (const weight of [400, 700]) {
        for (const d of "0123456789") {
          const el = await page.$(`#r${weight} [data-d="${d}"]`);
          const png = await el.screenshot();
          const stats = inkCount(png);
          if (stats.ink < 40) misses.push(`${weight}:${d}:ink=${stats.ink}`);
        }
      }
      assert.deepEqual(misses, [], `blank digits: ${misses.join(", ")}`);
    } finally {
      await browser.close();
    }
  });
});

test("fresh air planner fan cycle keeps a visible 0 in 40 s every 10 min", async () => {
  const require = createRequire(import.meta.url);
  const puppeteer = require("puppeteer-core");
  await withServer(async () => {
    const browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: "new",
      args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars"],
    });
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
      await page.goto(`http://127.0.0.1:${PORT}/tools/fresh-air-planner.html`, { waitUntil: "networkidle0", timeout: 20000 });
      await page.evaluate(() => document.fonts.ready);
      const texts = await page.$$eval(".tool-stats dd", (els) => els.map((e) => e.textContent));
      assert.ok(
        texts.some((t) => /40\s*s every\s*10\s*min/.test(t)),
        `fan cycle missing 0s: ${texts.join(" | ")}`
      );
      const handle = await page.evaluateHandle(() =>
        [...document.querySelectorAll(".tool-stats dd")].find((e) => /40/.test(e.textContent) && /10/.test(e.textContent))
      );
      const el = handle.asElement();
      assert.ok(el, "profile fan cycle dd not found");
      const stats = inkCount(await el.screenshot());
      assert.ok(stats.ink > 80, `fan cycle 0 is blank (ink=${stats.ink})`);
    } finally {
      await browser.close();
    }
  });
});
