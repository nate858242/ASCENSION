
const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const script = typeof source === "string" ? source : fs.readFileSync(path.join(__dirname, "tracker.js"), "utf8");
const html = typeof markup === "string" ? markup : fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const key = "ascension.artist-tracker.manual.v1";
const now = 1700000000000;
const tick = () => new Promise(resolve => setImmediate(resolve));

function openApp(storage = new Map(), fetchResponse = {ok:false}, broken = false) {
  function element() {
    return {textContent:"",value:"",attrs:{},children:[],listeners:{},
      setAttribute(k, v) {this.attrs[k] = v;}, addEventListener(k, v) {this.listeners[k] = v;},
      append(...n) {this.children.push(...n);}, replaceChildren() {this.children = [];this.textContent = "";},
      focus() {},
    };
  }
  const ui = Object.fromEntries(Array.from(html.matchAll(/id="([^"]+)"/g), m => [m[1], element()]));
  let fetches = 0;
  function Clock(t) { return new Date(t); }
  Clock.now = () => now;
  const localStorage = {getItem: k => storage.get(k) ?? null, setItem: (k,v) => {
    if (broken) throw Error("storage disabled");
    storage.set(k,v);
  }};
  vm.runInNewContext(script, {Date:Clock, AbortController, localStorage,
    document:{getElementById:k=>ui[k],createElement:element,addEventListener(){},hidden:false},
    window:{addEventListener(){},clearTimeout(){},setTimeout(){return 1;}},
    fetch:async()=>{fetches++; return fetchResponse;},
  });
  return {ui, network:()=>fetches,
    press:id=>ui[id].listeners.click(),
    range:value=>{ui["play-range"].value=value;ui["play-range"].listeners.change();},
    save:value=>{ui["play-total"].value=value;ui["log-total"].listeners.submit({preventDefault(){}});},
  };
}

test("fresh browsers offer manual entry and 404 remains recoverable with no fake data", async () => {
  const storage = new Map();
  const app = openApp(storage);
  assert.equal(app.network(), 0);
  assert.equal(app.ui["growth-panel"].hidden, true);
  app.press("live-mode");
  await tick();
  assert.equal(app.network(), 1);
  assert.equal(app.ui["manual-tip"].hidden, false);
  app.press("use-manual");
  assert.match(app.ui.status.textContent, /No manual totals/);
  app.save("100\u202f100 plays");
  assert.match(app.ui["save-status"].textContent, /Saved/);
  assert.equal(app.ui["growth-panel"].hidden, true);
  assert.equal(JSON.parse(storage.get(key))[0].plays, 100100);
  assert.equal(app.ui.metrics.hidden, true);
  assert.equal(app.ui.goals.children.length, 0);
  assert.equal(app.ui["goals-panel"].hidden, true);
  const reload = openApp(storage);
  assert.equal(reload.network(), 0);
  assert.match(reload.ui["source-heading"].textContent, /manually logged/);
  assert.equal(reload.ui.details.children.length, 1);
  reload.press("live-mode");
  await tick();
  assert.equal(reload.ui.plays.textContent, "—");
  assert.equal(reload.network(), 1);
  assert.equal(JSON.parse(storage.get(key)).length, 1);
});

test("separates real catalog stats from local history and compares only lifetime readings", async () => {
  const storage = new Map([[key, JSON.stringify([{t:now-86400000,plays:100000,range:"lifetime"},{t:now-3,plays:100100},{t:now-2,plays:710,range:"30d"}])], [key+".mode", "live"]]);
  const app = openApp(storage, {ok:true,json:async()=>({t:now,plays:42,followers:7,tracks:[{title:"Test",plays:42}]})});
  await tick();
  assert.equal(app.ui.plays.textContent, "42");
  assert.equal(app.ui.metrics.children.length, 4);
  app.press("manual-mode");
  assert.equal(app.ui.plays.textContent, "710");
  assert.equal(app.ui["growth-panel"].hidden, true);
  assert.equal(app.ui.goals.children.length, 0);
  app.range("lifetime");
  assert.equal(app.ui.plays.textContent, "100,000");
  app.save("100100");
  assert.match(app.ui.growth.textContent, /Since previous entry: \+100 plays/);
  assert.match(app.ui.growth.textContent, /1d: 100/);
  assert.equal(app.ui.details.children.length, 4);
  assert.match(app.ui.details.children[2].textContent, /Range unknown/);
  assert.equal(JSON.parse(storage.get(key))[1].range, undefined);
  assert.equal(openApp(storage).ui.plays.textContent, "100,100");
  assert.equal(app.network(), 1);
});

test("rejects invalid totals, and never claims a save when storage is disabled", () => {
  const storage = new Map([[key+".mode","manual"]]);
  const app = openApp(storage, undefined, true);
  app.save("-1");
  assert.match(app.ui["save-status"].textContent, /whole play count/);
  app.save("1,2");
  assert.match(app.ui["save-status"].textContent, /whole play count/);
  app.save("100");
  assert.match(app.ui["save-status"].textContent, /not recorded/);
  assert.equal(storage.get(key), undefined);
  assert.equal(app.network(), 0);
});
