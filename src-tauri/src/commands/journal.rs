use super::CmdResult;
use crate::state::AppContext;
use rama_core::journal::JournalEntry;
use rama_core::CoreError;
use std::path::PathBuf;
use tauri::State;

#[tauri::command]
pub fn journal_recent(state: State<'_, AppContext>, limit: usize) -> CmdResult<Vec<JournalEntry>> {
    Ok(state.journal.recent(limit.clamp(1, 500)))
}

/// Writes the journal to a file the user picked in a save dialog. Only `.jsonl` and `.json` names are accepted.
#[tauri::command]
pub fn journal_export(state: State<'_, AppContext>, destination: String) -> CmdResult<usize> {
    let path = PathBuf::from(&destination);
    let ext_ok = path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("jsonl") || e.eq_ignore_ascii_case("json"));
    if !ext_ok {
        return Err(CoreError::invalid(
            "Save the journal as a .jsonl or .json file.",
        ));
    }
    state.journal.export_to(&path)
}
