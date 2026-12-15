import { call } from "./client";
import type { FileDiff } from "../../types/diff";
import type { CommitDetail, CommitSummary } from "../../types/commit";

export interface LogArgs {
  repo: string;
  limit: number;
  skip: number;
  rev?: string | null;
  path?: string | null;
  signatures?: boolean;
}

export const commitLog = (args: LogArgs) =>
  call<CommitSummary[]>("commit_log", {
    repo: args.repo,
    limit: args.limit,
    skip: args.skip,
    rev: args.rev ?? null,
    path: args.path ?? null,
    signatures: args.signatures ?? false,
  });
export const commitDetail = (repo: string, rev: string) => call<CommitDetail>("commit_detail", { repo, rev });
export const commitPatch = (repo: string, rev: string, path?: string) =>
  call<FileDiff[]>("commit_patch", { repo, rev, path: path ?? null });
