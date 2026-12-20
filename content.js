// ==UserScript==
// @name         Upwork Lead Scraper(v3)
// @namespace    https://greasyfork.org/users/ghsjulian
// @version      3.1.0
// @description  Scans Upwork job listings for existing external websites with zero activity, supports auto-pagination, JSON/CSV export, dashboard sync, and a responsive animated UI.
// @author       Ghs Julian
// @match        https://www.upwork.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=upwork.com
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM_download
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_notification
// @connect      localhost
// @connect      127.0.0.1
// ==/UserScript==

(() => {
  "use strict";

  const STORAGE_KEY = "upwork_website_jobs_v3";
  const STATE_KEY = "upwork_auto_paginate_v3";
  const UI_STATE_KEY = "upwork_ui_open_v3";
  const SETTINGS_KEY = "upwork_scraper_settings_v3";

  const DEFAULT_SETTINGS = {
    apiUrl: "https://upwork-lead-scraper.onrender.com", //"http://localhost:3000",
    maxPages: 30,
    autoScanOnLoad: true,
    skipWithActivity: true,
    openDashboardAfterSync: true,
    pagePollDelayMs: 900,
    excludedDomains: [
      "upwork.com",
      "upwork.net",
      "loom.com",
      "figma.com",
      "github.com",
      "drive.google.com",
      "docs.google.com",
    ],
  };

  let autoTimer = null;
  let isOpen = true;
  let settingsOpen = false;

  // --- Storage & Settings Helpers ---
  const gmGet = (key, fallback) => {
    try {
      if (typeof GM_getValue === "function") {
        const val = GM_getValue(key, null);
        if (val !== null && val !== undefined) return val;
      }
    } catch {
      // fallback to localStorage
    }
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };

  const gmSet = (key, value) => {
    try {
      if (typeof GM_setValue === "function") {
        GM_setValue(key, value);
      }
    } catch {
      // ignore
    }
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore
    }
  };

  const getSettings = () => {
    const saved = gmGet(SETTINGS_KEY, {});
    return {
      ...DEFAULT_SETTINGS,
      ...(typeof saved === "object" && saved !== null ? saved : {}),
      apiUrl: String(saved?.apiUrl || DEFAULT_SETTINGS.apiUrl)
        .trim()
        .replace(/\/+$/, ""),
      maxPages: Math.max(1, Math.min(500, Number(saved?.maxPages) || 30)),
      excludedDomains: Array.isArray(saved?.excludedDomains)
        ? saved.excludedDomains
        : DEFAULT_SETTINGS.excludedDomains,
    };
  };

  const notify = (title, text) => {
    console.log(`[Upwork Scraper] ${title}: ${text}`);
    try {
      if (typeof GM_notification === "function") {
        GM_notification({ title, text, timeout: 3000 });
      }
    } catch {
      // ignore in restricted browsers
    }
  };

  const cleanText = (str = "") =>
    String(str)
      .replace(/[\r\n]+/g, " ")
      .replace(/\s+/g, " ")
      .replace(/\s+([.,!?;:])/g, "$1")
      .trim();

  const extractExistingWebsite = (text) => {
    const { excludedDomains } = getSettings();
    const urlRegex =
      /\b(?:https?:\/\/|www\.)[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s<>"'`)\],;]*)?|\b[a-z0-9-]+(?:\.(?:com|net|org|io|co|ai|app|dev|xyz|me|us|uk|ca|au|info|biz|store|shop|site|online))(?:\/[^\s<>"'`)\],;]*)?/gi;

    const matches = text.match(urlRegex) || [];
    for (const raw of matches) {
      const candidate = raw
        .replace(/[.,!?;:)\]]+$/, "")
        .replace(/^www\./i, "https://www.");
      const normalized = /^https?:\/\//i.test(candidate)
        ? candidate
        : `https://${candidate}`;

      try {
        const parsed = new URL(normalized);
        const host = parsed.hostname.toLowerCase();
        if (excludedDomains.some((d) => host === d || host.endsWith(`.${d}`))) {
          continue;
        }
        return parsed.toString().replace(/\/$/, "");
      } catch {
        // ignore invalid URL
      }
    }
    return "";
  };

  const extractActivityStats = (container) => {
    const raw = cleanText(container?.innerText || container?.textContent || "");

    const matchNum = (patterns) => {
      for (const re of patterns) {
        const m = raw.match(re);
        if (m && m[1] !== undefined) return String(m[1]).trim();
      }
      return "";
    };

    const total_invite = matchNum([
      /invites?\s*\(\s*(\d+)\s*\)/i,
      /invites?\s*:\s*(\d+)/i,
    ]);
    const sent = matchNum([/sent\s*:\s*(\d+)/i]);
    const pending = matchNum([/pending\s*:\s*(\d+)/i]);
    const accepted = matchNum([/accepted\s*:\s*(\d+)/i]);
    const decliend = matchNum([/declined?\s*:\s*(\d+)/i]);
    const interviewsCount = matchNum([
      /interviews?\s*\(\s*(\d+)\s*\)/i,
      /interviews?\s*:\s*(\d+)/i,
    ]);

    const num = (v) => Number(v || 0);
    const is_interviewing =
      num(interviewsCount) > 0 || /interviewing/i.test(raw) ? "true" : "false";

    return {
      is_interviewing,
      total_invite,
      sent,
      pending,
      accepted,
      decliend,
      hasActivity:
        num(total_invite) > 0 ||
        num(sent) > 0 ||
        num(pending) > 0 ||
        num(interviewsCount) > 0 ||
        is_interviewing === "true",
    };
  };

  const loadSaved = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const getAutoState = () => {
    try {
      const parsed = JSON.parse(
        sessionStorage.getItem(STATE_KEY) || '{"running":false,"pages":0}',
      );
      return {
        running: Boolean(parsed?.running),
        pages: Number(parsed?.pages || 0),
      };
    } catch {
      return { running: false, pages: 0 };
    }
  };

  const getUiOpenState = () => {
    try {
      const val = sessionStorage.getItem(UI_STATE_KEY);
      return val === null ? true : val === "true";
    } catch {
      return true;
    }
  };

  const setUiOpenState = (open) => {
    try {
      sessionStorage.setItem(UI_STATE_KEY, String(open));
    } catch {
      // ignore
    }
  };

  const updateUI = () => {
    const countEl = document.getElementById("upw-count");
    const autoBtn = document.getElementById("upw-auto-btn");
    const toggleBtn = document.getElementById("minimize-tool");
    const state = getAutoState();
    const settings = getSettings();

    if (countEl) countEl.textContent = `Saved: ${loadSaved().length}`;
    if (autoBtn) {
      autoBtn.textContent = state.running
        ? `Stop (${state.pages}/${settings.maxPages}p)`
        : "⏭️ Auto Pages";
      autoBtn.style.background = state.running ? "#d97706" : "#7c3aed";
    }
    if (toggleBtn) {
      toggleBtn.classList.toggle("is-running", state.running);
      toggleBtn.title = state.running
        ? `Auto-scanning (${state.pages}p) • Click to toggle panel`
        : "Toggle Upwork Scraper Panel";
    }
  };

  const saveData = (arr) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(arr));
    } catch (err) {
      console.warn("[Upwork Scraper] localStorage write failed:", err);
    }
    window.__upworkWebsiteJobs = arr;
    updateUI();
  };

  const setAutoState = (next) => {
    try {
      sessionStorage.setItem(STATE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    updateUI();
  };

  const parseArticle = (article) => {
    const settings = getSettings();
    const activity = extractActivityStats(article);
    if (settings.skipWithActivity && activity.hasActivity) return null;

    const uid =
      article.getAttribute("data-ev-job-uid") ||
      article.getAttribute("data-test-key") ||
      "";

    const titleLink = article.querySelector(
      'a[data-test="job-tile-title-link"], h2 a, a[href*="/jobs/"]',
    );
    const titleEl = titleLink || article.querySelector("h2");
    const descEl = article.querySelector(
      '[data-test="UpCLineClamp JobDescription"] p, [data-test="JobDescription"], p.body-medium',
    );
    const paymentEl = article.querySelector('[data-test="payment-verified"]');
    const locationEl = article.querySelector(
      '[data-test="location"] .rr-mask, [data-test="location"]',
    );
    const spentEl = article.querySelector('[data-test="total-spent"]');
    const ratingEl = article.querySelector(
      '[data-test="total-feedback"] .air3-rating-value-text, [data-test="total-feedback"] .sr-only',
    );

    const service_name = cleanText(titleEl?.textContent || "");
    const service_details = cleanText(descEl?.textContent || "");
    const existing_website = extractExistingWebsite(service_details);
    if (!existing_website) return null;

    const origin = window.location.origin || "https://www.upwork.com";
    const href = titleLink?.getAttribute("href") || "";
    let current_job_link = "";
    if (href) {
      try {
        current_job_link = new URL(href, origin).toString();
      } catch {
        current_job_link = href;
      }
    } else if (uid) {
      current_job_link = `${origin}/jobs/~${uid}`;
    }

    const paymentRaw = cleanText(paymentEl?.textContent || "");
    const payment_status = /payment verified/i.test(paymentRaw)
      ? "Payment verified"
      : /payment unverified/i.test(paymentRaw)
        ? "Payment unverified"
        : paymentRaw;

    const locationText = cleanText(
      (locationEl?.textContent || "").replace(/^Location\s*/i, ""),
    );
    const spent = cleanText(spentEl?.textContent || "");
    const ratingMatch = (ratingEl?.textContent || "").match(/\d+(?:\.\d+)?/);
    const rating = ratingMatch ? ratingMatch[0] : "0";

    return {
      id: uid || `${service_name}::${existing_website}`,
      service_name,
      service_details,
      payment_status,
      location: locationText,
      spent,
      rating,
      existing_website,
      is_interviewing: activity.is_interviewing,
      total_invite: activity.total_invite,
      sent: activity.sent,
      pending: activity.pending,
      accepted: activity.accepted,
      decliend: activity.decliend,
      current_job_link,
    };
  };

  const scanPage = () => {
    const existing = loadSaved();
    const map = new Map(
      existing.map((x) => [
        x.id || `${x.service_name}::${x.existing_website}`,
        x,
      ]),
    );

    const articles = document.querySelectorAll(
      'article[data-test="JobTile"], section[data-test="JobsList"] article',
    );

    let added = 0;
    articles.forEach((article) => {
      const parsed = parseArticle(article);
      if (!parsed) return;
      if (!map.has(parsed.id)) {
        map.set(parsed.id, parsed);
        added++;
      }
    });

    const merged = Array.from(map.values());
    saveData(merged);
    console.log(
      `[Upwork Scraper] Tiles: ${articles.length} | Added: ${added} | Total: ${merged.length}`,
    );
    return { total: merged.length, added };
  };

  const postToDashboard = (payload, apiUrl) =>
    new Promise((resolve, reject) => {
      if (typeof GM_xmlhttpRequest === "function") {
        GM_xmlhttpRequest({
          method: "POST",
          url: `${apiUrl}/save-data`,
          headers: { "Content-Type": "application/json" },
          data: JSON.stringify(payload),
          onload: (res) => {
            if (res.status >= 200 && res.status < 300) resolve(res);
            else reject(new Error(`Upload failed with status ${res.status}`));
          },
          onerror: (err) => reject(err),
        });
        return;
      }
      fetch(`${apiUrl}/save-data`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
        .then((res) => {
          if (!res.ok)
            throw new Error(`Upload failed with status ${res.status}`);
          resolve(res);
        })
        .catch(reject);
    });

  const openDashboard = async () => {
    const settings = getSettings();
    const data = loadSaved().map(({ id, ...rest }) => rest);
    try {
      await postToDashboard(data, settings.apiUrl);
      notify(
        "Dashboard Sync",
        `Uploaded ${data.length} leads to ${settings.apiUrl}`,
      );
    } catch (error) {
      console.warn("[Upwork Scraper] Dashboard sync failed:", error);
      notify("Dashboard Sync Failed", String(error?.message || error));
    } finally {
      if (settings.openDashboardAfterSync) {
        window.open(settings.apiUrl, "_blank", "noopener");
      }
    }
  };

  const downloadJSON = () => {
    const data = loadSaved().map(({ id, ...rest }) => rest);
    const json = JSON.stringify(data, null, 2);
    const filename = `upwork-leads-${new Date().toISOString().slice(0, 10)}.json`;
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadCSV = () => {
    const data = loadSaved().map(({ id, ...rest }) => rest);
    if (!data.length) return;
    const headers = Object.keys(data[0]);
    const escapeCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [
      headers.map(escapeCell).join(","),
      ...data.map((row) => headers.map((h) => escapeCell(row[h])).join(",")),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `upwork-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const copyJSON = async () => {
    const data = loadSaved().map(({ id, ...rest }) => rest);
    try {
      await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
      notify("Copied", `${data.length} leads copied as JSON.`);
    } catch {
      notify("Copy Failed", "Clipboard permission denied.");
    }
  };

  const clearData = () => {
    localStorage.removeItem(STORAGE_KEY);
    window.__upworkWebsiteJobs = [];
    updateUI();
  };

  const findNextButton = () => {
    const candidates = Array.from(
      document.querySelectorAll(
        'button[data-test="next-page"], a[data-test="next-page"], [aria-label*="Next" i], .air3-pagination button, nav button, nav a',
      ),
    );
    return candidates.find((el) => {
      const text = cleanText(el.textContent || "").toLowerCase();
      const label = (el.getAttribute("aria-label") || "").toLowerCase();
      const disabled =
        el.disabled ||
        el.getAttribute("aria-disabled") === "true" ||
        el.classList.contains("is-disabled");
      return (
        !disabled &&
        (text === "next" ||
          text.includes("next") ||
          label.includes("next page") ||
          el.dataset.test === "next-page")
      );
    });
  };

  const stopAuto = (reason = "Stopped") => {
    clearTimeout(autoTimer);
    const state = getAutoState();
    setAutoState({ ...state, running: false });
    notify("Auto Pages", reason);
  };

  const stepAuto = () => {
    const settings = getSettings();
    const state = getAutoState();
    if (!state.running) return;

    scanPage();
    const nextPages = state.pages + 1;
    setAutoState({ running: true, pages: nextPages });

    if (nextPages >= settings.maxPages) {
      stopAuto(`reached maxPages (${settings.maxPages})`);
      return;
    }

    const nextBtn = findNextButton();
    if (!nextBtn) {
      stopAuto("finished (no Next button)");
      return;
    }

    const firstUidBefore =
      document
        .querySelector('article[data-test="JobTile"]')
        ?.getAttribute("data-ev-job-uid") || "";

    nextBtn.click();

    let checks = 0;
    const poll = () => {
      if (!getAutoState().running) return;
      checks++;
      const firstUidAfter =
        document
          .querySelector('article[data-test="JobTile"]')
          ?.getAttribute("data-ev-job-uid") || "";

      if (firstUidAfter && firstUidAfter !== firstUidBefore) {
        autoTimer = setTimeout(stepAuto, settings.pagePollDelayMs);
        return;
      }
      if (checks >= 16) {
        stopAuto("finished (page did not change)");
        return;
      }
      autoTimer = setTimeout(poll, 500);
    };

    autoTimer = setTimeout(poll, 800);
  };

  const toggleAuto = () => {
    const state = getAutoState();
    if (state.running) {
      stopAuto("paused by user");
    } else {
      setAutoState({ running: true, pages: 0 });
      stepAuto();
    }
  };

  // --- Styles ---
  document.getElementById("upw-bar")?.remove();
  document.getElementById("minimize-tool")?.remove();
  document.getElementById("upw-settings-panel")?.remove();

  if (!document.getElementById("upw-bar-style")) {
    const style = document.createElement("style");
    style.id = "upw-bar-style";
    style.textContent = `
      @keyframes upw-spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }

      @keyframes upw-pulse {
        0%, 100% { box-shadow: 0 0 0 0 rgba(217, 119, 6, 0.7); }
        50% { box-shadow: 0 0 0 8px rgba(217, 119, 6, 0); }
      }

      #upw-bar {
        position: fixed;
        bottom: calc(20px + env(safe-area-inset-bottom, 0px));
        right: 72px;
        width: auto;
        max-width: calc(100vw - 92px);
        z-index: 999998;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 7px;
        padding: 10px 14px;
        background: rgba(15, 23, 42, 0.95);
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        color: #fff;
        border: 1px solid rgba(56, 189, 248, 0.25);
        border-radius: 12px;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
        font-family: system-ui, -apple-system, sans-serif;
        font-size: 12px;
        box-sizing: border-box;
        transform-origin: bottom right;
        transition: opacity 0.28s cubic-bezier(0.22, 1, 0.36, 1),
                    transform 0.28s cubic-bezier(0.22, 1, 0.36, 1),
                    visibility 0.28s;
      }

      #upw-bar.upw-hidden {
        opacity: 0;
        transform: translateY(14px) scale(0.92);
        pointer-events: none;
        visibility: hidden;
      }

      #upw-count {
        font-weight: 700;
        color: #38bdf8;
        margin-right: 4px;
        white-space: nowrap;
        font-size: 13px;
      }

      .upw-btn {
        color: #fff;
        border: none;
        border-radius: 8px;
        padding: 7px 10px;
        cursor: pointer;
        font-weight: 600;
        font-size: 12px;
        white-space: nowrap;
        transition: transform 0.15s ease, filter 0.15s ease;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
      }

      .upw-btn:hover { filter: brightness(1.12); transform: translateY(-1px); }
      .upw-btn:active { transform: scale(0.95); }

      #upw-settings-panel {
        position: fixed;
        bottom: calc(82px + env(safe-area-inset-bottom, 0px));
        right: 18px;
        width: min(360px, calc(100vw - 36px));
        z-index: 999999;
        background: rgba(15, 23, 42, 0.98);
        color: #e2e8f0;
        border: 1px solid rgba(56, 189, 248, 0.35);
        border-radius: 12px;
        padding: 14px;
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.6);
        font-family: system-ui, -apple-system, sans-serif;
        font-size: 12px;
        display: none;
        flex-direction: column;
        gap: 10px;
        box-sizing: border-box;
      }

      #upw-settings-panel.is-open { display: flex; }

      #upw-settings-panel label {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-weight: 600;
        color: #94a3b8;
      }

      #upw-settings-panel input[type="text"],
      #upw-settings-panel input[type="number"] {
        background: #020617;
        color: #fff;
        border: 1px solid #334155;
        border-radius: 6px;
        padding: 6px 8px;
        font-size: 12px;
      }

      .upw-check {
        flex-direction: row !important;
        align-items: center !important;
        gap: 8px !important;
        color: #e2e8f0 !important;
        cursor: pointer;
      }

      #minimize-tool {
        position: fixed;
        bottom: calc(20px + env(safe-area-inset-bottom, 0px));
        right: 18px;
        z-index: 999999;
        width: 44px;
        height: 44px;
        border-radius: 50%;
        color: #fff;
        background: #0f172a;
        border: 1.5px solid rgba(56, 189, 248, 0.5);
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        outline: none;
        transition: transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1),
                    background 0.25s ease,
                    border-color 0.25s ease;
      }

      #minimize-tool:hover { transform: scale(1.1) rotate(35deg); background: #1e293b; border-color: #38bdf8; }
      #minimize-tool:active { transform: scale(0.92); }
      #minimize-tool svg { transition: transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1); }
      #minimize-tool.is-closed svg { transform: rotate(-180deg); }
      #minimize-tool.is-running { border-color: #f59e0b; animation: upw-pulse 1.8s infinite; }
      #minimize-tool.is-running svg { animation: upw-spin 4s linear infinite; }

      #minimize-tool::after {
        content: "";
        position: absolute;
        top: 1px;
        right: 1px;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background: #f59e0b;
        border: 2px solid #0f172a;
        opacity: 0;
        transform: scale(0);
        transition: opacity 0.2s ease, transform 0.2s ease;
      }
      #minimize-tool.is-running::after { opacity: 1; transform: scale(1); }

      @media (max-width: 640px) {
        #upw-bar {
          left: 12px;
          right: 12px;
          bottom: calc(70px + env(safe-area-inset-bottom, 0px));
          width: auto;
          max-width: none;
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
          padding: 12px;
          transform-origin: bottom center;
        }
        #upw-count {
          grid-column: 1 / -1;
          text-align: center;
          padding-bottom: 4px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.1);
          margin-right: 0;
        }
        .upw-btn { padding: 10px 8px; width: 100%; }
        #upw-clr-btn { grid-column: 1 / -1; }
        #upw-settings-panel {
          left: 12px;
          right: 12px;
          width: auto;
          bottom: calc(270px + env(safe-area-inset-bottom, 0px));
        }
        #minimize-tool {
          right: 14px;
          bottom: calc(14px + env(safe-area-inset-bottom, 0px));
          width: 46px;
          height: 46px;
        }
      }
    `;
    document.head.appendChild(style);
  }

  // --- UI Construction ---
  const bar = document.createElement("div");
  bar.id = "upw-bar";

  const settingsPanel = document.createElement("div");
  settingsPanel.id = "upw-settings-panel";

  const closeIcon = document.createElement("button");
  closeIcon.id = "minimize-tool";
  closeIcon.type = "button";
  closeIcon.setAttribute("aria-label", "Toggle Upwork Scraper Panel");
  closeIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 10.27 7 3.34"/><path d="m11 13.73-4 6.93"/><path d="M12 22v-2"/><path d="M12 2v2"/><path d="M14 12h8"/><path d="m17 20.66-1-1.73"/><path d="m17 3.34-1 1.73"/><path d="M2 12h2"/><path d="m20.66 17-1.73-1"/><path d="m20.66 7-1.73 1"/><path d="m3.34 17 1.73-1"/><path d="m3.34 7 1.73 1"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="12" r="8"/></svg>`;

  const countEl = document.createElement("span");
  countEl.id = "upw-count";

  const makeBtn = (id, label, bg, onClick) => {
    const b = document.createElement("button");
    b.id = id;
    b.type = "button";
    b.className = "upw-btn";
    b.textContent = label;
    b.style.background = bg;
    b.onclick = onClick;
    return b;
  };

  const toggleSettings = () => {
    settingsOpen = !settingsOpen;
    settingsPanel.classList.toggle("is-open", settingsOpen);
  };

  const scanBtn = makeBtn("upw-scan-btn", "🔍 Scan", "#0284c7", scanPage);
  const autoBtn = makeBtn(
    "upw-auto-btn",
    "⏭️ Auto Pages",
    "#7c3aed",
    toggleAuto,
  );
  const downloadBtn = makeBtn("upw-dl-btn", "⬇️ JSON", "#16a34a", downloadJSON);
  const csvBtn = makeBtn("upw-csv-btn", "📄 CSV", "#0d9488", downloadCSV);
  const copyBtn = makeBtn("upw-copy-btn", "📋 Copy", "#475569", copyJSON);
  const dashboardBtn = makeBtn(
    "upw-dash-btn",
    "📊 Dashboard",
    "#0f3ee7",
    openDashboard,
  );
  const optionsBtn = makeBtn(
    "upw-opt-btn",
    "⚙️ Options",
    "#334155",
    toggleSettings,
  );
  const clearBtn = makeBtn("upw-clr-btn", "🗑️ Clear", "#dc2626", clearData);

  // Build Settings Form
  const curSettings = getSettings();
  settingsPanel.innerHTML = `
    <div style="font-weight:700;color:#38bdf8;font-size:13px;">Scraper Options</div>
    <label>Dashboard API URL
      <input id="upw-opt-api" type="text" value="${curSettings.apiUrl}" />
    </label>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      <label>Max Pages
        <input id="upw-opt-pages" type="number" min="1" max="500" value="${curSettings.maxPages}" />
      </label>
      <label>Step Delay (ms)
        <input id="upw-opt-delay" type="number" min="300" max="10000" value="${curSettings.pagePollDelayMs}" />
      </label>
    </div>
    <label>Excluded Domains (comma-separated)
      <input id="upw-opt-domains" type="text" value="${curSettings.excludedDomains.join(", ")}" />
    </label>
    <label class="upw-check"><input id="upw-opt-autoscan" type="checkbox" ${curSettings.autoScanOnLoad ? "checked" : ""} /> Auto-scan on page load</label>
    <label class="upw-check"><input id="upw-opt-activity" type="checkbox" ${curSettings.skipWithActivity ? "checked" : ""} /> Skip jobs with existing activity</label>
    <label class="upw-check"><input id="upw-opt-opendash" type="checkbox" ${curSettings.openDashboardAfterSync ? "checked" : ""} /> Open dashboard tab after sync</label>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button id="upw-opt-save" type="button" class="upw-btn" style="background:#0284c7;">Save Options</button>
    </div>
  `;

  settingsPanel.querySelector("#upw-opt-save").onclick = () => {
    const next = {
      apiUrl:
        settingsPanel
          .querySelector("#upw-opt-api")
          .value.trim()
          .replace(/\/+$/, "") || DEFAULT_SETTINGS.apiUrl,
      maxPages: Math.max(
        1,
        Math.min(
          500,
          Number(settingsPanel.querySelector("#upw-opt-pages").value) || 30,
        ),
      ),
      pagePollDelayMs: Math.max(
        300,
        Number(settingsPanel.querySelector("#upw-opt-delay").value) || 900,
      ),
      excludedDomains: settingsPanel
        .querySelector("#upw-opt-domains")
        .value.split(",")
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean),
      autoScanOnLoad: settingsPanel.querySelector("#upw-opt-autoscan").checked,
      skipWithActivity:
        settingsPanel.querySelector("#upw-opt-activity").checked,
      openDashboardAfterSync:
        settingsPanel.querySelector("#upw-opt-opendash").checked,
    };
    gmSet(SETTINGS_KEY, next);
    notify("Options Saved", "Scraper settings updated.");
    toggleSettings();
    updateUI();
  };

  bar.append(
    countEl,
    scanBtn,
    autoBtn,
    downloadBtn,
    csvBtn,
    copyBtn,
    dashboardBtn,
    optionsBtn,
    clearBtn,
  );
  document.body.append(settingsPanel, bar, closeIcon);

  // Tampermonkey / Violentmonkey Menu Commands
  if (typeof GM_registerMenuCommand === "function") {
    GM_registerMenuCommand("Scan Current Page", scanPage);
    GM_registerMenuCommand("Toggle Auto Pagination", toggleAuto);
    GM_registerMenuCommand("Sync & Open Dashboard", openDashboard);
    GM_registerMenuCommand("Download JSON", downloadJSON);
    GM_registerMenuCommand("Download CSV", downloadCSV);
    GM_registerMenuCommand("Toggle Options Panel", toggleSettings);
  }

  // Apply saved open/hidden state without stopping background tasks
  isOpen = getUiOpenState();
  const applyVisibility = () => {
    bar.classList.toggle("upw-hidden", !isOpen);
    closeIcon.classList.toggle("is-closed", !isOpen);
    closeIcon.setAttribute("aria-expanded", String(isOpen));
    if (!isOpen && settingsOpen) {
      settingsOpen = false;
      settingsPanel.classList.remove("is-open");
    }
  };
  applyVisibility();

  closeIcon.onclick = () => {
    isOpen = !isOpen;
    setUiOpenState(isOpen);
    applyVisibility();
  };

  if (getSettings().autoScanOnLoad) {
    scanPage();
  }
  updateUI();

  if (getAutoState().running) {
    autoTimer = setTimeout(stepAuto, 1200);
  }
})();
