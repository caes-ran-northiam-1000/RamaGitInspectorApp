import { call } from "./client";
import type { RepositoryHealth } from "../../types/health";

export const repositoryHealth = (repo: string) =>
  call<RepositoryHealth>("repository_health", { repo });

import type { RepositoryQuality } from "../../types/health";

export const repositoryQuality = (repo: string) =>
  call<RepositoryQuality>("repository_quality", { repo });
