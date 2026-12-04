// /coach in headless Chrome at phone size against the real API handlers: the holiday offer line shows near the
// price while the offer runs and is gone after its end date. Run: node scripts/coach-offer-render.e2e.mjs [--shots dir].
// Skips (exit 0) with no Chrome.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(here, "../public");
const API = path.join(here, "../../api");
const CHROME = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => fs.existsSync(p));
if (!CHROME) {
  console.log("coach offer render: skipped (no Chrome)");
  process.exit(0);
}
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const { default: puppeteer } = await import("puppeteer-core");
const { handleRequest } = await import(`${API}/src/handlers.js`);
const { testEnv } = await import(`${API}/test/helpers.js`);

function serve(ctx) {
  const api = http.createServer(async (req, res) => {
    const cors = { "access-control-allow-origin": req.headers.origin || "*", "access-control-allow-headers": "authorization,content-type", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-credentials": "true" };
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      return res.end();
    }
    const out = await handleRequest(new Request(`http://127.0.0.1${req.url}`, { method: req.method, headers: req.headers }), ctx);
    const h = {};
    out.headers.forEach((v, k) => (h[k] = v));
    res.writeHead(out.status, { ...h, ...cors });
    res.end(Buffer.from(await out.arrayBuffer()));
  });
  const web = http.createServer((req, res) => {
    const url = req.url.split("?")[0];
    if (url === "/js/config.js") {
      res.writeHead(200, { "content-type": "application/javascript" });
      return res.end(`window.SHROOM_LABS = { siteName: "Shroom Labs", apiBase: "http://127.0.0.1:${api.address().port}", mediaBase: "", deviceClaiming: true };`);
    }
    let p = path.join(WEB, url);
    if (fs.existsSync(p + ".html")) p += ".html";
    if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) {
      res.writeHead(404);
      return res.end();
    }
    const type = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".json": "application/json" }[path.extname(p)] || "application/octet-stream";
    res.writeHead(200, { "content-type": type });
    res.end(fs.readFileSync(p));
  });
  return new Promise((resolve) => api.listen(0, "127.0.0.1", () => web.listen(0, "127.0.0.1", () => resolve({ api, web, webPort: web.address().port }))));
}

const browser = await puppeteer.launch({ executablePath: CHROME, args: ["--no-sandbox"], headless: true });
let failures = 0;
const realNow = Date.now;

async function scenario(name, now, check) {
  Date.now = () => now;
  const ctx = testEnv({ COACH_PUBLIC: "1", COACH_AUTOPILOT_ENABLED: "1", STRIPE_SECRET_KEY: "sk_test_fake_not_real", STRIPE_PRICE_MONTHLY: "price_m", STRIPE_PRICE_YEARLY: "price_y", DEV_STUBS: "" });
  const srv = await serve(ctx);
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 390, height: 1200, deviceScaleFactor: 2, isMobile: true });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${srv.webPort}/coach`, { waitUntil: "networkidle2" });
    await new Promise((r) => setTimeout(r, 800));
    const info = await page.evaluate(() => {
      const box = document.querySelector("#coach-offer");
      const rect = box?.getBoundingClientRect();
      const plans = document.querySelector("#coach-plans")?.getBoundingClientRect();
      return {
        hidden: !box || box.classList.contains("hidden") || rect.height === 0,
        line: document.querySelector("#coach-offer .coach-offer-line")?.innerText || "",
        detail: document.querySelector("#coach-offer .coach-offer-detail")?.innerText || "",
        aboveButton: Boolean(rect && plans && rect.bottom <= plans.top + 1),
        fits: document.documentElement.scrollWidth <= window.innerWidth + 1,
        monthly: document.querySelector(".coach-plan-price")?.innerText || "",
        button: document.querySelector("#subscribe")?.innerText || "",
      };
    });
    if (shots) await page.screenshot({ path: path.join(shots, `${name.replace(/\W+/g, "-")}.png`), fullPage: true });
    check(info);
    assert.deepEqual(errors, [], "page errors");
    console.log(`ok - ${name}`);
  } catch (err) {
    failures += 1;
    console.log(`FAIL - ${name}: ${err.message}`);
  } finally {
    await page.close();
    srv.api.close();
    srv.web.close();
    Date.now = realNow;
  }
}

await scenario("offer shows near the price on a phone while it runs", Date.parse("2026-12-10T12:00:00-08:00"), (i) => {
  assert.equal(i.hidden, false);
  assert.equal(i.line, "Holiday: 25% off with HOLIDAY25, ends Dec 31");
  assert.match(i.detail, /first 3 months/);
  assert.equal(i.aboveButton, true, "sits above the plan list, near the price");
  assert.equal(i.fits, true, "no sideways scroll at 390px");
  assert.match(i.monthly, /\$4\.99/, "base price unchanged");
});
await scenario("offer is gone after Dec 31 11:59 PM PT", Date.parse("2027-01-01T00:00:00-08:00"), (i) => {
  assert.equal(i.hidden, true);
  assert.equal(i.line, "");
  assert.match(i.monthly, /\$4\.99/);
});
await browser.close();
if (failures) process.exit(1);
console.log("coach offer render: all passing");
