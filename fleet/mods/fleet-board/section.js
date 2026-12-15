// The section heading: a group in Status and Threads, the row in its heading configuration.
import { row } from './kit.js';

// `add`: what + starts there, shown under the pointer (a project's conversations); `focus`: the keyboard is on it.
// `hint`: the key that reaches what it heads (ui-key-hint.js).
export const section = ({ title, status = 'none', count = 0, add = null, hover = false, focus = false, hint = null }) => row({
  name: title, heading: true, mark: status, meta: count || null, hover, focus,
  keys: hint ? [{ text: hint, compact: true }] : [],
  actions: add ? [{ icon: 'lu-plus', label: add }] : [],
});
