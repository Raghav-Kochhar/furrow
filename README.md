# Furrow

Issues, projects and cycles for people who live in the terminal.

![A tour of Furrow](docs/tour.gif)

Furrow is a complete issue tracker that runs in your terminal and keeps everything in one file on your computer. It is
built with [OpenTUI](https://opentui.com) and [Bun](https://bun.sh).

## Start

You need [Bun](https://bun.sh) 1.4 or newer.

```
git clone https://github.com/Raghav-Kochhar/furrow
cd furrow
bun install
bun start
```

The first screen offers a sample team with about 450 issues to look around in, or a workspace of your own. After
that, press `?` on any screen to see what the keyboard can do there, and `ctrl+k` for everything else. To leave the
sample later, open the settings (`g` then `,`) and choose "Start with an empty workspace" under Data.

`bun link` makes the command `furrow` available in every folder. With Bun 1.5, `bun run build` makes a single program,
`dist/furrow` (`furrow.exe` on Windows, about 120 MB), that runs without Bun.

So far Furrow has only been run on Windows 11. It has code for macOS and Linux, but nobody has tried it there yet.

## What is in it

- **Issues** with status, priority, assignee, labels, estimate, due date, parent and sub-issues, relations, links,
  comments with replies and reactions, history, templates and drafts. A repeating issue comes back when it is done.
- **Lists and boards** with filters, grouping (two levels in lists), a preview pane, selection of many issues at once,
  and saved views.
- **Cycles** that roll over by themselves, with burn-up charts and a plain sentence about the pace.
- **Projects** with milestones, health and updates, a **roadmap** you can drag, and **initiatives** above them.
- **Triage**, an **inbox** with snooze, **documents** in Markdown, full-text **search** and **insights**.
- **Undo** for almost everything, with `z`.
- **Eight themes**, changed with `shift+k`. Text and chart colors are checked for contrast and color blindness.
- **Pull requests** from GitHub next to their issues, read through your own `gh` login. Opening one starts the issue, and
  merging it finishes the issue.

It is made for one person on one computer: there are no accounts, no server and no sync between computers. The people in
a workspace are names to give work to. Files and pictures are linked, not stored. Furrow talks to GitHub through `gh`,
and to nothing else.

![An issue with sub-issues, relations and comments](docs/issue.png)

![The roadmap, here in the theme Estuary](docs/roadmap.png)

![Insights in the light theme Parchment](docs/insights.png)

## Keys to know first

| Key               | What it does                                                             |
| ----------------- | ------------------------------------------------------------------------ |
| `j` `k`, arrows   | Move                                                                     |
| `enter`           | Open                                                                     |
| `esc`             | Go back                                                                  |
| `c`               | New issue                                                                |
| `s` `p` `a` `l`   | Status, priority, assignee, labels                                       |
| `x`               | Select several issues, then change them together                         |
| `f`               | Filter. Type a value such as `urgent` directly                           |
| `v`, `shift+v`    | Display options, board or list                                           |
| `space`           | Preview                                                                  |
| `g` then a letter | Go somewhere: `i` inbox, `m` my issues, `c` current cycle, `r` roadmap … |
| `/`               | Search everything                                                        |
| `z`               | Undo                                                                     |
| `ctrl+k`          | All commands, projects, people and issues by name                        |

The mouse works too: click, scroll, and drag cards on boards and bars on the roadmap.

## Command line

Open the app once first: that sets up the workspace. Every command has help: `furrow help issue create`. Lists show the
keys of issues, such as `NAV-12`, and take `--json`.

```
furrow issue list --assignee me --status open
furrow issue create "Compass drifts near the harbor" --team NAV --priority high --due friday
furrow issue done NAV-12
furrow cycle
furrow export backup.json
```

## Work with an agent

Furrow is also an MCP server, so a coding agent can read and update your issues. Its changes appear in the open app at
once, under the agent's own name, and light up for a moment.

```
claude mcp add furrow -- bun /path/to/furrow/src/main.ts mcp
```

An agent can create, change, relate, link and comment on issues, create projects, write project updates and edit
documents. It cannot delete.

## Pull requests

Set the repository of a team in the settings (`g` then `,`). Furrow then finds issue keys in branch names, titles and
phrases such as "fixes NAV-12", every five minutes while the app is open. It looks at the newest 100 pull requests, and
at older ones that are linked and still open. It needs the [GitHub command line](https://cli.github.com), signed in, and
only reads. `shift+y` on an issue copies a branch name that links itself.

## Where things are

The workspace is one SQLite file:

| System  | Path                                             |
| ------- | ------------------------------------------------ |
| Windows | `%LOCALAPPDATA%\furrow\furrow.db`                |
| macOS   | `~/Library/Application Support/furrow/furrow.db` |
| Linux   | `~/.local/share/furrow/furrow.db`                |

`--db PATH` or the variable `FURROW_DB` uses another file. The app, the command line and agents can use the same file at
the same time.

## Development

Bun 1.5 brings all the tools: `bun check` for types, `bun lint`, `bun fmt` and `bun test`. `bun tools/shot.ts` takes
screenshots, and `bun tools/demo.ts` records the tour (it needs ffmpeg). [AGENTS.md](AGENTS.md) explains how the code is
organized and how screens are built.

## License

[MIT](LICENSE)
