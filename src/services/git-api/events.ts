import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { ProgressEvent } from "../../types/operations";

export interface RepoChangedEvent {
  repo: string;
}

/** Fires after any backend mutation so queries for that repository can be refreshed. */
export function onRepoChanged(handler: (event: RepoChangedEvent) => void): Promise<UnlistenFn> {
  return listen<RepoChangedEvent>("repo-changed", (e) => handler(e.payload));
}

/** Streams Git progress lines for network operations. */
export function onProgress(handler: (event: ProgressEvent) => void): Promise<UnlistenFn> {
  return listen<ProgressEvent>("git-progress", (e) => handler(e.payload));
}
