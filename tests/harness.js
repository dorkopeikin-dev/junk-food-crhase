/* Loads the game's inline <script> into a sandbox with a tiny fake DOM,
   a fake clock and a seeded Math.random, so the game can be tested
   without a browser. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function extractScript(html) {
  const start = html.indexOf("<script>") + "<script>".length;
  const end = html.indexOf("</script>", start);
  return { code: html.slice(start, end), start };
}

function readGameScript(file) {
  const html = fs.readFileSync(file || path.join(__dirname, "..", "index.html"), "utf8");
  return extractScript(html).code;
}

/* ---------- Fake DOM ---------- */

class ClassList {
  constructor(el) { this.el = el; this.set = new Set(); }
  add(...c) { c.forEach(x => this.set.add(x)); }
  remove(...c) { c.forEach(x => this.set.delete(x)); }
  contains(c) { return this.set.has(c); }
  toggle(c, force) {
    const on = force === undefined ? !this.set.has(c) : !!force;
    if (on) this.set.add(c); else this.set.delete(c);
    return on;
  }
}

class El {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.doc = doc;
    this.children = [];
    this.parent = null;
    this.classList = new ClassList(this);
    this.style = { setProperty(k, v) { this[k] = v; } };
    this.hidden = false;
    this._text = "";
    this.id = "";
  }
  get className() { return [...this.classList.set].join(" "); }
  set className(v) { this.classList.set = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get textContent() {
    return this.children.length ? this.children.map(c => c.textContent).join("") : this._text;
  }
  set textContent(v) { this.children.forEach(c => (c.parent = null)); this.children = []; this._text = String(v); }
  /* Like a browser: a non-empty string becomes a text node inside. */
  set innerHTML(v) {
    this.textContent = "";
    if (String(v) !== "") {
      const t = new El("#text", this.doc);
      t._text = String(v);
      this.appendChild(t);
    }
  }
  get innerHTML() { return this.textContent; }
  appendChild(c) {
    if (c.parent) c.remove();
    c.parent = this;
    this.children.push(c);
    return c;
  }
  remove() {
    if (!this.parent) return;
    const i = this.parent.children.indexOf(this);
    if (i >= 0) this.parent.children.splice(i, 1);
    this.parent = null;
  }
  *walk() {
    for (const c of this.children) { yield c; yield* c.walk(); }
  }
}

function matches(el, selector) {
  return selector.split(",").some(sel => {
    const classes = sel.trim().split(".").filter(Boolean);
    return classes.length > 0 && classes.every(c => el.classList.contains(c));
  });
}

function makeDocument() {
  const doc = {};
  const body = new El("body", doc);
  const byId = {};
  const add = (id, tag, text, hidden) => {
    const el = new El(tag, doc);
    el.id = id;
    el._text = text || "";
    el.hidden = !!hidden;
    byId[id] = el;
    body.appendChild(el);
    return el;
  };
  add("score", "span", "0");
  add("best", "span", "0");
  add("time", "span", "1:00");
  add("game", "div");
  add("message", "div");
  add("timerPicker", "div", "", true);

  doc.body = body;
  doc.getElementById = id => byId[id] || null;
  doc.createElement = tag => {
    /* browsers throw InvalidCharacterError for an empty or bad tag name */
    if (!/^[a-z][a-z0-9-]*$/i.test(String(tag))) throw new Error("InvalidCharacterError: " + tag);
    return new El(tag, doc);
  };
  doc.querySelectorAll = sel => {
    const out = [...body.walk()].filter(el => matches(el, sel));
    return out; /* arrays have forEach */
  };
  return doc;
}

/* ---------- Fake clock ---------- */

function makeClock() {
  const clock = { now: 1_000_000_000_000, timers: [], nextId: 1 };
  clock.setTimeout = (fn, ms) => {
    const id = clock.nextId++;
    clock.timers.push({ id, t: clock.now + (ms || 0), fn, interval: null });
    return id;
  };
  clock.setInterval = (fn, ms) => {
    const id = clock.nextId++;
    clock.timers.push({ id, t: clock.now + (ms || 0), fn, interval: Math.max(1, ms || 0) });
    return id;
  };
  clock.clear = id => { clock.timers = clock.timers.filter(t => t.id !== id); };
  clock.intervals = () => clock.timers.filter(t => t.interval !== null).length;
  clock.flush = async () => {
    for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r));
  };
  clock.advance = async ms => {
    const target = clock.now + ms;
    let guard = 0;
    for (;;) {
      await clock.flush();
      const due = clock.timers
        .filter(t => t.t <= target)
        .sort((a, b) => a.t - b.t || a.id - b.id)[0];
      if (!due) break;
      if (++guard > 200000) throw new Error("timer runaway");
      clock.now = due.t;
      if (due.interval !== null) due.t += due.interval;
      else clock.clear(due.id);
      due.fn();
    }
    clock.now = target;
    await clock.flush();
  };
  return clock;
}

/* ---------- Seeded random ---------- */

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- Game loader ---------- */

function loadGame(script, opts = {}) {
  const doc = makeDocument();
  const clock = makeClock();
  const store = new Map(Object.entries(opts.storage || {}));
  const localStorage = opts.storageThrows
    ? { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } }
    : {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v))
      };

  const M = Object.create(null);
  for (const k of Object.getOwnPropertyNames(Math)) M[k] = Math[k];
  M.random = mulberry32(opts.seed === undefined ? 12345 : opts.seed);

  const ctx = vm.createContext({
    document: doc,
    localStorage,
    Math: M,
    Date: { now: () => clock.now },
    setTimeout: clock.setTimeout,
    setInterval: clock.setInterval,
    clearTimeout: clock.clear,
    clearInterval: clock.clear,
    Promise,
    console
  });

  vm.runInContext(script, ctx, { timeout: 3000 });

  const g = code => vm.runInContext(code, ctx, { timeout: 3000 });
  const $ = id => doc.getElementById(id);
  const tiles = () => $("game").children;
  const tile = (r, c) => tiles()[r * 8 + c];
  const plain = v => JSON.parse(JSON.stringify(v));

  return { ctx, g, doc, clock, store, $, tiles, tile, plain };
}

module.exports = { loadGame, readGameScript, extractScript };
