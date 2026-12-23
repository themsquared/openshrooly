/**
 * Client rendering for /tools/yield-calculator. Builds the result tree with DOM APIs only.
 * Text and URLs are set as textContent and attributes. Never assign innerHTML.
 */

import {
  formatGrams,
  formatMoney,
  formatOz,
  formatRangeLb,
  livePreviewText,
} from "./yield-calculator-math.js";

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "hidden") node.hidden = Boolean(value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of [].concat(children)) {
    if (child == null || child === false) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function stat(term, value, hint) {
  const kids = [el("dt", { text: term }), el("dd", { text: value })];
  if (hint) kids.push(el("p", { class: "muted yield-stat-hint", text: hint }));
  return el("div", {}, kids);
}

function rangeLine(lowLb, highLb, unit, extra) {
  const mass = formatRangeLb(lowLb, highLb, unit);
  return extra ? `${mass} (${extra})` : mass;
}

function flushCard(flush, unit) {
  const fresh = rangeLine(flush.freshLowLb, flush.freshHighLb, unit, `${formatGrams(flush.freshLowG)} to ${formatGrams(flush.freshHighG)}`);
  const dried = `${formatOz(flush.driedLowOz)} to ${formatOz(flush.driedHighOz)} dry (${formatGrams(flush.driedLowG)} to ${formatGrams(flush.driedHighG)})`;
  return el("article", { class: "yield-flush card" }, [
    el("div", { class: "yield-flush-top" }, [
      el("h3", { text: flush.name }),
      el("p", { class: "muted", text: `About ${flush.shareLabel} of the crop` }),
    ]),
    el("div", { class: "yield-flush-track", role: "img", "aria-label": `${flush.name} share ${flush.barPct} percent` }, [
      el("span", { class: "yield-flush-bar", style: `width: ${flush.barPct}%` }),
    ]),
    el("p", { class: "yield-flush-fresh", text: fresh }),
    el("p", { class: "muted", text: dried }),
  ]);
}

function nextLinks(result) {
  const s = result.species;
  const links = [
    el("a", { class: "button", href: `/profiles/${s.id}` }, [`${s.name} profile`]),
    el("a", { class: "button secondary", href: `/tools/grow-timeline?species=${s.id}` }, ["Grow timeline"]),
    el("a", { class: "button secondary", href: "/tools/substrate-calculator" }, ["Substrate calculator"]),
  ];
  return el("p", { class: "finder-links yield-links" }, links);
}

export function updateLivePreview(result) {
  const live = document.getElementById("yc-live");
  if (live) live.textContent = livePreviewText(result);
}

function flushTable(result) {
  const wrap = el("div", { class: "table-wrap tool-desktop" });
  const table = el("table", { class: "conditions-table tool-table yield-flush-table" });
  table.append(
    el("caption", { text: `${result.species.name} flush breakdown` }),
    el("thead", {}, [
      el("tr", {}, [
        el("th", { scope: "col", text: "Flush" }),
        el("th", { scope: "col", text: "Share" }),
        el("th", { scope: "col", text: "Fresh" }),
        el("th", { scope: "col", text: "Dried" }),
      ]),
    ])
  );
  const body = el("tbody");
  const unit = result.inputs.unit;
  for (const flush of result.flushes) {
    const tr = el("tr");
    tr.append(
      el("th", { scope: "row", text: flush.name }),
      el("td", { text: flush.shareLabel }),
      el("td", { text: `${formatRangeLb(flush.freshLowLb, flush.freshHighLb, unit)}, ${formatGrams(flush.freshLowG)} to ${formatGrams(flush.freshHighG)}` }),
      el("td", { text: `${formatOz(flush.driedLowOz)} to ${formatOz(flush.driedHighOz)}, ${formatGrams(flush.driedLowG)} to ${formatGrams(flush.driedHighG)}` })
    );
    body.append(tr);
  }
  table.append(body);
  wrap.append(table);
  return wrap;
}

/** Replace the result node contents with stats, flushes, and next-step links. */
export function mountYieldResult(root, result) {
  const unit = result.inputs.unit;
  const fresh = `${formatRangeLb(result.fresh.lowLb, result.fresh.highLb, unit)} (${formatGrams(result.fresh.lowG)} to ${formatGrams(result.fresh.highG)})`;
  const dried = `${formatOz(result.dried.lowOz)} to ${formatOz(result.dried.highOz)} (${formatGrams(result.dried.lowG)} to ${formatGrams(result.dried.highG)})`;
  const be = `${Math.round(result.be.low)} to ${Math.round(result.be.high)}%`;
  const value = `${formatMoney(result.value.low)} to ${formatMoney(result.value.high)}`;
  const summary = el("p", { class: "tool-summary" });
  summary.append(
    el("strong", { text: `${result.species.name}: ${formatRangeLb(result.fresh.lowLb, result.fresh.highLb, unit)} fresh over 3 flushes.` }),
    document.createTextNode(` Dried, about ${formatOz(result.dried.lowOz)} to ${formatOz(result.dried.highOz)} at a ${result.dried.ratio} to 1 fresh-to-dry ratio.`)
  );
  const stats = el("dl", { class: "tool-stats finder-stats yield-stats" }, [
    stat("Total fresh harvest", fresh),
    stat("Total dried harvest", dried, `About ${result.dried.ratio} to 1 fresh to dry`),
    stat("Biological efficiency", be, "On dry substrate, after setup"),
    stat("Grocery value saved", value, `Estimate, US specialty $${result.value.retailLow} to $${result.value.retailHigh} / lb`),
  ]);
  const flushes = el("div", { class: "yield-flushes" }, result.flushes.map((f) => flushCard(f, unit)));
  const tip = el("p", { class: "yield-dry-tip", text: result.dryingTip });
  const beLine = el("p", { class: "muted yield-be-explain", text: result.beExplain });
  const note = result.note ? el("p", { class: "muted", text: result.note }) : null;
  const setup = el("p", { class: "muted", text: `${result.setup.label}. ${result.setup.hint}` });
  // Skip empty nodes: replaceChildren() would turn a null note into the text "null".
  root.replaceChildren(...[summary, stats, el("h3", { class: "yield-flush-heading", text: "Flush by flush" }), flushes, flushTable(result), tip, beLine, note, setup, nextLinks(result)].filter(Boolean));
  updateLivePreview(result);
}
