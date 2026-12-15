import { invoke } from "@tauri-apps/api/core";
import { isCoreError, type CoreError } from "../../types/errors";

/** Error thrown for every backend failure. `core` carries the typed, plain-language details. */
export class ApiError extends Error {
  readonly core: CoreError;

  constructor(core: CoreError) {
    super(core.message);
    this.name = "ApiError";
    this.core = core;
  }
}

/** Calls a Tauri command and normalizes failures into ApiError. */
export async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (raw) {
    if (raw instanceof ApiError) throw raw;
    if (isCoreError(raw)) throw new ApiError(raw);
    throw new ApiError({
      kind: "unknown",
      message: "Something unexpected went wrong.",
      details: String(raw),
      suggested_actions: ["Try again", "Check the operation journal for details"],
      recoverable: true,
    });
  }
}

/** Identifier for a network operation, used for progress events and cancellation. */
export function newOpId(): string {
  return `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
