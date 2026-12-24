# Furrow

A keyboard-first issue tracker for the terminal. One person runs it on their own machine; the workspace is a SQLite
file. The same program is a terminal app (`furrow`), a command line (`furrow issue list`) and an MCP server
(`furrow mcp`). It runs on Bun and draws with [OpenTUI](https://opentui.com).

Furrow has its own name, look, wording and symbols. Do not copy names, texts, icons, colors or screens from other
products.

## Layout

| Path                                    | What it holds                                                                                   |
| --------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `src/core/schema.ts`                    | Row types and SQLite columns. Start here                                                        |
| `src/core/workspace.ts`                 | The store: in-memory rows, `transact`, undo, `sync` with other processes                        |
| `src/core/model.ts`                     | Read-only questions: keys, statuses, progress, cycles                                           |
| `src/core/query.ts`                     | Filters, grouping and ordering of issues                                                        |
| `src/core/search.ts`                    | Full-text search                                                                                |
| `src/core/repeat.ts`                    | How often issues repeat, and the next due date                                                  |
| `src/core/insights.ts`                  | Numbers behind the charts                                                                       |
| `src/core/actions/`                     | Every write: `issues`, `comments`, `projects`, `cycles`, `organize`                             |
| `src/sample/`                           | The sample workspace                                                                            |
| `src/cli/`, `src/mcp/`, `src/github/`   | Command line, MCP server, pull request sync                                                     |
| `src/tui/kit/`                          | Building blocks: lines, lists and their cursor, dialogs, forms, pickers, pages, symbols, motion |
| `src/tui/issues/`                       | Issue lists, boards, filters, property menus and issue commands                                 |
| `src/tui/comments/`                     | Comment threads, reactions and status updates, the same on every page                           |
| `src/tui/screens/`, `src/tui/overlays/` | One file or folder per screen and dialog                                                        |
| `src/tui/charts/`                       | Charts                                                                                          |
| `src/tui/theme/`                        | Color themes                                                                                    |
| `tools/`                                | Screenshots and the demo recording                                                              |
| `test/`                                 | Tests, one file per area                                                                        |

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

## Building screens

React components drawn by OpenTUI. There is no HTML and no CSS: every size is a number of terminal cells.

**Frame.** A screen returns `<Screen title tabs meta>` from `kit/screen.tsx` around its content. Content reads the room it
has from `useSize()` and passes sizes on as numbers; wrap a part of the screen in `<SizeProvider value={{ width, height }}>`
when it gets less. Never measure the terminal. Panels touch each other: no gaps, no cards, at most one blank row
between sections. Empty states use `<Empty>`, or `<Calm>` when an empty list means that the work is done. Headings of groups
and sections are `headingSegs(theme, name, note)` from the same file, after an indent and an icon if there is one.

**Rows.** Text is drawn with `<Line width segs>` from `kit/line.tsx`. A line is a list of segments. One segment may have
`grow` and takes the leftover width, cut with "…" (`min` says how much it wants). `width` and `align` make columns.
`drop` lets a narrow line lose segments, highest number first. `fill` repeats a character, for rules. `onClick` works per
segment. A line always fills its width, so right-aligned parts just come after the growing segment. `<Rule width>` is a thin
line across.

**Lists.** `<VirtualList>` draws only what is visible and keeps the cursor in view. Rows show the cursor with
`bg={theme.cursor}` and a "▸" or bold title, and picked rows with `theme.marked`. `useCursor(ids, useMemory(key, START))` from
`kit/cursor.ts` is the cursor of every list of rows with ids: it has the movement keys and goes to the nearest row when its
own disappears. `<Split pane>` from `kit/split.tsx` puts a preview next to the list, or below it on a narrow screen. The
wheel scrolls the list first and the page around it once the list is at its end. Areas that scroll by themselves show the
`<Scrollbar>` from `kit/virtual-list.tsx`.

**Boards.** `<Columns>` from `kit/columns.tsx` draws cards in columns with their headings, scrolls to the column with the
cursor and moves cards by dragging. Give it the columns, the rows per card, and a function that draws one card.

**Long pages.** `<Page id>` with `<Stop id commands>` parts from `kit/page.tsx`: the cursor moves between the parts and the
page scrolls along. Content the cursor skips goes in `<Aside>`, and sections start with `<Heading name note>`. Give the main
action of a stop the key `return` and a hint. `useSize()` inside a page is the room for its text; outside of it, subtract
`PAGE_EDGES`.

**Writing.** Text that people write in Markdown is edited in place with `<MarkdownEditor name saved onSave onClose>` from
`kit/editor.tsx`. It keeps what is not saved in memory under its name, however the user leaves, and in the workspace while the
app is closed. A form that holds other text saves it in `ui.onQuit`. `useDraft(name)` tells a screen
about such text and has the command that discards it, and `<UnsavedLine>` shows it. On a page, `usePageEditor(pageId)` says which
editor is open and moves the cursor, and `<DescriptionStop>` is a whole description. `src/tui/comments/` has `<Thread>` and
`<CommentField>` for anything with comments, and `<UpdateStop>` and `<UpdateEditor>` for status updates.

**Data.** `useWorkspace()` redraws after every change of data; read rows through it. `useServices()` has `ui`, `copy`,
`openUrl` and `editText`. `useNow()` and `useToday()` give the time. `useMemory(key, initial)` is state that survives leaving
the screen; use it for cursors, tabs and filters, with a key that names the screen and the row.

**Changing things.** Wrap every write in `ui.perform(() => someAction(ws, …))`. It shows what happened with an undo hint,
and turns an error into a message. It returns false after an error, so a form can stay open.

**Keys.** `useCommands([{ id, title, group, keys, hint, hidden, when, run }])` from `keys.tsx`. Every action has a command,
so it shows up in the help screen and the command palette; plain movement is `hidden`. `hint` is one word for the status
bar: give it to the 3 to 6 most useful commands. Commands stay quiet in text fields unless `{ typing: true }`. Screens
pass `{ priority: 1 }` to win over app-wide keys. Write two-key sequences with a space: `"g i"`.

- Same meaning everywhere: `j` `k` and arrows move, `return` opens, `escape` goes back or closes, `tab` switches tabs,
  `space` previews, `x` selects, `c` creates, `f` filters, `v` changes the display, `delete` deletes, `ctrl+s` saves a form.
- Taken by the app: `g …`, `/`, `?`, `:`, `ctrl+k`, `z`, `shift+z`, `b`, `ctrl+b`, `shift+k`, `q`, `ctrl+c`, `backspace`.
- Taken where an issue has the cursor (`issues/commands.tsx`): `s p a m l e d r t y o w h *` and `shift+` `c d l p m t u y x`.
- A terminal cannot tell `ctrl+enter` from `enter`, or `ctrl+i` from `tab`. Do not use them.

**Dialogs.** `ui.open(<Something />)`. Use `<Picker>` for choosing, `<Prompt>` for one line, `<Confirm>` before anything that
undo cannot bring back, `HuePicker` for colors, and `<Form fields verb onSave>` from
`kit/form.tsx` for several values: each field is a text, or a choice that opens a menu, and `problem` says why a text cannot be
saved. `<Dialog>` with `<Field>` and `<TextArea>` is for anything else. `useClose()` closes the dialog.

**Look.** Colors come from `useTheme()` only. `text` for content, `soft` for secondary text, `faint` for hints and labels,
`accent` for the cursor and the one thing that matters, `danger`, `warn` and `ok` for meaning. A symbol or a word always
goes with a color. Statuses, priorities, people, projects, health and progress have ready-made segments in
`kit/glyphs.ts`; use those so they look the same everywhere.

**Motion.** `useProgress(ms)` and `useTween(value)` from `kit/motion.ts`. At most 300 ms, never delays input, and shows
the final state at once when motion is off.

**Mouse.** Rows and buttons react to clicks, lists to the wheel. Everything also works from the keyboard.

**See it and test it.** Screenshots run the real app with the sample workspace:

```
bun tools/shot.ts --keys "g a j j space" --size 140x40 --theme loam --out .shots/list.png
```

Then look at the image. Check 80x24, 120x36 and 170x45, one dark theme (loam, estuary, juniper, dusk, graphite, beacon)
and one light theme (parchment, frost). Tests drive the app with `openApp` from `tools/harness.tsx`: press keys, then
check the screen text and the workspace. See `test/tui-lists.test.tsx`. Direct changes in a test go through `app.run`.

## Code style

- TypeScript, strict, no semicolons, 120 columns. `bun fmt` formats and `bun lint` lints. Their settings are in
  `bunfig.toml`.
- Import with the file extension (`./model.ts`) and use `import type` for types.
- The simplest thing that is correct. No unused code, no options nobody uses, no wrappers with one caller.
- Comments explain why, in plain words, and only where the code cannot.
- A test must fail when the behavior it covers breaks. Test through the public functions, without mocks.

## Checks

They come with Bun 1.5.

```
bun check                # types, about a second
bun lint                 # any warning fails
bun test test/core.test.ts
bun run build            # compiles dist/furrow, then runs test/terminal.test.ts against it
```
