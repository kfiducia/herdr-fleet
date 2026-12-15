// A folder's word: its own name, "~" for a home folder. The same in the sidebar's rows and the tab bar's twin labels.
export const folderWord = (cwd) => {
  if (typeof cwd !== "string" || !cwd.trim()) return null;
  if (/^(?:\/Users|\/home|[A-Za-z]:[\\/]Users)[\\/][^\\/]+[\\/]?$|^\/root\/?$/.test(cwd.trim())) return "~";
  return cwd.trim().replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) || null;
};
