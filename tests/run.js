/* Behaviour tests for the game script in index.html.
   Usage:
     node tests/run.js                    run all tests against index.html
     node tests/run.js --html other.html  run against another copy
     node tests/run.js --script f --bail  run against a bare script, stop at first failure
*/
const assert = require("assert/strict");
const fs = require("fs");
const { loadGame, readGameScript } = require("./harness");

const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const BAIL = args.includes("--bail");
const SCRIPT = opt("--script")
  ? fs.readFileSync(opt("--script"), "utf8")
  : readGameScript(opt("--html"));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const load = o => loadGame(SCRIPT, o);

/* ---------- Board helpers ---------- */

/* No matches and no possible move: every row and column holds 8
   different foods. */
const base = () => Array.from({ length: 8 }, (_, r) => Array.from({ length: 8 }, (_, c) => (r * 3 + c) % 8));

/* Base board with exactly one move: swap (0,2) <-> (0,3) gives 0,0,0 in row 0. */
const oneMoveBoard = () => { const b = base(); b[0][0] = 0; b[0][1] = 0; b[0][3] = 0; return b; };

const setBoard = (G, b) => { G.g("board = " + JSON.stringify(b)); G.g("render()"); };
const board = G => JSON.parse(G.g("JSON.stringify(board)"));
const sortedFlat = b => b.flat().slice().sort((x, y) => x - y);
const hasNoMatchesAndAMove = G => {
  assert.equal(G.g("findMatches().length"), 0, "board has a ready-made match");
  assert.ok(G.g("findHint()"), "board has no move");
};
const startPlaying = (G, seconds = 60) => { G.g("startGame(" + seconds + ")"); setBoard(G, oneMoveBoard()); };
const doTheMove = G => { G.g("clickTile(0, 2)"); G.g("clickTile(0, 3)"); };
const text = (G, id) => G.$(id).textContent;

/* =====================================================================
   Timer and start screen
   ===================================================================== */

test("page opens on the timer choice and the game waits", async () => {
  const G = load();
  assert.equal(G.$("timerPicker").hidden, false);
  assert.equal(G.g("state"), "idle");
  assert.equal(G.tiles().length, 64, "board is drawn behind the picker");
  assert.equal(G.clock.intervals(), 0, "no timer running yet");
  G.g("clickTile(0, 0)");
  assert.equal(G.g("selected"), null);
  G.g("showHint()");
  assert.equal(text(G, "message"), "");
  assert.equal(G.g("hintCells.length"), 0);
});

test("choosing 1 minute starts a 1:00 game", async () => {
  const G = load();
  G.g("startGame(60)");
  assert.equal(G.$("timerPicker").hidden, true);
  assert.equal(G.g("state"), "playing");
  assert.equal(text(G, "time"), "1:00");
  assert.equal(text(G, "score"), "0");
  assert.equal(G.clock.intervals(), 1);
  assert.equal(G.$("time").classList.contains("low"), false);
  hasNoMatchesAndAMove(G);
});

test("choosing 3 minutes starts a 3:00 game", async () => {
  const G = load();
  G.g("startGame(180)");
  assert.equal(text(G, "time"), "3:00");
  await G.clock.advance(1000);
  assert.equal(text(G, "time"), "2:59");
  await G.clock.advance(120000);
  assert.equal(text(G, "time"), "0:59");
  assert.equal(G.g("state"), "playing");
});

test("formatTime pads seconds", async () => {
  const G = load();
  assert.equal(G.g("formatTime(0)"), "0:00");
  assert.equal(G.g("formatTime(5)"), "0:05");
  assert.equal(G.g("formatTime(59)"), "0:59");
  assert.equal(G.g("formatTime(60)"), "1:00");
  assert.equal(G.g("formatTime(65)"), "1:05");
  assert.equal(G.g("formatTime(130)"), "2:10");
  assert.equal(G.g("formatTime(180)"), "3:00");
});

test("timer counts down in whole seconds, rounding up", async () => {
  const G = load();
  G.g("startGame(60)");
  await G.clock.advance(500);
  assert.equal(text(G, "time"), "1:00");
  await G.clock.advance(600);
  assert.equal(text(G, "time"), "0:59");
  await G.clock.advance(28900); /* 30.0s */
  assert.equal(text(G, "time"), "0:30");
  assert.equal(G.g("timeLeft"), 30);
});

test("timer follows the real clock even if ticks are late", async () => {
  const G = load();
  G.g("startGame(60)");
  G.clock.now += 20000; /* browser was frozen for 20s, no ticks ran */
  await G.clock.advance(300);
  assert.equal(text(G, "time"), "0:40");
});

test("time turns red only in the last 10 seconds", async () => {
  const G = load();
  G.g("startGame(60)");
  await G.clock.advance(49000); /* 11s left */
  assert.equal(text(G, "time"), "0:11");
  assert.equal(G.$("time").classList.contains("low"), false);
  await G.clock.advance(1000); /* 10s left */
  assert.equal(text(G, "time"), "0:10");
  assert.equal(G.$("time").classList.contains("low"), true);
  await G.clock.advance(9000);
  assert.equal(G.$("time").classList.contains("low"), true);
  await G.clock.advance(1000);
  assert.equal(G.$("time").classList.contains("low"), false, "red goes away at 0:00");
});

test("game ends exactly when the time runs out", async () => {
  const G = load();
  G.g("startGame(60)");
  await G.clock.advance(59900);
  assert.equal(G.g("state"), "playing");
  assert.equal(text(G, "time"), "0:01");
  assert.equal(text(G, "message"), "");
  await G.clock.advance(100);
  assert.equal(G.g("state"), "over");
  assert.equal(text(G, "time"), "0:00");
  assert.equal(text(G, "message"), "Time's up! Your final score: 0");
  assert.equal(G.clock.intervals(), 0, "timer stopped");
  assert.equal(G.g("timerId"), null);
  await G.clock.advance(5000);
  assert.equal(text(G, "time"), "0:00");
});

test("time never shows below 0:00", async () => {
  const G = load();
  G.g("startGame(60)");
  G.clock.now += 75000;
  await G.clock.advance(200);
  assert.equal(text(G, "time"), "0:00");
  assert.equal(G.g("timeLeft"), 0);
  assert.equal(G.g("state"), "over");
});

test("final message shows the score reached", async () => {
  const G = load();
  startPlaying(G);
  doTheMove(G);
  await G.clock.advance(3000);
  const s = G.g("score");
  assert.ok(s >= 30);
  await G.clock.advance(60000);
  assert.equal(text(G, "message"), "Time's up! Your final score: " + s);
});

test("board is locked when time is up", async () => {
  const G = load();
  startPlaying(G);
  G.g("clickTile(5, 5)");
  assert.deepEqual(G.plain(G.g("selected")), { r: 5, c: 5 });
  await G.clock.advance(60000);
  assert.equal(G.g("selected"), null, "selection cleared at time up");
  assert.equal(G.doc.querySelectorAll(".tile.selected").length, 0, "board redrawn without selection");
  const before = board(G);
  doTheMove(G);
  await G.clock.advance(2000);
  assert.deepEqual(board(G), before);
  assert.equal(G.g("score"), 0);
  assert.equal(G.g("selected"), null);
});

test("Help after time is up only repeats the final message", async () => {
  const G = load();
  startPlaying(G);
  G.g("showHint()");
  assert.equal(G.g("hintCells.length"), 2);
  await G.clock.advance(60000);
  assert.equal(G.g("hintCells.length"), 0, "hint cleared at time up");
  assert.equal(G.doc.querySelectorAll(".tile.hint").length, 0);
  G.g("setMessage('')");
  G.g("showHint()");
  assert.equal(text(G, "message"), "Time's up! Your final score: 0");
  assert.equal(G.g("hintCells.length"), 0);
});

test("points from a combo still falling at time up count", async () => {
  const G = load();
  startPlaying(G);
  doTheMove(G);
  G.clock.now = G.g("endTime"); /* time runs out before the swap scores */
  G.g("tick()");
  assert.equal(text(G, "message"), "Time's up! Your final score: 0");
  await G.clock.advance(3000);
  const s = G.g("score");
  assert.ok(s >= 30);
  assert.equal(text(G, "message"), "Time's up! Your final score: " + s);
  assert.equal(G.g("busy"), false);
  assert.ok(board(G).flat().every(v => v !== null));
});

test("New Game opens the picker and stops the running game", async () => {
  const G = load();
  startPlaying(G);
  await G.clock.advance(5000);
  G.g("clickTile(4, 4)");
  G.g("showExplosion()");
  G.g("setMessage('hello')");
  G.g("showTimerPicker()");
  assert.equal(G.$("timerPicker").hidden, false);
  assert.equal(G.g("state"), "idle");
  assert.equal(G.g("selected"), null);
  assert.equal(text(G, "message"), "");
  assert.equal(G.doc.querySelectorAll(".burger-explosion, .hotdog").length, 0);
  assert.equal(G.clock.intervals(), 0);
  const shown = text(G, "time");
  await G.clock.advance(10000);
  assert.equal(text(G, "time"), shown, "clock frozen while choosing");
  G.g("clickTile(1, 1)");
  assert.equal(G.g("selected"), null);
});

test("New Game during a combo drops the old move", async () => {
  const G = load();
  startPlaying(G);
  doTheMove(G);
  await G.clock.advance(200);
  assert.equal(G.g("busy"), true);
  G.g("showTimerPicker()");
  assert.equal(G.g("busy"), false);
  const snap = board(G);
  const s = G.g("score");
  await G.clock.advance(3000);
  assert.deepEqual(board(G), snap, "old move must not touch the board");
  assert.equal(G.g("score"), s);
  G.g("startGame(60)");
  assert.equal(G.g("score"), 0);
  assert.equal(text(G, "score"), "0");
  assert.equal(G.g("busy"), false);
  hasNoMatchesAndAMove(G);
});

test("starting again while playing resets everything and keeps one timer", async () => {
  const G = load();
  startPlaying(G);
  doTheMove(G);
  await G.clock.advance(20000);
  assert.ok(G.g("score") > 0);
  G.g("showHint()");
  G.g("startGame(180)");
  assert.equal(G.g("score"), 0);
  assert.equal(text(G, "score"), "0");
  assert.equal(text(G, "time"), "3:00");
  assert.equal(text(G, "message"), "");
  assert.equal(G.g("hintCells.length"), 0);
  assert.equal(G.g("selected"), null);
  assert.equal(G.clock.intervals(), 1);
});

test("a game started right after the previous one ended works", async () => {
  const G = load();
  G.g("startGame(60)");
  await G.clock.advance(61000);
  G.g("showTimerPicker()");
  G.g("startGame(60)");
  assert.equal(G.g("state"), "playing");
  assert.equal(text(G, "time"), "1:00");
  assert.equal(text(G, "message"), "");
  assert.equal(G.$("time").classList.contains("low"), false);
  await G.clock.advance(1000);
  assert.equal(text(G, "time"), "0:59");
});

/* =====================================================================
   Moves and scoring
   ===================================================================== */

test("a valid swap scores 10 per cleared food and refills", async () => {
  const G = load();
  startPlaying(G);
  G.g("clickTile(0, 2)");
  assert.deepEqual(G.plain(G.g("selected")), { r: 0, c: 2 });
  assert.equal(G.tile(0, 2).classList.contains("selected"), true);
  G.g("clickTile(0, 3)");
  assert.equal(G.g("busy"), true);
  assert.equal(G.g("selected"), null);
  assert.deepEqual(board(G)[0].slice(0, 4), [0, 0, 0, 2], "tiles swapped at once");
  await G.clock.advance(119);
  assert.equal(G.g("score"), 0);
  await G.clock.advance(1);
  assert.equal(G.g("score"), 30);
  assert.equal(text(G, "score"), "30");
  assert.deepEqual(board(G)[0].slice(0, 3), [null, null, null], "cleared tiles shown empty");
  assert.equal(G.tile(0, 0).children.length, 0);
  await G.clock.advance(250);
  assert.ok(board(G).flat().every(v => Number.isInteger(v) && v >= 0 && v < 8), "refilled");
  await G.clock.advance(5000);
  assert.equal(G.g("busy"), false);
  assert.equal(G.g("score") % 10, 0);
  hasNoMatchesAndAMove(G);
});

test("a board that still has moves is not shuffled after a move", async () => {
  const G = load();
  startPlaying(G);
  doTheMove(G);
  await G.clock.advance(370); /* scored and refilled */
  const b = oneMoveBoard(); /* no matches, still a move left */
  G.g("board = " + JSON.stringify(b));
  assert.equal(G.g("findMatches().length"), 0);
  await G.clock.advance(180);
  assert.equal(G.g("busy"), false);
  assert.deepEqual(board(G), b, "board kept as is");
  assert.equal(text(G, "message"), "");
});

test("a swap that makes no match is undone and costs nothing", async () => {
  const G = load();
  startPlaying(G);
  const before = board(G);
  G.g("clickTile(4, 4)");
  G.g("clickTile(4, 5)");
  assert.equal(G.g("busy"), true);
  assert.equal(board(G)[4][4], before[4][5], "shown swapped first");
  await G.clock.advance(120);
  assert.deepEqual(board(G), before);
  assert.equal(G.g("busy"), false);
  assert.equal(G.g("score"), 0);
  assert.equal(G.tile(4, 4).children[0].alt, G.g("foods[" + before[4][4] + "].name"), "redrawn after undo");
});

test("vertical swap works too", async () => {
  const G = load();
  G.g("startGame(60)");
  const b = base();
  b[3][0] = 0; b[3][2] = 0; b[2][1] = 0; /* swap (2,1)<->(3,1) */
  setBoard(G, b);
  assert.equal(G.g("findMatches().length"), 0);
  G.g("clickTile(2, 1)");
  G.g("clickTile(3, 1)");
  await G.clock.advance(120);
  assert.equal(G.g("score"), 30);
});

test("clicking the selected tile again deselects it", async () => {
  const G = load();
  startPlaying(G);
  G.g("clickTile(3, 3)");
  G.g("clickTile(3, 3)");
  assert.equal(G.g("selected"), null);
  assert.equal(G.doc.querySelectorAll(".tile.selected").length, 0);
  assert.equal(G.g("busy"), false);
});

test("clicking a far or diagonal tile just moves the selection", async () => {
  const G = load();
  startPlaying(G);
  const before = board(G);
  G.g("clickTile(3, 3)");
  G.g("clickTile(4, 4)");
  assert.deepEqual(G.plain(G.g("selected")), { r: 4, c: 4 });
  G.g("clickTile(4, 6)");
  assert.deepEqual(G.plain(G.g("selected")), { r: 4, c: 6 });
  G.g("clickTile(6, 6)");
  assert.deepEqual(G.plain(G.g("selected")), { r: 6, c: 6 });
  assert.equal(G.tile(6, 6).classList.contains("selected"), true);
  assert.equal(G.doc.querySelectorAll(".tile.selected").length, 1);
  assert.equal(G.g("busy"), false);
  assert.deepEqual(board(G), before);
});

test("clicks are ignored while a move is playing", async () => {
  const G = load();
  startPlaying(G);
  doTheMove(G);
  G.g("clickTile(5, 5)");
  assert.equal(G.g("selected"), null);
  G.g("showHint()");
  assert.equal(G.g("hintCells.length"), 0);
});

test("clicking a tile clears the hint and the message", async () => {
  const G = load();
  startPlaying(G);
  G.g("showHint()");
  assert.equal(G.g("hintCells.length"), 2);
  G.g("clickTile(6, 6)");
  assert.equal(G.g("hintCells.length"), 0);
  assert.equal(text(G, "message"), "");
  assert.equal(G.doc.querySelectorAll(".tile.hint").length, 0);
});

test("a swap clears the hint and the message", async () => {
  const G = load();
  startPlaying(G);
  G.g("selected = {r: 0, c: 2}");
  G.g("hintCells = [{r: 1, c: 1}]");
  G.g("setMessage('x')");
  G.g("clickTile(0, 3)");
  assert.equal(text(G, "message"), "");
  assert.equal(G.g("hintCells.length"), 0);
  assert.equal(G.doc.querySelectorAll(".tile.hint").length, 0);
});

test("explosion effect appears on a match and goes away", async () => {
  const G = load();
  startPlaying(G);
  doTheMove(G);
  await G.clock.advance(120);
  const burgers = G.doc.querySelectorAll(".burger-explosion");
  const hotdogs = G.doc.querySelectorAll(".hotdog");
  assert.ok(burgers.length >= 1);
  assert.ok(hotdogs.length >= 24);
  const b = burgers[0];
  assert.equal(b.textContent, "🍔");
  assert.equal(b.style.left, "50%");
  assert.equal(b.style.top, "40%");
  for (const h of hotdogs) {
    assert.equal(h.textContent, "🌭");
    assert.equal(h.style.left, "50%");
    assert.equal(h.style.top, "40%");
    assert.match(h.style["--x"], /^-?[\d.e-]+px$/);
    assert.match(h.style["--y"], /^-?[\d.e-]+px$/);
    const d = Math.hypot(parseFloat(h.style["--x"]), parseFloat(h.style["--y"]));
    assert.ok(d >= 99.999 && d <= 300.001, "flies 100-300px, got " + d);
  }
  await G.clock.advance(5000);
  assert.equal(G.doc.querySelectorAll(".burger-explosion, .hotdog").length, 0);
});

test("one explosion has exactly 1 burger and 24 hot dogs, gone after 0.8s", async () => {
  const G = load();
  G.g("showExplosion()");
  assert.equal(G.doc.querySelectorAll(".burger-explosion").length, 1);
  assert.equal(G.doc.querySelectorAll(".hotdog").length, 24);
  const xs = G.doc.querySelectorAll(".hotdog").map(h => parseFloat(h.style["--x"]));
  const ys = G.doc.querySelectorAll(".hotdog").map(h => parseFloat(h.style["--y"]));
  assert.ok(xs.some(x => x < 0) && xs.some(x => x > 0), "spread left and right");
  assert.ok(ys.some(y => y < 0) && ys.some(y => y > 0), "spread up and down");
  const ds = xs.map((x, i) => Math.hypot(x, ys[i]));
  assert.ok(ds.some(d => d > 200), "some fly far");
  assert.ok(ds.some(d => d < 200), "some stay close");
  await G.clock.advance(799);
  assert.equal(G.doc.querySelectorAll(".burger-explosion, .hotdog").length, 25);
  await G.clock.advance(1);
  assert.equal(G.doc.querySelectorAll(".burger-explosion, .hotdog").length, 0);
});

test("starting a game clears leftover effects", async () => {
  const G = load();
  G.g("showExplosion()");
  G.g("startGame(60)");
  assert.equal(G.doc.querySelectorAll(".burger-explosion, .hotdog").length, 0);
});

/* =====================================================================
   Help
   ===================================================================== */

test("Help highlights a real move", async () => {
  const G = load();
  startPlaying(G);
  G.g("clickTile(7, 7)");
  G.g("showHint()");
  assert.deepEqual(G.plain(G.g("hintCells")), [{ r: 0, c: 2 }, { r: 0, c: 3 }]);
  assert.equal(text(G, "message"), "Try swapping the two highlighted foods!");
  assert.equal(G.g("selected"), null);
  assert.equal(G.tile(0, 2).classList.contains("hint"), true);
  assert.equal(G.tile(0, 3).classList.contains("hint"), true);
  assert.equal(G.doc.querySelectorAll(".tile.hint").length, 2);
  assert.equal(G.doc.querySelectorAll(".tile.selected").length, 0);
});

test("Help reshuffles a stuck board", async () => {
  const G = load();
  G.g("startGame(60)");
  setBoard(G, base());
  assert.equal(G.g("findHint()"), null);
  G.g("showHint()");
  assert.equal(text(G, "message"), "No moves left, so the board was shuffled. Try swapping the two highlighted foods!");
  assert.deepEqual(sortedFlat(board(G)), sortedFlat(base()), "same foods, new places");
  hasNoMatchesAndAMove(G);
  const h = G.plain(G.g("hintCells"));
  assert.equal(h.length, 2);
  assert.equal(G.g(`swapCreatesMatch(${h[0].r}, ${h[0].c}, ${h[1].r}, ${h[1].c})`), true);
  assert.equal(G.doc.querySelectorAll(".tile.hint").length, 2);
});

test("dead board after a move triggers the shuffle message", async () => {
  const G = load();
  G.g("startGame(60)");
  setBoard(G, oneMoveBoard());
  /* after the swap, the cascade ends on a dead board */
  doTheMove(G);
  await G.clock.advance(120);       /* scored, tiles removed */
  await G.clock.advance(250);       /* refilled */
  G.g("board = " + JSON.stringify(base()));
  await G.clock.advance(180);       /* no more matches -> dead board */
  assert.equal(text(G, "message"), "No moves left - shuffling the board!");
  assert.equal(G.g("busy"), true);
  await G.clock.advance(399);
  assert.equal(text(G, "message"), "No moves left - shuffling the board!");
  await G.clock.advance(1);
  assert.equal(text(G, "message"), "No moves left - the board was shuffled!");
  assert.equal(G.g("busy"), false);
  assert.deepEqual(sortedFlat(board(G)), sortedFlat(base()));
  hasNoMatchesAndAMove(G);
});

test("New Game during the dead-board pause cancels the shuffle", async () => {
  const G = load();
  G.g("startGame(60)");
  setBoard(G, oneMoveBoard());
  doTheMove(G);
  await G.clock.advance(370);
  G.g("board = " + JSON.stringify(base()));
  await G.clock.advance(180);
  assert.equal(text(G, "message"), "No moves left - shuffling the board!");
  G.g("showTimerPicker()");
  G.g("board = " + JSON.stringify(base()));
  await G.clock.advance(1000);
  assert.deepEqual(board(G), base(), "old move must not shuffle");
  assert.equal(text(G, "message"), "");
});

test("New Game between clear and refill cancels the refill", async () => {
  const G = load();
  startPlaying(G);
  doTheMove(G);
  await G.clock.advance(120);
  G.g("showTimerPicker()");
  const snap = board(G);
  await G.clock.advance(2000);
  assert.deepEqual(board(G), snap);
});

test("New Game between refill and the next match check cancels the move", async () => {
  const G = load();
  startPlaying(G);
  doTheMove(G);
  await G.clock.advance(370); /* refilled, waiting 180ms before checking again */
  G.g("showTimerPicker()");
  const snap = board(G);
  await G.clock.advance(2000);
  assert.deepEqual(board(G), snap);
  assert.equal(text(G, "message"), "", "old move must not print a message over the picker");
});

test("New Game during the first swap pause cancels the move", async () => {
  const G = load();
  startPlaying(G);
  doTheMove(G);
  G.g("showTimerPicker()");
  const snap = board(G);
  await G.clock.advance(2000);
  assert.deepEqual(board(G), snap);
  assert.equal(G.g("score"), 0);
});

/* =====================================================================
   Board logic
   ===================================================================== */

test("findMatches finds rows and columns, including edges and runs of 4", async () => {
  const G = load();
  const sorted = a => a.slice().sort();
  const fm = b => { G.g("board = " + JSON.stringify(b)); return sorted(G.plain(G.g("findMatches()"))); };

  assert.deepEqual(fm(base()), []);

  let b = base(); b[0][0] = b[1][0] = b[2][0] = 7;
  assert.deepEqual(fm(b), sorted(["0,0", "1,0", "2,0"]));

  b = base(); b[0][0] = b[0][1] = b[0][2] = b[0][3] = 5;
  assert.deepEqual(fm(b), sorted(["0,0", "0,1", "0,2", "0,3"]));

  b = base(); b[7][5] = b[7][6] = b[7][7] = 6;
  assert.deepEqual(fm(b), sorted(["7,5", "7,6", "7,7"]));

  b = base(); b[5][7] = b[6][7] = b[7][7] = 2;
  assert.deepEqual(fm(b), sorted(["5,7", "6,7", "7,7"]));

  b = base(); b[3][1] = b[4][1] = b[5][1] = b[6][1] = 0;
  assert.deepEqual(fm(b), sorted(["3,1", "4,1", "5,1", "6,1"]));

  /* two in a row is not a match */
  b = base(); b[2][2] = b[2][3] = 1;
  assert.deepEqual(fm(b), []);
  b = base(); b[2][2] = b[3][2] = 4;
  assert.deepEqual(fm(b), []);
});

test("swapCreatesMatch only counts matches made by the swapped tiles", async () => {
  const G = load();
  G.g("board = " + JSON.stringify(oneMoveBoard()));
  assert.equal(G.g("swapCreatesMatch(0, 2, 0, 3)"), true);
  assert.equal(G.g("swapCreatesMatch(0, 3, 0, 2)"), true);
  assert.deepEqual(board(G), oneMoveBoard(), "board restored");
  assert.equal(G.g("swapCreatesMatch(4, 4, 4, 5)"), false);
  assert.equal(G.g("swapCreatesMatch(0, 2, 1, 2)"), false);

  const withMatch = base(); withMatch[7][5] = withMatch[7][6] = withMatch[7][7] = 6;
  G.g("board = " + JSON.stringify(withMatch));
  assert.equal(G.g("swapCreatesMatch(3, 3, 3, 4)"), false, "existing match elsewhere does not count");

  /* moved tile ends in the middle of the line */
  const mid = base(); mid[3][0] = 0; mid[3][2] = 0; mid[2][1] = 0;
  G.g("board = " + JSON.stringify(mid));
  assert.equal(G.g("swapCreatesMatch(2, 1, 3, 1)"), true);
  assert.equal(G.g("swapCreatesMatch(3, 1, 2, 1)"), true);

  /* vertical line made by a horizontal swap, tile lands at the bottom */
  const vert = base(); vert[0][0] = 5; vert[1][0] = 5; vert[2][1] = 5;
  G.g("board = " + JSON.stringify(vert));
  assert.equal(G.g("findMatches().length"), 0);
  assert.equal(G.g("swapCreatesMatch(2, 0, 2, 1)"), true);

  /* tile lands at the top of a vertical line */
  const top = base(); top[6][7] = 3; top[7][7] = 3; top[5][6] = 3;
  G.g("board = " + JSON.stringify(top));
  assert.equal(G.g("findMatches().length"), 0);
  assert.equal(G.g("swapCreatesMatch(5, 6, 5, 7)"), true);

  /* tile lands at the right end of a row */
  const right = base(); right[4][5] = 1; right[4][6] = 1; right[3][7] = 1;
  G.g("board = " + JSON.stringify(right));
  assert.equal(G.g("findMatches().length"), 0);
  assert.equal(G.g("swapCreatesMatch(3, 7, 4, 7)"), true);
});

test("runLength counts both directions and stops at edges", async () => {
  const G = load();
  const b = base(); b[2][1] = b[2][2] = b[2][3] = b[2][4] = 0;
  G.g("board = " + JSON.stringify(b));
  assert.equal(G.g("runLength(2, 1, 0, 1)"), 4);
  assert.equal(G.g("runLength(2, 4, 0, 1)"), 4);
  assert.equal(G.g("runLength(2, 2, 0, 1)"), 4);
  assert.equal(G.g("runLength(2, 2, 1, 0)"), 1);
  const e = base(); e[0][0] = e[1][0] = 7; e[7][7] = e[7][6] = 4;
  G.g("board = " + JSON.stringify(e));
  assert.equal(G.g("runLength(0, 0, 1, 0)"), 2);
  assert.equal(G.g("runLength(1, 0, 1, 0)"), 2);
  assert.equal(G.g("runLength(7, 7, 0, 1)"), 2);
  assert.equal(G.g("runLength(7, 6, 0, 1)"), 2);
  assert.equal(G.g("isPartOfMatch(0, 0)"), false);
  /* counting to the right along row 0 and down along column 0 */
  const r0 = base(); r0[0][2] = r0[0][3] = r0[0][4] = 6;
  G.g("board = " + JSON.stringify(r0));
  assert.equal(G.g("runLength(0, 2, 0, 1)"), 3);
  assert.equal(G.g("isPartOfMatch(0, 2)"), true);
  const c0 = base(); c0[2][0] = c0[3][0] = c0[4][0] = 5;
  G.g("board = " + JSON.stringify(c0));
  assert.equal(G.g("runLength(2, 0, 1, 0)"), 3);
  assert.equal(G.g("isPartOfMatch(2, 0)"), true);
});

test("findHint finds a move anywhere, or null", async () => {
  const G = load();
  G.g("board = " + JSON.stringify(base()));
  assert.equal(G.g("findHint()"), null);
  G.g("board = " + JSON.stringify(oneMoveBoard()));
  assert.deepEqual(G.plain(G.g("findHint()")), [{ r: 0, c: 2 }, { r: 0, c: 3 }]);
  /* a move at the right edge */
  const edge = base(); edge[6][7] = 3; edge[7][7] = 3; edge[5][6] = 3;
  G.g("board = " + JSON.stringify(edge));
  const h = G.plain(G.g("findHint()"));
  assert.ok(h, "edge move found");
  assert.equal(G.g(`swapCreatesMatch(${h[0].r}, ${h[0].c}, ${h[1].r}, ${h[1].c})`), true);
  assert.equal(Math.abs(h[0].r - h[1].r) + Math.abs(h[0].c - h[1].c), 1);
  const down = base(); down[7][0] = 2; down[7][2] = 2; down[6][1] = 2; /* (6,1)<->(7,1) */
  G.g("board = " + JSON.stringify(down));
  assert.equal(G.g("findMatches().length"), 0);
  assert.deepEqual(G.plain(G.g("findHint()")), [{ r: 6, c: 1 }, { r: 7, c: 1 }]);
});

test("new boards never start with a match and always have a move", async () => {
  for (let seed = 1; seed <= 40; seed++) {
    const G = load({ seed });
    G.g("startGame(60)");
    const b = board(G);
    assert.equal(b.length, 8);
    b.forEach(row => assert.equal(row.length, 8));
    assert.ok(b.flat().every(v => Number.isInteger(v) && v >= 0 && v < 8));
    hasNoMatchesAndAMove(G);
  }
});

test("generateBoard never places a ready-made match", async () => {
  for (let seed = 100; seed < 160; seed++) {
    const G = load({ seed });
    G.g("generateBoard()");
    assert.equal(G.g("findMatches().length"), 0, "seed " + seed);
  }
});

test("makesStartMatch checks the two tiles left and above", async () => {
  const G = load();
  G.g("board = " + JSON.stringify(base()));
  /* row 0: 0 1 2 ...; col 0: 0 3 6 ... */
  G.g("board[0][0] = 4; board[0][1] = 4;");
  assert.equal(G.g("makesStartMatch(0, 2, 4)"), true);
  assert.equal(G.g("makesStartMatch(0, 2, 5)"), false);
  G.g("board[0][0] = 9; board[1][0] = 9;");
  assert.equal(G.g("makesStartMatch(2, 0, 9)"), true);
  assert.equal(G.g("makesStartMatch(2, 0, 8)"), false);
  G.g("board = " + JSON.stringify(base()));
  G.g("board[3][2] = 1; board[3][3] = 1; board[2][4] = 1; board[3][4] = 1");
  assert.equal(G.g("makesStartMatch(3, 4, 1)"), true, "left pair");
  G.g("board = " + JSON.stringify(base()));
  G.g("board[3][3] = 1;");
  assert.equal(G.g("makesStartMatch(3, 4, 1)"), false, "only one on the left");
  G.g("board[4][5] = 2; board[5][5] = 2;");
  assert.equal(G.g("makesStartMatch(6, 5, 2)"), true, "pair above");
  G.g("board = " + JSON.stringify(base()));
  G.g("board[5][5] = 2;");
  assert.equal(G.g("makesStartMatch(6, 5, 2)"), false, "only one above");
  /* first column / first rows look nowhere */
  assert.equal(G.g("makesStartMatch(0, 0, 0)"), false);
  G.g("board[1][0] = 3; board[0][1] = 3;");
  assert.equal(G.g("makesStartMatch(1, 1, 3)"), false);
});

test("randomFood covers all 8 foods and nothing else", async () => {
  const G = load();
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const v = G.g("randomFood()");
    assert.ok(Number.isInteger(v) && v >= 0 && v < 8, "got " + v);
    seen.add(v);
  }
  assert.equal(seen.size, 8);
});

test("removeMatches empties exactly the given cells", async () => {
  const G = load();
  G.g("board = " + JSON.stringify(base()));
  G.g('removeMatches(["1,2", "3,4", "7,0"])');
  const b = board(G);
  const expected = base(); expected[1][2] = null; expected[3][4] = null; expected[7][0] = null;
  assert.deepEqual(b, expected);
});

test("refill drops foods down and fills the top", async () => {
  const G = load();
  const start = base();
  start[7][0] = null; start[3][0] = null; start[0][5] = null;
  G.g("board = " + JSON.stringify(start));
  G.g("refill()");
  const b = board(G);
  const col0 = [6, 5, 4, 2, 1, 0].map(r => base()[r][0]);
  assert.deepEqual([7, 6, 5, 4, 3, 2].map(r => b[r][0]), col0);
  assert.ok([0, 1].every(r => Number.isInteger(b[r][0]) && b[r][0] >= 0 && b[r][0] < 8));
  for (let r = 1; r < 8; r++) assert.equal(b[r][5], base()[r][5]);
  assert.ok(Number.isInteger(b[0][5]));
  for (const c of [1, 2, 3, 4, 6, 7]) for (let r = 0; r < 8; r++) assert.equal(b[r][c], base()[r][c]);
});

test("shuffleBoard keeps the same foods and leaves a playable board", async () => {
  for (let seed = 1; seed <= 10; seed++) {
    const G = load({ seed });
    G.g("board = " + JSON.stringify(base()));
    G.g("shuffleBoard()");
    assert.deepEqual(sortedFlat(board(G)), sortedFlat(base()));
    assert.notDeepEqual(board(G), base());
    hasNoMatchesAndAMove(G);
  }
});

test("shuffleBoard falls back to a new board when the foods can't work", async () => {
  const G = load();
  G.g("board = " + JSON.stringify(Array.from({ length: 8 }, () => Array(8).fill(3))));
  G.g("shuffleBoard()");
  hasNoMatchesAndAMove(G);
});

test("generatePlayableBoard gives up after MAX_BOARD_ATTEMPTS instead of looping forever", async () => {
  const G = load();
  G.g("let tries = 0; generateBoard = function () { tries++; board = " + JSON.stringify(base()) + "; }");
  G.g("generatePlayableBoard()");
  assert.equal(G.g("tries"), G.g("MAX_BOARD_ATTEMPTS"));
  assert.deepEqual(board(G), base(), "keeps the last board");
});

test("shuffleBoard tries MAX_SHUFFLE_ATTEMPTS times before making a new board", async () => {
  const G = load();
  G.g("board = " + JSON.stringify(Array.from({ length: 8 }, () => Array(8).fill(3))));
  G.g("let checks = 0, checksAtFallback = -1; const fm = findMatches; findMatches = function () { checks++; return fm(); };" +
      "const gpb = generatePlayableBoard; generatePlayableBoard = function () { checksAtFallback = checks; gpb(); }");
  G.g("shuffleBoard()");
  assert.equal(G.g("checksAtFallback"), G.g("MAX_SHUFFLE_ATTEMPTS"));
});

test("shuffle is a fair Fisher-Yates: the last tile can stay in place", async () => {
  const G = load({ seed: 99 });
  G.g("const seen = []; const fm2 = findMatches; findMatches = function () { seen.push(board.flat()); return fm2(); }");
  let stays = 0, total = 0;
  for (let run = 0; run < 20; run++) {
    G.g("seen.length = 0; board = Array.from({length: 8}, (_, r) => Array.from({length: 8}, (_, c) => r * 8 + c)); seen.push(board.flat()); shuffleBoard()");
    const seen = G.plain(G.g("seen"));
    for (let i = 1; i < seen.length; i++) {
      total++;
      if (seen[i][63] === seen[i - 1][63]) stays++;
      assert.deepEqual(seen[i].slice().sort((a, b) => a - b), Array.from({ length: 64 }, (_, k) => k), "a real permutation");
    }
  }
  assert.ok(total >= 1000);
  assert.ok(stays > 5, `last tile stayed ${stays} of ${total} times; expected about 1 in 64`);
});

test("generatePlayableBoard retries until a move exists", async () => {
  const G = load();
  G.g("let calls = 0; const realGen = generateBoard; generateBoard = function () { calls++; if (calls < 3) { board = " + JSON.stringify(base()) + "; } else realGen(); }");
  G.g("generatePlayableBoard()");
  assert.equal(G.g("calls"), 3);
  hasNoMatchesAndAMove(G);
});

/* =====================================================================
   Drawing
   ===================================================================== */

test("render draws 64 pictures with names and an emoji fallback", async () => {
  const G = load();
  G.g("startGame(60)");
  const b = board(G);
  assert.equal(G.tiles().length, 64);
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const t = G.tile(r, c);
    assert.equal(t.className, "tile");
    const img = t.children[0];
    assert.equal(img.tagName, "IMG");
    assert.equal(img.alt, G.g(`foods[${b[r][c]}].name`));
    assert.equal(img.src, G.g(`foods[${b[r][c]}].img`));
    assert.equal(img.draggable, false);
  }
  const t = G.tile(2, 3);
  t.children[0].onerror();
  assert.equal(t.children.length, 1);
  assert.equal(t.children[0].className, "emoji");
  assert.equal(t.children[0].textContent, G.g(`foods[${b[2][3]}].emoji`));
  /* clicking a drawn tile selects it */
  G.tile(5, 6).onclick();
  assert.deepEqual(G.plain(G.g("selected")), { r: 5, c: 6 });
  assert.equal(G.tile(5, 6).classList.contains("selected"), true);
  assert.equal(G.tile(6, 5).classList.contains("selected"), false);
});

test("foods list has 8 named foods with pictures and emojis", async () => {
  const G = load();
  const foods = G.plain(G.g("foods"));
  assert.equal(foods.length, 8);
  const names = ["Burger", "Fries", "Pizza", "Hot dog", "Sushi", "Popcorn", "Nachos", "Ice cream"];
  const emojis = ["🍔", "🍟", "🍕", "🌭", "🍣", "🍿", "🌮", "🍨"];
  foods.forEach((f, i) => {
    assert.equal(f.name, names[i]);
    assert.equal(f.emoji, emojis[i]);
    assert.match(f.img, /^https:\/\/images\.unsplash\.com\/photo-[\w-]+\?w=250&h=250&fit=crop$/);
  });
  assert.equal(new Set(foods.map(f => f.img)).size, 8);
});

/* =====================================================================
   Best score
   ===================================================================== */

test("best score loads from storage and updates when beaten", async () => {
  const G = load({ storage: { bestScore: "50" } });
  assert.equal(text(G, "best"), "50");
  G.g("startGame(60)");
  G.g("score = 40; updateInfo()");
  assert.equal(text(G, "best"), "50");
  assert.equal(G.store.get("bestScore"), "50");
  G.g("score = 50; updateInfo()");
  assert.equal(G.store.get("bestScore"), "50");
  G.g("score = 70; updateInfo()");
  assert.equal(text(G, "score"), "70");
  assert.equal(text(G, "best"), "70");
  assert.equal(G.store.get("bestScore"), "70");
  assert.equal(G.g("best"), 70);
});

test("best score is 0 with empty or broken storage", async () => {
  let G = load();
  assert.equal(text(G, "best"), "0");
  assert.equal(G.g("best"), 0);
  G = load({ storage: { bestScore: "junk" } });
  assert.equal(G.g("best"), 0);
  G = load({ storageThrows: true });
  assert.equal(text(G, "best"), "0");
  G.g("startGame(60)");
  G.g("score = 20; updateInfo()");
  assert.equal(text(G, "best"), "20", "still works without storage");
});

test("best score updates from real play", async () => {
  const G = load();
  startPlaying(G);
  doTheMove(G);
  await G.clock.advance(3000);
  const s = G.g("score");
  assert.equal(text(G, "best"), String(s));
  assert.equal(G.store.get("bestScore"), String(s));
});

/* ---------- Runner ---------- */

(async () => {
  let failed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      if (!BAIL) console.log("  ok   " + t.name);
    } catch (e) {
      failed++;
      if (BAIL) { console.log("FAIL " + t.name + ": " + (e && e.message || e).toString().split("\n")[0]); process.exit(1); }
      console.log("  FAIL " + t.name + "\n       " + (e && e.stack || e).toString().split("\n").slice(0, 3).join("\n       "));
    }
  }
  console.log(`\n${tests.length - failed}/${tests.length} tests passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.log("CRASH " + e.message); process.exit(1); });
