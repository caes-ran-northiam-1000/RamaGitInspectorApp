import { call } from "./client";
import type { FilePreview } from "../../types/files";

export const listRepositoryFiles = (repo: string) =>
  call<string[]>("list_repository_files", { repo });

export const readRepositoryFile = (repo: string, path: string) =>
  call<FilePreview>("read_repository_file", { repo, path });
