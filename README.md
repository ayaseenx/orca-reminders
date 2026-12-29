# Reminders

A small Orca sidebar panel: a personal task list and a page of notes, each kept in one Markdown file.

> This started as a fork of [Todo Kanso](https://github.com/0xskars/todo-kanso), made for my own personal use and since rewritten. Anyone is free to use it.

## Install

Needs Orca 1.4.291 or newer.

Search for **Reminders** under Settings → Plugins in Orca, or run:

```sh
orca plugin install ayaseenx/orca-reminders
```

## Use

- Type a task and press Enter. Paste several lines to add a task for each.
- **Current**, **On Hold**, **Done** and **Deleted** are tabs. Hover over a task to put it on hold or delete it, tick it when it is done, and click its text to edit it.
- Deleted tasks stay under **Deleted** until you restore them or delete them for good. Clearing **Done** moves its tasks there.
- **Notes** opens from the bar at the bottom: click it or drag it up. It saves as you type.
- The gear sets which `.md` file holds the tasks and which holds the notes, and turns notifications and the status bar count on or off. By default the files are `reminders.md` and `notes.md` in a `Reminders` folder in your home folder.

Add these anywhere in a task:

| Type | For |
| --- | --- |
| `!high`, `!med`, `!low` | A priority. The highest shows first. |
| `@today`, `@tomorrow`, `@friday`, `@3d`, `@2w`, `@2026-12-31` | A day. It is due at 9:00. |
| `@16:00`, `@4pm`, `@friday 16:00` | A time. |
| `@45m`, `@2h` | That long from now. |

When a task is due it moves to the top, you get a notification, also with the panel closed, and you can put it off by an hour or until tomorrow. Anything that came due while Orca was closed is announced when it starts.

With the keyboard: the arrow keys move through the list, Enter edits, and Delete deletes.

The task file is ordinary Markdown, so it can be edited by hand:

```md
- [ ] Renew car insurance @2026-12-31 16:00 !high
- [ ] Paint the shed !low !hold
- [x] Pay rent
- [ ] Learn the banjo !deleted
```

It works on Windows, macOS and Linux. Orca runs plugins on the computer the app is on, so the files are there too, even when a project is on another machine.

## What it can access

It reads and writes the two files you choose, keeps its settings and the time it last checked for due tasks, and shows notifications. It does not use the network. Like every Orca plugin with a worker, it runs with your account's access.

## Develop

```sh
orca plugin types .
orca plugin test .
orca plugin validate .
node scripts/portable.mjs   # the worker on this system's real files; Node 24 or newer
```

## Licence

MIT, see [LICENSE](LICENSE). Parts of the styling come from Todo Kanso and the settings icon from Lucide; their licences are in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).
