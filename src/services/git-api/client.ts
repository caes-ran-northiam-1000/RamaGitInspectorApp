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
export async function call<T>(command: string, args?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  try {
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    const result = await invoke<T>(command, args);
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    return result;
  } catch (raw) {
    if (signal?.aborted || raw instanceof DOMException && raw.name === "AbortError") {
      throw new DOMException("Aborted", "AbortError");
    }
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
