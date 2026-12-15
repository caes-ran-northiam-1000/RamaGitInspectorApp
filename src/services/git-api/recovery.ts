import { call } from "./client";

export interface RecoveryPatch {
  file_name: string;
  path: string;
  size_bytes: number;
}

export const listRecoveryPatches = () => call<RecoveryPatch[]>("list_recovery_patches");
export const applyRecoveryPatch = (repo: string, patchPath: string) =>
  call<void>("apply_recovery_patch", { repo, patchPath });
export const pruneRecovery = (repo: string, maxAgeDays: number) => call<number>("prune_recovery", { repo, maxAgeDays });
