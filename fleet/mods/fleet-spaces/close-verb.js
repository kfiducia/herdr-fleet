// The verb a sidebar row's × says once armed (the kit words the rest). Closing a tab's last pane closes the tab,
// and the project's last tab closes the project; the sidebar can't show that, so the words do.
export function closeVerb(tabsInSpace, panesInTab) {
  if (panesInTab > 1) return "close";
  return tabsInSpace > 1 ? "close it and its tab" : "close it and its project";
}
