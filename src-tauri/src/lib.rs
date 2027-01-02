mod files;
#[cfg(target_os = "linux")]
mod update;

use tauri::Manager;

/// Nothing may replace the app in its window, as there is no way back without a restart.
fn stay_in_app() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("stay-in-app")
        .on_navigation(|webview, url| {
            let dev = webview.config().build.dev_url.as_ref();
            url.scheme() == "tauri"
                || url.host_str() == Some("tauri.localhost")
                || (tauri::is_dev() && dev.is_some_and(|dev| dev.origin() == url.origin()))
        })
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(stay_in_app())
        .invoke_handler(tauri::generate_handler![
            files::list_files,
            files::list_dirs,
            files::read_file,
            files::read_asset,
            files::write_asset,
            files::recycle_asset,
            files::list_assets,
            files::open_asset,
            files::recycle_file,
            files::rename_file,
            files::write_file,
            #[cfg(target_os = "linux")]
            update::can_update,
            #[cfg(target_os = "linux")]
            update::check_update,
            #[cfg(target_os = "linux")]
            update::download_update,
            #[cfg(target_os = "linux")]
            update::restart_on_exit
        ])
        .build(tauri::generate_context!())
        .expect("error while running the application")
        .run(|_, _event| {
            #[cfg(target_os = "linux")]
            if let tauri::RunEvent::Exit = _event {
                update::on_exit();
            }
        });
}
