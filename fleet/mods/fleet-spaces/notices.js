// Every notice the chrome and the updater send: one sentence, the detail fleet-toast shows on hover, the update's icon and the fix word.
const UPDATE_ICON = "refresh-cw";
// An offer stays up long enough to be acted on.
const OFFER_MS = 30000;
const fix = (name, label) => ({ name, args: { label } });
const UPDATE = fix("fleet-tabs.update", "Update");

export const updateAvailable = (version) => ({ title: `fleet ${version} is available`, level: "info", icon: UPDATE_ICON, action: UPDATE, timeout: OFFER_MS });
export const alreadyUpdating = () => ({ title: "fleet is already being updated", level: "info", icon: UPDATE_ICON });
export const upToDate = () => ({ title: "fleet is up to date", level: "info", icon: UPDATE_ICON });
export const updated = (version, notes) => ({ title: `fleet updated to ${version}`, body: notes || undefined, level: "success", icon: UPDATE_ICON });
export const checkFailed = () => ({ title: "GitHub could not be reached", level: "error", action: fix("fleet-tabs.check", "Refresh") });
export const installFailed = (why) => ({ title: "fleet was not updated", body: why, level: "error", action: UPDATE });
export const outOfMemory = () => ({ title: "Herdr's mod runtime is out of memory", level: "error", action: fix("fleet-chrome.restart", "Restart") });
