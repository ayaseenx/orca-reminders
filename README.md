# Reminders

A small Orca sidebar panel: a personal task list and a page of notes, each kept in one Markdown file.

## Install

Needs Orca 1.4.291 or newer.

```sh
orca plugin install ayaseenx/orca-reminders
```

## Use

- Type a task and press Enter. End it with `!high`, `!med` or `!low` to set a priority; the highest shows first.
- **Current**, **On Hold** and **Done** are tabs. Hover over a task to put it on hold or delete it, tick it when it is done, and click its text to edit it.
- **Notes** opens from the bar at the bottom: click it or drag it up. It saves as you type.
- The gear sets which `.md` file holds the tasks and which holds the notes. By default they are `reminders.md` and `notes.md` in a `Reminders` folder in your home folder.

The task file is ordinary Markdown, so it can be edited by hand:

```md
- [ ] Renew car insurance !high
- [ ] Paint the shed !low !hold
- [x] Pay rent
```

## Develop

```sh
orca plugin types .
orca plugin test .
orca plugin validate .
```

The look borrows from [Todo Kanso](https://github.com/0xskars/todo-kanso) (MIT).
