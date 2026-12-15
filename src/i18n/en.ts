/** English strings. Keys are stable; other languages add a file with the same keys. */
export const en = {
  "app.name": "Rama Git Inspector App",
  "welcome.intro": "Open a repository to inspect its state, history and remotes. Everything works offline; GitHub is optional.",
  "welcome.github": "GitHub is optional. Sign in only if you want to create a repository there or migrate one to it.",
  "welcome.emptyRepo": "New GitHub repositories are created empty, with no README or licence, so your history is never changed.",
  "theme.label": "Theme",
  "theme.system": "System",
  "theme.light": "Light",
  "theme.dark": "Dark",
  "density.label": "Density",
  "density.comfortable": "Comfortable",
  "density.compact": "Compact",
  "settings.title": "Settings",
  "action.copyDiagnostics": "Copy diagnostics",
  "action.copied": "Copied",
  "git.tooOld": "Git is too old for this app",
  "shortcuts.title": "Keyboard shortcuts",
  "conflicts.title": "Conflict assistant",
  "rebase.title": "Interactive rebase",
  "forcePush.title": "Force push with lease",
} as const;

export type MessageKey = keyof typeof en;
