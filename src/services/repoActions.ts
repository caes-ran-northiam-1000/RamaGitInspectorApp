import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { openRepository } from "./git-api/repository";
import { useSelectionStore } from "../stores/selectionStore";
import { queryClient } from "../app/providers/QueryProvider";
import type { RepoInfo } from "../types/repository";

/** Asks the user for a folder with the native picker. Returns null if cancelled. */
export async function pickFolder(title: string): Promise<string | null> {
  const selected = await openDialog({ directory: true, multiple: false, title });
  return typeof selected === "string" ? selected : null;
}

/** Validates and opens a repository, then makes it the active one. */
export async function activateRepository(path: string): Promise<RepoInfo> {
  const info = await openRepository(path);
  useSelectionStore.getState().setRepo(info.path, info.name);
  try {
    await queryClient.invalidateQueries({ queryKey: ["recent"] });
  } catch (err) {
    console.error("Failed to invalidate recent queries:", err);
  }
  return info;
}
