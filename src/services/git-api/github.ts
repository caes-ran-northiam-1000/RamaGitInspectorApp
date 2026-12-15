import { call } from "./client";
import type {
  CreatedRepo,
  DeviceCode,
  GitHubUser,
  MigrationPlan,
  Owner,
  RemoteStrategy,
  SignInStatus,
  VerifyReport,
} from "../../types/github";

export interface OwnerList {
  user: GitHubUser;
  owners: Owner[];
}

export interface MigrationTargetArgs {
  owner: string;
  repo_name: string;
  use_ssh: boolean;
}

export const signInStart = () => call<DeviceCode>("github_sign_in_start");
export const signInPoll = (deviceCode: string) => call<SignInStatus>("github_sign_in_poll", { deviceCode });
export const githubAccount = () => call<GitHubUser | null>("github_account");
export const signOut = () => call<void>("github_sign_out");
export const githubOwners = () => call<OwnerList>("github_owners");
export const createRepository = (owner: string, ownerIsOrg: boolean, name: string, isPrivate: boolean, description: string | null) =>
  call<CreatedRepo>("github_create_repository", { owner, ownerIsOrg, name, private: isPrivate, description });
export const migrationPlan = (repo: string, target: MigrationTargetArgs, strategy: RemoteStrategy, refs: string[]) =>
  call<MigrationPlan>("github_migration_plan", { repo, target, strategy, refs });
export const migrate = (
  repo: string,
  request: { target: MigrationTargetArgs; strategy: RemoteStrategy; backup_previous: boolean; refs: string[]; op_id: string },
) => call<{ remote: string; pushed: number; verify: VerifyReport }>("github_migrate", { repo, request });
