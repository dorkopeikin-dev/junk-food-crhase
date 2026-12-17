# Mutation report: index.html

Run: 2026-12-17T15:52:01.738Z · 58 s · 8 parallel jobs

| Result | Count |
|---|---|
| Mutants generated | 520 |
| Killed by a failing test | 487 |
| Killed by timeout (infinite loop) | 12 |
| **Survived** | **21** |
| Not valid JavaScript (skipped) | 0 |
| **Mutation score** | **96.0%** |

## By operator

| Operator | Mutants | Survived |
|---|---|---|
| ArithmeticOperator | 51 | 1 |
| ArrayDeclaration | 18 | 5 |
| AssignmentOperator | 5 | 0 |
| BlockStatement | 83 | 0 |
| BooleanLiteral | 15 | 1 |
| ConditionalExpression | 91 | 1 |
| EqualityOperator | 109 | 10 |
| LogicalOperator | 27 | 0 |
| ObjectLiteral | 12 | 0 |
| StringLiteral | 80 | 1 |
| UnaryOperator | 4 | 0 |
| UpdateOperator | 25 | 2 |

## Surviving mutants

| # | Line | Operator | Original | Mutated to |
|---|---|---|---|---|
| 34 | 294 | ArrayDeclaration | ` ` | `"Stryker was here"` |
| 35 | 297 | BooleanLiteral | `false` | `true` |
| 36 | 298 | ArrayDeclaration | ` ` | `"Stryker was here"` |
| 37 | 301 | StringLiteral | `"idle"` | `""` |
| 73 | 363 | ConditionalExpression | `timerId !== null` | `true` |
| 88 | 392 | UpdateOperator | `++` | `--` |
| 120 | 416 | ArrayDeclaration | ` ` | `"Stryker was here"` |
| 126 | 418 | ArrayDeclaration | ` ` | `"Stryker was here"` |
| 151 | 446 | EqualityOperator | `>` | `>=` |
| 178 | 470 | UpdateOperator | `++` | `--` |
| 259 | 570 | EqualityOperator | `<` | `<=` |
| 261 | 570 | ArithmeticOperator | `-` | `+` |
| 274 | 575 | EqualityOperator | `<` | `<=` |
| 326 | 606 | EqualityOperator | `<` | `<=` |
| 340 | 612 | EqualityOperator | `<` | `<=` |
| 346 | 612 | EqualityOperator | `<` | `<=` |
| 365 | 641 | EqualityOperator | `<` | `<=` |
| 370 | 642 | EqualityOperator | `<` | `<=` |
| 403 | 679 | ArrayDeclaration | ` ` | `"Stryker was here"` |
| 434 | 717 | EqualityOperator | `<` | `<=` |
| 477 | 760 | EqualityOperator | `>` | `>=` |
