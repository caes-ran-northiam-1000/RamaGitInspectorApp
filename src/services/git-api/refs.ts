import { call } from "./client";
import type { BackupRef, BranchInfo, RemoteInfo, StashEntry, TagInfo, WorktreeRecord } from "../../types/refs";

export const listBranches = (repo: string) => call<BranchInfo[]>("list_branches", { repo });
export const createBranch = (repo: string, name: string, start: string | null, checkout: boolean) =>
  call<void>("create_branch", { repo, name, start, checkout });
export const checkoutBranch = (repo: string, target: string, isRemote: boolean) =>
  call<void>("checkout_branch", { repo, target, isRemote });
export const deleteBranch = (repo: string, name: string, force: boolean) =>
  call<string>("delete_branch", { repo, name, force });
export const renameBranch = (repo: string, old: string, next: string) =>
  call<void>("rename_branch", { repo, old, new: next });
export const setUpstream = (repo: string, branch: string, upstream: string) =>
  call<void>("set_upstream", { repo, branch, upstream });
export const mergeBranch = (repo: string, source: string, target?: string) => call<void>("merge_branch", { repo, source, target });
export const abortInProgress = (repo: string) => call<void>("abort_in_progress", { repo });

export const listTags = (repo: string) => call<TagInfo[]>("list_tags", { repo });
export const createTag = (repo: string, name: string, target: string | null, message: string | null) =>
  call<void>("create_tag", { repo, name, target, message });
export const deleteTag = (repo: string, name: string) => call<string>("delete_tag", { repo, name });
export const pushTag = (repo: string, remote: string, name: string) =>
  call<void>("push_tag", { repo, remote, name });
export const deleteRemoteTag = (repo: string, remote: string, name: string) =>
  call<void>("delete_remote_tag", { repo, remote, name });

export const listRemotes = (repo: string) => call<RemoteInfo[]>("list_remotes", { repo });
export const addRemote = (repo: string, name: string, url: string) =>
  call<void>("add_remote", { repo, name, url });
export const setRemoteUrl = (repo: string, name: string, url: string) =>
  call<void>("set_remote_url", { repo, name, url });
export const renameRemote = (repo: string, old: string, next: string) =>
  call<void>("rename_remote", { repo, old, new: next });
export const pruneRemote = (repo: string, name: string) =>
  call<void>("prune_remote", { repo, name });
export const removeRemote = (repo: string, name: string) =>
  call<void>("remove_remote", { repo, name });

export const listStashes = (repo: string) => call<StashEntry[]>("list_stashes", { repo });
export const saveStash = (repo: string, message: string | null, includeUntracked: boolean) =>
  call<void>("save_stash", { repo, message, includeUntracked });
export const applyStash = (repo: string, index: number, pop: boolean) =>
  call<void>("apply_stash", { repo, index, pop });
export const dropStash = (repo: string, index: number) =>
  call<string>("drop_stash", { repo, index });

export const listWorktrees = (repo: string) => call<WorktreeRecord[]>("list_worktrees", { repo });
export const addWorktree = (repo: string, path: string, branch: string | null, newBranch: string | null) =>
  call<void>("add_worktree", { repo, path, branch, newBranch });
export const removeWorktree = (repo: string, path: string) =>
  call<void>("remove_worktree", { repo, path });

export const listBackups = (repo: string) => call<BackupRef[]>("list_backups", { repo });
export const restoreBackup = (repo: string, refName: string, newBranch: string) =>
  call<void>("restore_backup", { repo, refName, newBranch });
export const deleteBackup = (repo: string, refName: string) =>
  call<void>("delete_backup", { repo, refName });
