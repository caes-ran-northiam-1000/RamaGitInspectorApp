import { call } from "./client";
import type { FileDiff } from "../../types/diff";
import type { StatusSnapshot } from "../../types/status";

export const getStatus = (repo: string) => call<StatusSnapshot>("get_status", { repo });
export const diffFile = (repo: string, path: string, staged: boolean) =>
  call<FileDiff[]>("diff_file", { repo, path, staged });
export const stagePaths = (repo: string, paths: string[]) => call<void>("stage_paths", { repo, paths });
export const unstagePaths = (repo: string, paths: string[]) => call<void>("unstage_paths", { repo, paths });
export const stageHunks = (repo: string, path: string, hunks: number[], unstage: boolean) =>
  call<void>("stage_hunks", { repo, selection: { path, hunks, unstage } });
/** Discards working-tree changes. Returns the path of the recovery patch that was saved. */
export const discardFile = (repo: string, path: string) => call<string>("discard_file", { repo, path });
