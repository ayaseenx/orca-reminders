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

- Type a task and press Enter. End it with `!high`, `!med` or `!low` to set a priority; the highest shows first.
- **Current**, **On Hold**, **Done** and **Deleted** are tabs. Hover over a task to put it on hold or delete it, tick it when it is done, and click its text to edit it.
- Deleted tasks stay under **Deleted** until you restore them or delete them for good. Clearing **Done** moves its tasks there.
- **Notes** opens from the bar at the bottom: click it or drag it up. It saves as you type.
- The gear sets which `.md` file holds the tasks and which holds the notes. By default they are `reminders.md` and `notes.md` in a `Reminders` folder in your home folder.

The task file is ordinary Markdown, so it can be edited by hand:

```md
- [ ] Renew car insurance !high
- [ ] Paint the shed !low !hold
- [x] Pay rent
- [ ] Learn the banjo !deleted
```

## Develop

```sh
orca plugin types .
orca plugin test .
orca plugin validate .
```

## Licence

MIT, see [LICENSE](LICENSE). Parts of the styling come from Todo Kanso and the settings icon from Lucide; their licences are in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).
