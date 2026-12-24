import { call } from "./client";

export type PullStrategy = "fast_forward_only" | "merge" | "rebase";

export const fetchRemote = (repo: string, remote: string | null, prune: boolean, opId: string) =>
  call<void>("fetch_remote", { repo, remote, prune, opId });
export const pullBranch = (repo: string, strategy: PullStrategy, opId: string, remote?: string, branch?: string) =>
  call<void>("pull_branch", { repo, strategy, opId, remote, branch });
export const pushBranch = (repo: string, remote: string, refspec: string | null, setUpstream: boolean, opId: string) =>
  call<void>("push_branch", { repo, remote, refspec, setUpstream, opId });
export const cloneRepository = (url: string, parent: string, name: string, depth: number | null, opId: string) =>
  call<string>("clone_repository", { url, parent, name, depth, opId });
