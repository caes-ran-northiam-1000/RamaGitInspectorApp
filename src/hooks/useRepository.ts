import { useQuery } from "@tanstack/react-query";
import { getStatus } from "../services/git-api/status";
import { commitLog } from "../services/git-api/history";
import { listBranches, listRemotes, listStashes, listTags, listWorktrees } from "../services/git-api/refs";

/** Query keys always start with the repository path, so one event can refresh everything for it. */
export const repoKey = (repo: string, ...scope: string[]) => ["repo", repo, ...scope] as const;

export function useStatus(repo: string | null) {
  return useQuery({
    queryKey: repoKey(repo ?? "", "status"),
    queryFn: () => getStatus(repo!),
    enabled: Boolean(repo),
  });
}

export function useBranches(repo: string | null) {
  return useQuery({ queryKey: repoKey(repo ?? "", "branches"), queryFn: () => listBranches(repo!), enabled: Boolean(repo) });
}

export function useTags(repo: string | null) {
  return useQuery({ queryKey: repoKey(repo ?? "", "tags"), queryFn: () => listTags(repo!), enabled: Boolean(repo) });
}

export function useRemotes(repo: string | null) {
  return useQuery({ queryKey: repoKey(repo ?? "", "remotes"), queryFn: () => listRemotes(repo!), enabled: Boolean(repo) });
}

export function useStashes(repo: string | null) {
  return useQuery({ queryKey: repoKey(repo ?? "", "stashes"), queryFn: () => listStashes(repo!), enabled: Boolean(repo) });
}

export function useWorktrees(repo: string | null) {
  return useQuery({ queryKey: repoKey(repo ?? "", "worktrees"), queryFn: () => listWorktrees(repo!), enabled: Boolean(repo) });
}

export function useLog(repo: string | null, limit: number) {
  return useQuery({
    queryKey: repoKey(repo ?? "", "log", String(limit)),
    queryFn: () => commitLog({ repo: repo!, limit, skip: 0 }),
    enabled: Boolean(repo),
  });
}
