import { useQuery } from "@tanstack/react-query";
import { getStatus } from "../services/git-api/status";
import { commitLog } from "../services/git-api/history";
import { listBranches, listRemotes, listStashes, listTags, listWorktrees } from "../services/git-api/refs";
import { diffFile } from "../services/git-api/status";

/** Query keys always start with the repository path, so one event can refresh everything for it. */
export const repoKey = (repo: string, ...scope: string[]) => ["repo", repo, ...scope] as const;

export function useStatus(repo: string | null) {
  return useQuery({
    queryKey: repoKey(repo ?? "", "status"),
    queryFn: () => getStatus(repo!),
    enabled: Boolean(repo),
    retry: 1,
    staleTime: 5_000,
  });
}

export function useBranches(repo: string | null) {
  return useQuery({ queryKey: repoKey(repo ?? "", "branches"), queryFn: () => listBranches(repo!), enabled: Boolean(repo), retry: 1, staleTime: 5_000 });
}

export function useTags(repo: string | null) {
  return useQuery({ queryKey: repoKey(repo ?? "", "tags"), queryFn: () => listTags(repo!), enabled: Boolean(repo), retry: 1, staleTime: 5_000 });
}

export function useRemotes(repo: string | null) {
  return useQuery({ queryKey: repoKey(repo ?? "", "remotes"), queryFn: () => listRemotes(repo!), enabled: Boolean(repo), retry: 1, staleTime: 5_000 });
}

export function useStashes(repo: string | null) {
  return useQuery({ queryKey: repoKey(repo ?? "", "stashes"), queryFn: () => listStashes(repo!), enabled: Boolean(repo), retry: 1, staleTime: 5_000 });
}

export function useWorktrees(repo: string | null) {
  return useQuery({ queryKey: repoKey(repo ?? "", "worktrees"), queryFn: () => listWorktrees(repo!), enabled: Boolean(repo), retry: 1, staleTime: 5_000 });
}

export function useLog(repo: string | null, limit: number) {
  return useQuery({
    queryKey: repoKey(repo ?? "", "log", String(limit)),
    queryFn: () => commitLog({ repo: repo!, limit, skip: 0 }),
    enabled: Boolean(repo),
    retry: 1,
    staleTime: 5_000,
  });
}

export function useDiff(repo: string | null, scope: "working" | "staged") {
  return useQuery({
    queryKey: repoKey(repo ?? "", "diff", scope),
    queryFn: () => diffFile(repo!, "", scope === "staged"),
    enabled: Boolean(repo),
    retry: 1,
    staleTime: 5_000,
  });
}
