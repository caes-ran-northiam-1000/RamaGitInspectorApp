//! Repository file discovery and bounded, path-safe file previews.
use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::partial::validate_repo_path;
use crate::runner::GitRunner;
use serde::Serialize;
use std::io::Read;
use std::path::Path;

const PREVIEW_LIMIT: u64 = 1024 * 1024;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct FilePreview {
    pub path: String,
    pub content: Option<String>,
    pub is_binary: bool,
    pub truncated: bool,
    pub size: u64,
}

pub async fn list(runner: &GitRunner, repo: &Path) -> CoreResult<Vec<String>> {
    let output = runner
        .run(
            repo,
            &[
                "ls-files",
                "--cached",
                "--others",
                "--exclude-standard",
                "-z",
            ],
        )
        .await?;
    let mut paths: Vec<String> = output
        .stdout
        .split('\0')
        .filter(|path| !path.is_empty())
        .map(str::to_string)
        .collect();
    paths.sort_unstable_by_key(|path| path.to_lowercase());
    paths.dedup();
    Ok(paths)
}

/// Reads a working-tree file for preview. The canonical path must remain inside
/// the selected repository, preventing traversal and symlink escapes.
pub fn preview(repo: &Path, path: &str) -> CoreResult<FilePreview> {
    validate_repo_path(path)?;
    if path
        .split(|character| character == '/' || character == '\\')
        .any(|part| part == ".git")
    {
        return Err(CoreError::invalid(
            "Git's internal metadata directory cannot be previewed.",
        ));
    }
    let root = std::fs::canonicalize(repo).map_err(|error| {
        CoreError::new(ErrorKind::Io, "Could not access the repository.")
            .with_details(error.to_string())
    })?;
    let candidate = std::fs::canonicalize(root.join(path)).map_err(|error| {
        CoreError::new(ErrorKind::NotFound, "That file is no longer available.")
            .with_details(error.to_string())
            .with_actions(["Refresh the file tree"])
    })?;
    if !candidate.starts_with(&root) {
        return Err(CoreError::invalid(
            "Files outside the repository cannot be previewed.",
        ));
    }
    let metadata = std::fs::metadata(&candidate).map_err(|error| {
        CoreError::new(ErrorKind::Io, "Could not inspect that file.")
            .with_details(error.to_string())
    })?;
    if !metadata.is_file() {
        return Err(CoreError::invalid("Select a file rather than a directory."));
    }

    let size = metadata.len();
    let mut file = std::fs::File::open(&candidate).map_err(|error| {
        CoreError::new(ErrorKind::Io, "Could not open that file.").with_details(error.to_string())
    })?;
    let mut bytes = Vec::with_capacity(size.min(PREVIEW_LIMIT) as usize);
    file.by_ref()
        .take(PREVIEW_LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| {
            CoreError::new(ErrorKind::Io, "Could not read that file.")
                .with_details(error.to_string())
        })?;
    let truncated = bytes.len() as u64 > PREVIEW_LIMIT || size > PREVIEW_LIMIT;
    bytes.truncate(PREVIEW_LIMIT as usize);

    let sample = &bytes[..bytes.len().min(8192)];
    let invalid_text = std::str::from_utf8(sample)
        .err()
        .is_some_and(|error| error.error_len().is_some());
    let is_binary = bytes.contains(&0) || invalid_text;
    let content = if is_binary {
        None
    } else {
        Some(String::from_utf8_lossy(&bytes).into_owned())
    };
    Ok(FilePreview {
        path: path.to_string(),
        content,
        is_binary,
        truncated,
        size,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_reads_text_and_rejects_unsafe_paths() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("hello.txt"), "hello\n").unwrap();
        let result = preview(dir.path(), "hello.txt").unwrap();
        assert_eq!(result.content.as_deref(), Some("hello\n"));
        assert!(!result.is_binary);
        assert!(preview(dir.path(), "../outside.txt").is_err());
        assert!(preview(dir.path(), ".git/config").is_err());
    }

    #[test]
    fn preview_marks_binary_files() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("asset.bin"), [0, 1, 2]).unwrap();
        let result = preview(dir.path(), "asset.bin").unwrap();
        assert!(result.is_binary);
        assert!(result.content.is_none());
    }
}
