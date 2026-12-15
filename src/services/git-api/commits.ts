import { call } from "./client";

export const createCommit = (repo: string, message: string, amend: boolean) =>
  call<string>("create_commit", { repo, message, amend });
export const revertCommit = (repo: string, rev: string) =>
  call<void>("revert_commit", { repo, rev });
export const cherryPickCommit = (repo: string, rev: string) =>
  call<void>("cherry_pick_commit", { repo, rev });
export const cherryPickCommits = (repo: string, revisions: string[]) =>
  call<void>("cherry_pick_commits", { repo, revisions });
