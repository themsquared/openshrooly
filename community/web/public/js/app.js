import { mountReadingChart } from "./reading-chart.js";
import { api, apiBase, capabilities, getToken, isSignedIn, oidcStart, setToken } from "./api.js";
import { speciesArt } from "./species-art.js";
import { HOME_PREVIEW_COUNT, renderProfileCards, sortLibraryProfiles } from "./profile-cards.js";
import { INDEXED_PROFILES } from "./indexed-profiles.js";
import { startHero } from "./hero.js";
import { bindMobileNav, setCoachNav } from "./chrome.js";
import { isOffMenu, packLabel, profileIdFromUrl, PSI_LEGAL_NOTICE, PSI_RESEARCH_NOTICE, PSI_RESOURCE_DISCLAIMER, PSI_RESOURCES, PSI_SPORE_LAW } from "./pack.js";
import { encodePhotoForUpload, fetchAuthedImageUrl, resolveMediaUrl, revokeTrackedBlobUrls } from "./photo-upload.js";
import { queueItemHtml } from "./moderate-queue.js";
import { escapeHtml, renderSafeMarkdown, safeDisplay } from "./safe-markdown.js";
import {
  coachLine,
  coachManagingTargets,
  COACH_MANAGES_NOTE,
  deviceMetaLine,
  chartEmptyText,
  chartReady,
  growLine,
  growingLabels,
  lastSeenLine,
  chamberStatus,
  renderChamberStatus,
  readingWhenLine,
  renderControls,
  renderCommandList,
  resultMessage,
  devicesEmptyHtml,
  growThisHtml,
  growableDevices,
  newRequestId,
  commandPending,
  commandStatusLabel,
  renderDeviceCards,
  renderGauges,
  renderIdentity,
  renderReadonlyNotes,
  speciesLine,
  stageOptionsHtml,
  growPickerListHtml,
  readFavorites,
  toggleFavorite,
  STOP_CONFIRM,
} from "./device-ui.js";
import { deviceAdapter } from "./device-adapters.js";
import { formatTemp, fromDisplayTemp, setTempUnit, tempDisplayField, tempUnit, UNIT_CHANGE } from "./temp-unit.js";
import { collectStageLightIssues, lightOnSummary } from "./profile-schema.js";
import { lightRecipeLine } from "./light-line.js";
import { mountPhotoCheck } from "./coach-photo.js";
import { mountFeed } from "./feed.js";
import { bindShareButtons, shareButtonHtml, shareUrl, signupCtaHtml } from "./share.js";
import { accessText, coachView, NO_DECISIONS, offerText, priceText, renderChamberCards, renderDecisions, renderRecommendations } from "./coach-page.js";
import { deviceOptions, fillHidden, linkedDevices, screenshotProblem } from "./feedback.js";
import { ageText, keepLive, liveCache, loadDeviceList, loadDeviceSnapshot } from "./live.js";
import {
  blockedReason,
  COACH_ITEM,
  detailItem,
  enableProfileAnalytics,
  profileItem,
  reportCancel,
  reportPurchase,
  savePendingCheckout,
  track,
  trackNext,
} from "./track.js";

function cfg() {
  return window.SHROOM_LABS || {};
}

function mediaUrl(key, fallback) {
  if (fallback) return resolveMediaUrl(fallback, apiBase());
  if (!key) return "";
  return resolveMediaUrl(`/api/media/${encodeURIComponent(key)}`, apiBase());
}

function $(sel) {
  return document.querySelector(sel);
}

function params() {
  return new URLSearchParams(location.search);
}

function lightFromForm(form) {
  const num = (...selectors) => {
    for (const sel of selectors) {
      const el = form.elements?.[sel.replace(/^#/, "")] || form.querySelector(sel);
      if (!el || el.value === "") continue;
      const n = Number(el.value);
      if (Number.isFinite(n)) return n;
    }
    return null;
  };
  return {
    sunrise_hour: num("[name=sunrise_hour]", "#detail-sunrise"),
    duration_hours: num("[name=duration_hours]", "#detail-duration"),
    white_percent: num("[name=white_percent]", "#detail-white"),
    red_percent: num("[name=red_percent]", "#detail-red"),
    green_percent: num("[name=green_percent]", "#detail-green"),
    blue_percent: num("[name=blue_percent]", "#detail-blue"),
  };
}

function fillLightInputs(light, fields) {
  if (!light || !fields) return;
  if (fields.sunrise && light.sunrise_hour != null) fields.sunrise.value = light.sunrise_hour;
  if (fields.duration && light.duration_hours != null) fields.duration.value = light.duration_hours;
  if (fields.white && light.white_percent != null) fields.white.value = light.white_percent;
  if (fields.red && light.red_percent != null) fields.red.value = light.red_percent;
  if (fields.green && light.green_percent != null) fields.green.value = light.green_percent;
  if (fields.blue && light.blue_percent != null) fields.blue.value = light.blue_percent;
  if (fields.summary) fields.summary.textContent = lightOnSummary(light.sunrise_hour ?? 8, light.duration_hours ?? 0);
}

function bindLightForm(form, { summary, error, status, send } = {}) {
  if (!form) return;
  const refresh = () => {
    const light = lightFromForm(form);
    if (summary) summary.textContent = lightOnSummary(light.sunrise_hour ?? 8, light.duration_hours ?? 0);
    const issues = collectStageLightIssues(light);
    if (error) {
      error.textContent = issues[0]?.message || "";
      error.classList.toggle("hidden", !issues.length);
    }
    return { light, issues };
  };
  form.addEventListener("input", refresh);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const { light, issues } = refresh();
    if (issues.length) {
      if (status) status.textContent = issues[0].message;
      return;
    }
    try {
      const said = await send(light);
      if (status) status.textContent = typeof said === "string" && said ? said : "Sent.";
    } catch (err) {
      if (status) status.textContent = err.message || String(err);
      if (error) {
        error.textContent = err.message || String(err);
        error.classList.remove("hidden");
      }
    }
  });
  refresh();
}

/** Post sign-in destinations stay on this site: a same-origin path, never a scheme or another host. */
function safeNext(value, fallback = "/account") {
  const next = String(value || "");
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\") || /[\u0000-\u001f]/.test(next)) return fallback;
  return next;
}

/** Grow Coach visibility comes from the server (`grow_coach.available` on /api/me). Hidden by default. */
let coachAvailablePromise = null;
let coachOffMenuPage = false;
function persistTempUnit(unit) {
  if (!isSignedIn()) return;
  api("/api/alerts/prefs", { method: "PUT", jsonBody: { temp_unit: unit === "F" ? "F" : "C" } }).catch(() => {});
}

function applyAccountTempUnit(me) {
  const u = me?.prefs?.temp_unit;
  if (u === "C" || u === "F") {
    if (tempUnit() !== u) setTempUnit(u);
    return;
  }
  persistTempUnit(tempUnit());
}

if (!globalThis.__slTempUnitBound) {
  globalThis.__slTempUnitBound = true;
  globalThis.addEventListener?.(UNIT_CHANGE, (ev) => persistTempUnit(ev.detail));
}

function coachAvailable() {
  if (!isSignedIn()) return Promise.resolve(false);
  coachAvailablePromise ||= api("/api/me")
    .then((me) => {
      applyAccountTempUnit(me);
      return Boolean(me?.grow_coach?.available);
    })
    .catch(() => false);
  return coachAvailablePromise;
}

async function syncCoachLinks() {
  const offMenu = coachOffMenuPage || document.body?.hasAttribute("data-coach-off");
  const show = !offMenu && (await coachAvailable());
  setCoachNav(show);
}

function setCoachOffMenu(off) {
  coachOffMenuPage = Boolean(off);
  syncCoachLinks().catch(() => {});
}

function renderNav() {
  syncCoachLinks().catch(() => {});
  const nav = $("#session-nav");
  if (!nav) return;
  if (isSignedIn()) {
    nav.innerHTML = `<details class="account-menu">
      <summary>Account</summary>
      <div class="account-menu-links">
        <a href="/account">Account</a>
        <a href="/devices">My chambers</a>
        <a href="/fleet" id="nav-fleet" class="hidden">Bulk tools</a>
        <a href="/publish">Build a profile</a>
        <a href="/moderate" id="nav-moderate" class="hidden">Review queue</a>
        <button class="link" id="logout" type="button">Log out</button>
      </div>
    </details>`;
    $("#logout")?.addEventListener("click", async () => {
      try {
        await api("/api/auth/logout", { method: "POST", jsonBody: {} });
      } catch {
        /* still clear local token */
      }
      setToken("");
      location.href = "/";
    });
    capabilities()
      .then((caps) => {
        if (caps.fleet) $("#nav-fleet")?.classList.remove("hidden");
      })
      .catch(() => {});
  } else {
    nav.innerHTML = `<a class="nav-signin button" href="/login">Sign in</a>`;
  }
}

function selectPack(pack, line = "") {
  const url = new URL(location.href);
  url.searchParams.set("pack", pack);
  if (line) url.searchParams.set("line", line);
  else url.searchParams.delete("line");
  url.hash = "library";
  history.pushState({}, "", `${url.pathname}${url.search}${url.hash}`);
  document.getElementById("library")?.scrollIntoView();
  return renderHome();
}

function renderResources(el, resources) {
  if (!el || !resources) return;
  const links = resources.links || PSI_RESOURCES;
  el.hidden = false;
  el.classList.remove("hidden");
  el.innerHTML = `
    <h2 id="microscopy-heading">Microscopy and research resources</h2>
    <p class="muted">${escapeHtml(resources.disclaimer || PSI_RESOURCE_DISCLAIMER)}</p>
    <p>${escapeHtml(resources.spore_law || PSI_SPORE_LAW)}</p>
    <ul>${links
      .map(
        (r) =>
          `<li><a href="${escapeHtml(r.url)}" rel="nofollow noopener" target="_blank">${escapeHtml(r.name)}</a>. ${escapeHtml(r.note)}</li>`
      )
      .join("")}</ul>`;
}

function profileIdFromLocation() {
  return profileIdFromUrl(location.href);
}

async function renderHome() {
  const canvas = $("#mycelium");
  if (canvas && !canvas.dataset.hero) {
    canvas.dataset.hero = "1";
    startHero(canvas);
  }
  const pack = params().get("pack") || "culinary";
  const q = params().get("q") || "";
  const off = pack === "psilocybin";
  const chef = !off && params().get("line") === "chef";
  const packLabel = $("#pack-label");
  if (packLabel) packLabel.textContent = off ? "Off-menu" : "Culinary Profiles";
  $("#legal")?.classList.toggle("hidden", !off);
  $("#q").value = q;
  $("#pack").value = pack;
  $("#pack-culinary")?.classList.toggle("is-on", !off && !chef);
  $("#pack-chef")?.classList.toggle("is-on", chef);
  $("#pack-offmenu")?.classList.toggle("is-on", off);
  $("#pack-culinary")?.setAttribute("aria-pressed", !off && !chef ? "true" : "false");
  $("#pack-chef")?.setAttribute("aria-pressed", chef ? "true" : "false");
  $("#pack-offmenu")?.setAttribute("aria-pressed", off ? "true" : "false");
  $("#chef-intro")?.classList.toggle("hidden", !chef);
  // The off-menu hint is about the off-menu pack. It reads oddly above paid culinary recipes.
  $("#pack-hint")?.classList.toggle("hidden", chef);
  const supplies = $("#supplies");
  if (supplies) supplies.classList.toggle("hidden", off);
  setCoachOffMenu(off);
  setGetStarted();
  const all = await api(`/api/profiles?pack=${encodeURIComponent(pack)}&q=${encodeURIComponent(q)}`);
  // Chef's line is its own filter. Off-menu keeps pack=psilocybin rows. Culinary is free first, A to Z.
  const profiles = chef
    ? sortLibraryProfiles(all, { chefOnly: true })
    : off
      ? sortLibraryProfiles(all, { offMenu: true })
      : sortLibraryProfiles(all);
  // First visit: show a handful of cards and one button for the rest. A search or the Chef's line shows everything.
  const preview = !q && !chef && !off && profiles.length > HOME_PREVIEW_COUNT;
  const cardsEl = $("#cards");
  // Static HTML already has the culinary preview (the LCP image). Keep it until the visitor filters.
  // Only the untouched static culinary preview may stay. After Off-menu, Chef's line, or a search
  // rendered other cards, going back to Culinary must repaint, or the Off-menu cards would stick.
  if (cardsEl && !cardsEl.dataset.libraryView) cardsEl.dataset.libraryView = "culinary";
  const keepStatic =
    Boolean(cardsEl?.querySelector(".profile-card")) && cardsEl.dataset.libraryView === "culinary" && !q && !chef && !off;
  if (!keepStatic) {
    cardsEl.innerHTML = profiles.length
      ? renderProfileCards(preview ? profiles.slice(0, HOME_PREVIEW_COUNT) : profiles)
      : `<div class="empty-library">
        <svg class="empty-mark" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M12 4.6s5.6 5.8 5.6 9.6a5.6 5.6 0 1 1-11.2 0C6.4 10.4 12 4.6 12 4.6z"/></svg>
        <h2>Nothing in this flush</h2>
        <p>No profiles match that search. Try oyster, lion’s mane, or clear the query.</p>
        <a class="button ghost" href="/?pack=${encodeURIComponent(pack)}#library">Clear search</a>
      </div>`;
  }
  cardsEl.dataset.libraryView = off ? "offmenu" : chef ? "chef" : q ? "search" : "culinary";
  // js/ga.js reads the list name for select_item. Off-menu cards carry no item data and the list has no name.
  const cards = cardsEl;
  if (off) delete cards.dataset.slList;
  else cards.dataset.slList = chef ? "chefs_line_filter" : q ? "search" : "library";
  if (chef) {
    cards.dataset.slListName = "Chef's line filter";
    track("view_item_list", { item_list_id: "chefs_line_filter", item_list_name: "Chef's line filter", items: profiles.slice(0, 25).map((p, index) => ({ ...profileItem(p), index })) });
  } else delete cards.dataset.slListName;
  const row = $("#see-all-row");
  const btn = $("#see-all");
  if (row && btn) {
    row.classList.toggle("hidden", !preview);
    btn.textContent = `See all ${profiles.length}`;
    btn.onclick = () => {
      $("#cards").innerHTML = renderProfileCards(profiles);
      row.classList.add("hidden");
    };
  }
}

/** "Get started" goes to install for newcomers, and to their chambers once they have one linked. */
function setGetStarted() {
  const cta = $("#get-started");
  if (!cta || cta.dataset.ready || !isSignedIn()) return;
  cta.dataset.ready = "1";
  loadDeviceList()
    .then((list) => {
      const linked = (list?.devices || []).filter((d) => d.status !== "revoked");
      if (!linked.length) return;
      cta.textContent = "Open my chambers";
      cta.href = "/devices";
    })
    .catch(() => {});
}

/** "Grow this" on a profile page: send the profile to a chamber, starting at day 1. */
async function renderGrowThis(profile) {
  const box = $("#grow-this");
  if (!box) return;
  const next = location.pathname + location.search;
  if (!getToken()) {
    // Culinary profiles get the full sign-up card. Off-menu and community uploads keep the plain sign-in button.
    if (!isOffMenu(profile) && !profile.restricted) {
      box.insertAdjacentHTML("afterend", signupCtaHtml({ next, where: "profile" }));
      return;
    }
    box.innerHTML = growThisHtml({ signedIn: false, next });
    box.classList.remove("hidden");
    return;
  }
  const list = await loadDeviceList();
  box.innerHTML = growThisHtml({ signedIn: true, devices: list?.devices || [], next });
  box.classList.remove("hidden");
  const go = $("#grow-this-go");
  const confirmRow = $("#grow-this-confirm");
  const msg = $("#grow-this-msg");
  if (!go || !confirmRow) return;
  go.addEventListener("click", () => {
    go.classList.add("hidden");
    confirmRow.classList.remove("hidden");
    $("#grow-this-yes")?.focus();
  });
  $("#grow-this-no")?.addEventListener("click", () => {
    confirmRow.classList.add("hidden");
    go.classList.remove("hidden");
  });
  $("#grow-this-yes")?.addEventListener("click", async (ev) => {
    const yes = ev.currentTarget;
    const deviceId = $("#grow-this-device")?.value;
    if (!deviceId) return;
    yes.disabled = true;
    yes.textContent = "Sending...";
    try {
      const applied = await api(`/api/fleet/devices/${encodeURIComponent(deviceId)}/apply`, {
        method: "POST",
        jsonBody: { action: "profile", payload: { request_id: newRequestId(), profile_id: profile.id, new_grow: true } },
      });
      const result = applied.results?.[0];
      if (!result || result.status === "failed") throw new Error(resultMessage(result));
      confirmRow.classList.add("hidden");
      if (!isOffMenu(profile)) track("profile_apply", { item_id: profile.id, item_category: detailItem(profile).item_category, source: "profile" });
      const when = result.status === "queued" ? "The chamber checks in about every 15 minutes, so it lands within 15 minutes, usually sooner." : "Your chamber has it.";
      msg.innerHTML = `Sent. ${when} <a href="/device?id=${encodeURIComponent(deviceId)}">Open the chamber</a>`;
    } catch (err) {
      yes.disabled = false;
      yes.textContent = "Start the grow";
      msg.textContent = err.message;
    }
  });
}

function mountProfilePosts(profileId) {
  const section = $("#grow-posts");
  if (!section) return;
  mountFeed({ root: $("#grow-posts-feed"), api, encodePhoto: encodePhotoForUpload, signedIn: isSignedIn(), profileId, apiBase: apiBase() })
    .then((ok) => section.classList.toggle("hidden", !ok))
    .catch(() => {});
}

async function renderProfile() {
  bindBlobUrlCleanup();
  const id = profileIdFromLocation();
  if (!id) return;
  const data = await api(`/api/profiles/${encodeURIComponent(id)}`);
  const p = data.profile;
  const off = isOffMenu(p);
  // Grow progress photos: culinary only. Off-menu profiles never show or accept posts.
  if (!off && !p.restricted) mountProfilePosts(p.id);
  const label = p.pack_label || packLabel(p.pack);
  // GA on /profile only for public culinary profiles: never Off-menu, never a community upload's page.
  const item = detailItem(p);
  if (!off && (INDEXED_PROFILES.has(p.id) || p.pricing?.kind === "paid")) {
    enableProfileAnalytics();
    track("view_item", { currency: "USD", value: item.price, items: [item] });
  }
  const sale = { items: [item], value: item.price };
  $("#title").textContent = p.name;
  $("#meta").textContent = `${p.species || ""} ${p.strain ? "· " + p.strain : ""} · ${label}`;
  $("#summary").textContent = p.summary || "";
  if (!off && !p.restricted && !$("#share-row")) {
    $("#summary").insertAdjacentHTML("afterend", `<p id="share-row" class="share-row">${shareButtonHtml({ url: shareUrl(`/profile?id=${encodeURIComponent(p.id)}`), title: p.name, type: "profile", itemId: p.id })}</p>`);
    bindShareButtons();
  }
  $("#chips").innerHTML = `<span class="chip">${escapeHtml(label)}</span>`;
  const art = speciesArt(p.species, p.strain, p.name, p.pack, { id: p.id });
  const artEl = $("#art");
  if (artEl) {
    artEl.innerHTML = art;
    artEl.hidden = !art;
  }
  const legal = $("#legal");
  if (legal && (off || p.legal_notice)) {
    if (off) {
      legal.innerHTML = `<p>${escapeHtml(PSI_RESEARCH_NOTICE)}</p><p>${escapeHtml(PSI_LEGAL_NOTICE)}</p>`;
    } else {
      legal.textContent = p.legal_notice;
    }
    legal.classList.remove("hidden");
    legal.classList.add("legal-prominent");
  }
  if (off) {
    $("#affiliates")?.replaceChildren();
    renderResources($("#resources"), data.resources || { links: PSI_RESOURCES });
  }
  setCoachOffMenu(off);
  const caps = await capabilities();
  if (!caps.photos) {
    document.querySelector('input[name="photo"]')?.closest("label")?.classList.add("hidden");
  }
  // Ratings and reports are public even before a paid recipe unlocks, so never leave an empty heading.
  $("#ratings").innerHTML =
    (data.ratings || []).map((r) => `<li>${escapeHtml(r.username)} · ${r.stars}/5 · ${escapeHtml(r.comment || "")}</li>`).join("") ||
    "<li class='muted'>No ratings yet. Grow it and be the first.</li>";
  $("#reports").innerHTML =
    (data.reports || []).map((r) => `<li>${escapeHtml(r.outcome)} · ${escapeHtml(r.notes || "")}</li>`).join("") ||
    "<li class='muted'>No grow reports yet.</li>";
  if (!data.unlocked) {
    $("#locked").classList.remove("hidden");
    const price = `$${(p.pricing.amount_cents / 100).toFixed(2)}`;
    $("#buy").textContent = `Buy for ${price}`;
    if (!caps.payments) {
      const notice = $("#locked")?.querySelector("p");
      if (notice) notice.textContent = `Paid recipe, ${price}. Checkout opens soon.`;
      $("#buy")?.classList.add("hidden");
      return;
    }
    const notice = $("#locked")?.querySelector("p");
    const result = checkoutResult();
    if (result === "success") {
      if (notice) notice.textContent = "Payment received. Unlocking your recipe...";
      $("#buy")?.classList.add("hidden");
      waitForUnlock(() => api(`/api/profiles/${id}`).then((d) => d.unlocked), notice, {
        onConfirmed: () => reportPurchase(checkoutSessionId(), sale),
      });
      return;
    }
    if (result === "cancel") {
      if (notice) notice.textContent = "Checkout canceled. Nothing was charged.";
      reportCancel(sale);
    }
    $("#buy")?.addEventListener("click", () => {
      if (!getToken()) return checkoutNeedsSignIn(sale, `/profile?id=${encodeURIComponent(id)}`);
      return goToCheckout($("#buy"), () => api(`/api/profiles/${id}/checkout`, { method: "POST", jsonBody: {} }), (err) => {
        if (err.status === 409) {
          // Bought in another tab or device. Show the recipe instead of a second charge.
          $("#buy")?.classList.add("hidden");
          if (notice) notice.textContent = "You own this. Loading your recipe...";
          location.reload();
          return;
        }
        if (notice) notice.textContent = err.message;
      }, sale);
    });
    return;
  }
  // The webhook can land before the buyer is back from Stripe: the recipe is already unlocked here.
  if (checkoutResult() === "success" && p.pricing?.kind === "paid") reportPurchase(checkoutSessionId(), sale).catch(() => {});
  $("#full").classList.remove("hidden");
  if (p.pricing?.kind === "paid") $("#owned")?.classList.remove("hidden");
  renderGrowThis(p).catch(() => $("#grow-this")?.classList.add("hidden"));
  $("#notes").textContent = p.notes || "";
  $("#chamber").textContent = p.chamber_notes || "";
  $("#json-link").href = `${apiBase()}/api/profiles/${id}`;
  const stages = p.stages || [];
  const total = stages.reduce((sum, s) => sum + Number(s.duration_days || 0), 0) || 1;
  $("#stages").innerHTML = stages
    .map(
      (s) => `<li>
        <strong>${escapeHtml(s.name)}</strong>
        <span class="muted"> ${s.duration_days} d · ${formatTemp(s.temperature_c, tempUnit(), { style: "target" })} · ${s.humidity_percent}% humidity · ${s.light?.duration_hours || 0} h light · fan ${s.fan?.speed_percent || 0}%</span>
        <p>${escapeHtml(s.notes || "")}</p>
        <div class="viz" aria-hidden="true"><span style="width:${Math.max(8, (Number(s.duration_days) / total) * 100)}%"></span></div>
      </li>`
    )
    .join("");
  const recipeBox = $("#light-recipe");
  const sourceItems = (p.source_notes || []).map((n) => `<li><strong>${escapeHtml(n.title)}.</strong> ${escapeHtml(n.detail)}</li>`);
  if (recipeBox && p.light_recipe) {
    const recipe = p.light_recipe;
    const rows = Object.entries(recipe.phases || {})
      .map(
        ([id, phase]) =>
          `<tr><th scope="row">${escapeHtml(id)}</th><td>${phase.photoperiod_hours} h on</td><td>white ${phase.white_brightness_percent}%</td><td>RGB ${phase.red_percent} / ${phase.green_percent} / ${phase.blue_percent}</td></tr>`
      )
      .join("");
    for (const note of recipe.sources || []) {
      const title = escapeHtml(note.title);
      const detail = escapeHtml(note.detail);
      const href = httpsSourceHref(note.url);
      if (href) {
        const rel = off ? ' rel="nofollow noopener" target="_blank"' : ' rel="noopener" target="_blank"';
        sourceItems.push(`<li><a href="${escapeHtml(href)}"${rel}>${title}</a>. ${detail}</li>`);
      } else sourceItems.push(`<li><strong>${title}.</strong> ${detail}</li>`);
    }
    recipeBox.classList.remove("hidden");
    recipeBox.innerHTML = `<h2 id="light-recipe-heading">Light recipe</h2>
      <p>${escapeHtml(lightRecipeLine(recipe))}</p>
      <details class="light-details">
        <summary>Light details</summary>
        <p>${escapeHtml(recipe.why)}</p>
        <p class="muted">${escapeHtml(recipe.wavelength_note || "")}</p>
        <table class="light-recipe-table">
          <caption>Photoperiod and mix for this chamber</caption>
          <thead><tr><th scope="col">Phase</th><th scope="col">Hours on</th><th scope="col">White</th><th scope="col">RGB mix</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </details>`;
  }
  // Off-menu profiles show no citations or source list.
  const shownSources = off ? [] : sourceItems;
  $("#sources").innerHTML = shownSources.join("");
  $("#sources-block")?.classList.toggle("hidden", !shownSources.length);
  if (!off && data.links?.length) {
    $("#affiliates").innerHTML =
      `<p class="muted">${escapeHtml(data.disclosure)}</p><ul>` +
      data.links
        .map((l) => `<li><a href="${escapeHtml(apiBase())}/api/go/${encodeURIComponent(id)}/${encodeURIComponent(l.id)}">${escapeHtml(l.label)}</a></li>`)
        .join("") +
      "</ul>";
  }
  $("#ratings").innerHTML =
    data.ratings.map((r) => `<li>${escapeHtml(r.username)} · ${r.stars}/5 · ${escapeHtml(r.comment || "")}</li>`).join("") ||
    "<li class='muted'>No ratings yet. Grow it and be the first.</li>";
  const reportItems = [];
  for (const r of data.reports) {
    let photo = "";
    if (r.photo_status === "pending" && r.photo_key) {
      const src = await reportPhotoUrl(r.photo_key);
      if (src) photo = ` <img src="${src}" alt="Your report photo awaiting review">`;
      photo += " <span class='muted'>Awaiting review</span>";
    } else {
      const href = mediaUrl(r.photo_key, r.photo_url);
      if (href) photo = ` <a href="${href}">photo</a>`;
    }
    reportItems.push(`<li>${escapeHtml(r.outcome)} · ${escapeHtml(r.notes || "")}${photo}</li>`);
  }
  $("#reports").innerHTML = reportItems.join("") || "<li class='muted'>No grow reports yet.</li>";

  $("#rate")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    await api(`/api/profiles/${id}/rate`, {
      method: "POST",
      jsonBody: { stars: Number(fd.get("stars")), comment: fd.get("comment") },
    });
    location.reload();
  });
  $("#report")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const payload = {
      outcome: fd.get("outcome"),
      notes: fd.get("notes"),
      days: fd.get("days"),
      flushes: fd.get("flushes"),
    };
    const file = fd.get("photo");
    if (file && file.size) Object.assign(payload, await encodePhotoForUpload(file));
    await api(`/api/profiles/${id}/reports`, { method: "POST", jsonBody: payload });
    location.reload();
  });
  $("#fork")?.addEventListener("click", async () => {
    const forked = await api(`/api/profiles/${id}/fork`, { method: "POST", jsonBody: {} });
    location.href = `/publish?id=${encodeURIComponent(forked.id)}`;
  });
  if (data.unlocked) {
    $("#flag-box")?.classList.remove("hidden");
    $("#flag")?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      await api(`/api/profiles/${id}/moderation-report`, { method: "POST", jsonBody: { reason: fd.get("reason") } });
      location.reload();
    });
  }
}

function mountTurnstile() {
  const host = $("#turnstile");
  const key = String(cfg().turnstileSiteKey || "");
  if (!host || !key || host.dataset.mounted === "1") return;
  host.dataset.sitekey = key;
  host.dataset.mounted = "1";
  const script = document.createElement("script");
  script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
  script.async = true;
  document.head.appendChild(script);
}

async function renderAuth(mode) {
  mountTurnstile();
  const caps = await capabilities();
  if (!caps.email) {
    $("#form")?.classList.add("hidden");
    $("#email-soon")?.classList.remove("hidden");
  }
  $("#google")?.classList.toggle("hidden", !caps.google);
  $("#apple")?.classList.toggle("hidden", !caps.apple);
  if (!caps.google && !caps.apple) {
    $("#oidc-soon")?.classList.remove("hidden");
  }
  if (params().get("error") === "oidc") {
    $("#error").textContent = "Sign-in didn't finish. Try again, or use an email link.";
    $("#error").classList.remove("hidden");
  }
  const oidcNext = params().get("next") ? safeNext(params().get("next"), "") : "";
  for (const provider of ["google", "apple"]) {
    $(`#${provider}`)?.addEventListener("click", (ev) => {
      ev.preventDefault();
      if (!caps[provider]) return;
      // The callback page reads this to label the GA sign_up or login event.
      try {
        sessionStorage.setItem("sl_auth_method", provider);
      } catch {}
      location.href = oidcStart(provider, oidcNext);
    });
  }
  $("#passkey")?.addEventListener("click", async () => {
    $("#error").textContent = "Passkey login needs a registered authenticator on this account.";
    $("#error").classList.remove("hidden");
  });
  $("#form")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    try {
      const email = String(fd.get("email") || fd.get("username") || "").trim();
      const data = await api("/api/auth/magic/start", {
        method: "POST",
        jsonBody: { email, turnstile: fd.get("cf-turnstile-response") || "" },
      });
      $("#error").textContent = data.message || "Check your email for a sign-in link.";
      $("#error").classList.remove("hidden");
      if (data.debug_token) {
        const next = params().get("next") || "";
        location.href = `/auth/callback?token=${encodeURIComponent(data.debug_token)}${next ? `&next=${encodeURIComponent(next)}` : ""}`;
      }
    } catch (err) {
      $("#error").textContent = err.message;
      $("#error").classList.remove("hidden");
      // A person check token works once. Give a fresh box to tap after any failed try.
      try {
        globalThis.turnstile?.reset?.();
      } catch {}
    }
  });
}

function authMethodHint() {
  try {
    const m = sessionStorage.getItem("sl_auth_method");
    sessionStorage.removeItem("sl_auth_method");
    return m === "apple" ? "apple" : "google";
  } catch {
    return "google";
  }
}

/** The callback page has no analytics. Queue sign_up or login for the next page that does. */
function queueSignInEvent(data, method) {
  if (!data?.access_token) return;
  trackNext(data.new_account ? "sign_up" : "login", { method });
}

async function renderCallback() {
  const token = params().get("token");
  const hash = new URLSearchParams(location.hash.slice(1));
  const handoff = hash.get("oidc");
  try {
    if (handoff) {
      // One-time handoff from the OIDC callback. Drop it from the address bar and history first.
      history.replaceState(null, "", location.pathname);
      const data = await api("/api/auth/oidc/complete", { method: "POST", jsonBody: { token: handoff } });
      if (data.access_token) setToken(data.access_token);
      queueSignInEvent(data, authMethodHint());
      location.replace(safeNext(hash.get("next")));
      return;
    }
    if (token) {
      const data = await api("/api/auth/magic/complete", { method: "POST", jsonBody: { token } });
      if (data.access_token) setToken(data.access_token);
      queueSignInEvent(data, "email");
      location.href = safeNext(params().get("next"));
      return;
    }
    $("#error").textContent = "This sign-in link is missing or expired.";
    $("#error").classList.remove("hidden");
  } catch (err) {
    $("#error").textContent = err.message;
    $("#error").classList.remove("hidden");
  }
}

async function renderAccount() {
  if (!getToken()) {
    location.href = "/login";
    return;
  }
  const me = await api("/api/me");
  applyAccountTempUnit(me);
  const paintTempUnit = () => {
    const unit = tempUnit();
    for (const btn of document.querySelectorAll("[data-account-temp-unit]")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.accountTempUnit === unit));
    }
  };
  paintTempUnit();
  document.getElementById("display")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-account-temp-unit]");
    if (!btn) return;
    setTempUnit(btn.dataset.accountTempUnit);
    paintTempUnit();
  });
  $("#who").textContent = me.user.email || me.user.username;
  $("#verified").textContent = me.user.email_verified
    ? "Email verified. You can publish and buy."
    : "Verify your email before publishing or buying.";
  $("#tokens").innerHTML = me.tokens.map((t) => `<li>${escapeHtml(t.name)} · ${escapeHtml(t.created_at)}</li>`).join("");
  // Purchases never expire. Show each owned profile by name with a link back to its recipe.
  const owned = me.entitlements || [];
  const names = owned.some((e) => e.item_type === "profile")
    ? new Map(((await api("/api/profiles?pack=culinary").catch(() => [])) || []).map((p) => [p.id, p.name]))
    : new Map();
  $("#ents").innerHTML =
    owned
      .map((e) => {
        if (e.item_type !== "profile") return `<li>${escapeHtml(e.item_type)} · ${escapeHtml(e.item_id)}</li>`;
        const since = e.granted_at ? ` <span class="muted">· yours since ${escapeHtml(String(e.granted_at).slice(0, 10))}</span>` : "";
        return `<li><a href="/profile?id=${encodeURIComponent(e.item_id)}">${escapeHtml(names.get(e.item_id) || e.item_id)}</a>${since}</li>`;
      })
      .join("") || "<li class='muted'>No paid items yet.</li>";
  if (me.user.role === "moderator" || me.user.role === "admin") {
    $("#nav-moderate")?.classList.remove("hidden");
  }
  const mine = await api("/api/me/profiles").catch(() => ({ profiles: [] }));
  const stateLabel = { draft: "Draft", pending: "In review", published: "Published", rejected: "Not approved", changes_requested: "Not approved" };
  $("#my-profiles").innerHTML =
    (mine.profiles || [])
      .map(
        (item) => `<li><a href="/publish?id=${encodeURIComponent(item.profile.id)}">${escapeHtml(item.profile.name)}</a> · ${escapeHtml(stateLabel[item.review?.status] || "Draft")}${item.review?.reason ? ` · ${escapeHtml(item.review.reason)}` : ""}</li>`
      )
      .join("") || "<li class='muted'>No profiles yet.</li>";
  // Grow Coach billing is not in static HTML. It is built here only when the server says this user can use Coach.
  const coachBilling = $("#coach-billing");
  if (coachBilling) {
    const show = Boolean(me.grow_coach?.available);
    coachBilling.hidden = !show;
    coachBilling.innerHTML = show
      ? '<h3>Grow Coach</h3><p id="coach-account" class="muted"></p><p class="account-actions"><a class="button" href="/coach">Open Grow Coach</a></p>'
      : "";
  }
  if ($("#coach-account") && me.grow_coach?.available) {
    const gc = me.grow_coach;
    $("#coach-account").textContent = !gc.entitled
      ? `Not on yet. ${priceText(gc.product)} Free during the beta for linked chambers.`
      : gc.access === "paid" && gc.period_end
        ? `Active culinary subscription through ${fmtDate(gc.period_end)}.`
        : accessText(gc, gc.period_end ? fmtDate(gc.period_end) : "");
  }
  const portalButton = $("#billing-portal");
  if (portalButton && me.billing_portal) {
    portalButton.classList.remove("hidden");
    portalButton.addEventListener("click", () =>
      goToCheckout(portalButton, () => api("/api/billing/portal", { method: "POST", jsonBody: {} }), (err) => {
        $("#billing-status").textContent = err.message;
        $("#billing-status").classList.remove("hidden");
      })
    );
  }
  if (checkoutResult() && $("#billing")) $("#billing").open = true;
  if (checkoutResult() === "success" && $("#billing-status")) {
    const status = $("#billing-status");
    status.textContent = "Payment received. Turning on Grow Coach...";
    status.classList.remove("hidden");
    waitForUnlock(() => api("/api/me").then((d) => Boolean(d.grow_coach?.entitled)), status, {
      onConfirmed: () => reportPurchase(checkoutSessionId(), { items: [COACH_ITEM] }),
    });
  }
  if (me.sessions) {
    $("#sessions").innerHTML = me.sessions
      .map((s) => `<li>${escapeHtml(s.created_at)} · expires ${escapeHtml(s.expires_at)}${s.current ? " · this device" : ""}</li>`)
      .join("");
  }
  $("#signout-all")?.addEventListener("click", async () => {
    await api("/api/auth/logout-all", { method: "POST", jsonBody: {} });
    setToken("");
    location.href = "/";
  });
  capabilities()
    .then((caps) => {
      if (caps.fleet) $("#fleet-link")?.classList.remove("hidden");
    })
    .catch(() => {});
  $("#signout")?.addEventListener("click", async () => {
    try {
      await api("/api/auth/logout", { method: "POST", jsonBody: {} });
    } catch {
      /* still clear local token */
    }
    setToken("");
    location.href = "/";
  });
  openAccountSectionFromHash();
  window.addEventListener("hashchange", openAccountSectionFromHash);
  const devices = await api("/api/fleet/devices").catch(() => ({ devices: [] }));
  const linked = (devices.devices || []).filter((d) => d.status !== "revoked");
  // New accounts see one card, "Link your first chamber", instead of an empty Chambers section.
  $("#first-chamber")?.classList.toggle("hidden", linked.length > 0);
  $("#devices")?.classList.toggle("hidden", linked.length === 0);
  $("#feedback")?.classList.toggle("hidden", linked.length === 0);
  if ($("#devices-summary")) $("#devices-summary").textContent = linked.length === 1 ? "1 linked" : `${linked.length} linked`;
  $("#device-cards").innerHTML = renderDeviceCards(devices.devices || [], { empty: "No chambers linked yet." });
  renderAlertSettings().catch((err) => showAlertsStatus(err.message));
  wireYourData(me);
  $("#mint").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const data = await api("/api/me/tokens", { method: "POST", jsonBody: { name: fd.get("name") } });
    $("#new-token").textContent = data.token;
    $("#new-token-wrap").classList.remove("hidden");
  });
}

/** Account sections are collapsed; a link like /account#alerts opens that one. */
function openAccountSectionFromHash() {
  const id = decodeURIComponent(location.hash.slice(1));
  if (!id) return;
  const el = document.getElementById(id);
  const section = el?.closest("details.account-section");
  if (!section) return;
  section.open = true;
  el.scrollIntoView({ block: "start" });
}

function wireYourData(me) {
  const username = me.user?.username || "";
  const form = $("#delete-account");
  if ($("#delete-username")) $("#delete-username").textContent = username;
  $("#export-data")?.addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    $("#export-msg").textContent = "Getting your file ready...";
    try {
      const data = await api("/api/me/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `shroomlabs-${username || "account"}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      $("#export-msg").textContent = "Downloaded.";
    } catch (err) {
      $("#export-msg").textContent = err.message || "Could not download. Try again.";
    } finally {
      btn.disabled = false;
    }
  });
  if (!form) return;
  const input = form.elements.confirm;
  const submit = form.querySelector("button[type=submit]");
  const matches = () => input.value.trim().toLowerCase() === username.toLowerCase() && username !== "";
  input.addEventListener("input", () => {
    submit.disabled = !matches();
  });
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!matches()) return;
    submit.disabled = true;
    $("#delete-msg").textContent = "Deleting...";
    try {
      await api("/api/me/delete", { method: "POST", jsonBody: { confirm: input.value.trim() } });
      setToken("");
      form.innerHTML = "<p>Your account is deleted. Taking you home.</p>";
      setTimeout(() => {
        location.href = "/";
      }, 1500);
    } catch (err) {
      $("#delete-msg").textContent = err.message || "Could not delete. Try again.";
      submit.disabled = !matches();
    }
  });
}

function httpsSourceHref(url) {
  if (url == null || String(url).trim() === "") return "";
  try {
    const parsed = new URL(String(url).trim());
    return parsed.protocol === "https:" ? parsed.href : "";
  } catch {
    return "";
  }
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve(result.split(",")[1] || "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function ownerPhotoUrl(profileId, photoId) {
  return fetchAuthedImageUrl(`/api/profiles/${encodeURIComponent(profileId)}/photos/${encodeURIComponent(photoId)}`, {
    apiBase: apiBase(),
    token: getToken(),
  });
}

async function reportPhotoUrl(photoKey) {
  if (!photoKey) return "";
  return fetchAuthedImageUrl(`/api/media/${encodeURIComponent(photoKey)}`, {
    apiBase: apiBase(),
    token: getToken(),
  });
}

async function loadBuilderSources(builder) {
  const caps = await capabilities().catch(() => ({ show_psilocybin: true }));
  builder.setShowPsilocybin(caps.show_psilocybin !== false);
  const [library, mine] = await Promise.all([
    api("/api/profiles?pack=culinary").catch(() => []),
    api("/api/me/profiles").catch(() => ({ profiles: [] })),
  ]);
  const off = caps.show_psilocybin === false ? [] : await api("/api/profiles?pack=psilocybin").catch(() => []);
  const summaries = [...(library || []), ...(off || [])];
  builder.resolveSource = async (id) => {
    const data = await api(`/api/profiles/${encodeURIComponent(id)}`);
    return { ...(data.profile || data), unlocked: Boolean(data.unlocked) };
  };
  const full = await Promise.all(
    summaries.map(async (item) => {
      try {
        return await builder.resolveSource(item.id);
      } catch {
        return item;
      }
    })
  );
  builder.setCatalog(full);
  builder.setOwnProfiles((mine.profiles || []).map((item) => ({ ...item.profile, unlocked: true, author: item.profile.author || "you" })));
}

async function renderPublish() {
  const builder = $("#builder");
  if (!builder) return;
  if (!getToken()) {
    location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    return;
  }
  await customElements.whenDefined("profile-builder").catch(() => {});
  await loadBuilderSources(builder);
  const id = params().get("id");
  if (id) {
    try {
      const data = await api(`/api/profiles/${encodeURIComponent(id)}`);
      builder.setProfile(data.profile, { locked: Boolean(data.profile.locked) || !data.unlocked });
      if (data.review) {
        const photos = [];
        for (const photo of data.review.photos || []) {
          const preview = await ownerPhotoUrl(id, photo.id);
          photos.push({ ...photo, preview });
        }
        builder.setPublishState({
          status: data.review.status || "draft",
          reason: data.review.reason || "",
          title: data.review.title || data.profile.name,
          description: data.review.description || data.profile.summary || "",
          published_live: Boolean(data.review.published_live),
          photos,
        });
      }
    } catch (err) {
      $("#error").textContent = err.message;
      $("#error").classList.remove("hidden");
    }
  }
  const showErr = (err) => {
    $("#error").textContent = err.message || String(err);
    $("#error").classList.remove("hidden");
  };
  $("#save-private")?.addEventListener("click", async () => {
    const built = builder.getDocument();
    if (!built.ok) {
      showErr(new Error(built.issues[0]?.message || "Fix the marked fields first."));
      return;
    }
    try {
      const existing = params().get("id");
      const saved = existing
        ? await api(`/api/profiles/${encodeURIComponent(existing)}`, { method: "PUT", jsonBody: built.profile })
        : await api("/api/profiles", { method: "POST", jsonBody: built.profile });
      const nextId = saved.id || built.profile.id;
      location.href = `/publish?id=${encodeURIComponent(nextId)}`;
    } catch (err) {
      showErr(err);
    }
  });
  $("#submit-review")?.addEventListener("click", async () => {
    const built = builder.getPublishPayload();
    if (!built.ok) {
      showErr(new Error(built.issues[0]?.message || "Fix the marked fields first."));
      return;
    }
    if (built.publishIssues.length) {
      showErr(new Error(built.publishIssues[0].message));
      return;
    }
    try {
      const existing = params().get("id");
      const saved = existing
        ? await api(`/api/profiles/${encodeURIComponent(existing)}`, { method: "PUT", jsonBody: built.profile })
        : await api("/api/profiles", { method: "POST", jsonBody: built.profile });
      const nextId = saved.id || built.profile.id;
      for (const photo of built.publish.photos || []) {
        if (!photo.file) continue;
        await api(`/api/profiles/${encodeURIComponent(nextId)}/photos`, {
          method: "POST",
          jsonBody: {
            photo_base64: await fileToBase64(photo.file),
            photo_type: photo.file.type,
          },
        });
      }
      await api(`/api/profiles/${encodeURIComponent(nextId)}/publish`, {
        method: "POST",
        jsonBody: { title: built.publish.title, description: built.publish.description },
      });
      location.href = `/publish?id=${encodeURIComponent(nextId)}`;
    } catch (err) {
      showErr(err);
    }
  });
}

function bindBlobUrlCleanup() {
  if (bindBlobUrlCleanup.bound) return;
  bindBlobUrlCleanup.bound = true;
  const revoke = () => revokeTrackedBlobUrls();
  window.addEventListener("pagehide", revoke);
  window.addEventListener("beforeunload", revoke);
}

async function renderModerate() {
  bindBlobUrlCleanup();
  revokeTrackedBlobUrls();
  if (!getToken()) {
    location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    return;
  }
  try {
    const data = await api("/api/moderation/queue");
    const box = $("#queue");
    const items = [];
    for (const item of data.items || []) {
      try {
        if (item?.kind === "report-photo") {
          const html = queueItemHtml(item, { mediaSrc: await reportPhotoUrl(item.photo_key) });
          if (html) items.push(html);
          continue;
        }
        if (item?.kind && item.kind !== "profile") continue;
        if (!item?.profile) continue;
        const thumbs = [];
        for (const photo of item.review?.photos || []) {
          const src = await ownerPhotoUrl(item.profile.id, photo.id);
          if (src) thumbs.push(`<img src="${src}" alt="Submitted photo">`);
        }
        const html = queueItemHtml(item, { thumbs });
        if (html) items.push(html);
      } catch {
        continue;
      }
    }
    box.innerHTML = items.length ? items.join("") : `<p class="muted">Nothing waiting.</p>`;
    box.addEventListener("click", async (ev) => {
      const btn = ev.target.closest("[data-mod]");
      if (!btn) return;
      const id = btn.dataset.id;
      const action = btn.dataset.mod;
      const reasonBox = document.getElementById(`reason-${id}`) || document.getElementById(`reason-report-photo-${id}`);
      const reason = reasonBox?.value || "";
      try {
        if (action === "report-photo-approve") {
          await api(`/api/moderation/report-photos/${encodeURIComponent(id)}/approve`, { method: "POST", jsonBody: {} });
        } else if (action === "report-photo-reject") {
          await api(`/api/moderation/report-photos/${encodeURIComponent(id)}/reject`, { method: "POST", jsonBody: { reason } });
        } else if (action === "approve") await api(`/api/moderation/${encodeURIComponent(id)}/approve`, { method: "POST", jsonBody: {} });
        else if (action === "confirm-culinary") {
          await api(`/api/moderation/${encodeURIComponent(id)}/approve`, { method: "POST", jsonBody: { pack: "culinary" } });
        } else await api(`/api/moderation/${encodeURIComponent(id)}/${action}`, { method: "POST", jsonBody: { reason } });
        location.reload();
      } catch (err) {
        $("#error").textContent = err.message;
        $("#error").classList.remove("hidden");
      }
    });
  } catch (err) {
    $("#error").textContent = err.status === 403 ? "This page is for moderators." : err.message;
    $("#error").classList.remove("hidden");
  }
}

bindMobileNav();
renderNav();
const page = document.body.dataset.page;
if (page === "home") {
  renderHome().catch(() => {
    const cards = $("#cards");
    if (!cards) return;
    const off = (params().get("pack") || "culinary") === "psilocybin";
    // Culinary preview stays on a failed fetch. Off-menu must not keep those culinary cards.
    if (off || !cards.querySelector(".profile-card")) {
      cards.innerHTML = `<div class="empty-library">
        <h2>The library is waking up</h2>
        <p>Refresh in a moment to load profiles.</p>
      </div>`;
    }
  });
  $("#pack-culinary")?.addEventListener("click", () => selectPack("culinary"));
  $("#pack-restricted")?.addEventListener("click", () => selectPack("psilocybin"));
  $("#pack-offmenu")?.addEventListener("click", () => selectPack("psilocybin"));
  $("#pack-chef")?.addEventListener("click", () => selectPack("culinary", "chef"));
  window.addEventListener("popstate", () => renderHome().catch(() => {}));
}
if (page === "profile") renderProfile().catch((err) => ($("#summary").textContent = err.message));
if (page === "login" || page === "register") renderAuth(page);
if (page === "callback") renderCallback();
if (page === "account") renderAccount().catch(() => (location.href = "/login"));
if (page === "devices") renderDevices().catch((err) => {
  if (err.status === 401) {
    location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    return;
  }
  const box = $("#devices-error");
  if (box) {
    box.textContent = err.message;
    box.classList.remove("hidden");
  }
});
if (page === "publish") renderPublish();
if (page === "moderate") renderModerate();
if (page === "feed") bindShareButtons();
if (page === "feed") mountFeed({ root: $("#feed"), api, encodePhoto: encodePhotoForUpload, signedIn: isSignedIn(), apiBase: apiBase() });
if (page === "device") renderDevice().catch((err) => {
  if (err.status === 401) {
    location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    return;
  }
  const box = $("#device-error");
  box.textContent = err.status === 403 ? "This chamber is not on your account." : err.message;
  box.classList.remove("hidden");
});
if (page === "alerts-unsub") renderUnsubscribe();
if (page === "claim") renderClaim();
if (page === "feedback") renderFeedback();
wireWaitlistForms();
if (page === "device" && params().get("id")) {
  document.querySelectorAll("a[data-feedback-link]").forEach((a) => (a.href = `/account/feedback?device=${encodeURIComponent(params().get("id"))}`));
}
if (page === "coach") renderCoach().catch((err) => {
  const box = $("#coach-error");
  if (box) {
    box.textContent = err.message;
    box.classList.remove("hidden");
  }
});
if (page === "fleet") renderFleet().catch((err) => {
  if (err.status === 401) {
    location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    return;
  }
  const box = $("#fleet-error");
  if (box) {
    box.textContent = err.message;
    box.classList.remove("hidden");
  }
});

/* Checkout: hand off to Stripe's page, then wait for the webhook on the way back. */
function checkoutResult() {
  return new URLSearchParams(location.search).get("checkout") || "";
}

/** Stripe fills {CHECKOUT_SESSION_ID} into the success URL. Used only as the GA transaction_id. */
function checkoutSessionId() {
  const id = new URLSearchParams(location.search).get("session_id") || "";
  return /^cs_(live|test)_[A-Za-z0-9]{8,200}$/.test(id) ? id : "";
}

// Only Stripe's own checkout page or a same-site path. Never an arbitrary URL from a response.
function safeCheckoutUrl(url) {
  const value = String(url || "");
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && (parsed.hostname === "checkout.stripe.com" || parsed.hostname === "billing.stripe.com") ? parsed.href : "";
  } catch {
    return "";
  }
}

/**
 * sale = { items, value, plan } for a purchase (not the billing portal). It sends begin_checkout, saves the
 * session for the return page, and sends checkout_blocked with a reason when the click never reaches Stripe.
 */
async function goToCheckout(button, start, onError, sale = null) {
  if (!button || button.disabled) return;
  const label = button.textContent;
  const ga = sale ? { currency: "USD", value: sale.value, items: sale.items, plan: sale.plan } : null;
  if (ga) track("begin_checkout", ga);
  button.disabled = true;
  button.textContent = "Opening checkout...";
  try {
    const session = await start();
    const target = safeCheckoutUrl(session.checkout_url || session.url);
    if (!target) throw new Error("Checkout could not start. Try again in a minute.");
    if (sale && session.id) savePendingCheckout({ id: String(session.id), items: sale.items, value: sale.value, plan: sale.plan });
    location.assign(target);
  } catch (err) {
    button.disabled = false;
    button.textContent = label;
    if (ga) track("checkout_blocked", { ...ga, reason: blockedReason(err) });
    onError(err);
  }
}

/** A signed-out buy or subscribe click: count it, then send the visitor to sign in and come back. */
function checkoutNeedsSignIn(sale, next) {
  const ga = { currency: "USD", value: sale.value, items: sale.items, plan: sale.plan };
  track("begin_checkout", ga);
  track("checkout_blocked", { ...ga, reason: "signed_out" }, { done: () => (location.href = `/login?next=${encodeURIComponent(next)}`) });
}

// Stripe tells us about the payment a few seconds after the redirect. Poll briefly, then reload.
// onConfirmed runs once the server confirms (the GA purchase event), before the reload.
async function waitForUnlock(check, notice, { tries = 15, delayMs = 2000, onConfirmed = null } = {}) {
  for (let i = 0; i < tries; i += 1) {
    if (await check().catch(() => false)) {
      if (onConfirmed) await onConfirmed().catch(() => {});
      const clean = new URL(location.href);
      clean.searchParams.delete("checkout");
      clean.searchParams.delete("session_id");
      location.replace(clean.href);
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  if (notice) notice.textContent = "Payment received. It is taking longer than usual to confirm. Refresh this page in a minute.";
  return false;
}

function showCoachError(err) {
  const box = $("#coach-error");
  if (!box) return;
  box.textContent = err.message || String(err);
  box.classList.remove("hidden");
}

function fmtNum(value, digits = 1) {
  if (value == null || Number.isNaN(Number(value))) return "n/a";
  return Number(value).toFixed(digits);
}

function fmtDate(iso) {
  if (!iso) return "this period";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

async function consumeLocalSignIn() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const token = hash.get("local");
  if (!token) return false;
  history.replaceState(null, "", location.pathname + location.search);
  const data = await api("/api/auth/local", { method: "POST", jsonBody: { token } });
  if (data.access_token) setToken(data.access_token);
  location.replace("/coach");
  return true;
}

function coachPriceText(cents) {
  const n = Number(cents);
  if (!Number.isFinite(n) || n <= 0) return "";
  return n % 100 === 0 ? `$${n / 100}` : `$${(n / 100).toFixed(2)}`;
}

/** Monthly and yearly from the API. Older API answers have no plans, so fall back to the one monthly price. */
function coachPlanList(product) {
  if (Array.isArray(product?.plans) && product.plans.length) return product.plans;
  const cents = Number(product?.amount_cents);
  return cents > 0 ? [{ id: "monthly", amount_cents: cents, period: "month", savings_percent: 0, available: true }] : [];
}

function coachPlanLabel(plan) {
  const price = coachPriceText(plan.amount_cents);
  return plan.period === "year" ? `${price} a year` : `${price} a month`;
}

function coachPlanShort(plan) {
  const price = coachPriceText(plan.amount_cents);
  return plan.period === "year" ? `${price}/yr` : `${price}/mo`;
}

/** GA item, value and plan for a Coach plan id. */
function coachSale(product, planId) {
  const plan = coachPlanList(product).find((p) => p.id === planId) || coachPlanList(product)[0];
  const value = Number(plan?.amount_cents || 0) / 100;
  return { items: [{ ...COACH_ITEM, price: value }], value, plan: plan?.period === "year" ? "yearly" : "monthly" };
}

/** Draw the plan radios and keep the button text in step. Returns a getter for the picked plan id. */
function renderCoachPlans(product) {
  const plans = coachPlanList(product);
  const list = $("#coach-plan-list");
  const button = $("#subscribe");
  if (!plans.length || !list) {
    if (button) button.textContent = "Start Grow Coach";
    return () => "monthly";
  }
  const firstOpen = plans.find((plan) => plan.available !== false) || plans[0];
  list.innerHTML = plans
    .map((plan) => {
      const off = plan.available === false;
      const note = off
        ? "Not available yet"
        : plan.period === "year" && plan.savings_percent > 0
          ? `Save about ${plan.savings_percent}%`
          : "Billed monthly";
      const title = plan.period === "year" ? "Yearly" : "Monthly";
      return `<label class="coach-plan${off ? " is-off" : ""}">
        <input type="radio" name="coach-plan" value="${escapeHtml(plan.id)}"${plan.id === firstOpen.id ? " checked" : ""}${off ? " disabled" : ""}>
        <span class="coach-plan-name">${title}</span>
        <span class="coach-plan-price"><strong>${escapeHtml(coachPlanLabel(plan))}</strong></span>
        <span class="coach-plan-note${plan.period === "year" && !off ? " coach-plan-save" : ""}">${escapeHtml(note)}</span>
      </label>`;
    })
    .join("");
  $("#coach-plans")?.classList.remove("hidden");
  const picked = () => list.querySelector('input[name="coach-plan"]:checked')?.value || firstOpen.id;
  const sync = () => {
    const plan = plans.find((p) => p.id === picked()) || firstOpen;
    if (button) button.textContent = `Start Grow Coach, ${coachPlanShort(plan)}`;
  };
  list.addEventListener("change", sync);
  sync();
  return picked;
}

async function renderCoach() {
  if (await consumeLocalSignIn()) return;
  // The static page is the signed-out pitch (what search engines index). Signed-in visitors wait on a skeleton instead.
  if (isSignedIn()) {
    for (const id of ["#coach-hero", "#coach-pitch"]) $(id)?.classList.add("hidden");
    $("#coach-skeleton")?.classList.remove("hidden");
  }
  const catalog = await api("/api/coach").catch((err) => {
    showCoachError(err);
    return null;
  });
  $("#coach-skeleton")?.classList.add("hidden");
  if (!catalog) return;
  if (!catalog.available) {
    // Coach is hidden for this visitor. Send them home instead of showing a sales page.
    location.replace("/");
    return;
  }
  const view = coachView(catalog, isSignedIn());
  // People with access (paid, beta chamber, or comp) get the Coach page itself.
  if (view === "dashboard") {
    await renderCoachDashboard(catalog);
    return;
  }
  const monthly = coachSale(catalog.product, "monthly");
  track("view_item", { currency: "USD", value: monthly.value, items: monthly.items });
  if (checkoutResult() === "cancel") reportCancel({ items: monthly.items, value: monthly.value });
  for (const id of ["#coach-hero", "#coach-pitch"]) $(id)?.classList.remove("hidden");
  $("#gated")?.classList.add("hidden");
  $("#coach-status").textContent = view === "waitlist" ? catalog.marketing : "";
  // Only say "free" to people who might get it: signed out, or no chamber linked yet.
  const mayBeBeta = catalog.beta_active && view !== "checkout";
  if ($("#coach-eyebrow")) $("#coach-eyebrow").textContent = mayBeBeta ? "Free during the beta · Culinary chambers only" : "Culinary chambers only";
  const betaLine = catalog.beta_active
    ? `Free during the beta for chambers linked in the beta. After the beta, ${priceText(catalog.product)}`
    : "";
  if (view === "link") {
    // Signed in with no chamber: say what Coach needs and how to link one. No checkout yet.
    $("#coach-link")?.classList.remove("hidden");
    if (betaLine && $("#coach-link-beta")) {
      $("#coach-link-beta").textContent = betaLine;
      $("#coach-link-beta").classList.remove("hidden");
    }
    return;
  }
  if (view === "waitlist") {
    $("#subscribe-panel")?.classList.add("hidden");
    return;
  }
  // Sales view: monthly or yearly, one button, three bullets, cancel anytime.
  const pickedPlan = renderCoachPlans(catalog.product);
  $("#subscribe-panel").classList.remove("hidden");
  // Holiday offer, only while the server says it runs.
  const offer = offerText(catalog.offer);
  if (offer && $("#coach-offer")) {
    $("#coach-offer .coach-offer-line").textContent = offer.line;
    $("#coach-offer .coach-offer-detail").textContent = offer.detail;
    $("#coach-offer").classList.remove("hidden");
  }
  if (view === "signin") {
    if (betaLine && $("#coach-beta-note")) {
      $("#coach-beta-note").textContent = `${betaLine} Sign in to check.`;
      $("#coach-beta-note").classList.remove("hidden");
    }
    $("#subscribe").addEventListener("click", () => checkoutNeedsSignIn(coachSale(catalog.product, pickedPlan()), "/coach"));
    return;
  }
  if (catalog.beta_active && $("#coach-beta-note")) {
    $("#coach-beta-note").textContent = "The free beta covers the first chambers linked to Shroom Labs, and it is full. Grow Coach needs a plan for this account.";
    $("#coach-beta-note").classList.remove("hidden");
  }
  if (checkoutResult() === "cancel") showCoachError(new Error("Checkout canceled. Nothing was charged."));
  $("#subscribe").addEventListener("click", () => {
    const plan = pickedPlan();
    goToCheckout($("#subscribe"), () => api("/api/coach/subscribe", { method: "POST", jsonBody: { plan } }), showCoachError, coachSale(catalog.product, plan));
  });
}

/** Recommendations, then the decision feed, then chamber status. The photo check and chat show for accounts with AI turned on. */
async function renderCoachDashboard(catalog) {
  for (const id of ["#coach-hero", "#coach-pitch"]) $(id)?.classList.add("hidden");
  $("#gated").classList.remove("hidden");
  // Where the paywall would be: "Free during the beta" plus the price after it, or the paid-through date.
  $("#coach-head-status").textContent = accessText(catalog, catalog.period_end ? fmtDate(catalog.period_end) : "");
  if (catalog.access === "beta") {
    // Free beta access counts as a subscription at $0, once per browser.
    const free = { currency: "USD", value: 0, items: [{ ...COACH_ITEM, price: 0 }] };
    track("subscribe", { ...free, plan: "beta_free" }, { once: "subscribe:beta_free" });
    track("beta_join", { method: "chamber" }, { once: "beta_join:chamber" });
  }

  let chambers = [];
  const chamberFor = (id) => chambers.find((c) => c.device.id === id);
  const cardMsg = (el, text) => {
    const box = el?.closest("article")?.querySelector(".coach-msg");
    if (box) box.textContent = text;
    else if (text) showCoachError(new Error(text));
  };

  async function loadOverview() {
    const data = await api("/api/coach/overview");
    chambers = data.chambers || [];
    $("#recs-list").removeAttribute("aria-busy");
    $("#recs-list").innerHTML = renderRecommendations(chambers);
    $("#chamber-list").innerHTML = renderChamberCards(chambers);
    mountCoachCharts();
  }

  // Each chamber card gets the same readings chart as the device page, from the live snapshot.
  const coachSnaps = new Map();
  function mountCoachCharts() {
    for (const box of document.querySelectorAll("#chamber-list [data-chart-device]")) {
      const deviceId = box.dataset.chartDevice;
      const enc = encodeURIComponent(deviceId);
      const hit = coachSnaps.get(deviceId);
      const fresh = hit && Date.now() - hit.at < 60 * 1000 ? Promise.resolve(hit.snap) : loadDeviceSnapshot(deviceId);
      fresh
        .then((snap) => {
          coachSnaps.set(deviceId, { at: hit?.snap === snap ? hit.at : Date.now(), snap });
          if (!box.isConnected || !chartReady(snap.history)) return;
          const chart = mountReadingChart(box, { title: "Readings", loadRange: (hours) => api(`/api/fleet/devices/${enc}?hours=${hours}`) });
          chart.update({ history: snap.history || [], events: snap.events || [], range: snap.range || null, device: snap.device });
        })
        .catch(() => {});
    }
  }

  let before = null;
  async function loadDecisions({ reset = false } = {}) {
    if (reset) before = null;
    const qs = new URLSearchParams({ limit: "10" });
    if (before) qs.set("before", String(before));
    const data = await api(`/api/coach/decisions?${qs}`);
    const html = renderDecisions(data.decisions || []);
    const list = $("#decision-list");
    if (reset || !before) list.innerHTML = html || `<li class="muted">${escapeHtml(NO_DECISIONS)}</li>`;
    else list.insertAdjacentHTML("beforeend", html);
    before = data.next_before;
    $("#decisions-more").classList.toggle("hidden", !data.has_more);
  }

  const refreshAll = () => Promise.all([loadOverview(), loadDecisions({ reset: true })]);

  $("#decisions-more").addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      await loadDecisions();
    } catch (err) {
      showCoachError(err);
    } finally {
      btn.disabled = false;
    }
  });

  $("#gated").addEventListener("click", async (ev) => {
    const btn = ev.target.closest("button[data-undo], button[data-accept], button[data-mode]");
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    try {
      if (btn.dataset.undo) {
        await api("/api/coach/autopilot/undo", { method: "POST", jsonBody: { action_id: Number(btn.dataset.undo) } });
        await refreshAll();
        return;
      }
      if (btn.dataset.accept) {
        const chamber = chamberFor(btn.dataset.accept);
        const s = chamber?.recommendation?.suggestion;
        if (!s) throw new Error("That suggestion is gone. Refresh the page.");
        const payload = { request_id: newRequestId(), temperature_c: s.temperature_c, humidity_percent: s.humidity_percent };
        if (s.fan_speed_percent != null) payload.fan_speed_percent = s.fan_speed_percent;
        const applied = await api(`/api/fleet/devices/${encodeURIComponent(chamber.device.id)}/apply`, {
          method: "POST",
          jsonBody: { action: "setpoints", payload },
        });
        const result = applied.results?.[0];
        if (!result || result.status === "failed") throw new Error(resultMessage(result));
        cardMsg(btn, resultMessage(result));
        track("coach_suggestion_applied", { source: "coach", type: result.status === "queued" ? "queued" : "sent" });
        btn.closest("p")?.remove();
        return;
      }
      if (btn.dataset.mode) {
        const chamber = chamberFor(btn.dataset.device);
        if (!chamber) return;
        const profileId = chamber.recommendation?.profile_id || chamber.device.profile?.id;
        if (btn.dataset.mode === "autopilot" && !profileId) throw new Error("Pick a culinary profile for this chamber first.");
        await api("/api/coach/autopilot/mode", {
          method: "POST",
          jsonBody: { device_id: chamber.device.id, mode: btn.dataset.mode, profile_id: profileId || undefined },
        });
        await loadOverview();
      }
    } catch (err) {
      cardMsg(btn, err.message);
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  });

  if (catalog.autopilot) {
    await Promise.all([loadOverview().catch(showCoachError), loadDecisions({ reset: true }).catch(showCoachError)]);
  } else {
    // Autopilot is switched off on this site, so there is nothing to recommend or log yet.
    for (const id of ["#coach-recs", "#coach-feed", "#coach-chambers"]) $(id)?.classList.add("hidden");
  }
  // Photo checks and chat need an AI provider on the server. Without one they stay hidden.
  if (catalog.entitled) {
    await mountPhotoCheck({ root: $("#coach-photo"), api, encodePhoto: encodePhotoForUpload }).catch(() => false);
    if ((await capabilities().catch(() => ({}))).coach_chat) await renderCoachTools(catalog).catch(showCoachError);
  }
}

/** Chat and the auto-tune switch. These call the AI, so only accounts with Coach chat get them. Photo checks live in coach-photo.js. */
async function renderCoachTools(catalog) {
  $("#coach-tools").classList.remove("hidden");
  const devices = await api("/api/devices").catch(() => ({ devices: [] }));
  const claimed = (devices.devices || []).filter((d) => d.status !== "revoked");
  $("#device").innerHTML =
    `<option value="">All culinary history</option>` +
    claimed.map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name || d.id)}</option>`).join("");
  $("#device").disabled = false;

  const deviceId = () => $("#device").value || "";
  const profileId = () => $("#profile")?.value || "";
  $("#auto-tune").checked = Boolean(catalog.auto_tune);

  async function refreshUsage() {
    const usage = await api("/api/coach/usage").catch(() => null);
    if (!usage) return;
    $("#usage").textContent = `${usage.chats} of ${usage.caps.chats} chats used today`;
  }

  async function loadProfiles() {
    if ($("#profile").dataset.ready) return;
    const qs = new URLSearchParams();
    if (deviceId()) qs.set("device_id", deviceId());
    const data = await api(`/api/coach/model${qs.toString() ? `?${qs}` : ""}`);
    const library = data.library || [];
    $("#profile").innerHTML =
      `<option value="">Selected from journal</option>` +
      library.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name || p.id)}</option>`).join("");
    if (data.profile?.id) $("#profile").value = data.profile.id;
    $("#profile").dataset.ready = "1";
    $("#profile").disabled = false;
  }

  $("#auto-tune").addEventListener("change", async () => {
    try {
      await api("/api/coach/auto-tune", { method: "POST", jsonBody: { enabled: $("#auto-tune").checked } });
    } catch (err) {
      showCoachError(err);
    }
  });
  $("#chat-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const message = $("#chat-message").value.trim();
    if (!message) return;
    $("#chat-log").insertAdjacentHTML("beforeend", `<div class="chat-bubble you">${escapeHtml(message)}</div>`);
    $("#chat-message").value = "";
    try {
      const data = await api("/api/coach/chat", {
        method: "POST",
        jsonBody: { message, device_id: deviceId() || undefined, profile_id: profileId() || undefined },
      });
      $("#chat-log").insertAdjacentHTML("beforeend", `<div class="chat-bubble">${renderSafeMarkdown(data.reply)}</div>`);
      await refreshUsage();
    } catch (err) {
      showCoachError(err);
    }
  });
  await loadProfiles().catch(showCoachError);
  await refreshUsage();
}

function deviceClaimingLive() {
  return Boolean(cfg().deviceClaiming) || params().has("code");
}

async function renderClaim() {
  const primary = $("#claim-now-primary");
  if (getToken() && primary) primary.classList.add("hidden");

  const live = deviceClaimingLive();
  const panel = $("#claim-code-panel");
  const form = $("#claim-form");
  const signin = $("#claim-signin");
  $("#claim-soon")?.classList.toggle("hidden", live);
  if (!live) {
    panel?.classList.add("hidden");
    form?.classList.add("hidden");
    signin?.classList.add("hidden");
    return;
  }

  panel?.classList.remove("hidden");
  const preset = params().get("code") || "";
  if (preset && $("#code")) $("#code").value = preset;

  if (!getToken()) {
    form?.classList.add("hidden");
    if (signin) {
      const next = encodeURIComponent(location.pathname + location.search);
      signin.innerHTML = `<a class="button" href="/login?next=${next}">Sign in to link it</a> <a href="/register?next=${next}">or make an account</a>`;
      signin.classList.remove("hidden");
    }
    return;
  }

  signin?.classList.add("hidden");
  form?.classList.remove("hidden");
  if (!preset) $("#code")?.focus();
  form?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    if (button) {
      button.disabled = true;
      button.textContent = "Linking...";
    }
    try {
      const code = $("#code").value.trim().toUpperCase();
      const method = preset ? "qr" : "code";
      track("chamber_link_started", { method });
      const data = await api("/api/devices/claim", { method: "POST", jsonBody: { code } });
      // Sent from the chamber page, which has analytics. Never the code or the chamber id.
      trackNext("chamber_linked", { method });
      location.href = `/device?id=${encodeURIComponent(data.device.id)}`;
    } catch (err) {
      if (err.status === 403 && err.data?.code === "beta_full") {
        track("chamber_link_blocked", { reason: "beta_full" });
        $("#claim-code-panel")?.classList.add("hidden");
        $("#beta-full")?.classList.remove("hidden");
        return;
      }
      $("#error").textContent = err.message;
      $("#error").classList.remove("hidden");
      if (button) {
        button.disabled = false;
        button.textContent = "Link chamber";
      }
    }
  });
}

/* Alerts: account settings, one chamber's rules, and the one click unsubscribe page. */

const ALERT_STATUS = {
  sent: "Emailed",
  stub: "Saved here. Email alerts are off for now.",
  pending: "Sending",
  sending: "Sending",
  held: "Waiting for quiet hours to end",
  suppressed: "Not emailed, so you are not sent repeats",
  expired: "Not emailed, it cleared during quiet hours",
  unverified: "Not emailed, your email is not verified",
  muted: "Not emailed, alert emails are off",
  capped: "Not emailed, daily limit reached",
  failed: "Email could not be sent",
};
const ALERT_KIND = { open: "", recovered: "is-ok", milestone: "is-info", test: "is-info" };

function fmtWhen(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function alertItems(alerts) {
  if (!alerts.length) return "<li class='muted empty'>No alerts yet. When something needs you, it shows up here.</li>";
  return alerts
    .map(
      (a) => `<li class="${ALERT_KIND[a.kind] || ""}">
        <strong>${escapeHtml(a.title)}</strong>
        <span>${escapeHtml(a.detail)}</span>
        <small class="muted">${escapeHtml(fmtWhen(a.created_at))} · ${escapeHtml(ALERT_STATUS[a.status] || a.status)}</small>
      </li>`
    )
    .join("");
}

function deliveryNotice(data) {
  if (!data.email_ready) return "Verify your email to get alert emails. Alerts are still saved here.";
  if (data.prefs?.unsubscribed && !data.prefs?.email) return "You turned off alert emails from a link in an email. Turn on Email me alerts in alert settings to get them again.";
  if (data.delivery?.email !== "live") return "Email alerts are off for now.";
  return "";
}

function showAlertsStatus(text) {
  const box = $("#alerts-status");
  if (!box) return;
  box.textContent = text;
  box.classList.toggle("hidden", !text);
}

function timeZones(current) {
  let zones = [];
  try {
    zones = Intl.supportedValuesOf("timeZone");
  } catch {
    zones = ["America/Los_Angeles", "America/Denver", "America/Chicago", "America/New_York", "Europe/London", "Europe/Berlin", "Asia/Tokyo", "Australia/Sydney", "UTC"];
  }
  if (!zones.includes(current)) zones = [current, ...zones];
  return zones.map((z) => `<option value="${escapeHtml(z)}"${z === current ? " selected" : ""}>${escapeHtml(z.replaceAll("_", " "))}</option>`).join("");
}

function flash(el, text) {
  if (!el) return;
  el.textContent = text;
  clearTimeout(el._t);
  el._t = setTimeout(() => (el.textContent = ""), 6000);
}

async function renderAlertSettings() {
  const form = $("#alert-prefs");
  if (!form) return;
  const data = await api("/api/alerts");
  const fill = (view) => {
    const p = view.prefs;
    form.email.checked = Boolean(p.email);
    form.timezone.innerHTML = timeZones(p.timezone);
    form.cooldown_minutes.value = String(p.cooldown_minutes);
    if (form.cooldown_minutes.value !== String(p.cooldown_minutes)) {
      form.cooldown_minutes.insertAdjacentHTML("beforeend", `<option value="${Number(p.cooldown_minutes)}">${Number(p.cooldown_minutes)} minutes</option>`);
      form.cooldown_minutes.value = String(p.cooldown_minutes);
    }
    form.quiet_enabled.checked = Boolean(p.quiet?.enabled);
    form.quiet_start.value = p.quiet?.start || "22:00";
    form.quiet_end.value = p.quiet?.end || "07:00";
    showAlertsStatus(deliveryNotice(view));
  };
  fill(data);
  $("#alert-list").innerHTML = alertItems(data.alerts || []);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const msg = $("#alert-prefs-msg");
    try {
      const view = await api("/api/alerts/prefs", {
        method: "PUT",
        jsonBody: {
          email: form.email.checked,
          timezone: form.timezone.value,
          cooldown_minutes: Number(form.cooldown_minutes.value),
          quiet: { enabled: form.quiet_enabled.checked, start: form.quiet_start.value, end: form.quiet_end.value },
        },
      });
      fill(view);
      flash(msg, "Saved.");
    } catch (err) {
      flash(msg, err.message);
    }
  });
  $("#alert-test").addEventListener("click", async () => {
    const msg = $("#alert-prefs-msg");
    try {
      await api("/api/alerts/test", { method: "POST", jsonBody: {} });
      const fresh = await api("/api/alerts");
      $("#alert-list").innerHTML = alertItems(fresh.alerts || []);
      flash(msg, fresh.delivery?.email === "live" ? "Test alert sent. Check your inbox." : "Test alert saved below.");
    } catch (err) {
      flash(msg, err.status === 429 ? "That is enough tests for this hour." : err.message);
    }
  });
}

const STATE_LABEL = { temperature: "Temperature", humidity: "Humidity", water: "Water", offline: "Online", fruiting: "Fruiting day" };

async function loadDeviceCatalog() {
  const caps = await capabilities().catch(() => ({}));
  const [culinary, mine] = await Promise.all([
    api("/api/profiles?pack=culinary").catch(() => []),
    api("/api/me/profiles").catch(() => ({ profiles: [] })),
  ]);
  const off = caps.show_psilocybin === false ? [] : await api("/api/profiles?pack=psilocybin").catch(() => []);
  const own = (mine.profiles || []).map((item) => item.profile || item);
  const seen = new Set();
  const out = [];
  for (const row of [...(culinary || []), ...(off || []), ...own]) {
    if (!row?.id || seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row);
  }
  return { caps, profiles: out };
}

function canWriteDevice(device) {
  return Boolean(device?.controllable && device?.online);
}

function loginRedirect() {
  location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
}

/**
 * In-page sheet for unlinking: "Keep linked" is the big safe button, "Unlink" is red.
 * Resolves true only when the person taps Unlink.
 */
function confirmUnlink() {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "sheet";
    dialog.setAttribute("aria-labelledby", "sheet-title");
    dialog.innerHTML = `
      <h2 id="sheet-title">Unlink this chamber?</h2>
      <p class="muted">It leaves your account. Growing keeps working on the chamber itself, and you can link it again later.</p>
      <div class="sheet-actions">
        <button type="button" class="sheet-keep" value="keep">Keep linked</button>
        <button type="button" class="danger" value="unlink">Unlink</button>
      </div>`;
    const done = (yes) => {
      dialog.close();
      dialog.remove();
      resolve(yes);
    };
    dialog.querySelector(".sheet-keep").addEventListener("click", () => done(false));
    dialog.querySelector(".danger").addEventListener("click", () => done(true));
    dialog.addEventListener("cancel", (ev) => {
      ev.preventDefault();
      done(false);
    });
    document.body.append(dialog);
    if (typeof dialog.showModal === "function") {
      dialog.showModal();
      dialog.querySelector(".sheet-keep").focus();
    } else {
      dialog.remove();
      resolve(confirm("Unlink this chamber from your account? Growing still works on the chamber itself."));
    }
  });
}

/** Only mention a lost live connection after this long, so a short blip never shows a banner. */
const POLL_NOTICE_AFTER_MS = 2 * 60 * 1000;

/** Small "Live" / "Updating…" badge next to a page title. */
function setLiveBadge(el, state, at) {
  if (!el) return;
  clearTimeout(el._pollNoticeTimer);
  let shown = state;
  if (state === "polling") {
    const since = Number(el.dataset.pollingSince) || Date.now();
    el.dataset.pollingSince = String(since);
    const wait = since + POLL_NOTICE_AFTER_MS - Date.now();
    if (wait > 0) {
      shown = "quiet";
      el._pollNoticeTimer = setTimeout(() => setLiveBadge(el, "polling", at), wait);
    }
  } else if (state === "live" || state === "gone" || !state) {
    delete el.dataset.pollingSince;
  }
  const text = {
    cached: `Updating… showing what this phone saw ${ageText(at) || "earlier"}`,
    loading: "Updating…",
    // A working live connection is the normal case and says nothing about the chamber, so it shows nothing.
    live: "",
    polling: "Live updates paused. Numbers refresh every 30 seconds.",
    gone: "This chamber is no longer on your account.",
  }[shown] || "";
  el.textContent = text;
  el.dataset.state = shown;
  el.classList.toggle("hidden", !text);
}

function sortDeviceRows(rows, q, sort) {
  const shown = rows.filter((d) => {
    const hay = `${d.name} ${d.profile?.name || ""} ${d.profile?.species || ""} ${d.profile?.id || ""}`.toLowerCase();
    return !q || hay.includes(q);
  });
  shown.sort((a, b) => {
    if (sort === "status") return Number(b.online) - Number(a.online) || String(a.name).localeCompare(String(b.name));
    if (sort === "seen") return String(b.last_seen_at || "").localeCompare(String(a.last_seen_at || ""));
    return String(a.name).localeCompare(String(b.name));
  });
  return shown;
}

/**
 * Keep a device list current: paint the cached list, load the current one, then
 * apply per-device pushes from the account socket.
 */
function liveDeviceList({ cacheKey, onRows, onState }) {
  let rows = null;
  const cached = liveCache.get(cacheKey);
  if (cached?.data?.devices) {
    rows = cached.data.devices;
    onRows(rows, { cached: true });
    onState("cached", cached.at);
  } else onState("loading");
  const save = () => liveCache.set(cacheKey, { devices: rows });
  const live = keepLive({
    load: loadDeviceList,
    socketPath: "/api/live/socket",
    onData: (data) => {
      rows = data.devices || [];
      save();
      onRows(rows, { cached: false });
      onState(live?.live ? "live" : "polling");
    },
    onMessage: (msg) => {
      if (!rows) return;
      if (msg.type === "device" && msg.device?.id) {
        const i = rows.findIndex((d) => d.id === msg.device.id);
        if (i >= 0) rows[i] = msg.device;
        else rows.push(msg.device);
      } else if (msg.type === "device_removed" && msg.device_id) {
        rows = rows.filter((d) => d.id !== msg.device_id);
      } else return;
      save();
      onRows(rows, { cached: false, changed: msg.device?.id || msg.device_id });
    },
    onState: (s) => onState(s),
  });
  return live;
}

async function renderDevices() {
  // The cached paint runs synchronously; wait until the rest of this module (STATE_LABEL etc.) is initialized.
  await Promise.resolve();
  if (!getToken()) return loginRedirect();
  let rows = [];
  let fleet = false;
  let badge = ["loading"];
  const paint = () => {
    const q = ($("#devices-filter")?.value || "").toLowerCase();
    const sort = $("#devices-sort")?.value || "name";
    const mine = growableDevices(rows);
    // Filter and sort only help with a few chambers. None: one clear next step.
    $("#devices-toolbar")?.classList.toggle("hidden", mine.length < 2);
    $("#devices-intro")?.classList.toggle("hidden", !mine.length);
    $("#devices-add")?.classList.toggle("hidden", !mine.length);
    $("#devices-bulk")?.classList.toggle("hidden", !(fleet && mine.length > 1));
    // A connection badge means nothing until there is a chamber to watch.
    if (mine.length) setLiveBadge($("#devices-live"), ...badge);
    else setLiveBadge($("#devices-live"), "");
    if (!mine.length) {
      $("#devices-list").innerHTML = devicesEmptyHtml();
      return;
    }
    $("#devices-list").innerHTML = renderDeviceCards(sortDeviceRows(rows, q, sort), { empty: "No chambers match that search." });
  };
  $("#devices-filter")?.addEventListener("input", paint);
  $("#devices-sort")?.addEventListener("change", paint);
  const live = liveDeviceList({
    cacheKey: "devices",
    onRows: (next) => {
      rows = next;
      paint();
    },
    onState: (s, at) => {
      badge = [s, at];
      if (growableDevices(rows).length) setLiveBadge($("#devices-live"), s, at);
    },
  });
  capabilities()
    .then((caps) => {
      fleet = Boolean(caps.fleet);
      paint();
    })
    .catch(() => {});
  try {
    live.push(await loadDeviceList());
  } catch (err) {
    live.stop();
    throw err;
  }
}

async function renderDevice() {
  // The cached paint runs synchronously; wait until the rest of this module (STATE_LABEL etc.) is initialized.
  await Promise.resolve();
  if (!getToken()) return loginRedirect();
  const id = params().get("id") || "";
  if (!id) {
    $("#device-skeleton")?.classList.add("hidden");
    const box = $("#device-error");
    box.innerHTML = `Pick a chamber from your <a href="/devices">devices</a>.`;
    box.classList.remove("hidden");
    return;
  }
  const enc = encodeURIComponent(id);
  const alertsPath = `/api/devices/${enc}/alerts`;
  const cacheKey = `device:${id}`;
  const form = $("#rules-form");
  const view = { snapshot: null, catalog: null, controlsKey: "", built: false, rulesFilled: false, coachLegacy: null };

  const showCoachFor = (snap) => {
    const device = snap.device || {};
    // Off-menu grows get Coach when the server sent a coach block (off-menu visible to this owner).
    if (device.off_menu && !device.coach) return false;
    if (typeof snap.coach_available === "boolean") return snap.coach_available;
    return Boolean(view.coachLegacy);
  };

  const controlsBusy = () => {
    const controls = $("#device-controls");
    if (!controls) return false;
    if ($("#grow-picker")?.open) return true;
    return controls.dataset.dirty === "1" || controls.dataset.busy === "1" || controls.contains(document.activeElement);
  };

  // The chart always has a place on the page. One box lives for the whole visit: a controls repaint
  // replaces the slot, so the same box (with its mounted chart) is moved into the new slot, never rebuilt.
  const chartBox = () => {
    if (view.chartBox) return view.chartBox;
    const box = document.createElement("section");
    box.id = "reading-chart-box";
    box.className = "fleet-chart device-chart";
    box.setAttribute("aria-label", "Last 24 hours");
    box.innerHTML = `<div class="device-chart-state" role="status"></div><div id="reading-chart" class="hidden"></div>`;
    view.chartBox = box;
    return box;
  };

  const placeDeviceChart = (snap, device) => {
    const slot = $("#device-chart-slot");
    if (!slot) return;
    const box = chartBox();
    if (box.parentElement !== slot) slot.appendChild(box);
    // A snapshot without history (a socket message, a cached paint from an older build) keeps the last good one.
    if (Array.isArray(snap.history)) view.history = { history: snap.history, events: snap.events || [], range: snap.range || null };
    const have = view.history;
    const chartEl = box.querySelector("#reading-chart");
    const stateEl = box.querySelector(".device-chart-state");
    const ready = chartReady(have?.history);
    chartEl.classList.toggle("hidden", !ready);
    stateEl.classList.toggle("hidden", ready);
    if (!ready) {
      const loading = !Array.isArray(have?.history);
      stateEl.innerHTML = `<div class="device-chart-skeleton${loading ? "" : " is-empty"}" aria-hidden="true"></div><p class="muted">${escapeHtml(chartEmptyText(have?.history))}</p>`;
      if (loading) ensureHistory();
      return;
    }
    const chartKey = JSON.stringify([have.history, have.events, device.targets || null]);
    if (chartEl._history === chartKey) return;
    chartEl._history = chartKey;
    view.chart ||= mountReadingChart(chartEl, {
      title: "Last 24 hours",
      loadRange: (hours) => api(`/api/fleet/devices/${encodeURIComponent(id)}?hours=${hours}`),
    });
    view.chart.update({ history: have.history, events: have.events, range: have.range, device });
  };

  // If the snapshot came back without history, ask for it directly, a few times, so the chart never stays blank.
  const ensureHistory = () => {
    if (view.historyTry) return;
    view.historyTry = true;
    const attempt = async (n) => {
      try {
        const detail = await api(`/api/fleet/devices/${enc}?hours=24`);
        if (Array.isArray(detail.history)) {
          view.history = { history: detail.history, events: detail.events || [], range: detail.range || null };
          if (view.snapshot?.device) placeDeviceChart(view.snapshot, view.snapshot.device);
          return;
        }
      } catch {
        // retry below
      }
      if (n < 3) setTimeout(() => attempt(n + 1), 2000 * (n + 1));
      else view.historyTry = false;
    };
    setTimeout(() => attempt(0), 1500);
  };

  const bindUnlink = () => {
    $("#unlink-device")?.addEventListener("click", async () => {
      if (!(await confirmUnlink())) return;
      try {
        await api(`/api/fleet/devices/${enc}/unlink`, { method: "POST", jsonBody: { confirm: true } });
        liveCache.clear();
        location.href = "/devices";
      } catch (err) {
        flash($("#device-controls-msg"), err.message);
      }
    });
  };

  const paintControls = (force = false) => {
    const snap = view.snapshot;
    if (!snap?.device) return;
    const device = snap.device;
    const canWrite = canWriteDevice(device);
    const showCoach = showCoachFor(snap);
    const profiles = view.catalog?.profiles || (device.profile?.id ? [device.profile] : []);
    const key = JSON.stringify([canWrite, showCoach, device.name, device.profile?.id, device.stage, device.grow, device.chamber?.grow_phase, device.chamber?.grow_day, device.pending_start, device.last_start?.status, device.idle, device.recent_profiles, device.setpoints, device.light, device.controls, device.coach, device.capabilities, profiles.length, tempUnit()]);
    if (!force && key === view.controlsKey) return;
    if (!force && controlsBusy()) return;
    view.controlsKey = key;
    $("#dev-controls").innerHTML = renderControls(device, { profiles, canWrite, showCoach });
    const controls = $("#device-controls");
    bindDeviceControls(id, () => view.snapshot?.device, {
      canWrite,
      profiles: () => view.catalog?.profiles || profiles,
      onSent: () => {
        if (controls) delete controls.dataset.dirty;
        live.refresh();
      },
    });
    bindUnlink();
    // Rebuilding the form replaces #device-chart-slot. Put the live chart box back in the new slot
    // so a Coach or catalog repaint never leaves the graph missing.
    if (view.snapshot?.device) placeDeviceChart(view.snapshot, view.snapshot.device);
  };

  if (!view.unitBound) {
    view.unitBound = true;
    globalThis.addEventListener?.(UNIT_CHANGE, () => paintControls(true));
  }

  const swap = (sel, html) => {
    const el = $(sel);
    if (el && el._html !== html) {
      el.innerHTML = html;
      el._html = html;
    }
  };

  const buildDash = () => {
    if (view.built) return;
    view.built = true;
    const dash = $("#device-dash");
    dash.innerHTML = `
      <div id="dev-controls"></div>
      <div id="dev-commands"></div>`;
    dash.classList.remove("hidden");
  };

  const showStates = (states) => {
    swap(
      "#device-states",
      Object.entries(STATE_LABEL)
        .filter(([rule]) => rule !== "fruiting")
        .map(([rule, label]) => {
          const open = states?.[rule] === "open";
          const text = rule === "offline" ? chamberStatus(view.snapshot?.device).label : `${label} ${open ? "needs a look" : "ok"}`;
          return `<li class="${open ? "is-open" : "is-ok"}">${escapeHtml(text)}</li>`;
        })
        .join("")
    );
  };

  const fillRules = (rules, profiles) => {
    $("#grow-profile").innerHTML =
      `<option value="">Not tracking a grow</option>` +
      (profiles || []).map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("");
    $("#grow-profile").value = rules.grow?.profile_id || "";
    $("#grow-start").value = rules.grow?.started_on || "";
    for (const rule of ["temperature", "humidity", "water", "offline", "fruiting"]) form[`${rule}_enabled`].checked = Boolean(rules[rule]?.enabled);
    form.temperature_minutes.value = rules.temperature.minutes;
    form.humidity_minutes.value = rules.humidity.minutes;
    form.humidity_margin.value = rules.humidity.margin;
    form.water_below.value = rules.water.below;
    form.offline_minutes.value = rules.offline.minutes;
  };

  const paint = (snap, { cached = false } = {}) => {
    if (!snap?.device) return;
    view.snapshot = snap;
    const device = snap.device;
    const showCoach = showCoachFor(snap);
    $("#device-skeleton")?.classList.add("hidden");
    $("#device-error")?.classList.add("hidden");
    $("#device-name").textContent = device.name;
    document.title = `${device.name} · Shroom Labs`;
    $("#device-meta").textContent = deviceMetaLine(device, { showCoach });
    swap("#device-state", renderChamberStatus(device));
    buildDash();
    paintControls();
    placeDeviceChart(snap, device);
    // A card or link with #grow lands on the profile picker once it exists.
    // Not before its first check-in: the status at the top is what matters then.
    if (!view.jumped && location.hash === "#grow" && $("#grow") && device.last_seen_at) {
      view.jumped = true;
      $("#grow").scrollIntoView({ block: "start" });
      $("#device-controls [data-start-grow]")?.focus({ preventScroll: true });
    }
    swap("#dev-commands", renderCommandList(device.commands || []));
    swap("#dev-notes", renderReadonlyNotes(device));
    const alerts = snap.alerts;
    if (alerts) {
      showStates(alerts.states);
      if (!view.rulesFilled && !form.contains(document.activeElement)) {
        fillRules(alerts.rules, alerts.profiles);
        view.rulesFilled = true;
      }
      swap("#device-alerts", alertItems(alerts.alerts || []));
      $("#device-body")?.classList.add("hidden");
    } else if (!cached) {
      $("#device-body")?.classList.add("hidden");
    }
    if (!cached) liveCache.set(cacheKey, snap);
  };

  // 1. Whatever this phone saw last time, right away.
  const cached = liveCache.get(cacheKey);
  if (cached?.data?.device) {
    paint(cached.data, { cached: true });
    setLiveBadge($("#device-live"), "cached", cached.at);
  } else setLiveBadge($("#device-live"), "loading");

  // 2. Current data in one request, plus a socket for every change after that.
  const live = keepLive({
    load: () => loadDeviceSnapshot(id),
    socketPath: `/api/live/devices/${enc}/socket`,
    onData: (snap) => {
      paint(snap);
      setLiveBadge($("#device-live"), live?.live ? "live" : "polling");
    },
    onState: (s) => {
      setLiveBadge($("#device-live"), s);
      if (s === "gone") liveCache.clear();
    },
  });

  const snap = await loadDeviceSnapshot(id);
  live.push(snap);
  if (snap.coach_available == null) {
    view.coachLegacy = await coachAvailable();
    paintControls(true);
  }

  // 3. The profile catalog only feeds the profile picker; load it after the page is up.
  loadDeviceCatalog()
    .then((catalog) => {
      view.catalog = catalog;
      paintControls();
    })
    .catch(() => {});

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const msg = $("#rules-msg");
    const profile = $("#grow-profile").value;
    const started = $("#grow-start").value;
    if (profile && !started) {
      flash(msg, "Add the day you started the grow.");
      return;
    }
    try {
      const saved = await api(alertsPath, {
        method: "PUT",
        jsonBody: {
          temperature: { enabled: form.temperature_enabled.checked, minutes: Number(form.temperature_minutes.value) },
          humidity: { enabled: form.humidity_enabled.checked, minutes: Number(form.humidity_minutes.value), margin: Number(form.humidity_margin.value) },
          water: { enabled: form.water_enabled.checked, below: Number(form.water_below.value) },
          offline: { enabled: form.offline_enabled.checked, minutes: Number(form.offline_minutes.value) },
          fruiting: { enabled: form.fruiting_enabled.checked },
          grow: profile ? { profile_id: profile, started_on: started } : null,
        },
      });
      fillRules(saved.rules, saved.profiles || view.snapshot?.alerts?.profiles);
      flash(msg, "Saved.");
    } catch (err) {
      flash(msg, err.status === 429 ? "Too many changes this hour. Try again later." : err.message);
    }
  });
}

function numberOrUndefined(value) {
  if (value == null || value === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/** Run one write with its buttons disabled, so a fast second click cannot send it again. */
async function inFlight(form, run) {
  if (form.dataset.busy === "1") return;
  form.dataset.busy = "1";
  const buttons = [...form.querySelectorAll("button[type=submit], button[data-action]")];
  const was = buttons.map((b) => b.disabled);
  buttons.forEach((b) => (b.disabled = true));
  try {
    await run();
  } finally {
    buttons.forEach((b, i) => (b.disabled = was[i]));
    delete form.dataset.busy;
  }
}

/**
 * Wire the controls form. Climate sliders and the Coach switch save on their
 * own. Starting a grow still uses the Grow button. Status comes back through
 * the live snapshot, so nothing here reloads the page.
 */
function syncKnobPair(form, name) {
  const num = form.querySelector(`input[name="${name}"]`);
  const slider = form.querySelector(`input[data-sync="${name}"]`);
  if (!num || !slider) return;
  const min = Number(slider.min);
  const max = Number(slider.max);
  const n = Number(num.value);
  const value = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
  slider.value = value;
  const pct = ((value - min) / (max - min)) * 100;
  slider.style.setProperty("--pct", `${pct}%`);
}

function bindDeviceControls(id, currentDevice, { canWrite, profiles = () => [], onSent = () => {} }) {
  const form = $("#device-controls");
  const generalMsg = $("#device-controls-msg");
  if (!form) return;
  form.querySelectorAll("input[data-sync]").forEach((slider) => syncKnobPair(form, slider.dataset.sync));
  form.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-temp-unit]");
    if (!btn) return;
    ev.preventDefault();
    setTempUnit(btn.dataset.tempUnit);
  });
  const sendAction = (action, opts = {}) => {
    if (!canWrite || !action) return;
    const device = currentDevice() || {};
    const msg = generalMsg;
    inFlight(form, async () => {
      try {
        if (action === "name") {
          await api(`/api/fleet/devices/${encodeURIComponent(id)}`, {
            method: "PATCH",
            jsonBody: { name: form.device_name.value },
          });
          flash(msg, "Saved");
          onSent();
          return;
        }
        const payload = { request_id: newRequestId() };
        let sendAs = action;
        const has = (name) => form[name] && !form[name].disabled;
        if (action === "temperature" || action === "humidity" || action === "air" || action === "setpoints") {
          sendAs = "setpoints";
          if (action === "temperature" && has("temperature_c")) {
            const unit = form.temperature_c.dataset.displayUnit || tempUnit();
            payload.temperature_c = fromDisplayTemp(form.temperature_c.value, unit);
          }
          if (action === "humidity" && has("humidity_percent")) payload.humidity_percent = numberOrUndefined(form.humidity_percent.value);
          if (action === "air") {
            if (has("fan_speed_percent")) payload.fan_speed_percent = numberOrUndefined(form.fan_speed_percent.value);
            if (has("air_exchange_period_min")) payload.air_exchange_period_min = numberOrUndefined(form.air_exchange_period_min.value);
            if (has("air_exchange_run_sec")) payload.air_exchange_run_sec = numberOrUndefined(form.air_exchange_run_sec.value);
          }
        }
        if (action === "stop_grow") {
          sendAs = "stop_grow";
        }
        if (action === "profile") {
          // Start new grow: always the first stage, day 1, whatever the chamber shows right now.
          payload.profile_id = opts.profileId || form.profile_id.value;
          payload.new_grow = true;
        }
        if (action === "stage") {
          payload.grow_phase = form.grow_phase.value;
        }
        if (action === "grow_day") {
          sendAs = "stage";
          payload.grow_day = numberOrUndefined(form.grow_day.value);
        }
        if (action === "light") {
          const whitePct = numberOrUndefined(form.white_percent.value);
          payload.light = {
            sunrise_hour: numberOrUndefined(form.sunrise_hour.value),
            duration_hours: numberOrUndefined(form.duration_hours.value),
            white_percent: whitePct,
            red_percent: numberOrUndefined(form.red_percent.value),
            green_percent: numberOrUndefined(form.green_percent.value),
            blue_percent: numberOrUndefined(form.blue_percent.value),
          };
          const issues = collectStageLightIssues(payload.light);
          if (issues.length) throw new Error(issues[0].message);
        }
        if (action === "coach_mode") {
          payload.mode = form.coach_on?.checked ? "autopilot" : "advisor";
          payload.profile_id = form.profile_id.value || device.profile?.id;
        }
        const applied = await api(`/api/fleet/devices/${encodeURIComponent(id)}/apply`, {
          method: "POST",
          jsonBody: { action: sendAs, payload },
        });
        const result = applied.results?.[0];
        if (!result || result.status === "failed") throw new Error(resultMessage(result));
        clearTimeout(msg._t);
        msg.textContent =
          sendAs === "profile"
            ? "New grow sent. Waiting for the chamber."
            : sendAs === "stop_grow"
              ? "Stopping. The chamber goes idle at its next check-in."
              : result.status === "queued" ? "On its way" : "Saved";
        const picked = profiles().find((p) => p.id === payload.profile_id);
        if (sendAs === "profile" && !device.off_menu && !isOffMenu(picked)) track("profile_apply", { source: "device" });
        onSent();
      } catch (err) {
        flash(msg, err.message);
      }
    });
  };

  const picker = form.querySelector("#grow-picker");
  const fillPicker = () => {
    const body = picker?.querySelector("[data-picker-body]");
    if (!body) return;
    const device = currentDevice() || {};
    const recent = [device.profile?.id, ...(device.recent_profiles || [])].filter(Boolean);
    body.innerHTML = growPickerListHtml(profiles(), {
      query: picker.querySelector("[data-picker-search]")?.value || "",
      recentIds: [...new Set(recent)].slice(0, 5),
      favoriteIds: readFavorites(),
    });
  };
  form.addEventListener("click", (ev) => {
    const open = ev.target.closest("[data-start-grow]");
    if (open && picker) {
      ev.preventDefault();
      const search = picker.querySelector("[data-picker-search]");
      if (search) search.value = "";
      fillPicker();
      if (typeof picker.showModal === "function") picker.showModal();
      else picker.setAttribute("open", "");
      return;
    }
    if (ev.target.closest("[data-picker-close]")) {
      ev.preventDefault();
      picker?.close?.();
      return;
    }
    const stopBtn = ev.target.closest("[data-stop-grow]");
    if (stopBtn) {
      ev.preventDefault();
      stopBtn.blur();
      if (!globalThis.confirm?.(STOP_CONFIRM)) return;
      form.dataset.dirty = "1";
      cancelSaves();
      sendAction("stop_grow");
      return;
    }
    const fav = ev.target.closest("[data-fav]");
    if (fav) {
      ev.preventDefault();
      toggleFavorite(fav.dataset.fav);
      fillPicker();
      return;
    }
    const pick = ev.target.closest("[data-start-profile]");
    if (pick) {
      ev.preventDefault();
      picker?.close?.();
      // Focus left inside the form would hold off the repaint that shows the pending start.
      pick.blur();
      form.querySelector("[data-start-grow]")?.blur();
      form.dataset.dirty = "1";
      cancelSaves();
      sendAction("profile", { profileId: pick.dataset.startProfile });
    }
  });
  picker?.addEventListener("click", (ev) => {
    // A tap on the dimmed backdrop closes the sheet.
    if (ev.target === picker) picker.close?.();
  });

  const timers = {};
  const cancelSaves = () => {
    for (const action of Object.keys(timers)) {
      clearTimeout(timers[action]);
      delete timers[action];
    }
  };
  const queueSave = (action, immediate) => {
    if (!action) return;
    form.dataset.dirty = "1";
    clearTimeout(timers[action]);
    if (immediate) sendAction(action);
    else timers[action] = setTimeout(() => sendAction(action), 400);
  };

  form.addEventListener("input", (ev) => {
    const el = ev.target;
    if (!el) return;
    if (el.matches?.("[data-picker-search]")) {
      fillPicker();
      return;
    }
    form.dataset.dirty = "1";
    const name = el.dataset.sync || el.name;
    if (name && form.querySelector(`input[data-sync="${name}"]`)) {
      if (el.dataset.sync) {
        const num = form.querySelector(`input[name="${name}"]`);
        if (num) num.value = el.value;
      }
      syncKnobPair(form, name);
    }
    if (el.dataset.autosave && el.dataset.autosave !== "coach_mode" && el.dataset.autosave !== "stage" && el.dataset.autosave !== "name") {
      queueSave(el.dataset.autosave, false);
    }
  });
  form.addEventListener("change", (ev) => {
    const el = ev.target;
    const action = el?.dataset?.autosave;
    if (!action) return;
    queueSave(action, true);
  });
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    if (!canWrite) return;
    const action = ev.submitter?.dataset?.action;
    if (action) sendAction(action);
  });
}

function coachLabel(device) {
  if (device.off_menu && !device.coach) return "Off-menu";
  // The API only sends `coach` to users who can use Coach. No coach, no label.
  if (!device.coach) return "";
  if (device.coach.status === "paused") return `Paused: ${device.coach.pause_reason || "paused"}`;
  if (device.coach.mode === "autopilot") return "Coach adjusts";
  return "Coach suggests";
}

async function renderFleet() {
  // The cached paint runs synchronously; wait until the rest of this module (STATE_LABEL etc.) is initialized.
  await Promise.resolve();
  if (!getToken()) {
    location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    return;
  }
  const showError = (err) => {
    const box = $("#fleet-error");
    box.textContent = err.message || String(err);
    box.classList.remove("hidden");
  };
  const caps = await capabilities();
  if (!caps.fleet) {
    $("#fleet-off").classList.remove("hidden");
    return;
  }
  const detailId = params().get("id");
  if (detailId) {
    $("#fleet-detail").classList.remove("hidden");
    const cacheKey = `device:${detailId}`;
    let d = null;
    let fleetChart = null;
    const paintDetail = (data, { cached = false } = {}) => {
      if (!data?.device) return;
      d = data.device;
      $("#fleet-skeleton")?.classList.add("hidden");
      $("#detail-name").textContent = d.name;
      if (document.activeElement !== $("#rename-name")) $("#rename-name").value = d.name;
      $("#detail-meta").textContent = deviceMetaLine(d);
      $("#detail-alerts").innerHTML =
        (d.alerts || []).map((a) => `<li class="${escapeHtml(a.kind)}">${escapeHtml(a.message)}</li>`).join("") ||
        `<li class="info">No alerts right now.</li>`;
      const grow = growingLabels(d);
      $("#detail-stats").innerHTML = [
        ["Growing", d.profile || speciesLine(d) ? grow.title : "Nothing selected", ""],
        ...(grow.latin ? [["Species", grow.latin, ""]] : []),
        ...(grow.phase ? [["Phase", grow.phase, ""]] : []),
        ["Temperature", d.reading?.temperature == null ? null : formatTemp(d.reading.temperature), ""],
        ["Humidity", d.reading?.humidity, "%"],
        ...(d.reading?.water_level != null ? [["Water", d.reading.water_level, "%"]] : []),
        ["Temp target", d.setpoints?.temperature_c == null ? null : formatTemp(d.setpoints.temperature_c, tempUnit(), { style: "target" }), ""],
        ["Humidity target", d.setpoints?.humidity_percent, "%"],
        ...(d.coach ? [["Coach", coachLabel(d), ""]] : []),
      ]
        .map(([label, value, unit]) => `<div class="stat"><strong>${value == null || value === "" ? "Not reported" : `${safeDisplay(value)}${escapeHtml(unit)}`}</strong><span>${escapeHtml(label)}</span></div>`)
        .join("");
      $("#detail-when").textContent = readingWhenLine(d);
      fleetChart ||= mountReadingChart($("#reading-chart"), {
        title: "Readings",
        loadRange: (hours) => api(`/api/fleet/devices/${encodeURIComponent(detailId)}?hours=${hours}`),
      });
      fleetChart.update({ history: data.history || [], events: data.events || [], range: data.range || null, device: d });
      if (!cached) liveCache.set(cacheKey, data);
    };
    const cachedDetail = liveCache.get(cacheKey);
    if (cachedDetail?.data?.device) {
      paintDetail(cachedDetail.data, { cached: true });
      setLiveBadge($("#fleet-live"), "cached", cachedDetail.at);
    } else setLiveBadge($("#fleet-live"), "loading");
    const detailLive = keepLive({
      load: () => loadDeviceSnapshot(detailId),
      socketPath: `/api/live/devices/${encodeURIComponent(detailId)}/socket`,
      onData: (data) => {
        paintDetail(data);
        setLiveBadge($("#fleet-live"), detailLive?.live ? "live" : "polling");
      },
      onState: (st) => setLiveBadge($("#fleet-live"), st),
    });
    detailLive.push(await loadDeviceSnapshot(detailId));
    const back = document.querySelector("#fleet-detail .back-link a");
    if (back) back.insertAdjacentHTML("afterend", ` · <a href="/device?id=${encodeURIComponent(detailId)}">Open device page</a>`);
    fillLightInputs(d.light, {
      sunrise: $("#detail-sunrise"),
      duration: $("#detail-duration"),
      white: $("#detail-white"),
      red: $("#detail-red"),
      green: $("#detail-green"),
      blue: $("#detail-blue"),
      summary: $("#detail-light-summary"),
    });
    const lightForm = $("#detail-light-form");
    if (lightForm && d.controls?.light?.supported === false) {
      for (const el of lightForm.querySelectorAll("input, button, select")) el.disabled = true;
      lightForm.insertAdjacentHTML("afterbegin", `<p class="muted control-note">${escapeHtml(d.controls.light.note)}</p>`);
    } else if (lightForm && coachManagingTargets(d)) {
      for (const el of lightForm.querySelectorAll("input, button, select")) el.disabled = true;
      lightForm.insertAdjacentHTML("afterbegin", `<p class="muted control-note">${escapeHtml(COACH_MANAGES_NOTE)}</p>`);
    }
    bindLightForm(lightForm, {
      summary: $("#detail-light-summary"),
      status: $("#detail-light-msg"),
      send: async (light) => {
        const data = await api("/api/fleet/apply", {
          method: "POST",
          jsonBody: { action: "light", device_ids: [detailId], payload: { light, request_id: newRequestId() } },
        });
        const result = data.results?.[0];
        if (!result || result.status === "failed") throw new Error(resultMessage(result));
        return resultMessage(result);
      },
    });
    $("#rename-form").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      try {
        await api(`/api/fleet/devices/${encodeURIComponent(detailId)}`, {
          method: "PATCH",
          jsonBody: { name: $("#rename-name").value },
        });
        $("#rename-name").blur();
        detailLive.refresh();
      } catch (err) {
        showError(err);
      }
    });
    $("#unlink-device").addEventListener("click", async () => {
      if (!(await confirmUnlink())) return;
      try {
        await api(`/api/fleet/devices/${encodeURIComponent(detailId)}/unlink`, {
          method: "POST",
          jsonBody: { confirm: true },
        });
        location.href = "/fleet";
      } catch (err) {
        showError(err);
      }
    });
    return;
  }

  $("#fleet-list").classList.remove("hidden");
  let rows = [];
  let paintRows = () => {};
  const listLive = liveDeviceList({
    cacheKey: "devices",
    onRows: (next) => {
      rows = next;
      paintRows();
    },
    onState: (st, at) => setLiveBadge($("#fleet-live"), st, at),
  });
  const [list, groups, audit] = await Promise.all([
    loadDeviceList(),
    api("/api/fleet/groups"),
    api("/api/fleet/audit"),
  ]);
  const groupRows = groups.groups || [];
  // Coach column and bulk Coach mode appear only for users the server allows.
  const showCoachColumn = await coachAvailable();
  for (const el of document.querySelectorAll("[data-coach-only]")) el.classList.toggle("hidden", !showCoachColumn);
  if (!showCoachColumn) $('#bulk-action option[value="coach_mode"]')?.remove();
  // Only the boxes the chosen change needs. Profile and phase are picked from a list, never typed.
  const showBulkFields = () => {
    const action = $("#bulk-action")?.value || "";
    for (const el of document.querySelectorAll("[data-bulk-for]")) {
      const wanted = el.dataset.bulkFor.split(" ").includes(action);
      el.classList.toggle("hidden", !wanted || (el.hasAttribute("data-coach-only") && !showCoachColumn));
    }
  };
  $("#bulk-action")?.addEventListener("change", showBulkFields);
  showBulkFields();
  loadDeviceCatalog()
    .then((catalog) => {
      const picker = $("#bulk-profile");
      if (!picker) return;
      picker.innerHTML =
        `<option value="">Choose what you're growing</option>` +
        (catalog.profiles || [])
          .map((p) => {
            const stages = JSON.stringify((p.stage_list || []).map((st) => ({ id: st.id, name: st.name || st.id })));
            return `<option value="${escapeHtml(p.id)}" data-stages="${escapeHtml(stages)}">${escapeHtml(p.name)}${p.species ? ` (${escapeHtml(p.species)})` : ""}</option>`;
          })
          .join("");
    })
    .catch(() => {});
  $("#bulk-profile")?.addEventListener("change", (ev) => {
    let stages = [];
    try {
      stages = JSON.parse(ev.target.selectedOptions?.[0]?.dataset?.stages || "[]");
    } catch {
      stages = [];
    }
    $("#bulk-stage").innerHTML = stageOptionsHtml(stages);
  });
  $("#fleet-group-filter").innerHTML =
    `<option value="">All chambers</option>` +
    groupRows.map((g) => `<option value="${safeDisplay(g.id)}">${escapeHtml(g.name)}</option>`).join("");

  function selectedIds() {
    return [...document.querySelectorAll("#fleet-rows input[type=checkbox]:checked")].map((el) => el.value);
  }

  function syncFleetTempFields() {
    const unit = tempUnit();
    const field = tempDisplayField(unit);
    for (const el of document.querySelectorAll("[data-temp-unit-label]")) el.textContent = field.unit;
    const bulk = $("#bulk-temp");
    if (bulk) {
      bulk.min = field.min;
      bulk.max = field.max;
      bulk.step = field.step;
    }
  }

  function paint() {
    syncFleetTempFields();
    const q = ($("#fleet-filter").value || "").toLowerCase();
    const groupId = $("#fleet-group-filter").value;
    const sort = $("#fleet-sort").value;
    let shown = rows.filter((d) => {
      const hay = `${d.name} ${d.profile?.name || ""} ${d.profile?.id || ""}`.toLowerCase();
      if (q && !hay.includes(q)) return false;
      if (groupId && !(d.group_ids || []).includes(Number(groupId))) return false;
      return true;
    });
    shown.sort((a, b) => {
      if (sort === "status") return Number(b.online) - Number(a.online) || a.name.localeCompare(b.name);
      if (sort === "seen") return String(b.last_seen_at || "").localeCompare(String(a.last_seen_at || ""));
      return a.name.localeCompare(b.name);
    });
    $("#fleet-rows").innerHTML =
      shown
        .map(
          (d) => `<tr>
            <td><label class="cell-check"><input type="checkbox" value="${escapeHtml(d.id)}" aria-label="Select ${escapeHtml(d.name)}"></label></td>
            <td><a href="/fleet?id=${encodeURIComponent(d.id)}">${escapeHtml(d.name)}</a></td>
            <td>${escapeHtml(chamberStatus(d).label)}<br><span class="muted">${escapeHtml(lastSeenLine(d))}</span></td>
            <td>${d.reading ? `${d.reading.temperature == null ? "not reported" : safeDisplay(formatTemp(d.reading.temperature))} · ${safeDisplay(d.reading.humidity, "not reported")}%` : "No reading"}</td>
            <td>${escapeHtml(d.profile?.name || "None")}${d.profile?.species ? `<br><span class="muted">${escapeHtml(d.profile.species)}</span>` : ""}${d.stage ? `<br><span class="muted">${escapeHtml(d.stage.name)}</span>` : ""}</td>
            <td>${d.setpoints?.temperature_c == null ? "?" : safeDisplay(formatTemp(d.setpoints.temperature_c, tempUnit(), { style: "target" }))} · ${safeDisplay(d.setpoints?.humidity_percent, "?")}%</td>
            ${showCoachColumn ? `<td>${escapeHtml(coachLabel(d))}</td>` : ""}
            <td>${(d.alerts || []).map((a) => escapeHtml(a.message)).join(" ") || "None"}</td>
          </tr>`
        )
        .join("") || `<tr><td colspan="${showCoachColumn ? 8 : 7}" class="muted">No chambers yet.</td></tr>`;
  }

  globalThis.addEventListener?.(UNIT_CHANGE, () => {
    paint();
    if (typeof paintRows === "function") paintRows();
  });
  $("#fleet-filter").addEventListener("input", paint);
  $("#fleet-sort").addEventListener("change", paint);
  $("#fleet-group-filter").addEventListener("change", paint);
  $("#fleet-all").addEventListener("change", () => {
    for (const box of document.querySelectorAll("#fleet-rows input[type=checkbox]")) box.checked = $("#fleet-all").checked;
  });
  // Live pushes repaint the table but keep whatever boxes are ticked.
  paintRows = () => {
    const ticked = new Set(selectedIds());
    paint();
    for (const box of document.querySelectorAll("#fleet-rows input[type=checkbox]")) box.checked = ticked.has(box.value);
  };
  listLive.push(list);

  function bulkBody() {
    const action = $("#bulk-action").value;
    const payload = {};
    if (action === "setpoints") {
      if ($("#bulk-temp").value) payload.temperature_c = fromDisplayTemp($("#bulk-temp").value, tempUnit());
      if ($("#bulk-rh").value) payload.humidity_percent = Number($("#bulk-rh").value);
    }
    if (action === "profile" || action === "light" || action === "coach_mode") {
      if ($("#bulk-profile").value) payload.profile_id = $("#bulk-profile").value;
      if ($("#bulk-stage").value) payload.stage = $("#bulk-stage").value;
    }
    if (action === "light") {
      const light = {};
      if ($("#bulk-sunrise").value) light.sunrise_hour = Number($("#bulk-sunrise").value);
      if ($("#bulk-duration").value) light.duration_hours = Number($("#bulk-duration").value);
      if ($("#bulk-white").value) light.white_percent = Number($("#bulk-white").value);
      if ($("#bulk-red").value) light.red_percent = Number($("#bulk-red").value);
      if ($("#bulk-green").value) light.green_percent = Number($("#bulk-green").value);
      if ($("#bulk-blue").value) light.blue_percent = Number($("#bulk-blue").value);
      if (Object.keys(light).length) payload.light = light;
    }
    if (action === "air") {
      if ($("#bulk-fan").value) payload.fan_speed_percent = Number($("#bulk-fan").value);
      if ($("#bulk-air-period").value) payload.air_exchange_period_min = Number($("#bulk-air-period").value);
      if ($("#bulk-air-run").value) payload.air_exchange_run_sec = Number($("#bulk-air-run").value);
    }
    if (action === "stage") {
      if ($("#bulk-phase").value) payload.grow_phase = $("#bulk-phase").value;
      if ($("#bulk-day").value) payload.grow_day = Number($("#bulk-day").value);
    }
    if (action === "coach_mode") payload.mode = $("#bulk-coach").value;
    payload.request_id = newRequestId();
    return { action: action === "air" ? "setpoints" : action, payload, device_ids: selectedIds(), group_id: $("#fleet-group-filter").value ? Number($("#fleet-group-filter").value) : undefined };
  }

  async function runBulk(path) {
    const body = bulkBody();
    if (!body.device_ids.length && !body.group_id) throw new Error("Pick at least one chamber.");
    if (body.device_ids.length) delete body.group_id;
    const data = await api(path, { method: "POST", jsonBody: body });
    const preview = path.endsWith("/preview");
    $("#bulk-results").innerHTML = (data.results || [])
      .map((r) => {
        const label = preview ? (r.status === "ok" ? "Ready to send" : r.status) : r.status === "failed" ? "Failed" : commandStatusLabel(r.status);
        const detail = preview ? r.error || r.message || "" : resultMessage(r);
        return `<li><strong>${escapeHtml(r.name || r.device_id)}</strong> · ${escapeHtml(label)}${detail ? ` · ${escapeHtml(detail)}` : ""}</li>`;
      })
      .join("");
  }
  let bulkBusy = false;
  async function guardedBulk(button, path) {
    if (bulkBusy) return;
    bulkBusy = true;
    button.disabled = true;
    try {
      await runBulk(path);
    } finally {
      bulkBusy = false;
      button.disabled = false;
    }
  }
  $("#bulk-preview").addEventListener("click", (ev) => guardedBulk(ev.currentTarget, "/api/fleet/preview").catch(showError));
  $("#bulk-apply").addEventListener("click", (ev) => guardedBulk(ev.currentTarget, "/api/fleet/apply").catch(showError));

  function paintGroups() {
    $("#group-list").innerHTML =
      groupRows
        .map(
          (g) => `<li>
            <div><strong>${escapeHtml(g.name)}</strong><p class="muted">${(g.device_ids || []).length} chambers</p></div>
            <div class="row">
              <button type="button" class="secondary" data-assign="${g.id}">Assign selected</button>
              <button type="button" class="secondary" data-rename="${g.id}">Rename</button>
            </div>
          </li>`
        )
        .join("") || `<li class="muted">No groups yet.</li>`;
  }
  paintGroups();
  $("#group-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try {
      await api("/api/fleet/groups", { method: "POST", jsonBody: { name: $("#group-name").value } });
      location.reload();
    } catch (err) {
      showError(err);
    }
  });
  $("#group-list").addEventListener("click", async (ev) => {
    const assign = ev.target?.dataset?.assign;
    const rename = ev.target?.dataset?.rename;
    try {
      if (assign) {
        await api(`/api/fleet/groups/${assign}/members`, { method: "POST", jsonBody: { device_ids: selectedIds() } });
        location.reload();
      }
      if (rename) {
        const next = prompt("Group name");
        if (!next) return;
        await api(`/api/fleet/groups/${rename}`, { method: "PATCH", jsonBody: { name: next } });
        location.reload();
      }
    } catch (err) {
      showError(err);
    }
  });
  $("#fleet-audit").innerHTML =
    (audit.entries || [])
      .map((e) => `<li><strong>${escapeHtml(e.action)}</strong> · ${escapeHtml(e.scope)} · ${escapeHtml(e.created_at)}</li>`)
      .join("") || `<li class="muted">No changes yet.</li>`;
}

async function renderUnsubscribe() {
  const msg = $("#unsub-msg");
  const token = params().get("token") || "";
  history.replaceState(null, "", location.pathname);
  try {
    if (!token) throw new Error("missing");
    await api("/api/alerts/unsubscribe", { method: "POST", jsonBody: { token } });
    msg.textContent = "Done. You will not get alert emails from Shroom Labs anymore. Alerts still show in your account, and you can switch emails back on there.";
  } catch (err) {
    msg.textContent =
      err.status === 429
        ? "Too many tries from here. Wait a bit, or sign in and turn off alert emails in your account."
        : "This link has expired or is not valid. Sign in and turn off alert emails in your account settings instead.";
  }
  $("#unsub-next").classList.remove("hidden");
}

/* Netlify forms: post in the page so people stay on the site. Netlify reads the form-name field. */
async function postNetlifyForm(form) {
  const res = await fetch("/", { method: "POST", body: new FormData(form) });
  if (!res.ok) throw new Error("That did not send. Check your connection and try again.");
}

function wireWaitlistForms() {
  document.querySelectorAll('form[name="beta-waitlist"]').forEach((form) => {
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const page = form.elements.namedItem("page_url");
      if (page) page.value = location.href.slice(0, 300);
      const msg = form.querySelector("[data-waitlist-msg]");
      const button = form.querySelector('button[type="submit"]');
      if (button) button.disabled = true;
      try {
        await postNetlifyForm(form);
        form.reset();
        if (msg) msg.textContent = "You're on the list. We'll email you when a spot opens.";
      } catch (err) {
        if (msg) msg.textContent = err.message;
      } finally {
        if (button) button.disabled = false;
      }
    });
  });
}

async function renderFeedback() {
  const gate = $("#feedback-gate");
  const form = $("#feedback-form");
  const thanks = $("#feedback-thanks");
  const say = (html) => {
    gate.innerHTML = html;
    gate.classList.remove("hidden");
  };
  if (!getToken()) {
    say(`Feedback is for beta testers. <a href="/login?next=${encodeURIComponent("/account/feedback")}">Sign in</a> first.`);
    return;
  }
  let me;
  let devices;
  try {
    me = await api("/api/me");
    devices = linkedDevices((await api("/api/fleet/devices")).devices);
  } catch (err) {
    if (err.status === 401) {
      location.href = `/login?next=${encodeURIComponent("/account/feedback")}`;
      return;
    }
    say(escapeHtml(err.message));
    return;
  }
  if (!devices.length) {
    say(`Feedback is for beta testers with a linked chamber. <a href="/claim">Link your chamber</a> first, then come back.`);
    return;
  }
  gate.classList.add("hidden");
  form.classList.remove("hidden");
  const picker = $("#feedback-device");
  picker.innerHTML = deviceOptions(devices, params().get("device") || "");
  const preset = params().get("type");
  if (preset) form.querySelector(`input[name="type"][value="${CSS.escape(preset)}"]`)?.click();
  const err = $("#feedback-error");
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    err.classList.add("hidden");
    const file = form.elements.namedItem("screenshot")?.files?.[0];
    const problem = screenshotProblem(file);
    if (problem) {
      err.textContent = problem;
      err.classList.remove("hidden");
      return;
    }
    const device = devices.find((d) => d.id === picker.value) || null;
    fillHidden(form, { me, device, href: document.referrer || location.href, userAgent: navigator.userAgent });
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = "Sending...";
    try {
      const type = String(new FormData(form).get("type") || "other");
      await postNetlifyForm(form);
      track("feedback_sent", { source: "beta_form", type: /^[a-z_]{1,20}$/.test(type) ? type : "other" });
      form.reset();
      form.classList.add("hidden");
      thanks.classList.remove("hidden");
      thanks.focus?.();
    } catch (e) {
      err.textContent = e.message;
      err.classList.remove("hidden");
    } finally {
      button.disabled = false;
      button.textContent = "Send feedback";
    }
  });
  $("#feedback-again")?.addEventListener("click", () => {
    thanks.classList.add("hidden");
    form.classList.remove("hidden");
  });
}
