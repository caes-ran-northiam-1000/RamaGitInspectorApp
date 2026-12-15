import { call } from "./client";
import type { ConfigEntry, RecentItem, RepoInfo } from "../../types/repository";
import type { JournalEntry } from "../../types/operations";

export const openRepository = (path: string) => call<RepoInfo>("open_repository", { path });
export const initRepository = (path: string, defaultBranch?: string) =>
  call<RepoInfo>("init_repository", { path, defaultBranch: defaultBranch ?? null });
export const effectiveConfig = (repo: string) => call<ConfigEntry[]>("effective_config", { repo });
export const recentRepositories = () => call<RecentItem[]>("recent_repositories");
export const setRecentPinned = (path: string, pinned: boolean) => call<void>("set_recent_pinned", { path, pinned });
export const removeRecent = (path: string) => call<void>("remove_recent", { path });
export const cancelOperation = (opId: string) => call<boolean>("cancel_operation", { opId });
export const journalRecent = (limit = 200) => call<JournalEntry[]>("journal_recent", { limit });
export const journalExport = (destination: string) => call<number>("journal_export", { destination });
