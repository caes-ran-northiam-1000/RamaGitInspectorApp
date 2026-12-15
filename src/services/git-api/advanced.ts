import { call } from "./client";
import type { ConflictSides, GitCheck, LfsStatus, SubmoduleEntry, TodoStep } from "../../types/advanced";

export const conflictsList = (repo: string) => call<string[]>("conflicts_list", { repo });
export const conflictSides = (repo: string, path: string) => call<ConflictSides>("conflict_sides", { repo, path });
export const conflictMarkResolved = (repo: string, path: string, force: boolean) =>
  call<void>("conflict_mark_resolved", { repo, path, force });
export const conflictTakeSide = (repo: string, path: string, side: "ours" | "theirs") =>
  call<void>("conflict_take_side", { repo, path, side });

/** Returns the backup ref that holds the commit HEAD had before the rewrite. */
export const rebaseInteractive = (repo: string, base: string, steps: TodoStep[]) =>
  call<string>("rebase_interactive", { repo, base, steps });

/** Returns the name of the backup ref that holds the overwritten remote tip. */
export const pushForceWithLease = (
  repo: string,
  remote: string,
  localRef: string,
  remoteRef: string,
  expectedRemoteOid: string,
  opId: string,
) => call<string>("push_force_with_lease", { repo, remote, localRef, remoteRef, expectedRemoteOid, opId });

export const stashPaths = (repo: string, message: string | null, paths: string[]) =>
  call<void>("stash_paths", { repo, message, paths });

export const submodulesList = (repo: string) => call<SubmoduleEntry[]>("submodules_list", { repo });
export const lfsStatus = (repo: string) => call<LfsStatus>("lfs_status", { repo });

export const gitEnvironment = () => call<GitCheck>("git_environment");
export const watchRepository = (repo: string) => call<void>("watch_repository", { repo });
export const unwatchRepository = (repo: string) => call<void>("unwatch_repository", { repo });

export const stageLines = (repo: string, path: string, hunkIndex: number, lineIndices: number[], unstage: boolean) =>
  call<void>("stage_lines", { repo, path, hunkIndex, lineIndices, unstage });

export const stashApplyPaths = (repo: string, index: number, paths: string[]) =>
  call<void>("stash_apply_paths", { repo, index, paths });

export interface OperationStatus {
  kind: "merge" | "rebase" | "cherry_pick" | "revert" | null;
  current: number | null;
  total: number | null;
  conflicts: number;
  can_skip: boolean;
}

export const operationStatus = (repo: string) => call<OperationStatus>("operation_status", { repo });
export const operationContinue = (repo: string) => call<void>("operation_continue", { repo });
export const operationSkip = (repo: string) => call<void>("operation_skip", { repo });
export const stashFiles = (repo: string, index: number) => call<string[]>("stash_files", { repo, index });
