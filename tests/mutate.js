/* Mutation testing for the game script in index.html.
   Makes one small change ("mutant") at a time, runs the test suite
   against it, and reports the mutants the tests did NOT catch.

   Usage: node tests/mutate.js [--html index.html] [--jobs 8]
   Writes tests/mutation-report.md
*/
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { spawn } = require("child_process");
const { extractScript } = require("./harness");

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const HTML = path.resolve(opt("--html", path.join(__dirname, "..", "index.html")));
const JOBS = Number(opt("--jobs", os.cpus().length));
const html = fs.readFileSync(HTML, "utf8");
const { code: SRC, start: SCRIPT_START } = extractScript(html);
const lineOf = off => html.slice(0, SCRIPT_START + off).split("\n").length;

/* ---------- Tokenizer (enough for this script: no regex or template literals) ---------- */

const PUNCT = ["===", "!==", "...", "=>", "==", "!=", "<=", ">=", "&&", "||", "++", "--", "+=", "-=", "*=", "/=",
  "{", "}", "(", ")", "[", "]", ";", ",", "<", ">", "+", "-", "*", "/", "%", "&", "|", "^", "!", "~", "?", ":", "=", "."];

function tokenize(src) {
  const toks = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (src.startsWith("//", i)) { i = src.indexOf("\n", i); if (i < 0) i = src.length; continue; }
    if (src.startsWith("/*", i)) { i = src.indexOf("*/", i) + 2; continue; }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (src[j] !== ch) { if (src[j] === "\\") j++; j++; }
      toks.push({ type: "str", value: src.slice(i, j + 1), start: i, end: j + 1 });
      i = j + 1; continue;
    }
    if (ch === "`") throw new Error("template literals not supported");
    let m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i, i + 64));
    if (m) { toks.push({ type: "id", value: m[0], start: i, end: i + m[0].length }); i += m[0].length; continue; }
    m = /^\d[\d_]*(\.\d+)?/.exec(src.slice(i, i + 32));
    if (m) { toks.push({ type: "num", value: m[0], start: i, end: i + m[0].length }); i += m[0].length; continue; }
    const p = PUNCT.find(p => src.startsWith(p, i));
    if (!p) throw new Error("unknown char " + ch + " at " + i);
    toks.push({ type: "p", value: p, start: i, end: i + p.length });
    i += p.length;
  }
  toks.forEach((t, k) => (t.k = k));
  return toks;
}

/* ---------- Mutant generation (Stryker-style operators) ---------- */

function matching(toks, k) {
  const open = toks[k].value, close = { "(": ")", "[": "]", "{": "}" }[open];
  let depth = 0;
  for (let j = k; j < toks.length; j++) {
    if (toks[j].value === open) depth++;
    else if (toks[j].value === close && --depth === 0) return j;
  }
  throw new Error("unbalanced " + open);
}

function generate(src) {
  const toks = tokenize(src);
  const out = [];
  const add = (op, start, end, replacement) => {
    const original = src.slice(start, end);
    if (original === replacement) return;
    out.push({ op, start, end, original, replacement });
  };
  const prev = k => toks[k - 1] || { type: "p", value: ";" };
  const operandEnd = t => t && (t.type === "id" && !["return", "typeof", "new", "of", "in", "else", "do"].includes(t.value) || t.type === "num" || t.type === "str" || [")", "]"].includes(t.value));

  const binary = {
    "+": ["-"], "-": ["+"], "*": ["/"], "/": ["*"], "%": ["*"],
    "<": ["<=", ">="], "<=": ["<", ">"], ">": [">=", "<="], ">=": [">", "<"],
    "===": ["!=="], "!==": ["==="], "==": ["!="], "!=": ["=="],
    "&&": ["||"], "||": ["&&"],
    "+=": ["-="], "-=": ["+="], "*=": ["/="], "/=": ["*="]
  };

  for (const t of toks) {
    const p = prev(t.k);
    if (t.type === "p") {
      if (t.value === "++" || t.value === "--") add("UpdateOperator", t.start, t.end, t.value === "++" ? "--" : "++");
      else if (t.value === "!") add("UnaryOperator", t.start, t.end, "");
      else if ((t.value === "-" || t.value === "+") && !operandEnd(p)) add("UnaryOperator", t.start, t.end, t.value === "-" ? "+" : "-");
      else if (binary[t.value]) {
        const kind = ["&&", "||"].includes(t.value) ? "LogicalOperator"
          : /[<>=!]/.test(t.value) && !t.value.endsWith("=") || ["<=", ">=", "===", "!==", "==", "!="].includes(t.value) ? "EqualityOperator"
          : t.value.length === 2 && t.value.endsWith("=") ? "AssignmentOperator" : "ArithmeticOperator";
        binary[t.value].forEach(r => add(kind, t.start, t.end, r));
      }
      if (t.value === "{") {
        const isBlock = p.value === ")" || p.value === "=>" || ["else", "try", "finally", "do"].includes(p.value)
          || (p.type === "p" && [";", "{", "}"].includes(p.value));
        const j = matching(toks, t.k);
        if (j > t.k + 1) {
          if (isBlock) add("BlockStatement", toks[t.k].end, toks[j].start, "");
          else add("ObjectLiteral", toks[t.k].end, toks[j].start, "");
        }
      }
      if (t.value === "[" && !operandEnd(p)) {
        const j = matching(toks, t.k);
        if (j > t.k + 1) add("ArrayDeclaration", toks[t.k].end, toks[j].start, "");
        else add("ArrayDeclaration", toks[t.k].end, toks[j].start, '"Stryker was here"');
      }
    } else if (t.type === "id") {
      if (t.value === "true") add("BooleanLiteral", t.start, t.end, "false");
      if (t.value === "false") add("BooleanLiteral", t.start, t.end, "true");
      const nx = toks[t.k + 1];
      if ((t.value === "if" || t.value === "while") && nx && nx.value === "(") {
        const j = matching(toks, nx.k);
        const a = toks[nx.k + 1].start, b = toks[j - 1].end;
        add("ConditionalExpression", a, b, "true");
        add("ConditionalExpression", a, b, "false");
      }
      if (t.value === "for" && nx && nx.value === "(") {
        const j = matching(toks, nx.k);
        const semis = toks.slice(nx.k + 1, j).filter(x => x.value === ";");
        if (semis.length === 2 && semis[1].k > semis[0].k + 1) {
          add("ConditionalExpression", toks[semis[0].k + 1].start, toks[semis[1].k - 1].end, "false");
        }
      }
    } else if (t.type === "str") {
      const inner = t.value.slice(1, -1);
      add("StringLiteral", t.start, t.end, inner.length ? '""' : '"Stryker was here!"');
    }
  }
  return out;
}

/* ---------- Running ---------- */

function runSuite(scriptFile, timeoutMs) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const child = spawn(process.execPath, [path.join(__dirname, "run.js"), "--script", scriptFile, "--bail"], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", d => (out += d));
    child.stderr.on("data", d => (out += d));
    const timer = setTimeout(() => { child.kill(); resolve({ status: "Timeout", out, ms: Date.now() - t0 }); }, timeoutMs);
    child.on("exit", code => {
      clearTimeout(timer);
      resolve({ status: code === 0 ? "Survived" : "Killed", out: out.trim(), ms: Date.now() - t0 });
    });
  });
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jfc-mutants-"));
  const origFile = path.join(tmp, "original.js");
  fs.writeFileSync(origFile, SRC);

  const base = await runSuite(origFile, 60000);
  if (base.status !== "Survived") { console.error("Tests fail on the unmutated code:\n" + base.out); process.exit(1); }
  const timeoutMs = Math.max(8000, base.ms * 6);

  const mutants = generate(SRC);
  console.log(`${mutants.length} mutants, ${JOBS} jobs, timeout ${timeoutMs} ms (clean run ${base.ms} ms)`);

  let next = 0, done = 0;
  const t0 = Date.now();
  async function worker(w) {
    while (next < mutants.length) {
      const m = mutants[next++];
      m.id = next;
      const code = SRC.slice(0, m.start) + m.replacement + SRC.slice(m.end);
      try { new vm.Script(code); } catch (e) { m.status = "CompileError"; done++; continue; }
      const f = path.join(tmp, `m${m.id}.js`);
      fs.writeFileSync(f, code);
      const r = await runSuite(f, timeoutMs);
      m.status = r.status;
      m.killedBy = r.status === "Killed" ? (r.out.split("\n").find(l => /^(FAIL|CRASH)/.test(l)) || r.out.split("\n")[0] || "").slice(0, 160) : "";
      fs.unlinkSync(f);
      if (++done % 25 === 0) process.stdout.write(`  ${done}/${mutants.length}\n`);
    }
  }
  await Promise.all(Array.from({ length: JOBS }, (_, w) => worker(w)));
  fs.rmSync(tmp, { recursive: true, force: true });

  const by = s => mutants.filter(m => m.status === s);
  const killed = by("Killed").length, timeout = by("Timeout").length, survived = by("Survived"), compile = by("CompileError").length;
  const valid = killed + timeout + survived.length;
  const score = ((killed + timeout) / valid * 100).toFixed(1);

  const opStats = {};
  for (const m of mutants) {
    if (m.status === "CompileError") continue;
    const s = (opStats[m.op] = opStats[m.op] || { total: 0, survived: 0 });
    s.total++; if (m.status === "Survived") s.survived++;
  }

  const show = s => s.replace(/\s+/g, " ").slice(0, 70);
  let md = `# Mutation report: ${path.basename(HTML)}\n\n`;
  md += `Run: ${new Date().toISOString()} · ${((Date.now() - t0) / 1000).toFixed(0)} s · ${JOBS} parallel jobs\n\n`;
  md += `| Result | Count |\n|---|---|\n| Mutants generated | ${mutants.length} |\n| Killed by a failing test | ${killed} |\n| Killed by timeout (infinite loop) | ${timeout} |\n| **Survived** | **${survived.length}** |\n| Not valid JavaScript (skipped) | ${compile} |\n| **Mutation score** | **${score}%** |\n\n`;
  md += `## By operator\n\n| Operator | Mutants | Survived |\n|---|---|---|\n`;
  for (const [op, s] of Object.entries(opStats).sort()) md += `| ${op} | ${s.total} | ${s.survived} |\n`;
  md += `\n## Surviving mutants\n\n`;
  if (!survived.length) md += "None.\n";
  else {
    md += `| # | Line | Operator | Original | Mutated to |\n|---|---|---|---|---|\n`;
    for (const m of survived) md += `| ${m.id} | ${lineOf(m.start)} | ${m.op} | \`${show(m.original).replace(/\|/g, "\\|") || " "}\` | \`${show(m.replacement).replace(/\|/g, "\\|") || "(removed)"}\` |\n`;
  }
  fs.writeFileSync(path.join(__dirname, "mutation-report.md"), md);
  fs.writeFileSync(path.join(__dirname, "mutation-survivors.json"), JSON.stringify(survived.map(m => ({ id: m.id, line: lineOf(m.start), op: m.op, original: m.original, replacement: m.replacement })), null, 1));

  console.log(`\nKilled ${killed} · Timeout ${timeout} · Survived ${survived.length} · Compile errors ${compile}`);
  console.log(`Mutation score: ${score}%`);
})();
