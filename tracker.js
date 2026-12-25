(() => {
  "use strict";
  const KEY = "ascension.artist-tracker.manual.v1";
  const MODE_KEY = KEY + ".mode";
  const RANGE_KEY = KEY + ".range";
  const LIVE_URL = "https://raw.githubusercontent.com/nate858242/ASCENSION/main/stats.json";
  const ROLLING = "30d";
  const LIFETIME = "lifetime";
  const rangeLabel = range => range === LIFETIME ? "Lifetime" : range === ROLLING ? "Past 30 days" : "Range unknown";
  const DAY = 86400000;
  const MAX_HISTORY = 2000;
  const $ = id => document.getElementById(id);
  const fmt = v => Number.isSafeInteger(v) ? v.toLocaleString() : "—";
  const fmtTime = v => new Date(v).toLocaleString();
  const isCount = v => Number.isSafeInteger(v) && v >= 0;
  const isTimestamp = v => isCount(v) && v <= 8640000000000000;
  const validEntry = v => v && isTimestamp(v.t) && isCount(v.plays);
  const byTime = (a, b) => a.t - b.t;

  function readHistory() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw === null) return { entries: [] };
      const history = JSON.parse(raw);
      if (!Array.isArray(history) || !history.every(validEntry)) throw Error();
      return { entries: history.sort(byTime).slice(-MAX_HISTORY) };
    } catch {
      return { entries: [], error: true };
    }
  }

  function readMode() {
    try { return localStorage.getItem(MODE_KEY) === "live" ? "live" : "manual"; }
    catch { return "manual"; }
  }

  const rangeInput = $("play-range");
  try { if (localStorage.getItem(RANGE_KEY) === LIFETIME) rangeInput.value = LIFETIME; }
  catch { /* optional preference */ }
  let history = readHistory();
  let mode = readMode();
  let live = null;
  let liveState = "loading";
  let refresh = null;
  let stoppedForManual = false;
  let timer = null;
  const el = (tag, value) => {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    return node;
  };

  function render() {
    const manual = mode === "manual";
    $("live-mode").setAttribute("aria-pressed", String(!manual));
    $("manual-mode").setAttribute("aria-pressed", String(manual));
    $("refresh").hidden = manual;
    $("refresh").disabled = !!refresh;
    $("manual-entry").hidden = !manual;
    $("manual-tip").hidden = manual || !!live || liveState === "loading";
    $("metrics").hidden = manual || !live;
    const range = rangeInput.value === LIFETIME ? LIFETIME : ROLLING;
    $("source-heading").textContent = manual ? rangeLabel(range) + " · manually logged plays" : "Public catalog plays";
    $("range-note").textContent = range === LIFETIME
      ? "Only confirmed lifetime entries are used for growth and milestones."
      : "Rolling totals are stored as readings, not counted as growth or lifetime milestones.";
    $("detail-heading").textContent = manual ? "Manual entry history" : "Track performance";
    const entries = manual ? history.entries.filter(item => item.range === range) : (live?.history || []);
    const latest = manual ? entries.at(-1) : live;
    const plays = latest?.plays;
    $("plays").textContent = fmt(plays);
    $("status").textContent = manual
      ? history.error ? "Saved entries could not be read in this browser."
        : latest ? "Manual entry • " + fmtTime(latest.t) : "No manual totals for this range yet."
      : !live ? liveState === "loading" ? "Loading the latest SoundCloud snapshot…"
        : "No successful SoundCloud catalog sync yet."
      : (liveState === "unavailable" ? "Source unavailable • last live snapshot " : "SoundCloud snapshot • ") + fmtTime(live.t);

    $("metrics").replaceChildren();
    if (!manual && live) {
      for (const key of ["followers", "likes", "comments", "reposts"]) {
        const box = el("section");
        box.append(el("small", key), el("br"), el("b", fmt(live[key])));
        $("metrics").append(box);
      }
    }
    // Rolling totals include fewer old days each time; their difference isn't new plays.
    const comparable = !manual || range === LIFETIME;
    $("growth-panel").hidden = !comparable;
    $("goals-panel").hidden = !comparable;
    const growth = comparable ? [1, 7, 30].map(days => {
      const cutoff = latest?.t - days * DAY;
      let baseline;
      for (let i = entries.length - 1; i >= 0; i--) {
        if (entries[i].t <= cutoff && isCount(entries[i].plays)) { baseline = entries[i]; break; }
      }
      return days + "d: " + (baseline && isCount(plays) ? fmt(plays - baseline.plays) : "awaiting history");
    }).join(" | ") : "";
    if (!comparable || !manual) $("growth").textContent = growth;
    else if (entries.length === 0) $("growth").textContent = "Save a play total to start your history.";
    else if (entries.length === 1) $("growth").textContent = "First total saved as your starting point. Save another reading to compare.";
    else {
      const change = plays - entries.at(-2).plays;
      $("growth").textContent = "Since previous entry: " + (change > 0 ? "+" : "") + fmt(change) + " plays. " + growth;
    }
    $("goals").replaceChildren();
    if (!comparable) { /* no lifetime milestones for a rolling total */ }
    else if (!isCount(plays)) {
      $("goals").textContent = "Awaiting a play total.";
    } else {
      for (const goal of [250000, 500000, 1000000]) {
        const label = el("p", fmt(goal) + " plays");
        const bar = el("progress");
        bar.max = goal;
        bar.value = Math.min(goal, plays);
        bar.setAttribute("aria-label", fmt(goal) + " plays milestone");
        $("goals").append(label, bar);
      }
    }
    $("details").replaceChildren();
    if (manual) {
      for (const item of history.entries.slice(-15).reverse()) {
        $("details").append(el("article", fmt(item.plays) + " plays • " + rangeLabel(item.range) + " • " + fmtTime(item.t)));
      }
      if (!history.entries.length) $("details").textContent = "No manual entries yet.";
    } else {
      for (const track of live?.tracks || []) {
        $("details").append(el("article", track.title + " • " + fmt(track.plays) + " plays · " + fmt(track.likes) + " likes"));
      }
      if (!live?.tracks.length) $("details").textContent = live ? "No public tracks in this snapshot." : "Awaiting catalog.";
    }
  }

  function setMode(next) {
    if (mode !== next) $("save-status").textContent = "";
    mode = next;
    try { localStorage.setItem(MODE_KEY, mode); } catch { /* optional preference */ }
    window.clearTimeout(timer);
    if (mode === "manual" && refresh) {
      stoppedForManual = true;
      refresh.abort();
    }
    render();
    if (mode === "live") void refreshLive();
  }

  function scheduleRefresh() {
    window.clearTimeout(timer);
    if (mode === "live" && !document.hidden) timer = window.setTimeout(refreshLive, 60000);
  }

  async function refreshLive() {
    if (mode !== "live" || refresh || document.hidden) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    refresh = controller;
    stoppedForManual = false;
    liveState = live ? liveState : "loading";
    render();
    try {
      const response = await fetch(LIVE_URL, {cache: "no-cache", signal: controller.signal});
      if (!response.ok) throw Error();
      const raw = await response.json();
      if (!isTimestamp(raw?.t) || !(raw.plays === null || isCount(raw.plays)) || !Array.isArray(raw.tracks)) throw Error();
      if (!controller.signal.aborted) {
        live = {...raw,
          history: (Array.isArray(raw.history) ? raw.history : []).filter(item =>
            item && isTimestamp(item.t) && (item.plays === null || isCount(item.plays))).sort(byTime),
          tracks: raw.tracks.filter(item => item && typeof item.title === "string"),
        };
        liveState = "ready";
      }
    } catch {
      liveState = "unavailable";
    } finally {
      window.clearTimeout(timeout);
      refresh = null;
      render();
      if (stoppedForManual && mode === "live") void refreshLive();
      else scheduleRefresh();
    }
  }

  $("live-mode").addEventListener("click", () => setMode("live"));
  $("manual-mode").addEventListener("click", () => setMode("manual"));
  $("use-manual").addEventListener("click", () => {
    setMode("manual");
    $("play-total").focus();
  });
  $("refresh").addEventListener("click", refreshLive);
  rangeInput.addEventListener("change", () => {
    try { localStorage.setItem(RANGE_KEY, rangeInput.value === LIFETIME ? LIFETIME : ROLLING); }
    catch { /* optional preference */ }
    $("save-status").textContent = "";
    render();
  });
  $("log-total").addEventListener("submit", event => {
    event.preventDefault();
    if (mode !== "manual") return;
    const input = $("play-total");
    const value = input.value.normalize("NFKC").trim().replace(/\s+plays$/i, "");
    const plays = Number(value.replace(/[ ,]/g, ""));
    const note = $("save-status");
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?: \d{3})+)$/.test(value) || !isCount(plays)) {
      note.textContent = "Enter a whole play count, such as 100,100.";
      return;
    }
    const latest = readHistory();
    if (latest.error) {
      note.textContent = "Couldn’t save to this browser. Existing data was not changed.";
      return;
    }
    const t = Date.now();
    const range = rangeInput.value === LIFETIME ? LIFETIME : ROLLING;
    const entries = [...latest.entries, {t, plays, range}].sort(byTime).slice(-MAX_HISTORY);
    try {
      localStorage.setItem(KEY, JSON.stringify(entries));
    } catch {
      note.textContent = "Couldn’t save to this browser. Your total was not recorded.";
      return;
    }
    history = {entries};
    input.value = "";
    note.textContent = "Saved " + fmt(plays) + " plays (" + rangeLabel(range) + ") on this browser.";
    render();
  });
  window.addEventListener("storage", event => {
    if (event.key === KEY || event.key === null) {
      history = readHistory();
      render();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void refreshLive();
  });
  render();
  if (mode === "live") void refreshLive();
})();
