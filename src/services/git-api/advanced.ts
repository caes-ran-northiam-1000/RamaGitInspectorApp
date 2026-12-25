import { call } from "./client";
import type { ConflictSides, GitCheck, LfsStatus, SubmoduleEntry, TodoStep } from "../../types/advanced";

export const conflictsList = (repo: string) => call<string[]>("conflicts_list", { repo });
export const conflictSides = (repo: string, path: string) => call<ConflictSides>("conflict_sides", { repo, path });
export const conflictMarkResolved = (repo: string, path: string, force: boolean) => call<void>("conflict_mark_resolved", { repo, path, force });
export const conflictTakeSide = (repo: string, path: string, side: "base" | "ours" | "theirs") => call<void>("conflict_take_side", { repo, path, side });
export const conflictSaveResolution = (repo: string, path: string, contents: string) => call<void>("conflict_save_resolution", { repo, path, contents });

export const rebaseInteractive = (repo: string, base: string, steps: TodoStep[]) => call<string>("rebase_interactive", { repo, base, steps });
export const pushForceWithLease = (repo: string, remote: string, localRef: string, remoteRef: string, expectedRemoteOid: string, opId: string) =>
  call<string>("push_force_with_lease", { repo, remote, localRef, remoteRef, expectedRemoteOid, opId });

export const stashPaths = (repo: string, message: string | null, paths: string[]) => call<void>("stash_paths", { repo, message, paths });
export const stashHunks = (repo: string, path: string, hunkIndices: number[], message: string | null = null) => call<string>("stash_hunks", { repo, path, hunkIndices, message });
export const submodulesList = (repo: string) => call<SubmoduleEntry[]>("submodules_list", { repo });
export const submoduleUpdate = (repo: string, path: string | null) => call<void>("submodule_update", { repo, path });
export const lfsStatus = (repo: string) => call<LfsStatus>("lfs_status", { repo });
export const lfsInstallLocal = (repo: string) => call<void>("lfs_install_local", { repo });
export const lfsTrack = (repo: string, pattern: string) => call<void>("lfs_track", { repo, pattern });
export const lfsUntrack = (repo: string, pattern: string) => call<void>("lfs_untrack", { repo, pattern });
export const lfsPull = (repo: string, remote: string | null) => call<void>("lfs_pull", { repo, remote });
export const lfsPushAll = (repo: string, remote: string) => call<void>("lfs_push_all", { repo, remote });

export const gitEnvironment = () => call<GitCheck>("git_environment");
export const watchRepository = (repo: string) => call<void>("watch_repository", { repo });
export const unwatchRepository = (repo: string) => call<void>("unwatch_repository", { repo });

export const stageLines = (repo: string, path: string, hunkIndex: number, lineIndices: number[], unstage: boolean) => call<void>("stage_lines", { repo, path, hunkIndex, lineIndices, unstage });
export const stageHunk = (repo: string, path: string, hunkIndex: number) => call<void>("stage_hunk", { repo, path, hunkIndex });
export const unstageHunk = (repo: string, path: string, hunkIndex: number) => call<void>("unstage_hunk", { repo, path, hunkIndex });
export const stageLine = (repo: string, path: string, hunkIndex: number, lineIndex: number) => call<void>("stage_line", { repo, path, hunkIndex, lineIndex });
export const unstageLine = (repo: string, path: string, hunkIndex: number, lineIndex: number) => call<void>("unstage_line", { repo, path, hunkIndex, lineIndex });
export const discardHunk = (repo: string, path: string, hunkIndex: number) => call<void>("discard_hunk", { repo, path, hunkIndex });
export const stashApplyPaths = (repo: string, index: number, paths: string[]) => call<void>("stash_apply_paths", { repo, index, paths });

export interface OperationStatus { kind: "merge" | "rebase" | "cherry_pick" | "revert" | null; current: number | null; total: number | null; conflicts: number; can_skip: boolean; }
export const operationStatus = (repo: string) => call<OperationStatus>("operation_status", { repo });
export const operationContinue = (repo: string) => call<void>("operation_continue", { repo });
export const operationSkip = (repo: string) => call<void>("operation_skip", { repo });
export const stashFiles = (repo: string, index: number) => call<string[]>("stash_files", { repo, index });

import type { BisectStatus, WorktreeTask } from "../../types/advanced";
export const bisectStatus = (repo: string) => call<BisectStatus>("bisect_status", { repo });
export const bisectStart = (repo: string, bad: string, good: string) => call<void>("bisect_start", { repo, bad, good });
export const bisectMark = (repo: string, result: "good" | "bad" | "skip") => call<void>("bisect_mark", { repo, result });
export const bisectReset = (repo: string) => call<void>("bisect_reset", { repo });

export const worktreeTasksList = (repo: string) => call<WorktreeTask[]>("worktree_tasks_list", { repo });
export const worktreeTaskCreate = (
  repo: string, title: string, branch: string, worktreePath: string, issueUrl: string | null,
  description: string | null, priority: WorktreeTask["priority"],
) => call<WorktreeTask>("worktree_task_create", { repo, title, branch, worktreePath, issueUrl, description, priority });
export const worktreeTaskSetStatus = (repo: string, id: string, status: WorktreeTask["status"]) => call<WorktreeTask>("worktree_task_set_status", { repo, id, status });
export const worktreeTaskUpdateDetails = (repo: string, id: string, description: string | null, priority: WorktreeTask["priority"]) =>
  call<WorktreeTask>("worktree_task_update_details", { repo, id, description, priority });
export const worktreeTaskAddSubtask = (repo: string, id: string, title: string) =>
  call<WorktreeTask>("worktree_task_add_subtask", { repo, id, title });
export const worktreeTaskSetSubtaskCompleted = (repo: string, id: string, subtaskId: string, completed: boolean) =>
  call<WorktreeTask>("worktree_task_set_subtask_completed", { repo, id, subtaskId, completed });
export const worktreeTaskSetIssueUrl = (repo: string, id: string, issueUrl: string | null) =>
  call<WorktreeTask>("worktree_task_set_issue_url", { repo, id, issueUrl });
export const worktreeTaskAddAttachment = (repo: string, id: string, sourcePath: string) =>
  call<WorktreeTask>("worktree_task_add_attachment", { repo, id, sourcePath });
export const worktreeTaskRemoveAttachment = (repo: string, id: string, attachmentId: string) =>
  call<WorktreeTask>("worktree_task_remove_attachment", { repo, id, attachmentId });
export const worktreeTaskAttachmentPath = (repo: string, id: string, attachmentId: string) =>
  call<string>("worktree_task_attachment_path", { repo, id, attachmentId });
export const worktreeTaskRemove = (repo: string, id: string) => call<void>("worktree_task_remove", { repo, id });
