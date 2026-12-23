/**
 * Client rendering for /tools/species-finder. Builds the result tree with DOM APIs only.
 * Text and URLs are set as textContent and attributes. Never assign innerHTML.
 */

import { difficultyLabel, livePreviewText, rhRangeText, tempRangeText } from "./species-finder-math.js";

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of [].concat(children)) {
    if (child == null || child === false) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function linkButton(href, label, className) {
  return el("a", { class: className, href }, [label]);
}

function stat(term, value) {
  return el("div", {}, [el("dt", { text: term }), el("dd", { text: value })]);
}

function card(row, index) {
  const s = row.species;
  const links = [
    linkButton(`/profiles/${s.id}`, `${s.name} profile`, "button"),
    linkButton(`/tools/grow-timeline?species=${s.id}`, "Grow timeline", "button secondary"),
  ];
  if (s.hasSubstrate) links.push(linkButton("/tools/substrate-calculator", "Substrate calculator", "button secondary"));
  const kicker = index === 0 ? el("p", { class: "finder-kicker", text: "#1 Best match" }) : null;
  const also = row.alsoAs?.length ? el("p", { class: "muted finder-alias", text: `Also sold as ${row.alsoAs.join(", ")}.` }) : null;
  const vibe = s.summary ? el("p", { class: "finder-vibe", text: s.summary }) : null;
  return el("article", { class: "finder-card card" }, [
    el("div", { class: "finder-card-top" }, [kicker, el("p", { class: "finder-fit", text: row.fit })]),
    el("h3", { text: s.name }),
    el("p", { class: "muted", text: s.latin }),
    also,
    el("p", { class: "finder-why", text: row.why }),
    vibe,
    el("dl", { class: "tool-stats finder-stats" }, [
      stat("Days to harvest", String(s.days)),
      stat("Fruiting temp", tempRangeText(s.fruitMinC, s.fruitMaxC)),
      stat("Humidity", rhRangeText(s.fruitRhMin, s.fruitRhMax)),
      stat("Difficulty", difficultyLabel(s.difficulty)),
    ]),
    el("p", { class: "finder-links" }, links),
  ]);
}

function rankTable(ranked) {
  const wrap = el("div", { class: "table-wrap" });
  const table = el("table", { class: "finder-rank-table" });
  table.append(
    el("caption", { text: "All public culinary species, ranked for these choices" }),
    el("thead", {}, [
      el("tr", {}, [
        el("th", { scope: "col", text: "Mushroom" }),
        el("th", { scope: "col", text: "Days" }),
        el("th", { scope: "col", text: "Fit" }),
        el("th", { scope: "col", text: "Why it fits" }),
      ]),
    ])
  );
  const body = el("tbody");
  for (const row of ranked) {
    const tr = el("tr");
    const th = el("th", { scope: "row" });
    th.append(el("a", { href: `/profiles/${row.species.id}` }, [row.species.name]));
    tr.append(th, el("td", { text: String(row.species.days) }), el("td", { text: row.fit }), el("td", { text: row.why }));
    body.append(tr);
  }
  table.append(body);
  wrap.append(table);
  return wrap;
}

export function updateLivePreview(ranked) {
  const live = document.getElementById("sf-live");
  if (live) live.textContent = livePreviewText(ranked);
}

/** Replace the result node contents with ranked cards and the full list. */
export function mountFinderResult(root, ranked) {
  const top = ranked.top || ranked.ranked.slice(0, 3);
  const rest = ranked.ranked;
  const matchN = ranked.matches ?? rest.length;
  const cards = el("div", { class: "finder-cards" }, top.map((row, i) => card(row, i)));
  const all = el("details", { class: "finder-all" }, [
    el("summary", { text: `Browse all ${rest.length} ranked species` }),
    rankTable(rest),
  ]);
  const summary = el("p", { class: "tool-summary" });
  const strong = el("strong", { text: `${top.length} top picks` });
  summary.append(strong, document.createTextNode(` · ${matchN} of ${rest.length} fit this room.`));
  root.replaceChildren(summary, cards, all);
  updateLivePreview(ranked);
}
