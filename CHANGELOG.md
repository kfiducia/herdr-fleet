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

### Changed

- ⌘W and ⇧⌘W now say which Herdr command they run, so Herdr's File menu can name the verb by the
  key that fires: `"cmd-w": { "command": "fleet-strip.close", "hint": "pane.close" }`. The menu
  reads **Close Pane ⌘W** and **Close Tab ⇧⌘W** — what Fleet actually does — instead of the
  inverse, where **Close Tab ⌘W** closed one column and **Close Pane ⇧⌘W** took the whole strip.
  A verb with no key says so (`⌘W (unbound)`) rather than going quiet. An install carries the pair
  into a `layout:fleet` section you edited yourself while the chord still pointed at
  `fleet-strip.close` or `fleet-strip.close-tab`, the way it carried `⌘⇧W` over when that key was
  the pane's; a chord pointing at another command stays exactly as you wrote it, and so does a
  binding you hinted yourself. Rebinding one of these keys on the Keys page writes your command
  back on its own, which drops Fleet's hint with the command it named.

### Fixed

- Simulator finds Xcode's `simctl` and an Android SDK outside your home folder. It asked the runtime to look at those paths, which it refuses, so the panel said "`…/simctl` is outside every granted read root" and listed no devices. It asks the shell instead, the way the tab bar asks whether `gh` or `docker` is here.

### Upgrade

- Update Herdr before this Fleet. A Herdr that doesn't read `hint` refuses the whole binding
  (`unknown key binding field "hint"; use command and args`), so ⌘W and ⇧⌘W would stop closing
  anything until you update; the old plain-string keys keep working to the end. To check, install
  once with `sh ./scripts/local-install.sh`, open a Fleet window and press ⌘W on one column: it
  asks, in Fleet's own dialog, naming the agent that stays. Then open Herdr's File menu: the first
  two items carry ⌘W and ⇧⌘W, and neither closes more than it promises.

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
