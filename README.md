# Slack & Linear Sync, Custom Frontend for T3 Code

Slack messages, Linear tickets and GitHub reviews become one task list in T3 Code. Click one, and your agent starts with the whole story.

It only reads. It never posts, replies or changes a ticket.

> **This is an unofficial fork based on the T3 Code source code.** [Constella](https://www.constella.app) makes it. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. The official T3 Code is at [t3.codes](https://t3.codes) and [pingdotgg/t3code](https://github.com/pingdotgg/t3code). Please don't report problems with this fork there.

See what it looks like: [constella.app/t3](https://www.constella.app/t3)

## Set it up

You need a Mac with [T3 Code](https://t3.codes). Paste this in Terminal. It asks what to connect, and you can skip any app.

```sh
curl -fsSL https://www.constella.app/t3/install.sh | bash
```

On a second computer add `-s window` after `bash`: it only gets the window. `-s remove` takes everything away.

A custom window can read your chats and run commands, so only use it if you trust it. That is why its code is here.

## How it works

- **The helper** runs on one Mac. Every 15 minutes it reads your apps and leaves the list in a file in T3 Code's "No project" folder.
  - Slack: through your own [Constella](https://www.constella.app) account. On its free plan Slack stays connected for 24 hours, on Ultra it stays. A message comes with the rest of its thread and what was written there shortly before it, so "it's doing it again" still says what "it" is.
  - Linear: with a key of your own.
  - GitHub: with the `gh` command you are already signed in to.
- **The window** is T3 Code's own, with the list in the sidebar. It reads that file through T3 Code's own connection, so your other computers show the same list.
- **New** is where everything lands first, the most urgent on top. The agent suggests a place for each thing: a project you have, a small task, or a new project. You decide with one click. A Linear ticket your own agent made for its work is not new: it shows on the task of its chat, and one it made for later waits in the Backlog. Tickets you make by hand or through Slack always land in New.
- **Projects** have a page: the main chat, the goals and their agents, what came in from Slack, Linear and GitHub, and what is decided. The window writes the same page as a note next to the list. With every message you send in a chat of the project, its agent is told the project and where the note is, so the main chat, each agent and each side chat know the goals, what came in and what the others do. You do not see that line in the chat. When you write to an agent yourself, only that agent answers: the main chat stays quiet, and the note tells it that you did. In the list, each project says where it stands (your turn, two agents work, all goals done). A finished project stays there until you close it, and a closed one is on the board. **Start agent** on that page opens an empty chat for a new agent, and **Start** next to a goal opens one with the goal in it: you send the first message, and the main chat is not involved. Ask the main chat, and it starts agents too. Select text in any chat of a project and choose **Start new agent** to turn it into a goal with its own agent.
- **Small tasks** are one chat each. Projects and tasks can be snoozed, or done, from the list. A small task that is done moves to **Settled**, at the bottom of the list, and can be brought back from there.
- **Agents and side chats** are indented under their project or task while they work, need you, or are on screen. Side chats that wait for nothing are behind one line, so you can find them again, and ✓ puts one away.
- **Right-click a task** for what the list can do with it and for T3 Code's own actions: copy its link, rename it, continue on another machine, archive or delete it.
- **An agent**, your own Claude Code or Codex, gives each thing a priority, suggests where it belongs, and leaves out Slack messages that ask for nothing, if you say yes in the setup.
- **Updates**: each Mac looks for a new build every hour, and takes the one made for its T3 Code version.

Your settings and keys stay in `~/.config/constella-work` on your Mac. The Constella sign-in is the one in `~/.constella`, shared with your other coding tools.

## Where things are

Everything else in this repository is T3 Code.

| What                                               | Where                           |
| -------------------------------------------------- | ------------------------------- |
| The list, projects, tasks and the board            | `apps/web/src/components/work/` |
| What becomes a task, and what needs you            | `work-helper/rules.mjs`         |
| Reading Slack through Constella, Linear and GitHub | `work-helper/read.mjs`          |
| What an agent is asked about each message          | `work-helper/urgency.mjs`       |
| Which project something belongs to                 | `work-helper/places.mjs`        |
| The setup                                          | `work-helper/setup.mjs`         |

## Help out

Bugs and ideas are welcome as issues. For a change, open a pull request here, not in T3 Code's repository.

Install [Vite+](https://viteplus.dev/guide/) first, which T3 Code is built with. Then:

```sh
git clone --depth 1 https://github.com/Tej-Sharma/slack-linear-sync
cd slack-linear-sync
vp i                          # T3 Code's packages
npm ci --prefix work-helper   # the helper's
vp run dev:web                # then View > Use Custom Frontend… and paste the Local address
```

Before you send it:

```sh
vp exec effect-tsgo vp check apps/web/src/components/work work-helper
node --test work-helper/*.test.mjs
(cd apps/web && vp test run --project unit src/components/work)
```

Use made-up names, messages and keys in tests and pictures.

A build updates itself on everyone's Mac, so only the maintainer reads changes in and publishes. Your pull request is closed when the build with your change is out, and the commit names you.

Found a way to read someone's data or run something on their Mac? Don't open an issue. Use **Security > Report a vulnerability** here.

## For the maintainer

This repository is made by `work-helper/publish.mjs`: one commit for each build, on top of T3 Code's own history. Don't merge on GitHub, the next build would stop and say so. Take a change into the working copy instead, read all of it, and publish:

```sh
gh pr diff NUMBER --repo Tej-Sharma/slack-linear-sync | git apply -3
```

1. Run the checks above, and all unit tests in `apps/web`. Commit and push.
2. Try it without publishing: `node work-helper/publish.mjs --dry-run DIR`, serve DIR on a local port, and run the program with `WORK_WINDOW_RELEASES=http://127.0.0.1:PORT`, a throwaway `HOME` and `WORK_HELPER_LABEL=test.something`.
3. Publish: `node work-helper/publish.mjs`. It stops when the build or its source has something private in it. The words it looks for are in `~/.config/constella-work/private-words.txt`, one on each line, because the list itself is private.

For a new T3 Code version, in the working copy. Its first commit is T3 Code's release without its history.

```sh
git fetch --depth 1 upstream tag v0.1.18
start=$(git commit-tree 'v0.1.18^{tree}' -m "T3 Code v0.1.18")
old=$(git rev-list --max-parents=0 HEAD)
git switch -c t3-0.1.18
git rebase --onto "$start" "$old"
vp i
```

Fix conflicts by keeping what our change is for and using T3 Code's new code. Then publish, and push the new branch with `git push -u origin t3-0.1.18`. Never push to `upstream`. Keep the old branch.

## Licence

MIT, like T3 Code. See [LICENSE](./LICENSE). It covers the code, not T3's name and logos: see [TRADEMARK.md](./TRADEMARK.md).
