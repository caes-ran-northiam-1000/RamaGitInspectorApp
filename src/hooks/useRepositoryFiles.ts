import { useQuery } from "@tanstack/react-query";
import { repoKey } from "./useRepository";
import { listRepositoryFiles } from "../services/git-api/files";

export function useRepositoryFiles(repo: string | null) {
  return useQuery({
    queryKey: repoKey(repo ?? "", "files"),
    queryFn: () => listRepositoryFiles(repo!),
    enabled: Boolean(repo),
    staleTime: 3_000,
    retry: 1,
  });
}
