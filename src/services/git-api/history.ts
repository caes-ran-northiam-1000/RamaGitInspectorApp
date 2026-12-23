import { call } from "./client";
import type { FileDiff } from "../../types/diff";
import type { BlameLine, CommitDetail, CommitSummary, CompareResult } from "../../types/commit";

export interface LogArgs {
  repo: string;
  limit: number;
  skip: number;
  rev?: string | null;
  path?: string | null;
  signatures?: boolean;
  grep?: string | null;
  author?: string | null;
  since?: string | null;
  until?: string | null;
  pickaxe?: string | null;
}

export const commitLog = (args: LogArgs) => call<CommitSummary[]>("commit_log", {
  repo: args.repo,
  limit: args.limit,
  skip: args.skip,
  rev: args.rev ?? null,
  path: args.path ?? null,
  signatures: args.signatures ?? false,
  grep: args.grep ?? null,
  author: args.author ?? null,
  since: args.since ?? null,
  until: args.until ?? null,
  pickaxe: args.pickaxe ?? null,
});

export const commitDetail = (repo: string, rev: string) =>
  call<CommitDetail>("commit_detail", { repo, rev });
export const commitPatch = (repo: string, rev: string, path?: string) =>
  call<FileDiff[]>("commit_patch", { repo, rev, path: path ?? null });
export const fileHistory = (repo: string, path: string, limit = 200, skip = 0) =>
  call<CommitSummary[]>("file_history", { repo, path, limit, skip });
export const fileBlame = (repo: string, path: string) =>
  call<BlameLine[]>("file_blame", { repo, path });
export const compareRefs = (repo: string, left: string, right: string, signal?: AbortSignal) =>
  call<CompareResult>("compare_refs", { repo, left, right }, signal);
