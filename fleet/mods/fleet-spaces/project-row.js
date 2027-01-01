// The project row: a project in the sidebar, the row in its heading configuration.
import { icon, phrase, row } from './kit.js';

// `sync`: a fact or facts after the branch; one with a `label` is a press (↑ opens the PR panel, ↓ pulls).
// `ground`: false where the list draws the current project's ground as a pill that glides; `tree`: a worktree under its checkout, 'tee' or 'end'.
// `pending`: a pull until git answers; `missing`: its folder is gone, Locate finds it; `drop`: where a dragged project lands.
// `rollup`: its most urgent agent's mark shows even unfolded, without the count; under the pointer its tools take that place.
// `map`: drawn right after the name, the space's tabs in miniature (space-map-view.js).
// `hint`: the key that goes to this project (ui-key-hint.js), at the row's end, faint unless it is the open one.
export const projectRow = ({ hint = null, map = null, name, folder = null, machine = null, branch = null, sync = null, open = false, status = 'blocked', count = 0, rollup = false, hover = false, focus = false, ground = true, tree = null, dimmed = false, pending = false, missing = false, drop = null, selected = false }) => row({
  icon: tree ? 'lu-git-branch' : 'none', name, heading: true, names: true, current: open && ground, selected, hover, focus, dimmed, pending, drop, depth: tree ? 1 : 0, guides: tree ? [tree] : [],
  after: map ? [map] : [],
  detail: [folder, machine && { icon: 'lu-server', text: machine }, branch && { icon: 'lu-git-branch', text: branch }, sync].flat(),
  mark: (count || (rollup && !hover && !focus)) && status ? status : 'none', meta: missing ? 'Not found' : count || null,
  action: missing ? { kind: 'icon', ...icon('lu-folder', 'Locate') } : null,
  actions: [!missing && icon('lu-plus', phrase('New agent in', name)), icon('lu-ellipsis', 'More')].filter(Boolean),
  keys: hint && !hover && !focus ? [{ text: hint, faint: !open, compact: true }] : [],
});
