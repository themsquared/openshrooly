import test from "node:test";
import assert from "node:assert/strict";
import { applyBlogFilters, blogCategories, categorySlug, matchesBlogItem, resetBlogFilters, searchBlob } from "../public/js/blog-filter.js";

test("category slugs are URL-safe and stable", () => {
  assert.equal(categorySlug("Troubleshooting"), "troubleshooting");
  assert.equal(categorySlug("Cooking and harvest"), "cooking-and-harvest");
  assert.equal(categorySlug("Off-menu research"), "off-menu-research");
  assert.equal(categorySlug("Grow guide"), "grow-guide");
});

test("blog categories follow the phone-first order, then any extras", () => {
  const cats = blogCategories([
    { category: "Seasonal" },
    { category: "Troubleshooting" },
    { category: "Grow guide" },
    { category: "Notes" },
    { category: "Troubleshooting" },
  ]);
  assert.deepEqual(cats, ["Troubleshooting", "Grow guide", "Seasonal", "Notes"]);
});

test("search matches title, category and slug, not HTML", () => {
  const item = {
    category: "Troubleshooting",
    search: searchBlob({ h1: "Yellow liquid on mycelium", description: "Metabolites or bacteria", category: "Troubleshooting", slug: "yellow-liquid-on-mycelium" }),
  };
  assert.equal(matchesBlogItem(item, { category: "Troubleshooting", query: "metabolites" }), true);
  assert.equal(matchesBlogItem(item, { category: "Grow guide", query: "metabolites" }), false);
  assert.equal(matchesBlogItem(item, { query: "<script>" }), false);
  assert.equal(matchesBlogItem(item, { query: "  YELLOW  " }), true);
});

test("applyBlogFilters hides cards with the hidden attribute and never writes HTML", () => {
  const root = {
    nodes: [],
    querySelectorAll(sel) {
      if (sel === ".blog-item") return this.nodes.filter((n) => n.className === "blog-item");
      return [];
    },
    querySelector(sel) {
      return this.nodes.find((n) => n.sel === sel) || null;
    },
  };
  const a = { className: "blog-item", dataset: { category: "Troubleshooting", search: "gnats flies" }, hidden: false };
  const b = { className: "blog-item", dataset: { category: "Grow guide", search: "oyster kit" }, hidden: false };
  const empty = { sel: "[data-blog-empty]", hidden: true };
  const status = { sel: "[data-blog-status]", hidden: true, textContent: "" };
  root.nodes = [a, b, empty, status];
  assert.equal(applyBlogFilters(root, { category: "Troubleshooting", query: "gnats" }), 1);
  assert.equal(a.hidden, false);
  assert.equal(b.hidden, true);
  assert.equal(empty.hidden, true);
  assert.equal(status.hidden, false);
  assert.equal(status.textContent, "1 post");
  assert.equal(applyBlogFilters(root, { query: "nope" }), 0);
  assert.equal(empty.hidden, false);
});

test("resetBlogFilters clears search and category back to All", () => {
  const all = { id: "blog-cat-all", checked: false };
  const input = { sel: "[data-blog-q]", value: "zzzznotamushroom" };
  const item = { className: "blog-item", dataset: { category: "Troubleshooting", search: "gnats" }, hidden: true };
  const empty = { sel: "[data-blog-empty]", hidden: false };
  const status = { sel: "[data-blog-status]", hidden: false, textContent: "0 posts" };
  const root = {
    nodes: [item, empty, status],
    querySelectorAll(sel) {
      if (sel === ".blog-item") return this.nodes.filter((n) => n.className === "blog-item");
      return [];
    },
    querySelector(sel) {
      if (sel === "#blog-cat-all") return all;
      if (sel === "[data-blog-q]") return input;
      return this.nodes.find((n) => n.sel === sel) || null;
    },
  };
  assert.equal(resetBlogFilters(root), 1);
  assert.equal(all.checked, true);
  assert.equal(input.value, "");
  assert.equal(item.hidden, false);
  assert.equal(empty.hidden, true);
  assert.equal(status.hidden, true);
});
