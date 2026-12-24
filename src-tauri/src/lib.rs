//! Rama Git Inspector App desktop shell.
//!
//! Registers the command layer and the dialog plugin. All Git and GitHub logic
//! lives in the `rama-core` crate; this crate only wires it to Tauri.

mod commands;
mod events;
mod github_auth;
#[path = "github_oauth.rs"]
mod github_oauth_service;
mod state;

use commands::{
    advanced, branches, commits, environment, files, github, github_cli, github_oauth, health,
    history, journal, recovery, remotes, repository, stashes, status, sync, tags, worktrees,
};
use state::AppContext;
use tauri::Manager;

pub fn github_askpass_main(prompt: &str) -> i32 {
    github_auth::askpass_main(prompt)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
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
            github::github_account,
            github::github_owners,
            github::github_repositories,
            github::github_issues,
            github::github_pull_requests,
            github::github_create_issue,
            github::github_create_pull_request,
            github::github_create_repository,
            github::github_migration_plan,
            github::github_migrate,
            github_oauth::github_start_device_flow,
            github_oauth::github_poll_token,
            github_oauth::github_check_auth,
            github_oauth::github_logout,
            github_oauth::github_list_repos,
            github_oauth::github_create_repo,
            github_oauth::github_list_prs,
            github_oauth::github_create_pr,
            github_oauth::github_merge_pr,
            github_oauth::github_list_branches,
            github_oauth::github_list_issues,
            github_oauth::github_oauth_create_issue,
            github_oauth::github_list_workflow_runs,
            github_oauth::github_clone_repo,
            github_cli::gh_cli_check,
            github_cli::gh_auth_status,
            github_cli::gh_list_accounts,
            github_cli::gh_parse_remote_url,
            github_cli::gh_workspace_state,
            github_cli::gh_repo_info,
            github_cli::gh_open_terminal,
            github_cli::gh_set_git_config,
            github_cli::git_check_repo,
            github_cli::git_init,
            github_cli::git_create_gitignore,
            github_cli::git_create_readme,
            github_cli::git_add_remote,
            github_cli::git_stage_all,
            github_cli::git_commit,
            github_cli::git_push,
            github_cli::git_get_current_branch,
            github_cli::git_set_upstream,
            advanced::conflicts_list,
            advanced::conflict_sides,
            advanced::conflict_mark_resolved,
            advanced::conflict_save_resolution,
            advanced::conflict_take_side,
            advanced::rebase_interactive,
            advanced::push_force_with_lease,
            advanced::stash_paths,
            advanced::stash_hunks,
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
