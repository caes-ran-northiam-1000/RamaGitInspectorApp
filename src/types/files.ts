export interface FilePreview {
  path: string;
  content: string | null;
  is_binary: boolean;
  truncated: boolean;
  size: number;
}
