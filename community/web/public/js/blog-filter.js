/** /blog index filters. Category pills work with no JS via radio + :has(). Search needs this script. */

export const BLOG_CATEGORY_ORDER = [
  "Troubleshooting",
  "Cooking and harvest",
  "Grow guide",
  "Chamber builds",
  "Substrates",
  "Species comparisons",
  "Seasonal",
  "Off-menu research",
];

export function categorySlug(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function blogCategories(posts = []) {
  const counts = new Map();
  for (const p of posts) {
    const cat = String(p?.category || "").trim();
    if (!cat) continue;
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }
  const known = BLOG_CATEGORY_ORDER.filter((c) => counts.has(c));
  const rest = [...counts.keys()].filter((c) => !BLOG_CATEGORY_ORDER.includes(c)).sort((a, b) => a.localeCompare(b, "en"));
  return [...known, ...rest];
}

export function searchBlob(post) {
  return [post?.h1, post?.title, post?.description, post?.category, post?.slug, ...(post?.species || [])]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function matchesBlogItem(item, { category = "", query = "" } = {}) {
  if (category && item.category !== category) return false;
  const q = String(query || "")
    .trim()
    .toLowerCase();
  if (!q) return true;
  return String(item.search || "").includes(q);
}

export function applyBlogFilters(root, { category = "", query = "" } = {}) {
  const items = [...(root?.querySelectorAll(".blog-item") || [])];
  let shown = 0;
  for (const el of items) {
    const ok = matchesBlogItem({ category: el.dataset.category || "", search: el.dataset.search || "" }, { category, query });
    el.hidden = !ok;
    if (ok) shown += 1;
  }
  const empty = root?.querySelector("[data-blog-empty]");
  if (empty) empty.hidden = shown > 0;
  const status = root?.querySelector("[data-blog-status]");
  if (status) {
    const filtering = Boolean(category || String(query || "").trim());
    status.hidden = !filtering;
    status.textContent = filtering ? (shown === 1 ? "1 post" : `${shown} posts`) : "";
  }
  return shown;
}

function readState(root) {
  const cat = root.querySelector(".blog-cat-input:checked")?.value || "";
  const query = root.querySelector("[data-blog-q]")?.value || "";
  return { category: cat, query };
}

function writeUrl({ category, query }) {
  if (typeof location === "undefined" || typeof history === "undefined") return;
  const url = new URL(location.href);
  if (category) url.searchParams.set("topic", categorySlug(category));
  else url.searchParams.delete("topic");
  const q = String(query || "").trim();
  if (q) url.searchParams.set("q", q);
  else url.searchParams.delete("q");
  const next = `${url.pathname}${url.search}${url.hash}`;
  if (`${location.pathname}${location.search}${location.hash}` !== next) history.replaceState({}, "", next);
}

export function resetBlogFilters(root) {
  if (!root) return 0;
  const all = root.querySelector("#blog-cat-all");
  if (all) all.checked = true;
  const input = root.querySelector("[data-blog-q]");
  if (input) input.value = "";
  const shown = applyBlogFilters(root, { category: "", query: "" });
  writeUrl({ category: "", query: "" });
  return shown;
}

export function bindBlogFilters(root = document.querySelector(".blog-index")) {
  if (!root || root.dataset.blogFilterBound === "1") return;
  const form = root.querySelector("[data-blog-search]");
  const input = root.querySelector("[data-blog-q]");
  if (!form && !root.querySelector(".blog-cat-input")) return;
  root.dataset.blogFilterBound = "1";

  const slugs = new Map([...root.querySelectorAll(".blog-cat-input")].map((el) => [categorySlug(el.value), el]));
  const params = new URLSearchParams(location.search);
  const wanted = params.get("topic") || "";
  const q = params.get("q") || "";
  if (wanted && slugs.has(wanted)) slugs.get(wanted).checked = true;
  if (input && q) input.value = q;

  const apply = () => {
    const state = readState(root);
    applyBlogFilters(root, state);
    writeUrl(state);
  };

  root.addEventListener("change", (ev) => {
    if (ev.target?.classList?.contains("blog-cat-input")) apply();
  });
  input?.addEventListener("input", apply);
  form?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    apply();
  });
  root.querySelector("[data-blog-reset]")?.addEventListener("click", (ev) => {
    ev.preventDefault();
    resetBlogFilters(root);
  });
  apply();
}
