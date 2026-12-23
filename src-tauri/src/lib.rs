//! Rama Git Inspector App desktop shell.
//!
//! Registers the command layer and the dialog plugin. All Git and GitHub logic
//! lives in the `rama-core` crate; this crate only wires it to Tauri.

mod commands;
mod events;
mod state;

use commands::{
    advanced, branches, commits, environment, files, github, health, history, journal, recovery,
    remotes, repository, stashes, status, sync, tags, worktrees,
};
use state::AppContext;
use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            app.manage(AppContext::new(data_dir));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            repository::open_repository,
            repository::init_repository,
            repository::effective_config,
            repository::recent_repositories,
            repository::set_recent_pinned,
            repository::remove_recent,
            repository::cancel_operation,
            files::list_repository_files,
            files::read_repository_file,
            status::get_status,
            status::diff_file,
            status::stage_paths,
            status::unstage_paths,
            status::stage_hunks,
            status::discard_file,
            history::commit_log,
            history::commit_detail,
            history::commit_patch,
            history::file_history,
            history::file_blame,
            history::compare_refs,
            branches::list_branches,
            branches::create_branch,
            branches::checkout_branch,
            branches::delete_branch,
            branches::rename_branch,
            branches::set_upstream,
            branches::merge_branch,
            branches::abort_in_progress,
            commits::create_commit,
            commits::revert_commit,
            commits::cherry_pick_commit,
            commits::cherry_pick_commits,
            remotes::list_remotes,
            remotes::add_remote,
            remotes::set_remote_url,
            remotes::rename_remote,
            remotes::prune_remote,
            remotes::remove_remote,
            tags::list_tags,
            tags::create_tag,
            tags::delete_tag,
            tags::delete_remote_tag,
            tags::push_tag,
            stashes::list_stashes,
            stashes::save_stash,
            stashes::apply_stash,
            stashes::drop_stash,
            worktrees::list_worktrees,
            worktrees::add_worktree,
            worktrees::remove_worktree,
            sync::fetch_remote,
            sync::pull_branch,
            sync::push_branch,
            sync::clone_repository,
            recovery::list_backups,
            recovery::restore_backup,
            recovery::delete_backup,
            recovery::prune_recovery,
            recovery::list_recovery_patches,
            recovery::apply_recovery_patch,
            journal::journal_recent,
            journal::journal_export,
            github::github_sign_in_start,
            github::github_sign_in_poll,
            github::github_account,
            github::github_sign_out,
            github::github_owners,
            github::github_repositories,
            github::github_issues,
            github::github_pull_requests,
            github::github_create_issue,
            github::github_create_pull_request,
            github::github_create_repository,
            github::github_migration_plan,
            github::github_migrate,
            advanced::conflicts_list,
            advanced::conflict_sides,
            advanced::conflict_mark_resolved,
            advanced::conflict_save_resolution,
            advanced::conflict_take_side,
            advanced::rebase_interactive,
            advanced::push_force_with_lease,
            advanced::stash_paths,
            advanced::submodules_list,
            advanced::submodule_update,
            advanced::lfs_status,
            advanced::lfs_install_local,
            advanced::lfs_track,
            advanced::lfs_untrack,
            advanced::lfs_pull,
            advanced::lfs_push_all,
            advanced::stage_lines,
            advanced::stage_hunk,
            advanced::unstage_hunk,
            advanced::stage_line,
            advanced::unstage_line,
            advanced::discard_hunk,
            advanced::stash_apply_paths,
            advanced::operation_status,
            advanced::operation_continue,
            advanced::operation_skip,
            advanced::stash_files,
            health::repository_health,
            environment::git_environment,
            environment::watch_repository,
            environment::unwatch_repository,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Rama Git Inspector App");
}
