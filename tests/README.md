# Tests

No dependencies, just Node.

```
node tests/run.js                              # all tests against index.html
node tests/run.js --html junk-food-crash.html  # same tests against the other copy
node tests/mutate.js                           # full mutation run, writes mutation-report.md
```

`harness.js` runs the game's inline script in a sandbox with a small fake DOM,
a fake clock (so a 1- or 3-minute game takes milliseconds) and a seeded
`Math.random`.

## Mutation run (17 Dec 2026)

520 mutants of the game script: 487 killed by a test, 12 killed by timeout
(infinite loop), **21 survived: mutation score 96.0%**.

All 21 survivors are *equivalent mutants*: they change the code but not
anything the game does, so no test can catch them.

| Lines | Mutation | Why nothing changes |
|---|---|---|
| 294, 297, 298, 301 | starting values of `board`, `busy`, `hintCells`, `state` | overwritten on page load (`generatePlayableBoard()` / `showTimerPicker()`) before anything reads them |
| 416, 418 | `board = []` / `board[r] = []` start with an extra item | every slot is overwritten right after |
| 679 | `hintCells = []` in Help | replaced by the hint two lines later |
| 363 | `if (timerId !== null)` → always true | `clearInterval(null)` does nothing |
| 392, 470 | `gameId++` → `gameId--` | any change of `gameId` cancels the old move just the same |
| 446 | shuffle loop `i > 0` → `i >= 0` | the extra step swaps tile 0 with itself |
| 570, 575, 606, 612, 641, 642, 717 | `<` → `<=` (or `size - 2` → `size + 2`) on board edges | the extra step reads outside the board (`undefined`), which never matches, or is skipped by a bounds check |
| 760 | `score > best` → `>=` | saves the same best score again |
