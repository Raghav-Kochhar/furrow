# Furrow

A keyboard-first issue tracker for the terminal. One person runs it on their own machine; the workspace is a SQLite
file. The same program is a terminal app (`furrow`), a command line (`furrow issue list`) and an MCP server
(`furrow mcp`). It runs on Bun and draws with [OpenTUI](https://opentui.com).

Furrow has its own name, look, wording and symbols. Do not copy names, texts, icons, colors or screens from other
products.

## Layout

| Path | What it holds |
|---|---|
| `src/core/schema.ts` | Row types and SQLite columns. Start here |
| `src/core/workspace.ts` | The store: in-memory rows, `transact`, undo, `sync` with other processes |
| `src/core/model.ts` | Read-only questions: keys, statuses, progress, cycles |
| `src/core/query.ts` | Filters, grouping and ordering of issues |
| `src/core/search.ts` | Full-text search |
| `src/core/insights.ts` | Numbers behind the charts |
| `src/core/actions/` | Every write: `issues`, `comments`, `projects`, `cycles`, `organize` |
| `src/sample/` | The sample workspace |
| `src/cli/`, `src/mcp/`, `src/github/` | Command line, MCP server, pull request sync |
| `src/tui/` | The terminal app |
| `tools/` | Screenshots and the demo recording |
| `test/` | Tests, one file per area |

## Rules

- **Writes go through `src/core/actions/`.** The app, the command line and the MCP server share them, so history,
  notifications, status times and undo behave the same everywhere. If an action is missing, add it there. Nothing
  outside `src/core/` runs SQL.
- **Reads go through `ws.get`, `ws.all`, `ws.where`, `model.ts` and `query.ts`.** Rows are immutable: never change one
  in place.
- Timestamps are epoch milliseconds. Calendar dates are `"YYYY-MM-DD"` strings in local time. Use the helpers in
  `src/core/util.ts`, and pass the current time in as an argument instead of calling `Date.now()` in anything that
  draws or computes.
- Colors in data are hue names (`"moss"`). Only the theme knows real colors.
- Validate what comes from outside (typed text, command arguments, MCP input, `gh` output). Trust internal calls.
- User-facing text is plain and short, in sentence case. Errors say what is wrong and what would work.

## Code style

- TypeScript, strict, no semicolons, 120 columns. `bunx oxfmt <files>` formats and `bunx oxlint <paths>` lints.
- Import with the file extension (`./model.ts`) and use `import type` for types.
- The simplest thing that is correct. No unused code, no options nobody uses, no wrappers with one caller.
- Comments explain why, in plain words, and only where the code cannot.
- A test must fail when the behavior it covers breaks. Test through the public functions, without mocks.

## Checks

```
bunx tsc --noEmit        # types, about a second
bun test test/core.test.ts
bunx oxlint src test tools
```
