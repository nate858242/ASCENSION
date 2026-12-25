const {spawn} = require("node:child_process");
const {createServer} = require("node:http");
const {mkdtemp, readFile, rm} = require("node:fs/promises");
const {tmpdir} = require("node:os");
const path = require("node:path");

const fixture = '<meta charset=utf-8><iframe title="Mobile dashboard" width="390" height="780" src="/index.html"></iframe><output id="result">Waiting</output><script>' + (() => {
  const frame = document.querySelector("iframe");
  const result = document.getElementById("result");
  const verify = (ok, message) => { if (!ok) throw Error(message); };
  let phase = 0;
  frame.addEventListener("load", () => {
    try {
      const d = frame.contentDocument;
      const get = id => d.getElementById(id);
      verify(d.documentElement.scrollWidth <= 390, "390px viewport overflows");
      const input = get("play-total");
      const manual = get("manual-entry");
      const changeRange = value => {
        get("play-range").value = value;
        get("play-range").dispatchEvent(new frame.contentWindow.Event("change"));
      };
      if (phase === 0) {
        verify(!manual.hidden && !input.disabled, "Fresh view should show manual input");
        verify(input.inputMode === "numeric", "Mobile numeric keyboard hint absent");
        verify(get("play-range").value === "30d", "Fresh form must default to past 30 days");
        verify(get("growth-panel").hidden && get("goals-panel").hidden, "Rolling metrics incorrectly shown");
        // Stand-in for an older installed copy's unlabelled manual entry.
        frame.contentWindow.localStorage.setItem("ascension.artist-tracker.manual.v1",
          JSON.stringify([{t:Date.now()-1000,plays:100100}]));
        input.value = "710 plays";
        get("log-total").requestSubmit();
        verify(get("plays").textContent === (710).toLocaleString(), "Rolling play total not saved");
        verify(get("save-status").textContent.startsWith("Saved"), "No save receipt");
        verify(get("details").textContent.includes("Range unknown"), "Missing legacy entry");
        verify(!get("growth").textContent.includes("99,390"), "Mixed range subtraction");
        verify(get("goals").querySelectorAll("progress").length === 0, "Rolling count used for milestone");
        phase++;
        setTimeout(() => { frame.src = "/index.html?reload=1"; }, 25);
      } else if (phase === 1) {
        verify(!manual.hidden && get("plays").textContent === (710).toLocaleString(), "Total not restored after navigation");
        verify(get("details").children.length === 2, "Missing recorded history");
        changeRange("lifetime");
        verify(get("plays").textContent === "—", "Legacy or rolling total leaked into lifetime");
        input.value = "100\u202f100 plays";
        get("log-total").requestSubmit();
        verify(get("growth").textContent.includes("starting point"), "First lifetime entry did not set baseline");
        changeRange("30d");
        input.value = "715";
        get("log-total").requestSubmit();
        verify(get("growth-panel").hidden && get("goals-panel").hidden, "Rolling metrics shown after save");
        changeRange("lifetime");
        input.value = "100,103";
        get("log-total").requestSubmit();
        verify(get("plays").textContent === (100103).toLocaleString(), "Second play total not saved");
        verify(get("growth").textContent.includes("+3 plays"), "Growth between entries missing");
        get("live-mode").click();
        verify(manual.hidden && get("plays").textContent === "—", "Private total leaked into Live Catalog");
        get("manual-mode").click();
        verify(!manual.hidden && get("plays").textContent === (100103).toLocaleString(), "Manual total lost after toggling");
        result.textContent = "BROWSER_SMOKE_PASS";
        phase++;
      }
    } catch (error) {
      result.textContent = "BROWSER_SMOKE_FAIL: " + error.message;
    }
  });
}).toString().replace(/^/, "(") + ')();</script>';

// Use a temporary browser profile and a loopback fixture. No SoundCloud or
// GitHub traffic and no synthetic numbers in the deployed browser's storage.
(async () => {
  const profile = await mkdtemp(path.join(tmpdir(), "ascension-browser-"));
  const liveUrl = process.env.ASCENSION_TEST_URL;
  const files = {"/index.html":"text/html; charset=utf-8","/tracker.js":"text/javascript; charset=utf-8"};
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://localhost").pathname;
    if (name === "/") {
      res.writeHead(200, {"Content-Type":"text/html; charset=utf-8"});
      res.end(fixture);
    } else if (files[name]) {
      try {
        const file = liveUrl
          ? await (async () => {
              const response = await fetch(new URL(name.slice(1), liveUrl));
              if (!response.ok) throw Error("deployed asset unavailable");
              return await response.text();
            })()
          : await readFile(path.join(__dirname, name.slice(1)));
        res.writeHead(200, {"Content-Type":files[name]});
        res.end(file);
      } catch {
        res.writeHead(502);
        res.end("Could not load application asset");
      }
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  try {
    await new Promise((resolve,reject) => {server.once("error", reject);server.listen(0,"127.0.0.1",resolve);});
    const url = "http://127.0.0.1:" + server.address().port;
    const chrome = spawn(process.env.CHROME_BIN || "google-chrome", [
      "--headless", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu",
      "--host-resolver-rules=MAP raw.githubusercontent.com ~NOTFOUND",
      "--user-data-dir=" + profile, "--virtual-time-budget=3000", "--dump-dom", url,
    ], {stdio:["ignore","pipe","pipe"]});
    let out = "", err = "";
    chrome.stdout.on("data", value => {out += value;});
    chrome.stderr.on("data", value => {err += value;});
    const timeout = setTimeout(() => chrome.kill("SIGKILL"), 25000);
    let code;
    try {
      code = await new Promise((resolve,reject) => {chrome.once("error",reject);chrome.once("close",resolve);});
    } finally { clearTimeout(timeout); }
    if (code !== 0 || !out.includes('<output id="result">BROWSER_SMOKE_PASS</output>')) {
      throw Error("Browser smoke test failed: " + (out.match(/<output id="result">[^<]*/)?.[0] || err.slice(-800)));
    }
    console.log("Mobile-width browser: rolling and lifetime isolation, legacy history, save, reopen, growth, and live isolation passed.");
  } finally {
    server.close();
    await rm(profile, {force:true,recursive:true});
  }
})().catch(error => {console.error(error);process.exitCode=1;});
