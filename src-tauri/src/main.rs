// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Git invokes this same executable as GIT_ASKPASS. Dispatch before starting
    // the Tauri runtime so no token or credential prompt reaches the webview.
    if std::env::var_os("RAMA_GITHUB_ASKPASS").is_some() {
        let prompt = std::env::args().nth(1).unwrap_or_default();
        std::process::exit(rama_git_inspector_lib::github_askpass_main(&prompt));
    }
    rama_git_inspector_lib::run()
}
