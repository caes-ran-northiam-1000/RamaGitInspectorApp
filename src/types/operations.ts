// Progress events and operation state for network commands.
export interface ProgressEvent {
  op_id: string;
  line: string;
}

export type OperationStatus = "running" | "succeeded" | "failed" | "cancelled";

export interface Operation {
  id: string;
  label: string;
  status: OperationStatus;
  lines: string[];
}

/** One line of the local operation journal (redacted; never leaves the machine). */
export interface JournalEntry {
  at_unix: number;
  repo: string | null;
  args: string[];
  duration_ms: number;
  exit_code: number | null;
  summary: string;
  op_id: string | null;
}
