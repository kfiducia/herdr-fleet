// The session row: one agent's session in the sidebar, the row in its own configuration.
import { row, tooltip } from './kit.js';

// `ground`: false where the list draws the current row's ground as a pill that glides; `selected`: the keyboard's ring, without the tools.
const ACTIVITY_TONE = { blocked: 'fg', working: 'muted', asleep: 'muted', parked: 'parked' };
// A name is in the foreground while the session works, waits for you or is the one open; a sub-session and an asleep one fade a step more.
const inkOf = ({ status, depth, current, dimmed }) => {
  if (dimmed) return 'dim';
  if (status === 'working' || status === 'blocked' || current) return 'fg';
  return depth > 1 ? 'dim' : 'muted';
};

export const recapTip = (recap) => (recap ? tooltip({ label: recap }) : null);

// `hint`: the key that goes to this agent (ui-key-hint.js), at the row's end, faint unless it is the open one; the tools take its place under the pointer.
export const sessionRow = ({ hint = null, program = 'p-claude', name, activity = null, step = null, time = null, place = null, placeTip = null, status = 'working', glow = null, depth = 1, guides = [], current = false, ground = true, selected = false, pinned = false, pinnable = true, menu = true, commands = 0, commandsTip = null, tools = [], close = null, refresh = false, drop = null, hover = false, focus = false, dimmed = false, failure = null, warning = null, kind = null, progress = null, pr = null, recap = null, checked = false }) => row({
  // `close`: { onClick, armed }, an × in the icon's place under the pointer; it asks twice, as the pane header's does.
  swap: close && { icon: 'x', label: 'Close', verb: 'close', ...close },
  icon: program, name, mark: status, kind, depth, guides, current: current && ground, selected, dimmed, hover, focus, drop, glint: glow ?? (status === 'working' ? 'working' : 'rest'),
  names: true, nameInk: inkOf({ status, depth, current, dimmed }),
  // Fleet: the session's time is always at the end of the first line, one column down the list, so it reads the same on every row;
  // under it, the activity keeps only a step's own time (the same step for minutes).
  second: warning ? [{ text: warning.text, tone: 'blocked', tip: warning.tip }] : activity && [{ text: activity, tone: ACTIVITY_TONE[status] ?? 'dim' }, progress && { text: progress, tone: 'muted' }, step && { text: step.time, tone: step.stuck ? 'blocked' : 'dim' }],
  // `pr`: { text, tone, tip }, its pull request and how it stands.
  detail: pr ? [place && { text: place, tip: placeTip }, pr].filter(Boolean) : place && { text: place, tip: placeTip },
  meta: failure ? { text: failure, tone: 'blocked' } : (time || (!activity && progress)) && { text: [!activity && progress, time].filter(Boolean).join(' \u00b7 '), tone: status === 'blocked' ? 'blocked' : null },
  wash: status === 'blocked' && !current ? 'blocked' : null, flag: pinned ? 'lu-pin' : checked ? 'lu-check' : null, chip: commands && { label: commands, tip: commandsTip },
  action: failure ? { label: 'Undo', kind: 'quiet' } : refresh ? { kind: 'icon', icon: 'lu-refresh-cw', label: 'Refresh' } : null,
  keys: hint && !hover && !focus && !selected ? [{ text: hint, faint: !current, compact: true }] : [],
  tip: recapTip(recap),
  actions: [...tools, pinnable && { icon: 'lu-pin', label: pinned ? 'Unpin' : 'Pin to the top' }, menu && { icon: 'lu-ellipsis', label: 'More' }].filter(Boolean),
});
