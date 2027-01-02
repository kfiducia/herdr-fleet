# Changelog

Fleet began as a fork of [Kanso](https://github.com/jlopezlira/herdr-kanso) and was developed
privately up to 4.3.0. Its public history starts at 5.0.0; what changed before that is in
[Kanso's changelog](https://github.com/jlopezlira/herdr-kanso/blob/main/CHANGELOG.md) and
[NOTICE](NOTICE).

Pull requests to develop add entries under `## [Unreleased]` and never change
`fleet/mods/fleet-chrome/version.json` or numbered sections. The version file
stays at the newest stable version until the Release candidate workflow prepares
the next version. A push to develop publishes a beta with the Unreleased notes,
or the next release candidate number once a candidate of that version exists.
Its version is computed from the newest stable tag: Breaking or Removed means
a major bump, Added or Deprecated means a minor bump, anything else a patch.
Use Upgrade for steps users must take before updating. Like Fixed and Changed,
it does not require a larger bump; RC notes put it under Before you update.
The beta tag points to a detached commit with that computed version in
version.json so its archive passes the updater check. Develop is unchanged.

The manual Release candidate workflow moves Unreleased into a dated, numbered
section and sets version.json. Later candidates combine that section with new
Unreleased entries and recompute from the newest stable tag, as betas do. The
number can only go up until stable: a larger bump renames the section in place,
updates version.json and starts rc.N at 1 for the new version. Otherwise only N
increases. Beta numbering continues within each version. Merging develop into main releases the version
in version.json, which the stable updater offers. Versions follow
[Semantic Versioning](https://semver.org); sections follow
[Keep a Changelog](https://keepachangelog.com). `npm run check:version` checks
the branch's rules.

## [Unreleased]

Brings in Kanso 4.3.0 to 4.5.1. Kanso 4.5.2 is left out: its new Sleep keeps a Claude Code session running when a status line shows under the prompt, and Fleet's Sleep ends it.

### Added

- Go to (Cmd+P, or Ctrl+Shift+K on Windows and Linux) lists each agent and terminal by the name the sidebar shows, under its project, instead of one row per tab named by the tab's number. Typing that name finds it, and Enter goes to its pane. Enter or a click on a project goes to that project.
- Limits, a new panel: how much of your plans you have used and how long until each limit resets, the 5-hour one, the weekly ones and the credits you have left, for Claude Code, Codex, Grok, Copilot, Antigravity, Amp, Kiro and oh-my-pi. It asks each agent's own program, on the computer of the project you are in and on this one, so fleet reads no password or sign-in of yours and the other computer needs no update.
- Snippets, a new panel by Leangseu Kim: keep the commands and agent prompts you use often. Run sends a command to the focused terminal or opens it in a new tab, and starts a prompt with the agent and the folder you chose. Copy, edit or delete them, with Undo.
- Rest the pointer on a session in the sidebar to read where it stands, when its agent leaves a recap. Where each session stands in fleet settings turns it off.

### Changed

- Tasks shows the plan each agent keeps for itself, with each step's state, on this computer and on another computer: Claude Code's task list, Codex's plan and the list of Pi's todo extension. Show agents' plans, in Tasks or in settings, turns on each one's own plan tool in its settings, for agents started after; turning it off removes exactly what it added. fleet no longer adds a to-do rule to your agents' instructions or sends a message to running agents, and removes, once, the rule it added before; if that rule was on, agents' plans are turned on in its place.
- A long tooltip breaks between words over several lines instead of running off the window.

### Fixed

- The sidebar shows which session is open: its row has the selection's background and a bar in the accent colour, under its project and in Needs you, even while it waits for you. When its computer is folded, the computer's row is highlighted. The header above a session says the session's name instead of the program's.
- The session you have open loses its Unread and "Message from" marks while Herdr is in front, does not park itself on the computer where it is open, and is where the keys to the session above, below, back and forward start from. Before, a session drawn in the strip could miss all of these. Mark unread on the open session keeps the mark until you leave it and come back.
- An update no longer stops because this computer was busy: a panel Herdr cut off while checking it is checked again, up to five times. When a panel really does not load, the message gives Herdr's reason instead of a folder path.
- Picking a conversation from a project's Resume opens its tab even when the computer takes a moment to answer: the menu stays until it opens. Before, the menu could close first and nothing opened.
- Tasks opens in a project with many saved steps instead of failing with "This view could not be re-rendered". Long lists of plans and steps show a page at a time, and an earlier plan's steps are read when you open it.
- The tab bar no longer fails to draw now and then on a busy computer: it reads your keyboard shortcuts once instead of once for each icon and tab.
- An agent's to-do steps no longer add its folder to your projects: the steps show in Tasks for that folder's space without a project. On macOS and Windows, a folder written in another case, accented letters included, is the same project (on macOS also in either Unicode form), and projects on this computer that were one folder in two cases become one, keeping their steps, pull requests, agent, panel settings and arrangements. Undo after Clear in Tasks keeps where each step was made.

## [5.1.0] - 2026-12-29

### Added

- Projects groups sessions by the repo each one works in now. A space belongs where most of its tabs are; a session whose live folder has been in another repo for 30 seconds moves to that repo's space, or to a new space for the repo, with its terminal still running, and a second space at the same repo or folder (home included) joins the first while it is not on screen (name one to keep both). Before, every agent started at home piled into whichever space was open there and showed under that space's repo. A worktree is a repo of its own, and outside a repo each folder is a place of its own, so tabs in `~/notes` and `~/Downloads` end up in two spaces. Left where they are: spaces you named, the tab you are looking at, a tab whose split panes are in different places, a tab you move to another space yourself from now on (remembered across restarts), folders outside your home folder and other computers' tabs. Only the window in front moves tabs. It needs a Herdr that can move a tab to another space, which the official one can't do yet (0.1.21): there nothing moves and the switch is hidden. Elsewhere it is on, and the spaces you have now are sorted this way too after the update; Sort → "Move sessions to their repo" turns it off.

### Changed

- Reading a session clears its `herdr-ask`. Ten seconds with it in front of you takes it out of Needs you, here and on the board, the menu bar and the phone; before, only a reply did, so an ask you had dealt with elsewhere stayed red for days. Flicking past a session doesn't count, nor does a session on screen while you are away: the ten seconds start when you use the keyboard or mouse (on Linux and Windows: when you move to the session). While a second Herdr window is open, only a reply clears an ask. Approval prompts still stay until you answer them.

### Fixed

- Simulator finds Xcode's `simctl` and an Android SDK outside your home folder. It asked the runtime to look at those paths, which it refuses, so the panel said "`…/simctl` is outside every granted read root" and listed no devices. It asks the shell instead, the way the tab bar asks whether `gh` or `docker` is here.
- Each `herdr-ask` sounds once. One that left Needs you and came back, or showed in a second window, could ring again.

### Security

- The home route to another computer is saved only when the login name that computer reports is a plain account name. Anything else keeps the route you have.

## [5.0.0] - 2026-12-16

### Added

- Fleet's first public release: a Herdr layout for running coding agents across several Macs, with the agent waiting on you first, sleep and wake for Claude Code agents, other computers in the sidebar, and reviews next to the agent that wrote them.

### Upgrade

- Fleet installed before this release can't update itself to it (it trusts the old signing key and asks for a download that doesn't exist): reinstall once from a clone with `sh ./scripts/local-install.sh`. Updates work on their own after that.

### Security

- Updates now trust only Fleet's own release key, not Kanso's: an update must be signed by Fleet's releases to install.

### Fixed

- Updates download the signed release archive Fleet publishes, so the signature check can pass; before, they fetched GitHub's source archive, which has no signature, and every update failed.
- What's new shows Fleet's own changelog; it showed upstream Kanso's.
