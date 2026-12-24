//! `GitRunner`: the single place where the app spawns Git.
//!
//! Guarantees:
//! * Arguments are passed as an argument array, never through a shell.
//! * Git never prompts on the terminal (`GIT_TERMINAL_PROMPT=0`) and reports in
//!   English (`LC_ALL=C`), so error classification is reliable.
//! * Every invocation is journaled with redacted arguments.
//! * Long operations stream stderr progress lines to a callback.
//! * Operations with an id can be cancelled; the child process is killed.

use crate::error::{from_git_failure, CoreError, CoreResult, ErrorKind};
use crate::journal::{now_unix, Journal, JournalEntry};
use crate::redact::{redact, redact_args};
use std::collections::HashMap;
use std::env;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::sync::oneshot;

#[derive(Debug, Clone)]
pub struct GitOutput {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
}

pub type ProgressFn<'a> = &'a (dyn Fn(&str) + Send + Sync);

#[derive(Default)]
pub struct RunOptions<'a> {
    pub stdin: Option<Vec<u8>>,
    /// Return output even when Git exits non-zero. The caller inspects `exit_code`.
    pub allow_failure: bool,
    /// Identifier used by `GitRunner::cancel`.
    pub op_id: Option<String>,
    /// Receives each stderr line (split on `\r` and `\n`), e.g. Git progress.
    pub progress: Option<ProgressFn<'a>>,
    /// Extra environment for this process only. Never journaled.
    pub env: Vec<(String, String)>,
}

pub struct GitRunner {
    git_bin: PathBuf,
    journal: Arc<Journal>,
    cancellers: Mutex<HashMap<String, oneshot::Sender<()>>>,
}

fn resolve_git_binary() -> PathBuf {
    if let Some(configured) = env::var_os("RAMA_GIT_PATH").map(PathBuf::from) {
        if configured.is_file() {
            return configured;
        }
    }
    if let Ok(found) = which::which("git") {
        return found;
    }

    #[cfg(target_os = "macos")]
    let candidates = [
        "/opt/homebrew/bin/git",
        "/usr/local/bin/git",
        "/usr/bin/git",
        "/bin/git",
    ];
    #[cfg(target_os = "linux")]
    let candidates = [
        "/usr/local/bin/git",
        "/usr/bin/git",
        "/bin/git",
        "/snap/bin/git",
    ];
    #[cfg(target_os = "windows")]
    let candidates = [
        r"C:\Program Files\Git\cmd\git.exe",
        r"C:\Program Files\Git\bin\git.exe",
    ];
    #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
    let candidates: [&str; 0] = [];

    candidates
        .iter()
        .map(PathBuf::from)
        .find(|candidate| candidate.is_file())
        .unwrap_or_else(|| PathBuf::from("git"))
}

impl GitRunner {
    /// Uses an explicit override, PATH, then well-known platform install locations.
    /// This matters for macOS apps launched from Finder, whose PATH may not include Homebrew.
    pub fn new(journal: Arc<Journal>) -> Self {
        Self::with_binary(resolve_git_binary(), journal)
    }

    pub fn with_binary(bin: impl Into<PathBuf>, journal: Arc<Journal>) -> Self {
        Self {
            git_bin: bin.into(),
            journal,
            cancellers: Mutex::new(HashMap::new()),
        }
    }

    pub fn journal(&self) -> &Arc<Journal> {
        &self.journal
    }

    /// Runs Git and fails with a typed error on a non-zero exit.
    pub async fn run<S: AsRef<str>>(&self, cwd: &Path, args: &[S]) -> CoreResult<GitOutput> {
        self.run_with(cwd, args, RunOptions::default()).await
    }

    /// Runs Git with options. Returns `Err` on non-zero exit unless `allow_failure` is set.
    pub async fn run_with<S: AsRef<str>>(
        &self,
        cwd: &Path,
        args: &[S],
        opts: RunOptions<'_>,
    ) -> CoreResult<GitOutput> {
        let arg_strings: Vec<String> = args.iter().map(|a| a.as_ref().to_string()).collect();
        let started = Instant::now();

        let mut cmd = tokio::process::Command::new(&self.git_bin);
        cmd.current_dir(cwd)
            .args(&arg_strings)
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("LC_ALL", "C")
            .env("GIT_PAGER", "cat")
            .stdin(if opts.stdin.is_some() {
                std::process::Stdio::piped()
            } else {
                std::process::Stdio::null()
            })
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true);
        for (k, v) in &opts.env {
            cmd.env(k, v);
        }

        let spawn_result = cmd.spawn();
        let mut child = match spawn_result {
            Ok(child) => child,
            Err(e) => {
                let err = if e.kind() == std::io::ErrorKind::NotFound {
                    CoreError::new(
                        ErrorKind::GitMissing,
                        "Git is not installed or not on your PATH.",
                    )
                    .with_actions([
                        "Install Git (for example with Xcode Command Line Tools)",
                        "Restart the app",
                    ])
                } else {
                    CoreError::from(e)
                };
                self.journal_entry(cwd, &arg_strings, &opts, started, None, &err.message);
                return Err(err);
            }
        };

        let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();
        if let Some(id) = &opts.op_id {
            self.cancellers
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .insert(id.clone(), cancel_tx);
        }

        let mut stdout = child.stdout.take().expect("stdout is piped");
        let stderr = child.stderr.take().expect("stderr is piped");
        let stdin = child.stdin.take();
        let stdin_bytes = opts.stdin.clone();
        let progress = opts.progress;

        let io = async {
            if let (Some(mut stdin), Some(bytes)) = (stdin, stdin_bytes) {
                let _ = stdin.write_all(&bytes).await;
                let _ = stdin.shutdown().await;
            }
            let out_fut = async {
                let mut buf = Vec::new();
                stdout.read_to_end(&mut buf).await.map(|_| buf)
            };
            let err_fut = async {
                let mut collected = Vec::new();
                let mut reader = BufReader::new(stderr);
                let mut line = Vec::new();
                loop {
                    line.clear();
                    match reader.read_until(b'\n', &mut line).await {
                        Ok(0) | Err(_) => break,
                        Ok(_) => {
                            collected.extend_from_slice(&line);
                            if let Some(cb) = progress {
                                for part in String::from_utf8_lossy(&line).split(['\r', '\n']) {
                                    let trimmed = part.trim();
                                    if !trimmed.is_empty() {
                                        cb(trimmed);
                                    }
                                }
                            }
                        }
                    }
                }
                collected
            };
            let (out, err) = tokio::join!(out_fut, err_fut);
            (out, err)
        };

        let outcome = tokio::select! {
            result = io => Some(result),
            _ = &mut cancel_rx => None,
        };

        if let Some(id) = &opts.op_id {
            self.cancellers
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(id);
        }

        let (out_bytes, err_bytes) = match outcome {
            Some((Ok(out), err)) => (out, err),
            Some((Err(e), _)) => return Err(CoreError::from(e)),
            None => {
                let _ = child.start_kill();
                let _ = child.wait().await;
                let err = CoreError::new(ErrorKind::Cancelled, "The operation was cancelled.")
                    .with_actions(["Check the repository state before retrying"]);
                self.journal_entry(cwd, &arg_strings, &opts, started, None, "cancelled");
                return Err(err);
            }
        };

        let status = child.wait().await.map_err(CoreError::from)?;
        let exit_code = status.code().unwrap_or(-1);
        let output = GitOutput {
            stdout: String::from_utf8_lossy(&out_bytes).into_owned(),
            stderr: String::from_utf8_lossy(&err_bytes).into_owned(),
            exit_code,
        };

        let summary_source = if output.stderr.trim().is_empty() {
            &output.stdout
        } else {
            &output.stderr
        };
        let summary: String = redact(summary_source.trim())
            .lines()
            .take(2)
            .collect::<Vec<_>>()
            .join(" | ");
        self.journal_entry(cwd, &arg_strings, &opts, started, Some(exit_code), &summary);

        if exit_code != 0 && !opts.allow_failure {
            return Err(from_git_failure(
                &arg_strings,
                &output.stderr,
                Some(exit_code),
            ));
        }
        Ok(output)
    }

    /// Requests cancellation of a running operation. Returns `false` if the id is unknown.
    pub fn cancel(&self, op_id: &str) -> bool {
        let sender = self
            .cancellers
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(op_id);
        match sender {
            Some(tx) => tx.send(()).is_ok(),
            None => false,
        }
    }

    fn journal_entry(
        &self,
        cwd: &Path,
        args: &[String],
        opts: &RunOptions<'_>,
        started: Instant,
        exit_code: Option<i32>,
        summary: &str,
    ) {
        self.journal.record(JournalEntry {
            at_unix: now_unix(),
            repo: Some(redact(&cwd.to_string_lossy())),
            args: redact_args(args),
            duration_ms: started.elapsed().as_millis() as u64,
            exit_code,
            summary: summary.to_string(),
            op_id: opts.op_id.clone(),
        });
    }
}
